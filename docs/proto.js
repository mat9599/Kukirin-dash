/* Protocoles partagés avec l'appli Android : relais MQTT, groupes, amis, KuKirin G2.
   Chaque format doit rester identique à Ride.java, Social.java et G2Protocol.java. */
'use strict';
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = a => { let s = ''; for (const c of new Uint8Array(a)) s += String.fromCharCode(c); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const hex = a => Array.from(new Uint8Array(a), b => b.toString(16).padStart(2, '0')).join('');
const rand = n => crypto.getRandomValues(new Uint8Array(n));
const sha = async d => new Uint8Array(await crypto.subtle.digest('SHA-256', d));
const concat = (...p) => { const all = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { all.set(x, i); i += x.length; } return all; };
const RELAY = 'wss://broker.hivemq.com:8884/mqtt';

function meters(a1, o1, a2, o2) {
  const r = Math.PI / 180, x = Math.sin((a2 - a1) * r / 2), y = Math.sin((o2 - o1) * r / 2);
  return 2 * 6371000 * Math.asin(Math.sqrt(x * x + Math.cos(a1 * r) * Math.cos(a2 * r) * y * y));
}

/* ---------- MQTT 3.1.1 (QoS 0) sur WebSocket ---------- */
class Mqtt {
  static open(url, onMessage) {
    return new Promise((resolve, reject) => {
      const m = new Mqtt(), ws = new WebSocket(url, 'mqtt');
      const timer = setTimeout(() => { ws.close(); reject(new Error('relais injoignable')); }, 8000);
      let buffer = new Uint8Array(0);
      m.ws = ws; m.isOpen = false; ws.binaryType = 'arraybuffer';
      ws.onopen = () => m.packet(0x10, concat(m.str('MQTT'), new Uint8Array([4, 2, 0, 60]), m.str('kk' + hex(rand(8)))));
      ws.onerror = () => { clearTimeout(timer); reject(new Error('relais injoignable')); };
      ws.onclose = () => { m.isOpen = false; clearTimeout(timer); clearInterval(m.pinger); reject(new Error('relais fermé')); };
      ws.onmessage = e => {
        buffer = concat(buffer, new Uint8Array(e.data));
        for (;;) {
          let length = 0, i = 1, shift = 0, done = false;
          while (i < buffer.length && i < 5) { const d = buffer[i++]; length |= (d & 127) << shift; shift += 7; if (!(d & 128)) { done = true; break; } }
          if (!done || buffer.length < i + length) return;
          const type = buffer[0], body = buffer.slice(i, i + length);
          buffer = buffer.slice(i + length);
          if (type === 0x20) {
            if (body[1] !== 0) { ws.close(); return; }
            m.isOpen = true; clearTimeout(timer);
            m.pinger = setInterval(() => m.packet(0xC0, new Uint8Array(0)), 25000);
            resolve(m);
          } else if ((type & 0xF0) === 0x30 && body.length >= 2) {
            const n = body[0] << 8 | body[1], start = 2 + n + (type & 6 ? 2 : 0);
            if (start <= body.length && body.length <= 16384) onMessage(dec.decode(body.slice(2, 2 + n)), dec.decode(body.slice(start)));
          }
        }
      };
    });
  }
  str(s) { const d = enc.encode(s); return concat(new Uint8Array([d.length >> 8, d.length & 255]), d); }
  packet(type, body) {
    if (this.ws.readyState !== 1) return;
    const head = [type]; let n = body.length;
    do { let d = n % 128; n = Math.floor(n / 128); head.push(n > 0 ? d | 128 : d); } while (n > 0);
    this.ws.send(concat(new Uint8Array(head), body));
  }
  subscribe(t) { this.packet(0x82, concat(new Uint8Array([0, 1]), this.str(t), new Uint8Array([0]))); }
  unsubscribe(t) { this.packet(0xA2, concat(new Uint8Array([0, 2]), this.str(t))); }
  publish(t, p, retain) { this.packet(retain ? 0x31 : 0x30, concat(this.str(t), enc.encode(p))); }
  close() { this.isOpen = false; clearInterval(this.pinger); this.ws.close(); }
}

/* ---------- Chiffrement ---------- */
async function seal(key, clear) {
  const nonce = rand(12), k = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  return b64(concat(nonce, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, k, enc.encode(clear)))));
}
async function unseal(key, sealed) {
  try {
    const all = unb64(sealed), k = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt']);
    return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, k, all.slice(12)));
  } catch (e) { return null; }
}

