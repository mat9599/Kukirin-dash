/* KuKirin Dash, version web pour iPhone. Les textes français servent de clés de traduction. */
'use strict';
const $ = s => document.querySelector(s);
const store = {
  get(k, d) { try { const v = localStorage.getItem('kk_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('kk_' + k, JSON.stringify(v)); } catch (e) { toast(t('Stockage plein : supprime d’anciens trajets')); } },
  del(k) { try { localStorage.removeItem('kk_' + k); } catch (e) { } }
};

/* ---------- Langue ---------- */
const LANGS = ['fr', 'en', 'pl', 'ro'], NAMES = ['Français', 'English', 'Polski', 'Română'], LOCALES = ['fr-FR', 'en-GB', 'pl-PL', 'ro-RO'];
const phoneLang = () => (navigator.language || 'fr').slice(0, 2);
function forCountry(c) {
  if (!c) return phoneLang();
  c = c.toUpperCase();
  if (c === 'PL') return 'pl';
  if (c === 'RO' || c === 'MD') return 'ro';
  if (' FR MC SN CI ML BF NE TG BJ GA CG CD CM GN MG HT '.includes(' ' + c + ' ')) return 'fr';
  if (' BE CH LU CA '.includes(' ' + c + ' ')) return phoneLang() === 'fr' ? 'fr' : 'en';
  return 'en';
}
const lang = () => { const l = store.get('lang', null) || forCountry(store.get('country', '')); return LANGS.includes(l) ? l : 'en'; };
function t(fr) { const i = LANGS.indexOf(lang()); return i > 0 && TEXT[fr] ? TEXT[fr][i - 1] : fr; }
const num = (v, d = 1) => v.toLocaleString(LOCALES[LANGS.indexOf(lang())], { maximumFractionDigits: d, minimumFractionDigits: d });
const date = ms => new Date(ms).toLocaleString(LOCALES[LANGS.indexOf(lang())], { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const duration = ms => { const m = Math.floor(ms / 60000); return m >= 60 ? Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') : m + ' min ' + String(Math.floor(ms / 1000) % 60).padStart(2, '0') + ' s'; };
const distanceText = m => m < 1000 ? Math.round(m) + ' m' : num(m / 1000) + ' km';

/* ---------- Construction de l'écran (jamais de HTML venant d'un ami) ---------- */
function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (k.startsWith('on')) e[k] = v; else if (v !== null && v !== false) e.setAttribute(k, v);
  for (const c of children.flat()) if (c !== null && c !== false) e.append(c);
  return e;
}
/* Les briques de l'appli (Ui.java) : mêmes tailles, mêmes espaces. */
const gap = (node, px) => { if (node && px !== undefined) node.style.marginTop = px + 'px'; return node; };
const button = (label, onclick, fill, space) => gap(el('button', { class: fill ? 'b fill' : 'b', onclick }, label), space);
const txt = (value, sp, color = '', bold = false, space) => gap(el('div', { class: 't ' + color + (bold ? ' bold' : ''), style: `font-size:${sp}px` }, value), space);
const card = (space, ...children) => gap(el('div', { class: 'card' }, ...children), space);
const row = (space, ...children) => gap(el('div', { class: 'row' }, ...children), space);
const banner = s => el('h1', {}, s);
const stat = (label, value) => card(undefined, txt(label, 12, 'muted'), txt(value, 20, '', true));
const stats = pairs => pairs.reduce((rows, p, i) => { if (i % 2 === 0) rows.push(row(0)); rows[rows.length - 1].append(stat(p[0], p[1])); return rows; }, []);
let toastTimer;
function toast(s) { const b = $('#toast'); b.textContent = s; b.style.display = 'block'; clearTimeout(toastTimer); toastTimer = setTimeout(() => b.style.display = 'none', 4000); }
function say(s) { if (store.get('voice', true) && window.speechSynthesis) { const u = new SpeechSynthesisUtterance(s); u.lang = LOCALES[LANGS.indexOf(lang())]; speechSynthesis.speak(u); } }
function modal(heading, body, buttons, locked) {
  const d = el('dialog', {}, el('h2', {}, heading), body), bar = el('div', { class: 'actions' });
  for (const [label, action, fill] of buttons) bar.append(el('button', { class: 'dlg' + (fill ? ' yes' : ''), onclick: () => { d.close(); if (action) action(); } }, label));
  d.append(bar);
  if (locked) d.oncancel = e => e.preventDefault();
  d.onclose = () => d.remove();
  document.body.append(d); d.showModal();
  return d;
}
const confirmBox = (h, message, yes, label = 'OK') => modal(h, el('p', {}, message), [[label, yes, true], [t('Annuler'), null]]);

/* ---------- Position et trajet ---------- */
const TABS = ['Compteur', 'Carte', 'Trajets', 'Profil', 'Réglages'];
let tab = 0, pos = null, speed = 0, last = null, watching = false, countryAsked = false;
let current = store.get('current', null), trips = store.get('trips', []);
const scooter = { speed: 0, speedAt: 0, voltage: 0, at: 0, modeMax: 0 };
let gpsAt = 0, accuracy = null, altitude = null, heading = null, slope = null, accel = null, phoneBattery = null, history = [], speeding = false, linkText = '';
if (navigator.getBattery) navigator.getBattery().then(b => { phoneBattery = b; }).catch(() => {});

function watch() {
  if (watching || !navigator.geolocation) return;
  watching = true;
  navigator.geolocation.watchPosition(located, e => { if (e.code === 1) toast(t('Autorise la position dans les réglages de l’iPhone')); },
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
}
/* La position du groupe : moins exigeante que celle du compteur, la plus précise des récentes. */
let rideFix = null;
function ridePosition(c) {
  const now = Date.now();
  if (c.accuracy > 500 || (rideFix && now - rideFix.at < 30000 && c.accuracy > rideFix.accuracy * 2 + 10)) return;
  rideFix = { lat: c.latitude, lon: c.longitude, accuracy: c.accuracy, at: now };
  ride.position(c.latitude, c.longitude);
}
/* Sans attendre le GPS précis (à l'intérieur, ou téléphone immobile). */
function quickFix() {
  if (navigator.geolocation) navigator.geolocation.getCurrentPosition(g => ridePosition(g.coords), () => { }, { enableHighAccuracy: false, maximumAge: 300000, timeout: 15000 });
}
function located(g) {
  const c = g.coords, now = g.timestamp || Date.now();
  ridePosition(c);
  if (c.accuracy > 100) return;
  let kmh = c.speed !== null && c.speed >= 0 ? c.speed * 3.6 : last ? meters(last.lat, last.lon, c.latitude, c.longitude) * 3600 / Math.max(1, now - last.time) : 0;
  if (kmh < 1.5 || kmh > 120) kmh = 0;
  accel = last && now > last.time && now - last.time < 5000 ? (kmh - speed) / 3.6 / ((now - last.time) / 1000) : null;
  speed = kmh; gpsAt = Date.now(); accuracy = c.accuracy;
  const height = c.altitude !== null && (c.altitudeAccuracy === null || c.altitudeAccuracy <= 25) ? c.altitude : null;
  slope = height !== null && altitude !== null && last && kmh > 3 ? Math.max(-30, Math.min(30, (height - altitude) * 100 / Math.max(5, meters(last.lat, last.lon, c.latitude, c.longitude)))) : null;
  altitude = height;
  if (c.heading !== null && !isNaN(c.heading) && kmh > 1) heading = c.heading;
  if (current && !current.paused && height !== null) {
    if (current.ref === undefined) current.ref = height;
    else if (Math.abs(height - current.ref) >= 3) { const step = height - current.ref; if (step > 0) current.ascent = (current.ascent || 0) + step; else current.descent = (current.descent || 0) - step; current.ref = height; }
  }
  const point = { lat: c.latitude, lon: c.longitude, time: now };
  if (c.accuracy <= 40) pos = point;
  if (current && !current.paused && c.accuracy <= 25) {
    const prev = current.last, dt = prev ? now - prev.time : 0;
    if (prev && dt > 0 && dt <= 10000 && kmh >= 2) {
      const d = meters(prev.lat, prev.lon, c.latitude, c.longitude);
      if (d * 3600 / dt <= 120) { current.distance += d; current.movingMs += dt; current.maxKmh = Math.max(current.maxKmh, kmh); addLife(d / 1000); }
    }
    const kept = current.points[current.points.length - 1];
    if (!kept || meters(kept[0], kept[1], c.latitude, c.longitude) >= 5) current.points.push([+c.latitude.toFixed(5), +c.longitude.toFixed(5), now]);
    current.last = point;
    if (!current.savedAt || now - current.savedAt > 10000) { current.savedAt = now; store.set('current', current); }
  }
  last = point;
  detector.speed(Date.now(), kmh);
  if (c.accuracy <= 40) follow(c.latitude, c.longitude);
  if (Date.now() - scooter.at < 3000 && kmh > 1) park();
  if (store.get('autoTheme', false)) applyTheme();
  findCountry();
  if (tab === 1) drawMap();
  if (tab === 0) live();
  if (store.get('limit', 25) > 0) speedAlert(shownSpeed());
}
function addLife(km) {
  store.set('life', store.get('life', 0) + km);
  store.set('used', store.get('used', 0) + km);
  if (!current) return;
  const n = Math.floor(current.distance / 1000);
  if (n > (current.said || 0)) { current.said = n; say(n + (n > 1 ? t(' kilomètres') : t(' kilomètre')) + t('. Vitesse moyenne ') + Math.round(current.distance * 3600 / current.movingMs) + '.'); }
}
async function findCountry() {
  if (countryAsked || !pos) return;
  countryAsked = true;
  if (Date.now() - store.get('countryAt', 0) < 6 * 3600000) return;
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=3&lat=${pos.lat.toFixed(1)}&lon=${pos.lon.toFixed(1)}`);
    const code = (await r.json()).address.country_code;
    if (!code) return;
    const before = lang();
    store.set('country', code); store.set('countryAt', Date.now());
    if (lang() !== before) render();
  } catch (e) { }
}

let wake = null;
async function keepAwake() { try { if (store.get('keepOn', true) && navigator.wakeLock && document.visibilityState === 'visible') wake = await navigator.wakeLock.request('screen'); } catch (e) { } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { keepAwake(); if (tab === 3) syncFriends(); } else if (current) store.set('current', current); });
window.addEventListener('pagehide', () => { if (current) store.set('current', current); });

function startTrip() {
  current = { start: Date.now(), distance: 0, movingMs: 0, maxKmh: 0, points: [], last: null, paused: false };
  store.set('current', current); watch(); keepAwake(); render();
}
function finishTrip() {
  if (!current) return;
  const done = current; current = null; store.del('current'); delete done.last; delete done.savedAt;
  park();
  const due = CARE.filter(c => careLeft(c) <= 0).map(c => t(c[1])).join(', ');
  if (due) toast(t('Entretien à faire : ') + due);
  if (done.distance >= 30 && done.points.length >= 2) {
    delete done.ref;
    trips.unshift(done); store.set('trips', trips);
    modal(t('Trajet enregistré'), el('p', {}, num(done.distance / 1000, 2) + t(' km en ') + duration(done.movingMs) + t('\nMoyenne : ') + num(done.movingMs ? done.distance * 3600 / done.movingMs : 0) + t(' km/h\nMaximum : ') + num(done.maxKmh) + ' km/h'),
      [['OK', null, true], [t('Voir mes trajets'), () => { tab = 2; openTrip = null; render(); }]]);
    syncFriends();
  } else toast(t('Trajet trop court : non enregistré'));
  render();
}
const askFinish = () => modal(t('Terminer le trajet ?'), el('div'), [[t('Terminer'), finishTrip, true], [t('Continuer'), null]]);
function startPause() {
  if (!current) return startTrip();
  current.paused = !current.paused; current.last = null; store.set('current', current); render();
}

/* ---------- Compteur ---------- */
const shownSpeed = () => Date.now() - scooter.speedAt < 3000 ? scooter.speed : speed;
const MODE_NAMES = ['MARCHE', 'ECO', 'DRV', 'SPT'], MODE_MAX = [5, 15, 20, 25];
const gearIndex = () => store.get('scooterMode', false) && Date.now() - scooter.at < 3000 ? MODE_MAX.indexOf(scooter.modeMax) : -1;
/* Les données que l'on peut placer dans une case (Metrics.java). Ne pas réordonner. */
const NAMES_METRIC = ['Distance', 'Temps roulé', 'Durée totale', 'Moyenne', 'Maximum', 'Altitude', 'Dénivelé +', 'Dénivelé −', 'Pente', 'Cap', 'Accélération', 'Précision GPS', 'Heure', 'Batterie tél.', 'Total parcouru',
  'Autonomie est.', 'Batterie est.', 'Batterie trot.', 'Tension trot.', 'Vitesse trot.', 'Km trot.', 'Mode trot.', 'Autonomie trot.', 'Trajet trot.'];
const UNITS = ['km', '', '', 'km/h', 'km/h', 'm', 'm', 'm', '%', '', 'm/s²', 'm', '', '%', 'km', 'km', '%', '%', 'V', 'km/h', 'km', '', 'km', 'km'];
const DEFAULT_LOCAL = [0, 1, 3, 4, 15, 9], DEFAULT_SCOOTER = [22, 17, 18, 0, 3, 4];
const fmt = (v, d) => v === null || v === undefined || !isFinite(v) ? '--' : num(v, d);
const clockTime = ms => { const s = Math.floor(Math.max(0, ms) / 1000); return s < 3600 ? String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') : Math.floor(s / 3600) + 'h' + String(Math.floor(s / 60) % 60).padStart(2, '0'); };
const compass = a => a === null ? '--' : ['N', 'NE', 'E', 'SE', 'S', t('SO'), 'O', t('NO')][Math.floor(((a % 360 + 360) % 360 + 22.5) / 45) % 8];
let dashShown = 0;
function dashState(compact) {
  const now = Date.now(), fresh = now - gpsAt < 3500, mode = store.get('scooterMode', false), live = mode && now - scooter.at < 3000;
  const fromScooter = mode && now - scooter.speedAt < 3000, v = fromScooter ? scooter.speed : fresh ? speed : null;
  const volts = mode && now - scooter.at < 60000 && scooter.voltage ? scooter.voltage : null, battery = mode ? batteryPercent() : null;
  const km = current ? current.distance / 1000 : 0, moving = current ? current.movingMs : 0, range = rangeKm();
  const total = km + trips.reduce((n, x) => n + x.distance / 1000, 0), gear = gearIndex();
  const phone = phoneBattery ? phoneBattery.level * 100 : null, clock = new Date().toLocaleTimeString(LOCALES[LANGS.indexOf(lang())], { hour: '2-digit', minute: '2-digit' });
  const value = id => [fmt(km, 2), clockTime(moving), clockTime(current ? now - current.start : 0), fmt(moving ? km * 3600000 / moving : 0, 1), fmt(current ? current.maxKmh : 0, 1),
    fmt(fresh ? altitude : null, 0), fmt(current ? current.ascent || 0 : 0, 0), fmt(current ? current.descent || 0 : 0, 0), fmt(fresh ? slope : null, 0), compass(heading), fmt(fresh ? accel : null, 1), fmt(fresh ? accuracy : null, 0),
    clock, fmt(phone, 0), fmt(total, 1), fmt(range, 0), fmt(range / autonomy() * 100, 0), fmt(battery, 0), fmt(volts, 1), fmt(fromScooter ? scooter.speed : null, 1), '--', gear >= 0 ? t(MODE_NAMES[gear]) : '--',
    fmt(battery === null ? null : range, 0), '--'][id];
  const tiles = store.get(mode ? 'tiles_ble' : 'tiles_local', mode ? DEFAULT_SCOOTER : DEFAULT_LOCAL);
  return {
    compact, scooterMode: mode, connected: !!device, speed: v, shown: dashShown, scale: store.get('scale', 45), limit: store.get('limit', 25), gaugeStyle: store.get('gauge', 0),
    showChart: store.get('chart', false), history, recording: current ? (current.paused ? 2 : 1) : 0,
    source: v !== null && store.get('limit', 25) > 0 && v > store.get('limit', 25) + 0.5 ? t('RALENTIS') : v === null ? (mode ? t('EN ATTENTE') : t('RECHERCHE GPS')) : fromScooter ? t('TROTTINETTE') : t('GPS'),
    phone, clock, accuracy: fresh ? accuracy : null,
    linkText: live ? 'KuKirin G2 · ' + fmt(volts, 1) + ' V · ' + fmt(battery, 0) + ' %' : device ? t('Connecté · ') + 'KuKirin G2' : linkText || t('Aucune trottinette choisie'),
    g2: live, gear, gearName: gear >= 0 ? t(MODE_NAMES[gear]) : '', gearNames: MODE_NAMES.map(m => t(m)), gearMax: MODE_MAX,
    battery: mode ? battery : range / autonomy() * 100, voltage: volts, range, trip: fmt(km, 1) + ' km', duration: clockTime(moving),
    tiles: tiles.map(id => [t(NAMES_METRIC[id]), value(id), UNITS[id] ? t(UNITS[id]) : '']),
    navText: guide ? phrase(guide.route.steps[guide.next]) + (guide.route.steps[guide.next].name ? ' · ' + guide.route.steps[guide.next].name : '') : null,
    navDistance: guide ? distanceText(guide.distance || 0) : '', navAngle: guide ? turnAngle(guide.route.steps[guide.next]) : 0
  };
}
const compactDash = () => tab === 0 && innerWidth > innerHeight;
const hits = new Map();
let frame = 0;
function dashboard(main) {
  hits.clear();
  main.append(el('div', { id: 'dash' }, el('canvas', { id: 'dashcanvas' }), el('span', { id: 'speed', class: 'sr' }, '0')));
  paintDash();
}
function hit(key, r, label, tap, hold) {
  let b = hits.get(key);
  if (!b) {
    b = el('button', { class: 'hit' });
    let timer = 0, held = false;
    b.onpointerdown = () => { held = false; if (b.hold) timer = setTimeout(() => { held = true; b.hold(); }, 500); };
    b.onpointerup = b.onpointerleave = b.onpointercancel = () => clearTimeout(timer);
    b.onclick = () => { if (!held) b.tap(); };
    hits.set(key, b); $('#dash').append(b);
  }
  b.tap = tap; b.hold = hold; b.setAttribute('aria-label', label); b.dataset.seen = '1';
  b.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`;
}
function paintDash() {
  const main = $('#main'), canvas = $('#dashcanvas');
  if (!canvas) return;
  const w = main.clientWidth, h = main.clientHeight, st = dashState(compactDash()), target = st.speed === null ? 0 : st.speed;
  dashShown += (target - dashShown) * 0.3;
  if (Math.abs(target - dashShown) <= 0.05) dashShown = target;
  else { cancelAnimationFrame(frame); frame = requestAnimationFrame(paintDash); }
  st.shown = dashShown;
  const c = sized(canvas, w, h), L = dashLayout(st, w, h);
  canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  drawDash(c, st, L, w, h);
  $('#speed').textContent = Math.round(shownSpeed());
  for (const b of hits.values()) b.dataset.seen = '';
  if (L.nav) hit('nav', L.nav, t('Arrêter le guidage ?'), () => modal(t('Arrêter le guidage ?'), el('div'), [[t('Arrêter'), () => { guide = null; paintDash(); }, true], [t('Continuer'), null]]));
  L.gears.forEach((r, i) => hit('gear' + i, r, t(MODE_NAMES[i]), () => setMode(i)));
  if (!st.compact) {
    hit('local', L.local, t('LOCAL'), () => dashMode(false));
    hit('scooter', L.scooter, t('TROTTINETTE'), () => dashMode(true));
    if (L.link) hit('link', L.link, t('CHOISIR ›'), connect);
    hit('gauge', L.gauge, t('Style du compteur'), () => { store.set('gauge', (store.get('gauge', 0) + 1) % 3); paintDash(); });
    L.tiles.forEach((r, i) => hit('tile' + i, r, st.tiles[i][0], () => toast(t('Appui long pour changer cette case')), () => chooseTile(i)));
    hit('main', L.main, !current ? t('Démarrer le trajet') : current.paused ? t('Reprendre') : t('Pause'), startPause);
    if (L.end) hit('end', L.end, t('Terminer'), askFinish);
  }
  for (const [key, b] of hits) if (!b.dataset.seen) { b.remove(); hits.delete(key); }
}
function dashMode(mode) {
  if (mode === store.get('scooterMode', false)) return;
  store.set('scooterMode', mode);
  if (!mode && device) disconnect();
  paintDash();
}
function chooseTile(slot) {
  const mode = store.get('scooterMode', false), key = mode ? 'tiles_ble' : 'tiles_local', now = [...store.get(key, mode ? DEFAULT_SCOOTER : DEFAULT_LOCAL)];
  const list = el('div', { class: 'choices' });
  const d = modal(t('Donnée à afficher'), list, []);
  NAMES_METRIC.forEach((n, i) => list.append(el('button', { class: 'choice' + (i === now[slot] ? ' on' : ''), onclick: () => { now[slot] = i; store.set(key, now); d.close(); paintDash(); } }, t(n))));
}
function speedAlert(kmh) {
  const limit = store.get('limit', 25);
  if (!speeding && kmh > limit + 0.5) { speeding = true; say(t('Ralentis.')); if (store.get('vibrate', false) && navigator.vibrate) navigator.vibrate([250, 120, 250]); }
  else if (speeding && kmh < limit - 1) speeding = false;
}
function live() {
  if (tab === 0) paintDash();
  if (guide && $('#mapcanvas')) drawMap();
  const percent = batteryPercent();
  if (percent !== null) { if (percent > 30) warned = 101; const level = percent <= 10 ? 10 : percent <= 20 ? 20 : 101; if (level < warned) { warned = level; say(t('Batterie faible, ') + Math.round(percent) + t(' pour cent.')); } }
}
let warned = 101;
setInterval(() => { if (tab === 0) live(); }, 500);
setInterval(() => { history.push(Date.now() - gpsAt < 3500 || Date.now() - scooter.speedAt < 3000 ? shownSpeed() : 0); if (history.length > 120) history.shift(); }, 1000);

/* ---------- Bluetooth (Bluefy) ---------- */
let device = null, writer = null;
function disconnect() { const d = device; device = writer = null; scooter.at = scooter.speedAt = 0; if (d) d.gatt.disconnect(); }
async function connect() {
  if (device) return confirmBox('KuKirin G2', t('Déconnecter la trottinette'), () => { disconnect(); render(); });
  if (!navigator.bluetooth) return modal(t('Bluetooth indisponible'), el('p', {}, t('Safari ne sait pas se connecter en Bluetooth. Installe le navigateur gratuit « Bluefy » depuis l’App Store et ouvre-y cette même adresse. Sans lui, la vitesse vient du GPS.')), [['OK', null, true]]);
  try {
    const d = await navigator.bluetooth.requestDevice({ filters: [{ name: 'G100' }, { namePrefix: 'KuKirin' }, { namePrefix: 'G2' }, { services: [G2.service] }], optionalServices: [G2.service] });
    const service = await (await d.gatt.connect()).getPrimaryService(G2.service);
    const notify = await service.getCharacteristic(G2.notify);
    writer = await service.getCharacteristic(G2.write);
    notify.addEventListener('characteristicvaluechanged', e => {
      const first = !scooter.at;
      G2.parse(new Uint8Array(e.target.value.buffer), scooter);
      if (first && scooter.at && tab === 0) render();
    });
    await notify.startNotifications();
    d.addEventListener('gattserverdisconnected', () => { if (device === d) { device = writer = null; scooter.at = scooter.speedAt = 0; toast(t('Trottinette déconnectée')); if (tab === 0) render(); } });
    device = d; store.set('scooterMode', true); keepAwake(); render();
  } catch (e) { if (e.name !== 'NotFoundError') toast(t('Connexion impossible')); }
}
async function setMode(i) {
  if (!writer) return toast(t('Trottinette pas encore connectée'));
  if (shownSpeed() > 3) return toast(t('Arrête-toi avant de changer de mode'));
  try { await (writer.writeValueWithoutResponse ? writer.writeValueWithoutResponse(G2.command(i)) : writer.writeValue(G2.command(i))); } catch (e) { toast(t('Connexion impossible')); }
}

/* ---------- Carte (OsmMap.java et MapHud.java) ---------- */
let zoom = 16.5, center = null;
const mx = lon => (lon + 180) / 360, my = lat => { const s = Math.sin(lat * Math.PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
const TILE = () => { const d = window.devicePixelRatio || 1; return 256 * Math.max(1, d * 0.7) / d; };
const tileCache = new Map();
const zoomBy = levels => { zoom = Math.max(3, Math.min(19, zoom + levels)); drawMap(); };
function mapPage(main) {
  const map = el('div', { id: 'map' }, el('div', { id: 'tiles' }), el('canvas', { id: 'layer' }));
  const fingers = new Map(); let pinch = 0, tapped = 0;
  map.onpointerdown = e => { fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); map.setPointerCapture(e.pointerId); if (fingers.size === 1 && Date.now() - tapped < 300) zoomBy(1); tapped = Date.now(); };
  map.onpointermove = e => {
    const before = fingers.get(e.pointerId);
    if (!before) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) zoomBy(Math.log2(d / pinch));
      pinch = d;
    } else {
      const world = TILE() * 2 ** zoom, c = center || pos || { lat: 46.8, lon: 2.35 };
      const x = mx(c.lon) - (e.clientX - before.x) / world, y = Math.max(0, Math.min(1, my(c.lat) - (e.clientY - before.y) / world));
      center = { lon: x * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI };
      drawMap();
    }
  };
  map.onpointerup = map.onpointercancel = e => { fingers.delete(e.pointerId); pinch = 0; };
  main.append(map, el('canvas', { id: 'mapcanvas' }),
    el('button', { id: 'stopguide', class: 'hit', 'aria-label': t('TOUCHE ICI POUR ARRÊTER'), onclick: () => { guide = null; render(); } }),
    el('div', { id: 'mapbtns' }, button(t('Recentrer'), () => { center = null; drawMap(); }), button(t('Itinéraire'), askDestination, true, 8), button(t('Ma trott.'), findScooter, false, 8), button(t('Groupe'), showRide, ride.on, 8)));
  drawMap();
}
function drawMap() {
  const frameBox = $('#map'); if (!frameBox) return;
  const w = frameBox.clientWidth, h = frameBox.clientHeight, c = center || pos || { lat: 46.8, lon: 2.35 };
  const level = Math.floor(zoom), n = 2 ** level, world = TILE() * 2 ** zoom, size = world / n;
  const left = mx(c.lon) * world - w / 2, top0 = my(c.lat) * world - h / 2;
  const tiles = $('#tiles'), used = new Set();
  for (let ty = Math.floor(top0 / size); ty * size < top0 + h; ty++) for (let tx = Math.floor(left / size); tx * size < left + w; tx++) {
    if (ty < 0 || ty >= n) continue;
    const key = `${level}/${((tx % n) + n) % n}/${ty}`, id = `${level}/${tx}/${ty}`;
    used.add(id);
    let img = tileCache.get(id);
    if (!img) { img = new Image(); img.draggable = false; img.alt = ''; img.referrerPolicy = 'origin'; img.onerror = () => { img.remove(); tileCache.delete(id); }; img.src = `https://tile.openstreetmap.org/${key}.png`; tileCache.set(id, img); }
    img.style.cssText = `left:${tx * size - left}px;top:${ty * size - top0}px;width:${size + 0.5}px;height:${size + 0.5}px`;
    if (img.parentNode !== tiles) tiles.append(img);
  }
  for (const [id, img] of tileCache) if (!used.has(id)) { img.remove(); if (tileCache.size > 80) tileCache.delete(id); }
  const g = sized($('#layer'), w, h);
  const at = (lat, lon) => [mx(lon) * world - left, my(lat) * world - top0];
  const path = (list, color, width) => {
    if (list.length < 2) return;
    g.beginPath(); list.forEach((p, i) => { const [x, y] = at(p[0], p[1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
    g.strokeStyle = color; g.lineWidth = width; g.lineCap = g.lineJoin = 'round'; g.stroke();
  };
  if (current) path(current.points, '#B0B0B0', 4);
  if (guide) path(guide.route.path, S.accent, 6);
  const label = (text, x, y) => { g.font = font('b', 12); const half = g.measureText(text).width / 2 + 5; box(g, x - half, y - 13, 2 * half, 18, 'rgba(0,0,0,.87)'); write(g, text, x, y, 12, '#FFFFFF', 'center', 'b'); };
  if (ride.on) {
    for (const p of ride.nearby()) {
      const [x, y] = at(p.lat, p.lon), r = Math.max(14, 100 / (40075016 * Math.cos(p.lat * Math.PI / 180) / world));
      circle(g, x, y, r, S.accent + '33', S.accent, 2); label(p.model + ' ?', x, y + 4);
    }
    for (const p of ride.members.values()) { const [x, y] = at(p.lat, p.lon); circle(g, x, y, 10, '#FFFFFF'); circle(g, x, y, 7, GOOD); label(p.model, x, y - 15); }
  }
  if (pos) { const [x, y] = at(pos.lat, pos.lon); circle(g, x, y, 11, '#FFFFFF'); circle(g, x, y, 7, S.accent); }
  drawMapHud(w, h);
}
function drawMapHud(w, h) {
  const now = Date.now(), v = now - scooter.speedAt < 3000 ? scooter.speed : now - gpsAt < 3500 ? speed : null;
  const hud = { speed: v === null ? '--' : String(Math.round(v)), turnText: null };
  if (guide) {
    const steps = guide.route.steps, rest = steps.slice(guide.next).reduce((n, s) => n + s.length, 0) + (guide.distance || 0);
    const km = rest / 1000, minutes = guide.route.km ? guide.route.minutes * km / guide.route.km : 0, range = rangeKm();
    hud.turnText = phrase(steps[guide.next]) + (steps[guide.next].name ? ' · ' + steps[guide.next].name : '');
    hud.turnDistance = distanceText(guide.distance || 0); hud.turnAngle = turnAngle(steps[guide.next]);
    hud.arrival = t('Arrivée ') + new Date(now + minutes * 60000).toLocaleTimeString(LOCALES[LANGS.indexOf(lang())], { hour: '2-digit', minute: '2-digit' });
    hud.left = num(km) + ' km · ' + Math.round(minutes) + ' min';
    hud.verdict = range >= km * 1.15 ? t('Batterie suffisante ✓') : range >= km ? t('Batterie juste') : t('Batterie insuffisante');
    hud.verdictColor = range >= km * 1.15 ? GOOD : range >= km ? WARN : DANGER;
  }
  const info = drawHud($('#mapcanvas'), w, h, hud), stop = $('#stopguide');
  stop.style.cssText = info ? `left:${info.x}px;top:${info.y}px;width:${info.w}px;height:${info.h}px` : 'display:none';
  $('#mapbtns').style.top = (guide ? 116 : 20) + 'px';
}
/* ---------- Rouler à plusieurs ---------- */
const rough = m => Math.max(50, Math.round(m / 50) * 50);
const ride = new Ride({
  found(p) { const me = ride.here(); if (!me) return; const s = p.model + t(' détectée à environ ') + rough(meters(me.lat, me.lon, p.lat, p.lon)) + ' m'; toast(s); say(s); },
  invited(id, model) {
    say(model + t(" t'invite à rouler ensemble."));
    modal(model + t(" t'invite à rouler ensemble."), el('p', {}, t("Si tu acceptes, vous verrez chacun la position exacte de l'autre, ainsi que celle des autres membres du groupe.")),
      [[t('Accepter'), () => ride.answer(id, true), true], [t('Refuser'), () => ride.answer(id, false)]], true);
  },
  joined(p) { const s = p.model + t(' a rejoint le groupe'); toast(s); say(s); },
  refused() { toast(t('Invitation refusée')); },
  left(p) { toast(p.model + t(' a quitté le groupe')); }
});
setInterval(() => { if (ride.on && tab === 1) drawMap(); }, 2000);
function showRide() {
  if (!ride.on) return modal(t('Devenir visible ?'), el('p', {}, t("Les utilisateurs de KuKirin Dash à moins de 2 km verront ton modèle et ta position approximative (environ 100 m), sans ton nom. Ta position exacte n'est partagée qu'avec un groupe que tu acceptes.\n\nÉvite de l'activer chez toi. Tu redeviens invisible à la fermeture de l'appli.")),
    [[t('Activer'), async () => { watch(); await ride.start('KuKirin ' + store.get('model', 'G2')); if (rideFix && Date.now() - rideFix.at < 600000) ride.position(rideFix.lat, rideFix.lon); quickFix(); keepAwake(); render(); showRide(); }, true], [t('Annuler'), null]]);
  const list = el('div');
  let shown = '';
  const fill = () => {
    const group = [...ride.members.values()], near = ride.nearby();
    const me = ride.here(), d = p => me ? meters(me.lat, me.lon, p.lat, p.lon) : 0;
    const state = JSON.stringify([ride.online(), !!ride.group, !!me, group.map(p => [p.id, Math.round(d(p))]), near.map(p => [p.id, rough(d(p)), ride.isInvited(p.id)])]);
    if (state === shown) return;
    shown = state;
    list.replaceChildren(
      txt(ride.online() ? t('✓ Relais connecté') : t('Connexion… (Internet nécessaire)'), 14, 'muted'),
      txt(me ? t('✓ Position trouvée') + (rideFix ? ' (± ' + Math.round(rideFix.accuracy) + ' m)' : '') : t('En attente de ta position : active la localisation'), 14, 'muted', false, 2));
    if (ride.online() && me) list.append(txt(t('Tu es visible'), 14, '', true, 2));
    list.append(txt(t("L'autre téléphone doit aussi toucher Carte, Groupe puis Activer."), 13, 'muted', false, 4));
    if (!me) quickFix();
    if (ride.group) {
      list.append(txt(t('Mon groupe'), 17, 'accent', true, 10));
      if (!group.length) list.append(txt(t('En attente des autres…'), 14, '', false, 4));
      for (const p of group) list.append(txt(p.model + ' · ' + distanceText(d(p)), 15, '', true, 8), button(t('Rejoindre'), () => { box.close(); goTo(p, p.model); }, true, 4));
      list.append(button(t('Quitter le groupe'), () => ride.leave(), false, 8));
    }
    list.append(txt(t('À proximité'), 17, 'accent', true, 14));
    if (!near.length) list.append(txt(t("Personne pour l'instant."), 14, '', false, 4));
    for (const p of near) {
      const sent = ride.isInvited(p.id);
      list.append(txt(p.model + ' · ≈ ' + distanceText(rough(d(p))), 15, '', true, 8), button(sent ? t('Invitation envoyée') : t('Inviter à rouler ensemble'), () => { if (!ride.isInvited(p.id)) ride.invite(p.id); }, !sent, 4));
    }
  };
  const box = modal(t('Rouler à plusieurs'), list, [[t('Fermer'), null, true], [t('Devenir invisible'), async () => { await ride.stop(); render(); }]]);
  fill();
  const timer = setInterval(() => box.open ? fill() : clearInterval(timer), 1000);
}

/* ---------- Trajets ---------- */
let openTrip = null;
const recent = days => trips.filter(x => Date.now() - x.start < days * 86400000).reduce((n, x) => n + x.distance / 1000, 0);
const tripLine = (movingMs, km, maxKmh) => clockTime(movingMs) + t('  ·  moy. ') + num(movingMs ? km * 3600000 / movingMs : 0) + '  ·  max ' + num(maxKmh) + ' km/h';
const rideCard = (space, start, km, movingMs, maxKmh) => card(space, txt(date(start), 14, 'accent', true), txt(num(km, 2) + ' km', 22, '', true), txt(tripLine(movingMs, km, maxKmh), 13, 'muted'));
function tripsPage(main) {
  const trip = trips.find(x => x.start === openTrip);
  if (!trip) {
    const total = trips.reduce((n, x) => n + x.distance, 0) / 1000;
    main.append(banner(t('Mes trajets')),
      ...stats([[t('Total parcouru'), num(total) + ' km'], [t('Trajets'), String(trips.length)],
        [t('Record de vitesse'), num(trips.reduce((n, x) => Math.max(n, x.maxKmh), 0)) + ' km/h'], [t('Plus long trajet'), num(trips.reduce((n, x) => Math.max(n, x.distance / 1000), 0)) + ' km']]),
      ...stats([[t('Ces 7 jours'), num(recent(7)) + ' km'], [t('Ces 30 jours'), num(recent(30)) + ' km'], [t('Économisé vs voiture'), '≈ ' + num(total * 0.13, 0) + ' €'], [t('CO₂ évité'), '≈ ' + num(total * 0.19, 0) + ' kg']]));
    if (!trips.length) main.append(txt(t("Aucun trajet pour l'instant. Touche « Démarrer le trajet » ") + t('sur le compteur.'), 14, 'muted', false, 18));
    for (const x of trips.slice(0, 100)) {
      const item = rideCard(10, x.start, x.distance / 1000, x.movingMs, x.maxKmh);
      item.onclick = () => { openTrip = x.start; render(); };
      main.append(item);
    }
    return;
  }
  const average = trip.movingMs ? trip.distance * 3600 / trip.movingMs : 0, shared = store.get('public', []).includes(trip.start);
  const end = trip.points.length ? trip.points[trip.points.length - 1][2] : trip.start;
  main.append(button(t('‹ Mes trajets'), () => { openTrip = null; render(); }), txt(date(trip.start), 18, '', true, 14),
    ...stats([[t('Distance'), num(trip.distance / 1000, 2) + ' km'], [t('Temps roulé'), clockTime(trip.movingMs)], [t('Moyenne'), num(average) + ' km/h'], [t('Maximum'), num(trip.maxKmh) + ' km/h'],
      [t('Durée totale'), clockTime(end - trip.start)], [t('Dénivelé'), '+' + Math.round(trip.ascent || 0) + ' / −' + Math.round(trip.descent || 0) + ' m']]));
  if (store.get('social', null)) main.append(button(shared ? t('Public : visible par tous') : t('Privé : visible par moi seul'), () => setPublic(trip.start, !shared), shared, 8), txt(t('Touche pour changer. Le tracé partagé cache les 200 premiers et derniers mètres.'), 12, 'muted', false, 4));
  else main.append(txt(t('Privé. Crée ton profil (onglet Profil) pour pouvoir le partager.'), 12, 'muted', false, 8));
  main.append(gap(chart(trip.points), 10), gap(track(trip.points), 10),
    row(10, button('Export GPX', () => shareFile('trajet.gpx', 'application/gpx+xml', gpx(trip)), true), button('Export CSV', () => shareFile('trajet.csv', 'text/csv', csv(trip)))),
    button(t('Supprimer ce trajet'), () => modal(t('Supprimer ce trajet ?'), el('div'), [[t('Supprimer'), () => {
      setPublic(trip.start, false); trips = trips.filter(x => x !== trip); store.set('trips', trips); openTrip = null; render();
    }, true], [t('Annuler'), null]]), false, 8));
}
function setPublic(id, value) {
  const shown = store.get('public', []).filter(x => x !== id), hidden = store.get('unshared', []).filter(x => x !== id);
  if (value) shown.push(id); else if (store.get('public', []).includes(id)) hidden.push(id);
  store.set('public', shown); store.set('unshared', hidden); render(); syncFriends();
}
const gpx = x => '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="KuKirinDash" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>\n' +
  x.points.map(p => `<trkpt lat="${p[0]}" lon="${p[1]}"><time>${new Date(p[2] || x.start).toISOString()}</time></trkpt>`).join('\n') + '\n</trkseg></trk></gpx>\n';
async function shareFile(name, type, text) {
  const file = new File([text], name, { type });
  try { if (navigator.canShare && navigator.canShare({ files: [file] })) return await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; }
  const a = el('a', { href: URL.createObjectURL(file), download: name }); document.body.append(a); a.click(); a.remove();
}

/* ---------- Profil, recherche et abonnés ---------- */
const PUBLIC_NOTICE = 'Ton profil (pseudo, photo, statistiques) sera visible par tous ceux qui cherchent ton pseudo. Tes trajets restent privés tant que tu ne les rends pas publics.';
const COLORS = ['#ff6a00', '#2e9bff', '#35c76f', '#b45cff', '#ff3d6e', '#ffc21a'];
let friend = null, period = 0, syncing = false, syncAgain = false, syncFailed = false, syncedAt = 0;
let query = null, results = null, searching = false;
/* Les profils que je suis (identifiants). Les anciens amis à code y sont repris. */
function following() {
  const old = store.get('friends', null);
  if (old) {
    const list = store.get('following', []);
    for (const code of old) {
      const uid = uidOfOldCode(code);
      if (!uid || list.includes(uid)) continue;
      list.push(uid);
      const p = Social.readProfile(store.get('f_' + code, {}).profile);
      if (p) store.set('fn_' + uid, p.name);
      store.del('f_' + code);
    }
    store.set('following', list); store.del('friends');
  }
  return store.get('following', []);
}
const findable = () => store.get('findable', false);
const tag = uid => ' #' + uid.slice(0, 4).toUpperCase();
const cached = uid => Social.readProfile(store.get('f_' + uid, {}).profile);
const nameOf = uid => (cached(uid) || {}).name || store.get('fn_' + uid, '?');
function myProfile() {
  const me = store.get('profile', { name: '', phrase: '', color: 0 });
  return { updated: Date.now(), name: me.name, phrase: me.phrase, color: me.color, scooter: 'KuKirin ' + store.get('model', 'G2'), trips: trips.length,
    totalKm: store.get('life', 0), weekKm: recent(7), monthKm: recent(30), maxKmh: trips.reduce((n, x) => Math.max(n, x.maxKmh), 0),
    movingMs: trips.reduce((n, x) => n + x.movingMs, 0), shared: [], photo: !!store.get('photo', null) };
}
async function syncFriends() {
  const me = store.get('social', null);
  if (!me || !findable()) return;          // rien n'est publié sans accord
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  try {
    const old = store.get('old_trips', null);
    if (old) { await Social.eraseOld(me, old); store.del('old_trips'); }
    const profile = myProfile(), shown = store.get('public', []), erased = store.get('unshared', []), left = store.get('unfollowed', []);
    const rides = trips.filter(x => shown.includes(x.start)).slice(0, 20).map(x => Social.shareable(x));
    profile.shared = rides.map(r => r.start);
    const result = await Social.sync(me, profile, rides, erased, following(), left, store.get('listed', null), store.get('photo', null));
    if (findable()) {
      store.set('unshared', store.get('unshared', []).filter(x => !erased.includes(x)));
      store.set('unfollowed', store.get('unfollowed', []).filter(x => !left.includes(x)));
      store.set('listed', bucketOf(profile.name));
      store.set('followers', result.followers);
      for (const [uid, got] of Object.entries(result.followed)) {
        const p = Social.readProfile(got.profile);
        if (!p || !following().includes(uid)) continue;
        const before = store.get('f_' + uid, {}), all = Object.assign(before.rides || {}, got.rides);
        for (const id of Object.keys(all)) if (!p.shared.includes(Number(id))) delete all[id];
        store.set('f_' + uid, { profile: got.profile, rides: all, avatar: p.photo ? got.avatar || before.avatar : null });
      }
      syncFailed = false; syncedAt = Date.now();
    }
  } catch (e) { syncFailed = true; }
  syncing = false;
  if (syncAgain) { syncAgain = false; syncFriends(); }
  if (tab === 3 && !document.querySelector('dialog')) render();
}
function face(p, photo) {
  const ok = photo && photo.length < 12000 && /^[A-Za-z0-9+/=]+$/.test(photo);
  return ok ? el('img', { class: 'avatar photo-face', src: 'data:image/jpeg;base64,' + photo }) : el('div', { class: 'avatar', style: 'background:' + COLORS[Math.abs(p.color) % COLORS.length] }, ([...p.name][0] || '?').toLocaleUpperCase());
}
const header = (p, photo) => card(12, el('div', { class: 'who' }, face(p, photo), el('div', {}, txt(p.name, 22, '', true), p.phrase ? txt(p.phrase, 13, 'muted') : null, txt(p.scooter, 13, 'accent'))));
const kmFor = p => period === 0 ? p.totalKm : Date.now() - p.updated < (period === 1 ? 7 : 30) * 86400000 ? (period === 1 ? p.weekKm : p.monthKm) : 0;
const profileStats = p => stats([[t('Total parcouru'), num(p.totalKm) + ' km'], [t('Trajets'), String(p.trips)], [t('Ces 7 jours'), num(p.weekKm) + ' km'], [t('Ces 30 jours'), num(p.monthKm) + ' km'], [t('Temps roulé'), clockTime(p.movingMs)], [t('Record de vitesse'), num(p.maxKmh) + ' km/h']]);
function profilePage(main) {
  const me = store.get('social', null);
  if (me && findable() && !syncing && !syncFailed && Date.now() - syncedAt > 60000) syncFriends();
  if (me && findable()) following();
  const data = friend && following().includes(friend) && store.get('f_' + friend, null);
  if (data) {
    const uid = friend, p = Social.readProfile(data.profile), rides = Object.values(data.rides).map(x => Social.readRide(x)).sort((a, b) => b.start - a.start);
    main.append(button(t('‹ Profil'), () => { friend = null; render(); }), header(p, data.avatar), ...profileStats(p), txt(t('Mis à jour : ') + date(p.updated), 12, 'muted', false, 8), txt(t('Trajets publics'), 18, 'accent', true, 18));
    if (!rides.length) main.append(txt(t('Aucun trajet public.'), 14, 'muted', false, 6));
    for (const r of rides) {
      const item = rideCard(10, r.start, r.km, r.movingMs, r.maxKmh);
      if (r.path.length > 1) item.append(track(r.path, 180));
      main.append(item);
    }
    main.append(button(t('Ne plus suivre'), () => unfollow(uid), false, 14));
    return;
  }
  friend = null;
  main.append(banner(t('Profil')));
  if (!me) {
    main.append(txt(t("Crée ton profil pour suivre d'autres pilotes, comparer vos kilomètres et montrer les trajets de ton choix. Aucun compte ni mot de passe."), 15, '', false, 14),
      txt(t(PUBLIC_NOTICE), 13, 'muted', false, 10), button(t('Créer mon profil'), () => editProfile(true), true, 14));
    return;
  }
  const mine = myProfile(), photo = store.get('photo', null);
  const erase = () => confirmBox(t('Supprimer mon profil ?'), t("Tes données sont effacées du relais. Ce que d'autres ont déjà reçu peut rester sur leur téléphone."), deleteProfile);
  main.append(header(mine, photo), button(t('Modifier mon profil'), () => editProfile(false), false, 8), button(t('Choisir ma photo'), pickPhoto, false, 8));
  if (photo) main.append(button(t('Retirer ma photo'), () => { store.del('photo'); render(); syncFriends(); }, false, 8));
  if (!findable()) {
    main.append(txt(t('Le code ami est remplacé par la recherche par pseudo et des abonnés.'), 15, '', true, 16), txt(t(PUBLIC_NOTICE), 13, 'muted', false, 8),
      txt(t('Tes trajets déjà publics repassent en privé : à toi de les republier.'), 13, 'muted', false, 6), button(t('Activer la recherche par pseudo'), activate, true, 14), button(t('Supprimer mon profil'), erase, false, 8));
    return;
  }
  const list = following(), followers = store.get('followers', {});
  main.append(...profileStats(mine), txt(t('Trouver des pilotes'), 18, 'accent', true, 18), button(t('Chercher un pseudo'), askSearch, true, 8));
  if (query !== null) showResults(main, list);
  main.append(txt(t('Classement des kilomètres'), 18, 'accent', true, 18), row(4, ...[t('Total'), t('7 jours'), t('30 jours')].map((l, i) => button(l, () => { period = i; render(); }, i === period))));
  const all = [['', mine], ...list.map(c => [c, cached(c)]).filter(x => x[1])].sort((a, b) => kmFor(b[1]) - kmFor(a[1]));
  all.forEach(([uid, p], i) => {
    const item = card(8, txt(`${i + 1}.  ${p.name}${uid ? '' : t(' (moi)')}`, 16, uid ? '' : 'accent', true), txt(num(kmFor(p)) + ' km', 20, '', true));
    if (uid) item.onclick = () => { friend = uid; render(); };
    main.append(item);
  });
  main.append(txt(t('Abonnements') + ' (' + list.length + ')', 18, 'accent', true, 18));
  if (!list.length) main.append(txt(t("Tu ne suis personne pour l'instant."), 14, 'muted', false, 6));
  for (const uid of list) {
    main.append(txt(nameOf(uid) + tag(uid), 15, '', true, 8));
    main.append(cached(uid) ? button(t('Voir le profil'), () => { friend = uid; render(); }, false, 4) : txt(t('En attente de son profil…'), 13, 'muted', false, 2));
    main.append(button(t('Ne plus suivre'), () => unfollow(uid), false, 4));
  }
  const fans = Object.entries(followers);
  main.append(txt(t('Abonnés') + ' (' + fans.length + ')', 18, 'accent', true, 18));
  if (!fans.length) main.append(txt(t("Personne ne te suit pour l'instant."), 14, 'muted', false, 6));
  for (const [uid, name] of fans) {
    main.append(txt(name + tag(uid), 15, '', true, 8), list.includes(uid) ? txt(t('Tu le suis'), 13, 'muted', false, 2) : button(t('Suivre en retour'), () => followUser(uid, name), true, 4));
  }
  main.append(button(syncing ? t('Actualisation…') : t('Actualiser'), () => { syncFailed = false; syncFriends(); render(); }, false, 18));
  if (syncFailed) main.append(txt(t('Actualisation impossible (connexion Internet ?)'), 13, 'muted', false, 6));
  main.append(txt(t("Les trajets se rendent publics un par un dans l'onglet Trajets."), 13, 'muted', false, 10), button(t('Supprimer mon profil'), erase, false, 18));
}
function showResults(main, list) {
  if (searching) return main.append(txt(t('Recherche…'), 14, 'muted', false, 8));
  if (!results) return main.append(txt(t('Recherche impossible (connexion Internet ?)'), 14, 'muted', false, 8));
  const others = results.filter(c => c.uid !== results.mine);
  if (!others.length) return main.append(txt(t('Aucun profil trouvé avec ce pseudo.'), 14, 'muted', false, 8));
  for (const c of others) main.append(txt(c.name + tag(c.uid) + (c.scooter ? '  ·  ' + c.scooter : ''), 15, '', true, 8),
    list.includes(c.uid) ? button(t('Ne plus suivre'), () => unfollow(c.uid), false, 4) : button(t('Suivre'), () => followUser(c.uid, c.name), true, 4));
}
function askSearch() {
  const input = el('input', { type: 'text', maxlength: 24, placeholder: t('Pseudo'), value: query || '' });
  modal(t('Chercher un pseudo'), input, [['OK', () => search(input.value.trim()), true], [t('Annuler'), null]]);
}
async function search(typed) {
  if (!bucketOf(typed)) return toast(t('Tape au moins 2 lettres'));
  query = typed; searching = true; render();
  let found = null;
  try { found = await Social.search(typed); found.mine = await Social.uid(store.get('social', null)); } catch (e) { found = null; }
  if (typed !== query) return;
  results = found; searching = false;
  if (tab === 3 && !document.querySelector('dialog')) render();
}
function followUser(uid, name) {
  const list = following();
  if (list.includes(uid)) return;
  if (list.length >= 50) return toast(t('Tu suis déjà trop de monde'));
  store.set('following', [...list, uid]); store.set('fn_' + uid, name);
  store.set('unfollowed', store.get('unfollowed', []).filter(x => x !== uid));
  syncFailed = false; syncFriends(); render();
}
function unfollow(uid) {
  store.set('following', following().filter(x => x !== uid));
  store.set('unfollowed', [...store.get('unfollowed', []).filter(x => x !== uid), uid]);
  store.del('f_' + uid); store.del('fn_' + uid);
  friend = null; syncFriends(); render();
}
/* Accord donné : le profil devient trouvable. Les anciens trajets « publics » repassent en privé. */
function activate() {
  store.set('old_trips', [...store.get('public', []), ...store.get('unshared', [])]);
  store.del('public'); store.del('unshared'); store.set('findable', true);
  syncFailed = false; syncFriends(); render();
}
async function deleteProfile() {
  if (syncing) return toast(t('Actualisation…'));
  syncing = true;
  try {
    const me = store.get('social', null), list = [...following(), ...store.get('unfollowed', [])];
    const rides = [...store.get('public', []), ...store.get('unshared', []), ...store.get('old_trips', [])];
    await Social.eraseOld(me, rides);
    await Social.erase(me, rides, list, store.get('listed', bucketOf(store.get('profile', {}).name || '')));
    for (const uid of list) { store.del('f_' + uid); store.del('fn_' + uid); }
    for (const k of ['social', 'public', 'unshared', 'photo', 'findable', 'old_trips', 'following', 'unfollowed', 'followers', 'listed']) store.del(k);
    query = results = null;
  } catch (e) { toast(t('Actualisation impossible (connexion Internet ?)')); }
  syncing = syncAgain = false;
  render();
}
function editProfile(creating) {
  const me = store.get('profile', { name: '', phrase: '', color: 0 });
  const name = el('input', { type: 'text', maxlength: 24, placeholder: t('Pseudo'), value: me.name }), phrase = el('input', { type: 'text', maxlength: 80, placeholder: t('Ta phrase (facultatif)'), value: me.phrase });
  let color = me.color;
  const dots = el('div', { class: 'dots' }, COLORS.map((c, i) => el('button', { style: 'background:' + c, 'aria-label': t('Couleur') + ' ' + (i + 1), onclick: () => { color = i; [...dots.children].forEach((d, j) => d.textContent = j === i ? '✓' : ''); } }, i === color ? '✓' : '')));
  modal(creating ? t('Créer mon profil') : t('Modifier mon profil'), el('div', {}, name, creating ? txt(t(PUBLIC_NOTICE), 12, 'muted') : null, phrase, dots), [['OK', async () => {
    if (!bucketOf(name.value)) return toast(t("Il faut un pseudo d'au moins 2 lettres"));
    store.set('profile', { name: name.value.trim(), phrase: phrase.value.trim(), color });
    if (!store.get('social', null)) { store.set('social', await Social.create()); store.set('findable', true); }
    syncFailed = false; render(); syncFriends();
  }, true], [t('Annuler'), null]]);
}
function pickPhoto() {
  const input = el('input', { type: 'file', accept: 'image/*' });
  input.onchange = async () => {
    try {
      const url = URL.createObjectURL(input.files[0]), img = new Image();
      img.src = url; await img.decode();
      const c = el('canvas', { width: 160, height: 160 }), side = Math.min(img.naturalWidth, img.naturalHeight);
      c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 160, 160);
      URL.revokeObjectURL(url);
      let data = '';
      for (let q = 0.85; q >= 0.25; q -= 0.1) { data = c.toDataURL('image/jpeg', q).split(',')[1]; if (data.length <= 9300) break; }
      store.set('photo', data); render(); syncFriends();
    } catch (e) { toast(t('Impossible de lire cette photo')); }
  };
  input.click();
}
/* ---------- Réglages (le Garage de l'appli) ---------- */
const myModel = () => store.get('model', 'G2');
const section = name => card(12, txt(name, 17, 'accent', true));
function choice(box, label, options, selected, pick) {
  box.append(txt(label, 13, 'muted', false, 10), row(2, ...options.map((o, i) => button(o, () => { pick(i); render(); }, i === selected))));
}
const toggle = (box, label, value, pick) => choice(box, label, [t('Oui'), t('Non')], value ? 0 : 1, i => pick(i === 0));
const action = (box, label, run) => box.append(button(label, run, false, 8));
function shortcut(label, value, run) {
  const item = card(8, el('div', { class: 'between' }, txt(label, 15, '', true), txt(value, 17, 'accent', true)));
  item.onclick = run; item.setAttribute('role', 'button');
  return item;
}
function chooseModel() {
  const list = el('div', { class: 'choices' });
  const d = modal(t('Ton modèle de KuKirin'), list, []);
  for (const [name] of MODELS) list.append(el('button', { class: 'choice model' + (name === myModel() ? ' on' : ''), onclick: () => { store.set('model', name); d.close(); render(); syncFriends(); } }, scooterPicture(name, 72, 72), 'KuKirin ' + name));
}
function settings(main) {
  main.append(banner(t('Garage')), card(12, scooterPicture(myModel(), 200), txt('KUKIRIN ' + myModel().toUpperCase(), 18, 'title', true, 8)), txt(t('ENTRETIEN'), 13, 'muted', true, 16));
  for (const c of CARE) {
    const left = careLeft(c), color = left <= 0 ? DANGER : S.accent, used = Math.max(0.02, Math.min(1, 1 - left / c[2]));
    const item = card(6, el('div', { class: 'between' }, txt(t(c[1]).toLocaleUpperCase(), 15, '', true), el('div', { class: 't bold', style: 'font-size:13px;color:' + color }, left <= 0 ? t('À FAIRE') : t('DANS ') + Math.round(left) + ' KM')),
      el('div', { class: 'bar' }, el('div', { style: `width:${used * 100}%;background:${color}` })));
    item.onclick = () => modal(t(c[1]), el('p', {}, t('Contrôle effectué ? Le compteur repart de zéro.')), [[t("C'est fait"), () => { store.set('care_' + c[0], store.get('life', 0)); render(); }, true], [t('Annuler'), null]]);
    main.append(item);
  }
  main.append(txt(t('Touche une ligne quand c\'est fait. Compté sur les trajets ') + t('enregistrés ; la notice passe avant.'), 12, 'muted', false, 6),
    shortcut(t('RETROUVER MA TROTT.'), '›', findScooter), shortcut(t("EST-CE QUE J'ARRIVE ?"), '›', askDestination), shortcut(t('DÉTECTION DE CHUTE'), store.get('fall', false) ? 'ON' : 'OFF', toggleFall));

  const auto = !store.get('lang', null), language = section('Langue / Language');
  toggle(language, t('Automatique selon le pays'), auto, yes => yes ? store.del('lang') : store.set('lang', lang()));
  choice(language, '', NAMES, LANGS.indexOf(lang()), i => store.set('lang', LANGS[i]));

  const data = section(t('Mes données'));
  data.append(txt(t('Ajoute l’appli à l’écran d’accueil pour que l’iPhone garde tes données. Fais quand même une sauvegarde de temps en temps.'), 13, 'muted', false, 6));
  action(data, t('Sauvegarder maintenant'), () => {
    const all = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('kk_')) all[k] = localStorage.getItem(k); }
    shareFile('KuKirinDash_sauvegarde.json', 'application/json', JSON.stringify(all));
  });
  action(data, t('Restaurer une sauvegarde'), restore);
  data.append(txt(t('Le fichier contient tes trajets et les clés de ton profil : ne le partage pas.'), 12, 'muted', false, 6));

  const look = section(t('Apparence')), theme = store.get('theme', 0), accent = store.get('accent', 0);
  choice(look, t('Thème'), THEMES.map(n => t(n)), theme, i => { store.set('theme', i); store.set('autoTheme', false); applyTheme(); });
  look.append(txt(t('Couleur'), 13, 'muted', false, 10), el('div', { class: 'swatches' }, BRIGHT.map((c, i) => el('button', { class: i === accent ? 'on' : '', style: 'background:' + styleOf(theme, i).accent, 'aria-label': t('Couleur') + ' ' + (i + 1), onclick: () => { store.set('accent', i); applyTheme(); render(); } }))));
  choice(look, t('Style du compteur'), [t('Arc'), t('Barres'), t('Chiffres')], store.get('gauge', 0), i => store.set('gauge', i));
  const SCALES = [30, 45, 60, 80], LIMITS = [0, 20, 25, 30, 40];
  choice(look, t('Échelle du compteur (km/h)'), SCALES.map(String), SCALES.indexOf(store.get('scale', 45)), i => store.set('scale', SCALES[i]));
  toggle(look, t('Graphe en direct (portrait et paysage, selon la place)'), store.get('chart', false), v => store.set('chart', v));

  const drive = section(t('Conduite'));
  choice(drive, t('Alerte de vitesse (km/h)'), LIMITS.map(v => v ? String(v) : t('Non')), LIMITS.indexOf(store.get('limit', 25)), i => store.set('limit', LIMITS[i]));
  drive.append(txt(t("25 km/h : limite légale d'une trottinette en France."), 12, 'muted', false, 4));
  if (navigator.vibrate) toggle(drive, t("Vibrer à l'alerte"), store.get('vibrate', false), v => store.set('vibrate', v));
  toggle(drive, t('Écran toujours allumé'), store.get('keepOn', true), v => { store.set('keepOn', v); if (v) keepAwake(); else if (wake) wake.release().catch(() => {}); });

  const extra = section(t('Assistant'));
  toggle(extra, t('Thème automatique (Nuit après le coucher du soleil, Jour sinon)'), store.get('autoTheme', false), v => { store.set('autoTheme', v); applyTheme(); });
  toggle(extra, t('Annonces vocales (kilomètres, batterie, vitesse, guidage)'), store.get('voice', true), v => { store.set('voice', v); say(t('Annonces activées.')); });

  const safety = section(t('Détection de chute'));
  choice(safety, t('Activée'), [t('Oui'), t('Non')], store.get('fall', false) ? 0 : 1, i => { if ((i === 0) !== store.get('fall', false)) toggleFall(); });
  safety.append(txt(t('Proche à prévenir : ') + (store.get('contact', '') || t('aucun')), 13, '', false, 8), txt(t('Sur iPhone, c’est toi qui confirmes l’envoi du SMS.'), 13, '', false, 4));
  action(safety, t('Changer le numéro'), () => askContact(false));
  action(safety, t("Tester l'alerte (rien n'est envoyé)"), async () => { await allowMotion(); raiseAlarm(true); });
  safety.append(txt(t('Jamais testée sur une vraie chute : elle peut rater une chute ou ') + t('se tromper. Ne compte pas uniquement dessus. Elle marche quand l’appli est à l’écran.'), 12, 'muted', false, 6));

  const energy = section(t('Autonomie estimée')), step = v => () => { store.set('autonomy', Math.max(10, Math.min(150, autonomy() + v))); render(); };
  energy.append(row(8, button('− 5', step(-5)), el('div', { class: 't bold stepper' }, autonomy() + ' km'), button('+ 5', step(5))),
    txt(t('Distance à pleine charge. Utilisés depuis la recharge : ') + num(store.get('used', 0)) + t(' km (trajets enregistrés seulement). C\'est une estimation.'), 12, 'muted', false, 6));
  action(energy, t("J'ai rechargé à 100 %"), () => { store.set('used', 0); render(); });

  const bluetooth = section(t('Trottinette (Bluetooth)'));
  bluetooth.append(txt(t('Sur iPhone, le Bluetooth passe par le navigateur Bluefy (KuKirin G2 seulement). Sans lui, la vitesse vient du GPS.'), 12, 'muted', false, 4));
  action(bluetooth, t('Choisir la trottinette'), () => { store.set('scooterMode', true); connect(); });
  action(bluetooth, t('Mon modèle de KuKirin'), chooseModel);
  action(bluetooth, t('Oublier la trottinette'), () => { disconnect(); toast(t('Trottinette oubliée')); render(); });

  main.append(language, data, look, drive, extra, safety, energy, bluetooth,
    button(t('Réinitialiser les cases du compteur'), () => { store.del('tiles_local'); store.del('tiles_ble'); toast(t('Cases réinitialisées')); }, false, 14),
    txt(t('Astuces : appui long sur une case du compteur pour changer ') + t('la donnée ; toucher le compteur change son style.'), 12, 'muted', false, 10));
}
function restore() {
  const input = el('input', { type: 'file', accept: '.json,application/json' });
  input.onchange = async () => {
    let all;
    try { all = JSON.parse(await input.files[0].text()); if (!Object.keys(all).some(k => k.startsWith('kk_'))) throw 0; } catch (e) { return toast(t("Ce fichier n'est pas une sauvegarde KuKirin Dash")); }
    confirmBox(t('Restaurer cette sauvegarde ?'), t('Les réglages et le profil actuels seront remplacés. Les trajets seront ajoutés.'), () => {
      const merged = [...JSON.parse(all.kk_trips || '[]'), ...trips].filter((x, i, l) => l.findIndex(y => y.start === x.start) === i).sort((a, b) => b.start - a.start);
      for (const [k, v] of Object.entries(all)) if (k.startsWith('kk_')) localStorage.setItem(k, v);
      store.set('trips', merged); location.reload();
    });
  };
  input.click();
}

/* ---------- Écran ---------- */
const NAV_ICONS = [0, 1, 2, 3, 4];
function drawNavBar() {
  const nav = $('#nav');
  if (nav.children.length !== TABS.length) nav.replaceChildren(...TABS.map((n, i) => el('button', { onclick: () => { tab = i; friend = null; openTrip = null; render(); } }, el('canvas'), el('span'))));
  [...nav.children].forEach((b, i) => {
    b.className = i === tab ? 'on' : '';
    b.lastChild.textContent = t(TABS[i]);
    navIcon(b.firstChild, NAV_ICONS[i], i === tab ? S.accent : S.muted);
  });
}
function render() {
  const main = $('#main'), scroll = main.scrollTop, same = main.dataset.tab === String(tab);
  document.documentElement.lang = lang();
  document.body.classList.toggle('compact', compactDash());
  main.replaceChildren(); main.className = tab === 1 ? 'map' : tab === 0 ? 'dash' : ''; main.dataset.tab = tab;
  [dashboard, mapPage, tripsPage, profilePage, settings][tab](main);
  main.scrollTop = same ? scroll : 0;
  drawNavBar();
}
let resizing = 0;
window.addEventListener('resize', () => { clearTimeout(resizing); resizing = setTimeout(() => { if (!document.querySelector('dialog')) render(); else if (tab === 0) paintDash(); }, 100); });
applyTheme(); render(); watch(); keepAwake(); syncFriends();
// Les polices arrivent après le premier dessin.
if (document.fonts) Promise.all(['400 12px KK', '700 12px KK', '700 12px KKC', 'italic 700 12px KKC'].map(f => document.fonts.load(f))).then(() => { drawNavBar(); paintDash(); }).catch(() => {});
// Après un relancement, iOS exige un appui avant de redonner le capteur de mouvement.
if (store.get('fall', false)) document.addEventListener('pointerdown', () => allowMotion(), { once: true });
if (current) toast(t('Trajet en cours repris'));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