/* ---------- Rouler à plusieurs ---------- */
const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';
function geohash(lat, lon) {
  let s = -90, n = 90, w = -180, e = 180, hash = '', isLon = true, bit = 0, v = 0;
  while (hash.length < 5) {
    if (isLon) { const m = (w + e) / 2; v = v * 2 + (lon >= m ? 1 : 0); if (lon >= m) w = m; else e = m; }
    else { const m = (s + n) / 2; v = v * 2 + (lat >= m ? 1 : 0); if (lat >= m) s = m; else n = m; }
    isLon = !isLon;
    if (++bit === 5) { hash += BASE32[v]; bit = 0; v = 0; }
  }
  return hash;
}
function around(lat, lon) {
  const set = new Set();
  for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
    let o = lon + x * 360 / 8192; if (o >= 180) o -= 360; if (o < -180) o += 360;
    set.add(geohash(Math.max(-89.9, Math.min(89.9, lat + y * 180 / 4096)), o));
  }
  return set;
}
const clean = v => v.replace(/[^A-Za-z0-9 +.-]/g, '').trim().slice(0, 24) || 'KuKirin';
const validId = v => /^[0-9a-f]{16}$/.test(v || '');

class Ride {
  constructor(events, url = RELAY) { this.events = events; this.url = url; this.on = false; this.reset(); this.queue = Promise.resolve(); }
  reset() {
    this.near = new Map(); this.members = new Map(); this.invited = new Map(); this.pending = new Map();
    this.accepted = new Map(); this.keys = new Map(); this.declined = new Set(); this.announced = new Set();
    this.zones = new Set(); this.group = null; this.groupTopic = null; this.pos = null; this.mqtt = null;
  }
  async start(model) {
    this.model = clean(model);
    if (this.on) return;
    this.reset(); this.on = true; this.id = hex(rand(8)); this.beaconAt = this.shareAt = this.retryAt = 0;
    this.pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    this.pub = b64(await crypto.subtle.exportKey('spki', this.pair.publicKey));
    this.timer = setInterval(() => this.step(), 1000);
    this.step();
  }
  async stop() {
    if (!this.on) return;
    await this.leave();
    if (this.pos && this.mqtt) this.mqtt.publish('kkdash1/z/' + geohash(this.pos.lat, this.pos.lon), 'X|' + this.id);
    this.on = false; clearInterval(this.timer);
    if (this.mqtt) this.mqtt.close();
    this.reset();
  }
  position(lat, lon) { this.pos = { lat, lon, at: Date.now() }; }
  here() { return this.pos && Date.now() - this.pos.at < 600000 ? this.pos : null; }
  online() { return !!(this.mqtt && this.mqtt.isOpen); }
  isInvited(id) { return this.invited.has(id) && Date.now() - this.invited.get(id) < 120000; }
  nearby() { return [...this.near.values()].filter(p => !this.members.has(p.id)); }
  send(t, p) { if (this.online()) this.mqtt.publish(t, p); }
  async secret(other) {
    try {
      const k = await crypto.subtle.importKey('spki', unb64(other), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
      return (await sha(new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: k }, this.pair.privateKey, 256)))).slice(0, 16);
    } catch (e) { return null; }
  }
  invite(id) {
    const p = this.near.get(id); if (!p) return;
    this.invited.set(id, Date.now()); this.keys.set(id, p.key);
    this.send('kkdash1/i/' + id, `I|${this.id}|${this.model}|${this.pub}`);
  }
  async answer(id, yes) {
    const key = this.pending.get(id); if (!key) return;
    this.pending.delete(id);
    if (yes) { await this.leave(); this.accepted.set(id, Date.now()); this.keys.set(id, key); this.send('kkdash1/i/' + id, `A|${this.id}|${this.pub}`); }
    else { this.declined.add(id); this.send('kkdash1/i/' + id, 'R|' + this.id); }
  }
  async enter(key) {
    this.group = key; this.groupTopic = 'kkdash1/g/' + hex((await sha(key)).slice(0, 12)); this.shareAt = 0;
    if (this.online()) this.mqtt.subscribe(this.groupTopic);
  }
  async leave() {
    this.accepted.clear(); this.invited.clear();
    if (!this.group) return;
    const t = this.groupTopic, k = this.group;
    this.group = this.groupTopic = null; this.members.clear();
    this.send(t, await seal(k, 'Q|' + this.id));
    if (this.online()) this.mqtt.unsubscribe(t);
  }
  async step() {
    if (!this.on) return;
    const now = Date.now();
    if (!this.online()) {
      if (this.connecting || now < this.retryAt) return;
      this.connecting = true;
      this.retryAt = now + 5000;
      try {
        this.mqtt = await Mqtt.open(this.url, (t, p) => { this.queue = this.queue.then(() => this.receive(t, p)).catch(() => {}); });
        if (!this.on) return this.mqtt && this.mqtt.close();
        this.mqtt.subscribe('kkdash1/i/' + this.id); this.zones = new Set(); this.beaconAt = 0;
        if (this.groupTopic) this.mqtt.subscribe(this.groupTopic);
      } catch (e) { return; } finally { this.connecting = false; }
    }
    if (this.pos && now - this.pos.at < 600000) {
      const { lat, lon } = this.pos, wanted = around(lat, lon);
      for (const z of this.zones) if (!wanted.has(z)) this.mqtt.unsubscribe('kkdash1/z/' + z);
      for (const z of wanted) if (!this.zones.has(z)) this.mqtt.subscribe('kkdash1/z/' + z);
      this.zones = wanted;
      if (now - this.beaconAt > 8000) { this.beaconAt = now; this.send('kkdash1/z/' + geohash(lat, lon), `B|${this.id}|${this.model}|${lat.toFixed(3)}|${lon.toFixed(3)}|${this.pub}`); }
      if (this.group && now - this.shareAt > 4000) { this.shareAt = now; this.send(this.groupTopic, await seal(this.group, `P|${this.id}|${this.model}|${lat.toFixed(5)}|${lon.toFixed(5)}`)); }
    }
    for (const [id, p] of this.near) if (now - p.seen > 40000) this.near.delete(id);
    for (const [id, p] of this.members) if (now - p.seen > 120000) { this.members.delete(id); this.events.left(p); }
  }
  place(p, model, a, o) {
    const lat = Number(a), lon = Number(o);
    if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return false;
    Object.assign(p, { model: clean(model), lat, lon, seen: Date.now() });
    return true;
  }
  async receive(topic, payload) {
    if (!this.on) return;
    if (topic.startsWith('kkdash1/z/')) {
      const m = payload.split('|');
      if (!validId(m[1]) || m[1] === this.id) return;
      if (m[0] === 'X') return void this.near.delete(m[1]);
      if (m[0] !== 'B' || m.length < 6 || !this.pos) return;
      const p = this.near.get(m[1]) || { id: m[1] };
      if ((!this.near.has(m[1]) && this.near.size >= 50) || !this.place(p, m[2], m[3], m[4]) || meters(this.pos.lat, this.pos.lon, p.lat, p.lon) > 2000) return;
      p.key = m[5]; this.near.set(p.id, p);
      if (!this.members.has(p.id) && !this.announced.has(p.id)) { this.announced.add(p.id); this.events.found(p); }
    } else if (topic === 'kkdash1/i/' + this.id) {
      const m = payload.split('|'), from = m[1];
      if (!validId(from)) return;
      if (m[0] === 'I') {
        if (m.length < 4 || this.declined.has(from) || this.pending.has(from) || this.pending.size >= 3) return;
        this.pending.set(from, m[3]); this.events.invited(from, clean(m[2]));
      } else if (m[0] === 'A') {
        if (!this.isInvited(from) || m[2] !== this.keys.get(from)) return;
        this.invited.delete(from);
        if (!this.group) await this.enter(rand(16));
        const s = await this.secret(m[2]);
        if (s) this.send('kkdash1/i/' + from, `K|${this.id}|${await seal(s, b64(this.group))}`);
      } else if (m[0] === 'K') {
        const at = this.accepted.get(from);
        if (!at || Date.now() - at > 120000) return;
        const s = await this.secret(this.keys.get(from)), clear = s && await unseal(s, m[2]);
        if (!clear) return;
        this.accepted.delete(from); await this.enter(unb64(clear));
      } else if (m[0] === 'R' && this.invited.delete(from)) this.events.refused();
    } else if (topic === this.groupTopic) {
      const clear = await unseal(this.group, payload), m = clear && clear.split('|');
      if (!m || !validId(m[1]) || m[1] === this.id) return;
      if (m[0] === 'Q') { const p = this.members.get(m[1]); if (p) { this.members.delete(m[1]); this.events.left(p); } return; }
      if (m[0] !== 'P' || m.length < 5) return;
      const first = !this.members.has(m[1]), p = this.members.get(m[1]) || { id: m[1] };
      if (!this.place(p, m[2], m[3], m[4])) return;
      this.members.set(p.id, p);
      if (first) this.events.joined(p);
    }
  }
}

/* ---------- Amis ---------- */
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const EC = { name: 'ECDSA', namedCurve: 'P-256' }, ES = { name: 'ECDSA', hash: 'SHA-256' };
/* Java signe au format DER, le navigateur au format brut r||s : on convertit. */
function toDer(raw) {
  const int = v => { let i = 0; while (i < v.length - 1 && v[i] === 0) i++; v = v.slice(i); if (v[0] & 128) v = concat(new Uint8Array([0]), v); return concat(new Uint8Array([2, v.length]), v); };
  const body = concat(int(raw.slice(0, 32)), int(raw.slice(32)));
  return concat(new Uint8Array([48, body.length]), body);
}
function fromDer(der) {
  let i = 2; const out = new Uint8Array(64);
  for (const end of [32, 64]) { const n = der[i + 1]; let v = der.slice(i + 2, i + 2 + n); i += 2 + n; while (v.length > 32) v = v.slice(1); out.set(v, end - v.length); }
  return out;
}
/* Un ancien code ami contient l'empreinte de la clé : l'ami est retrouvé automatiquement. */
function uidOfOldCode(code) {
  const p = String(code).replace(/-/g, '');
  if (p.length !== 32 || [...p].some(c => !LETTERS.includes(c))) return null;
  const all = new Uint8Array(20); let bit = 0;
  for (const c of p) { const v = LETTERS.indexOf(c); for (let i = 4; i >= 0; i--, bit++) all[bit >> 3] |= (v >> i & 1) << (7 - bit % 8); }
  return hex(all.slice(10));
}
/* Pseudo comparable : minuscules, sans accents ni espaces. Identique à l'appli. */
const normName = v => String(v).normalize('NFD').replace(/[łŁ]/g, 'l').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const bucketOf = v => { const c = [...normName(v)]; return c.length < 2 ? null : c[0] + c[1]; };
const validUid = v => /^[0-9a-f]{20}$/.test(v || '');
const oneLine = (v, n) => String(v).replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, n);
const uidOf = async pub => hex((await sha(unb64(pub))).slice(0, 10));
/* Tout ce qui est ici est public : signé, pour que personne d'autre ne puisse écrire à ta place. */
const ROOT = 'kkdash2/';

const Social = {
  async create() {
    const pair = await crypto.subtle.generateKey(EC, true, ['sign', 'verify']);
    return { secret: b64(rand(10)), pub: b64(await crypto.subtle.exportKey('spki', pair.publicKey)), priv: b64(await crypto.subtle.exportKey('pkcs8', pair.privateKey)) };
  },
  uid: me => uidOf(me.pub),
  async sign(me, topic, content) {
    const k = await crypto.subtle.importKey('pkcs8', unb64(me.priv), EC, false, ['sign']);
    const sig = toDer(new Uint8Array(await crypto.subtle.sign(ES, k, enc.encode(topic + '\n' + content))));
    return me.pub + '\n' + b64(sig) + '\n' + content;
  },
  /* Le contenu, seulement s'il est signé par le propriétaire de l'identifiant. */
  async verify(uid, topic, payload) {
    try {
      const a = payload.indexOf('\n'), b = payload.indexOf('\n', a + 1);
      if (a < 0 || b < 0) return null;
      const pub = unb64(payload.slice(0, a)), content = payload.slice(b + 1);
      if (hex((await sha(pub)).slice(0, 10)) !== uid) return null;
      const k = await crypto.subtle.importKey('spki', pub, EC, false, ['verify']);
      return await crypto.subtle.verify(ES, k, fromDer(unb64(payload.slice(a + 1, b))), enc.encode(topic + '\n' + content)) ? content : null;
    } catch (e) { return null; }
  },
  writeProfile(p) {
    const line = (v, n) => String(v).replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, n);
    return ['p1', p.updated, line(p.name, 24), line(p.phrase, 80), line(p.scooter, 24), p.color | 0, p.trips | 0, p.totalKm, p.weekKm, p.monthKm, p.maxKmh,
      Math.round(p.movingMs), p.shared.map(i => i + ',').join(''), p.photo ? 1 : 0].join('\n');
  },
  readProfile(text) {
    const v = (text || '').split('\n');
    if (v.length < 13 || v[0] !== 'p1') return null;
    const n = x => { const k = Number(x); return k >= 0 && k < 1e7 ? k : 0; };
    return { updated: Number(v[1]) || 0, name: v[2].slice(0, 24), phrase: v[3].slice(0, 80), scooter: v[4].slice(0, 24), color: parseInt(v[5]) || 0,
      trips: n(v[6]), totalKm: n(v[7]), weekKm: n(v[8]), monthKm: n(v[9]), maxKmh: n(v[10]), movingMs: Number(v[11]) || 0,
      shared: v[12].split(',').filter(Boolean).slice(0, 20).map(Number), photo: v[13] === '1' };
  },
  writeRide(r) { return `t1\n${r.start}\n${r.km}\n${Math.round(r.movingMs)}\n${r.maxKmh}\n` + r.path.map(p => p[0].toFixed(5) + ',' + p[1].toFixed(5) + ';').join(''); },
  readRide(text) {
    const v = (text || '').split('\n');
    if (v.length < 6 || v[0] !== 't1') return null;
    return { start: Number(v[1]), km: Number(v[2]) || 0, movingMs: Number(v[3]) || 0, maxKmh: Number(v[4]) || 0,
      path: v[5].split(';').filter(Boolean).slice(0, 200).map(s => s.split(',').map(Number)).filter(p => p.length === 2 && p.every(Number.isFinite)) };
  },
  /* Tracé partagé : allégé, sans les 200 premiers ni derniers mètres. */
  shareable(t) {
    const pts = t.points, r = { start: t.start, km: t.distance / 1000, movingMs: t.movingMs, maxKmh: t.maxKmh, path: [] };
    if (pts.length < 2) return r;
    const a = pts[0], z = pts[pts.length - 1];
    const kept = pts.filter(p => meters(a[0], a[1], p[0], p[1]) > 200 && meters(z[0], z[1], p[0], p[1]) > 200);
    const step = Math.max(1, Math.floor((kept.length + 119) / 120));
    for (let i = 0; i < kept.length; i += step) r.path.push([kept[i][0], kept[i][1]]);
    return r;
  },
  /* Publie mon profil, mes trajets publics et mes abonnements, puis lit les profils suivis et mes abonnés. */
  async sync(me, profile, rides, removed, following, unfollowed, oldBucket, avatar, url = RELAY, listen = 4000) {
    const followed = {}, followers = {}, got = [], my = await this.uid(me);
    for (const uid of following) if (validUid(uid)) followed[uid] = { rides: {} };
    const mqtt = await Mqtt.open(url, (t, p) => { if (got.length < 3000) got.push([t, p]); });
    const put = async (topic, content) => mqtt.publish(topic, await this.sign(me, topic, content), true);
    try {
      const base = ROOT + 'u/' + my;
      for (const id of removed) mqtt.publish(base + '/t/' + id, '', true);
      for (const uid of unfollowed) if (validUid(uid)) mqtt.publish(ROOT + 'f/' + uid + '/' + my, '', true);
      if (profile) {
        for (const r of rides) await put(base + '/t/' + r.start, this.writeRide(r));
        profile.photo = !!avatar;
        if (avatar) await put(base + '/a', 'a1\n' + avatar); else mqtt.publish(base + '/a', '', true);
        await put(base + '/p', this.writeProfile(profile));
        const bucket = bucketOf(profile.name);
        if (oldBucket && oldBucket !== bucket) mqtt.publish(ROOT + 'n/' + oldBucket + '/' + my, '', true);
        if (bucket) await put(ROOT + 'n/' + bucket + '/' + my, ['n1', profile.updated, oneLine(profile.name, 24), oneLine(profile.scooter, 24), profile.color | 0].join('\n'));
        for (const uid in followed) await put(ROOT + 'f/' + uid + '/' + my, 'f1\n' + oneLine(profile.name, 24));
      }
      for (const uid in followed) mqtt.subscribe(ROOT + 'u/' + uid + '/#');
      mqtt.subscribe(ROOT + 'f/' + my + '/+');
      await new Promise(done => setTimeout(done, listen));
    } finally { mqtt.close(); }
    for (const [topic, payload] of got) {
      const part = topic.split('/');
      if (part.length < 4 || !topic.startsWith(ROOT)) continue;
      if (part[1] === 'f') {
        if (part[2] !== my || !validUid(part[3]) || Object.keys(followers).length >= 200) continue;
        const content = await this.verify(part[3], topic, payload);
        if (content !== null && content.startsWith('f1\n')) followers[part[3]] = oneLine(content.slice(3), 24);
        continue;
      }
      const r = part[1] === 'u' && Object.hasOwn(followed, part[2]) ? followed[part[2]] : null;
      if (!r) continue;
      const content = await this.verify(part[2], topic, payload);
      if (content === null) continue;
      if (part[3] === 'p') r.profile = content;
      else if (part[3] === 'a' && content.startsWith('a1\n')) r.avatar = content.slice(3);
      else if (part[3] === 't' && part.length === 5 && Object.keys(r.rides).length < 20) { const ride = this.readRide(content); if (ride && part[4] === String(ride.start)) r.rides[ride.start] = content; }
    }
    return { followed, followers };
  },
  /* Les profils dont le pseudo commence par ce qu'on a tapé (deux lettres au moins). */
  async search(query, url = RELAY, listen = 3500) {
    const wanted = normName(query), bucket = bucketOf(query), got = [], found = {};
    if (!bucket) return [];
    const prefix = ROOT + 'n/' + bucket + '/';
    const mqtt = await Mqtt.open(url, (t, p) => { if (got.length < 500) got.push([t, p]); });
    try { mqtt.subscribe(prefix + '+'); await new Promise(done => setTimeout(done, listen)); } finally { mqtt.close(); }
    for (const [topic, payload] of got) {
      const uid = topic.slice(prefix.length);
      if (!topic.startsWith(prefix) || !validUid(uid)) continue;
      const content = await this.verify(uid, topic, payload), v = content && content.split('\n');
      if (!v || v.length < 5 || v[0] !== 'n1') continue;
      const card = { uid, updated: Number(v[1]) || 0, name: oneLine(v[2], 24), scooter: oneLine(v[3], 24), color: parseInt(v[4]) || 0 };
      if (normName(card.name).startsWith(wanted)) found[uid] = card;
    }
    return Object.values(found).sort((a, b) => b.updated - a.updated).slice(0, 30);
  },
  async erase(me, rides, following, bucket, url = RELAY) {
    const mqtt = await Mqtt.open(url, () => {}), my = await this.uid(me), base = ROOT + 'u/' + my;
    for (const id of rides) mqtt.publish(base + '/t/' + id, '', true);
    mqtt.publish(base + '/a', '', true); mqtt.publish(base + '/p', '', true);
    if (bucket) mqtt.publish(ROOT + 'n/' + bucket + '/' + my, '', true);
    for (const uid of following) if (validUid(uid)) mqtt.publish(ROOT + 'f/' + uid + '/' + my, '', true);
    await new Promise(done => setTimeout(done, 500));
    mqtt.close();
  },
  /* Efface ce que l'ancien système (code ami) avait laissé sur le relais. */
  async eraseOld(me, rides, url = RELAY) {
    const base = 'kkdash1/u/' + hex((await sha(concat(enc.encode('t'), unb64(me.secret)))).slice(0, 12));
    const mqtt = await Mqtt.open(url, () => {});
    for (const id of rides) mqtt.publish(base + '/t/' + id, '', true);
    mqtt.publish(base + '/a', '', true); mqtt.publish(base + '/p', '', true);
    await new Promise(done => setTimeout(done, 500));
    mqtt.close();
  }
};

/* ---------- KuKirin G2 (navigateur Bluefy sur iPhone) ---------- */
const G2 = {
  service: 0xfff0, write: 0xfff1, notify: 0xfff2,
  parse(b, s) {
    if (b.length < 20) return false;
    const u16 = i => b[i] | b[i + 1] << 8, starts = (...h) => h.every((v, i) => b[i] === v);
    if (starts(0x25, 0x22, 0x82, 0x17)) {
      const v = u16(4); if (v >= 2500 && v <= 8000) s.voltage = v / 100;
      const k = u16(12); if (k <= 150) { s.speed = k; s.speedAt = Date.now(); }
    } else if (starts(0xF2, 0xB0, 0x11)) { if (b[3] > 0 && b[3] <= 120) s.modeMax = b[3]; }
    else return false;
    s.at = Date.now();
    return true;
  },
  command: mode => new Uint8Array([0xF0, 0x4C, 0x03, mode])
};
if (typeof module !== 'undefined') module.exports = { Mqtt, Ride, Social, G2, meters, geohash, around, uidOfOldCode, normName, bucketOf, b64, unb64 };
