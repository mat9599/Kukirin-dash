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
function svg(tag, attrs) { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; }
const button = (label, onclick, fill) => el('button', { class: fill ? 'b fill' : 'b', onclick }, label);
const title = s => el('h2', {}, s), note = s => el('p', { class: 'muted' }, s), banner = s => el('h1', {}, s);
const stat = (label, value, id) => el('div', { class: 'card' }, el('div', { class: 'label' }, label), el('div', { class: 'value', id }, value));
let toastTimer;
function toast(s) { const b = $('#toast'); b.textContent = s; b.style.display = 'block'; clearTimeout(toastTimer); toastTimer = setTimeout(() => b.style.display = 'none', 4000); }
function say(s) { if (store.get('voice', true) && window.speechSynthesis) { const u = new SpeechSynthesisUtterance(s); u.lang = LOCALES[LANGS.indexOf(lang())]; speechSynthesis.speak(u); } }
function modal(heading, body, buttons, locked) {
  const d = el('dialog', {}, el('h2', { style: 'margin:0' }, heading), body);
  for (const [label, action, fill] of buttons) d.append(button(label, () => { d.close(); if (action) action(); }, fill));
  if (locked) d.oncancel = e => e.preventDefault();
  d.onclose = () => d.remove();
  document.body.append(d); d.showModal();
  return d;
}
const confirmBox = (h, message, yes) => modal(h, el('p', {}, message), [['OK', yes, true], [t('Annuler'), null]]);

/* ---------- Position et trajet ---------- */
const TABS = ['Compteur', 'Carte', 'Trajets', 'Profil', 'Réglages'];
let tab = 0, pos = null, speed = 0, last = null, watching = false, countryAsked = false;
let current = store.get('current', null), trips = store.get('trips', []);
const scooter = { speed: 0, speedAt: 0, voltage: 0, at: 0, modeMax: 0 };

function watch() {
  if (watching || !navigator.geolocation) return;
  watching = true;
  navigator.geolocation.watchPosition(located, e => { if (e.code === 1) toast(t('Autorise la position dans les réglages de l’iPhone')); },
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
}
function located(g) {
  const c = g.coords, now = g.timestamp || Date.now();
  if (c.accuracy > 100) return;
  let kmh = c.speed !== null && c.speed >= 0 ? c.speed * 3.6 : last ? meters(last.lat, last.lon, c.latitude, c.longitude) * 3600 / Math.max(1, now - last.time) : 0;
  if (kmh < 1.5 || kmh > 120) kmh = 0;
  speed = kmh;
  const point = { lat: c.latitude, lon: c.longitude, time: now };
  if (c.accuracy <= 40) { pos = point; ride.position(c.latitude, c.longitude); }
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
async function keepAwake() { try { if (navigator.wakeLock && document.visibilityState === 'visible') wake = await navigator.wakeLock.request('screen'); } catch (e) { } }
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
    trips.unshift(done); store.set('trips', trips);
    modal(t('Trajet enregistré'), el('p', {}, `${num(done.distance / 1000, 2)} km · ${duration(done.movingMs)} · max ${num(done.maxKmh)} km/h`), [['OK', null, true]]);
    syncFriends();
  } else toast(t('Trajet trop court : non enregistré'));
  render();
}

/* ---------- Compteur ---------- */
const shownSpeed = () => Date.now() - scooter.speedAt < 3000 ? scooter.speed : speed;
function dashboard(main) {
  const arc = svg('svg', { class: 'arc', viewBox: '0 0 200 60' });
  arc.append(svg('path', { d: 'M10 55 Q100 -25 190 55', fill: 'none', stroke: '#2c2c33', 'stroke-width': 10 }),
    svg('path', { id: 'gauge', d: 'M10 55 Q100 -25 190 55', fill: 'none', stroke: '#ff6a00', 'stroke-width': 10, pathLength: 100, 'stroke-dasharray': '0 100' }));
  if (guide) main.append(el('div', { class: 'turn', id: 'turn' }));
  if (!guide && !current) main.append(el('img', { class: 'photo', src: 'img/' + photoName() + '.jpg', onerror: e => e.target.remove() }));
  main.append(el('div', { class: 'label', id: 'source', style: 'text-align:center' }), arc, el('div', { id: 'speed' }, '0'), el('div', { class: 'unit' }, 'km/h'),
    el('div', { class: 'grid' }, stat(t('Distance'), '0 km', 'dist'), stat(t('Temps roulé'), '0 min', 'time'), stat(t('Maximum'), '0 km/h', 'max'), stat(t('Batterie'), '--', 'batt')));
  if (!current) main.append(button(t('Démarrer le trajet'), startTrip, true));
  else main.append(el('div', { class: 'row' }, button(current.paused ? t('Reprendre') : t('Pause'), () => { current.paused = !current.paused; current.last = null; store.set('current', current); render(); }), button(t('Terminer'), finishTrip, true)),
    note(t('Garde l’écran allumé : sur iPhone, le GPS d’une page web s’arrête écran éteint.')));
  main.append(el('div', { class: 'row' }, button(t('Destination'), askDestination), button(t('Ma trott.'), findScooter), guide && button(t('Arrêter'), () => { guide = null; render(); })));
  main.append(button(device ? t('Déconnecter la trottinette') : t('Connecter la trottinette'), connect));
  if (device && scooter.at) main.append(el('div', { class: 'row' }, ['MARCHE', 'ECO', 'DRV', 'SPT'].map((m, i) => button(t(m), () => setMode(i)))));
  live();
}
function live() {
  if (!$('#speed')) return;
  const v = shownSpeed();
  $('#speed').textContent = Math.round(v);
  $('#gauge').setAttribute('stroke-dasharray', Math.min(100, v / 0.5) + ' 100');
  $('#source').textContent = Date.now() - scooter.speedAt < 3000 ? 'KuKirin G2 · Bluetooth' : pos ? 'GPS' : t('Attends que le GPS te trouve');
  $('#dist').textContent = num(current ? current.distance / 1000 : 0, 2) + ' km';
  $('#time').textContent = duration(current ? current.movingMs : 0);
  $('#max').textContent = num(current ? current.maxKmh : 0) + ' km/h';
  const percent = batteryPercent();
  $('#batt').textContent = percent === null ? '≈ ' + Math.round(rangeKm()) + ' km' : Math.round(percent) + ' % · ' + Math.round(rangeKm()) + ' km';
  if (guide && $('#turn')) $('#turn').textContent = guideText();
  if (percent !== null) { if (percent > 30) warned = 101; const level = percent <= 10 ? 10 : percent <= 20 ? 20 : 101; if (level < warned) { warned = level; say(t('Batterie faible, ') + Math.round(percent) + t(' pour cent.')); } }
}
let warned = 101;
const photoName = () => 'photo_' + store.get('model', 'G2').toLowerCase().replace(/ /g, '_');
setInterval(() => { if (tab === 0) live(); }, 500);

/* ---------- Bluetooth (Bluefy) ---------- */
let device = null, writer = null;
async function connect() {
  if (device) { const d = device; device = writer = null; d.gatt.disconnect(); return render(); }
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
    device = d; keepAwake(); render();
  } catch (e) { if (e.name !== 'NotFoundError') toast(t('Connexion impossible')); }
}
async function setMode(i) {
  if (!writer) return;
  if (shownSpeed() > 3) return toast(t('Arrête-toi avant de changer de mode'));
  try { await (writer.writeValueWithoutResponse ? writer.writeValueWithoutResponse(G2.command(i)) : writer.writeValue(G2.command(i))); } catch (e) { toast(t('Connexion impossible')); }
}

/* ---------- Carte ---------- */
let zoom = 16, center = null;
const mx = lon => (lon + 180) / 360, my = lat => { const s = Math.sin(lat * Math.PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
const tileCache = new Map();
function mapPage(main) {
  const map = el('div', { id: 'map' }, el('div', { id: 'tiles' }));
  const layer = svg('svg', { id: 'layer' }); map.append(layer);
  let drag = null;
  const fingers = new Map(); let pinch = 0;
  map.onpointerdown = e => { fingers.set(e.pointerId, e); drag = { x: e.clientX, y: e.clientY }; map.setPointerCapture(e.pointerId); };
  map.onpointermove = e => {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, e);
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (pinch && (d / pinch > 1.4 || d / pinch < 0.7)) { zoom = Math.max(3, Math.min(19, zoom + (d > pinch ? 1 : -1))); pinch = d; drawMap(); } else if (!pinch) pinch = d;
    } else if (drag) {
      const world = 256 * 2 ** zoom, c = center || pos || { lat: 48.8566, lon: 2.3522 };
      const x = mx(c.lon) - (e.clientX - drag.x) / world, y = my(c.lat) - (e.clientY - drag.y) / world;
      center = { lon: x * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI };
      drag = { x: e.clientX, y: e.clientY }; drawMap();
    }
  };
  map.onpointerup = map.onpointercancel = e => { fingers.delete(e.pointerId); pinch = 0; drag = null; };
  main.append(map, el('div', { id: 'mapbtns' }, button('+', () => { zoom = Math.min(19, zoom + 1); drawMap(); }), button('−', () => { zoom = Math.max(3, zoom - 1); drawMap(); }),
    button(t('Centrer'), () => { center = null; drawMap(); }), button(t('Groupe'), showRide, ride.on), button(t('Destination'), askDestination), button(t('Ma trott.'), findScooter), guide && button(t('Arrêter'), () => { guide = null; render(); })),
    guide && el('div', { class: 'turn', id: 'mapturn' }),
    el('div', { id: 'credit' }, '© OpenStreetMap'));
  drawMap();
}
function drawMap() {
  const box = $('#map'); if (!box) return;
  const w = box.clientWidth, h = box.clientHeight, c = center || pos || { lat: 48.8566, lon: 2.3522 };
  const world = 256 * 2 ** zoom, left = mx(c.lon) * world - w / 2, top = my(c.lat) * world - h / 2, n = 2 ** zoom;
  const tiles = $('#tiles'), used = new Set();
  for (let ty = Math.floor(top / 256); ty <= Math.floor((top + h) / 256); ty++) for (let tx = Math.floor(left / 256); tx <= Math.floor((left + w) / 256); tx++) {
    if (ty < 0 || ty >= n) continue;
    const key = `${zoom}/${((tx % n) + n) % n}/${ty}`, id = `${zoom}/${tx}/${ty}`;
    used.add(id);
    let img = tileCache.get(id);
    if (!img) { img = new Image(); img.draggable = false; img.referrerPolicy = 'origin'; img.src = `https://tile.openstreetmap.org/${key}.png`; tileCache.set(id, img); }
    img.style.left = (tx * 256 - left) + 'px'; img.style.top = (ty * 256 - top) + 'px';
    if (img.parentNode !== tiles) tiles.append(img);
  }
  for (const [id, img] of tileCache) if (!used.has(id)) { img.remove(); if (tileCache.size > 80) tileCache.delete(id); }
  const layer = $('#layer'); layer.replaceChildren();
  const at = (lat, lon) => [mx(lon) * world - left, my(lat) * world - top];
  const line = (list, color) => list.length > 1 && layer.append(svg('polyline', { points: list.map(p => at(p[0], p[1]).join(',')).join(' '), fill: 'none', stroke: color, 'stroke-width': 5, 'stroke-linejoin': 'round' }));
  if (current) line(current.points, '#2e9bff');
  if (guide) { line(guide.route.path, '#ff6a00'); if ($('#mapturn')) $('#mapturn').textContent = guideText(); }
  const dot = (lat, lon, r, fill, stroke, label) => {
    const [x, y] = at(lat, lon);
    layer.append(svg('circle', { cx: x, cy: y, r, fill, stroke, 'stroke-width': 3 }));
    if (label) { const text = svg('text', { x, y: y - 14, fill: '#fff', 'font-size': 13, 'font-weight': 700, 'text-anchor': 'middle', stroke: '#000', 'stroke-width': 3, 'paint-order': 'stroke' }); text.textContent = label; layer.append(text); }
  };
  if (ride.on) {
    for (const p of ride.nearby()) { const perMeter = world / (40075016 * Math.cos(p.lat * Math.PI / 180)); dot(p.lat, p.lon, Math.max(14, 100 * perMeter), '#ff6a0033', '#ff6a00', p.model + ' ?'); }
    for (const p of ride.members.values()) dot(p.lat, p.lon, 9, '#35c76f', '#fff', p.model);
  }
  if (pos) dot(pos.lat, pos.lon, 8, '#ff6a00', '#fff');
}
/* ---------- Rouler à plusieurs ---------- */
const rough = m => Math.max(50, Math.round(m / 50) * 50);
const ride = new Ride({
  found(p) { if (!pos) return; const s = p.model + t(' détectée à environ ') + rough(meters(pos.lat, pos.lon, p.lat, p.lon)) + ' m'; toast(s); say(s); },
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
    [[t('Activer'), async () => { watch(); await ride.start('KuKirin ' + store.get('model', 'G2')); if (pos) ride.position(pos.lat, pos.lon); keepAwake(); render(); showRide(); }, true], [t('Annuler'), null]]);
  const list = el('div');
  let shown = '';
  const fill = () => {
    const group = [...ride.members.values()], near = ride.nearby();
    const d = p => pos ? meters(pos.lat, pos.lon, p.lat, p.lon) : 0;
    const state = JSON.stringify([ride.online(), !!ride.group, !!pos, group.map(p => [p.id, Math.round(d(p))]), near.map(p => [p.id, rough(d(p)), ride.isInvited(p.id)])]);
    if (state === shown) return;
    shown = state;
    list.replaceChildren(note(!ride.online() ? t('Connexion… (Internet nécessaire)') : !pos ? t('Attends que le GPS te trouve') : t('Tu es visible')));
    if (ride.group) {
      list.append(title(t('Mon groupe')));
      if (!group.length) list.append(el('p', {}, t('En attente des autres…')));
      for (const p of group) list.append(el('p', {}, p.model + ' · ' + distanceText(d(p))), button(t('Rejoindre'), () => { box.close(); goTo(p, p.model); }, true));
      list.append(button(t('Quitter le groupe'), () => ride.leave()));
    }
    list.append(title(t('À proximité')));
    if (!near.length) list.append(el('p', {}, t("Personne pour l'instant.")));
    for (const p of near) {
      const sent = ride.isInvited(p.id);
      list.append(el('p', {}, p.model + ' · ≈ ' + distanceText(rough(d(p)))), button(sent ? t('Invitation envoyée') : t('Inviter à rouler ensemble'), () => { if (!ride.isInvited(p.id)) ride.invite(p.id); }, !sent));
    }
  };
  const box = modal(t('Rouler à plusieurs'), list, [[t('Fermer'), null, true], [t('Devenir invisible'), async () => { await ride.stop(); render(); }]]);
  fill();
  const timer = setInterval(() => box.open ? fill() : clearInterval(timer), 1000);
}

/* ---------- Trajets ---------- */
function track(points) {
  const s = svg('svg', { class: 'track' });
  if (points.length < 2) return s;
  const xs = points.map(p => mx(p[1])), ys = points.map(p => my(p[0]));
  const x0 = Math.min(...xs), y0 = Math.min(...ys), size = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0) || 1;
  s.setAttribute('viewBox', `-5 -5 ${(Math.max(...xs) - x0) / size * 100 + 10} ${(Math.max(...ys) - y0) / size * 100 + 10}`);
  s.append(svg('polyline', { points: points.map((p, i) => (xs[i] - x0) / size * 100 + ',' + (ys[i] - y0) / size * 100).join(' '), fill: 'none', stroke: '#ff6a00', 'stroke-width': 3, 'vector-effect': 'non-scaling-stroke' }));
  return s;
}
let openTrip = null;
const recent = days => trips.filter(x => Date.now() - x.start < days * 86400000).reduce((n, x) => n + x.distance / 1000, 0);
function tripsPage(main) {
  const trip = trips.find(x => x.start === openTrip);
  if (!trip) {
    main.append(banner(t('Mes trajets')), el('div', { class: 'grid' }, stat(t('Total parcouru'), num(trips.reduce((n, x) => n + x.distance, 0) / 1000) + ' km'), stat(t('Trajets'), String(trips.length)),
      stat(t('Ces 7 jours'), num(recent(7)) + ' km'), stat(t('Ces 30 jours'), num(recent(30)) + ' km'),
      stat(t('Record de vitesse'), num(trips.reduce((n, x) => Math.max(n, x.maxKmh), 0)) + ' km/h'), stat(t('Plus long trajet'), num(trips.reduce((n, x) => Math.max(n, x.distance / 1000), 0)) + ' km'),
      stat(t('Économisé vs voiture'), '≈ ' + num(trips.reduce((n, x) => n + x.distance, 0) / 1000 * 0.13, 0) + ' €'), stat(t('CO₂ évité'), '≈ ' + num(trips.reduce((n, x) => n + x.distance, 0) / 1000 * 0.19, 0) + ' kg')));
    if (!trips.length) main.append(note(t("Aucun trajet pour l'instant. Touche « Démarrer le trajet » ") + t('sur le compteur.')));
    for (const x of trips) main.append(el('div', { class: 'card', onclick: () => { openTrip = x.start; render(); } }, el('div', { class: 'label' }, date(x.start)), el('div', { class: 'value' }, num(x.distance / 1000, 2) + ' km'), el('div', { class: 'label' }, duration(x.movingMs) + ' · max ' + num(x.maxKmh) + ' km/h')));
    return;
  }
  const average = trip.movingMs ? trip.distance * 3600 / trip.movingMs : 0, shared = store.get('public', []).includes(trip.start);
  main.append(button(t('‹ Mes trajets'), () => { openTrip = null; render(); }), title(date(trip.start)), el('div', { class: 'grid' }, stat(t('Distance'), num(trip.distance / 1000, 2) + ' km'), stat(t('Temps roulé'), duration(trip.movingMs)), stat(t('Moyenne'), num(average) + ' km/h'), stat(t('Maximum'), num(trip.maxKmh) + ' km/h')), chart(trip.points), track(trip.points));
  if (store.get('social', null)) main.append(button(shared ? t('Public : visible par mes amis') : t('Privé : visible par moi seul'), () => setPublic(trip.start, !shared), shared), note(t('Touche pour changer. Le tracé partagé cache les 200 premiers et derniers mètres.')));
  else main.append(note(t('Privé. Crée ton profil (onglet Profil) pour pouvoir le partager.')));
  main.append(button('Export GPX', () => shareFile('trajet.gpx', 'application/gpx+xml', gpx(trip)), true), button('Export CSV', () => shareFile('trajet.csv', 'text/csv', csv(trip))), button(t('Supprimer ce trajet'), () => confirmBox(t('Supprimer ce trajet ?'), date(trip.start), () => {
    setPublic(trip.start, false); trips = trips.filter(x => x !== trip); store.set('trips', trips); openTrip = null; render();
  })));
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

/* ---------- Profil et amis ---------- */
const COLORS = ['#ff6a00', '#2e9bff', '#35c76f', '#b45cff', '#ff3d6e', '#ffc21a'];
let friend = null, period = 0, syncing = false, syncAgain = false, syncFailed = false, syncedAt = 0;
const friends = () => store.get('friends', []);
function myProfile() {
  const me = store.get('profile', { name: '', phrase: '', color: 0 });
  return { updated: Date.now(), name: me.name, phrase: me.phrase, color: me.color, scooter: 'KuKirin ' + store.get('model', 'G2'), trips: trips.length,
    totalKm: store.get('life', 0), weekKm: recent(7), monthKm: recent(30), maxKmh: trips.reduce((n, x) => Math.max(n, x.maxKmh), 0),
    movingMs: trips.reduce((n, x) => n + x.movingMs, 0), shared: [], photo: !!store.get('photo', null) };
}
async function syncFriends() {
  const me = store.get('social', null);
  if (!me) return;
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  try {
    const profile = myProfile(), shown = store.get('public', []), erased = store.get('unshared', []);
    const rides = trips.filter(x => shown.includes(x.start)).slice(0, 20).map(x => Social.shareable(x));
    profile.shared = rides.map(r => r.start);
    const result = await Social.sync(me, profile, rides, erased, friends(), store.get('photo', null));
    store.set('unshared', store.get('unshared', []).filter(x => !erased.includes(x)));
    for (const [code, got] of Object.entries(result)) {
      const p = Social.readProfile(got.profile);
      if (!p || !friends().includes(code)) continue;
      const old = store.get('f_' + code, {}), all = Object.assign(old.rides || {}, got.rides);
      for (const id of Object.keys(all)) if (!p.shared.includes(Number(id))) delete all[id];
      store.set('f_' + code, { profile: got.profile, rides: all, avatar: p.photo ? got.avatar || old.avatar : null });
    }
    syncFailed = false; syncedAt = Date.now();
  } catch (e) { syncFailed = true; }
  syncing = false;
  if (syncAgain) { syncAgain = false; syncFriends(); }
  if (tab === 3 && !document.querySelector('dialog')) render();
}
function face(p, photo) {
  const ok = photo && photo.length < 12000 && /^[A-Za-z0-9+/=]+$/.test(photo);
  return ok ? el('img', { class: 'avatar', src: 'data:image/jpeg;base64,' + photo }) : el('div', { class: 'avatar', style: 'background:' + COLORS[Math.abs(p.color) % COLORS.length] }, ([...p.name][0] || '?').toUpperCase());
}
function card(p, photo) {
  return el('div', { class: 'card', style: 'display:flex;gap:14px;align-items:center' }, face(p, photo), el('div', {}, el('div', { class: 'value' }, p.name), el('div', { class: 'label' }, p.phrase), el('div', { class: 'label', style: 'color:var(--accent)' }, p.scooter)));
}
const kmFor = p => period === 0 ? p.totalKm : Date.now() - p.updated < (period === 1 ? 7 : 30) * 86400000 ? (period === 1 ? p.weekKm : p.monthKm) : 0;
const profileStats = p => el('div', { class: 'grid' }, stat(t('Total parcouru'), num(p.totalKm) + ' km'), stat(t('Trajets'), String(p.trips)), stat(t('Ces 7 jours'), num(p.weekKm) + ' km'), stat(t('Ces 30 jours'), num(p.monthKm) + ' km'), stat(t('Temps roulé'), duration(p.movingMs)), stat(t('Record de vitesse'), num(p.maxKmh) + ' km/h'));
function profilePage(main) {
  const me = store.get('social', null);
  if (me && !syncing && !syncFailed && Date.now() - syncedAt > 60000) syncFriends();
  const data = friend && store.get('f_' + friend, null);
  if (data) {
    const p = Social.readProfile(data.profile), rides = Object.values(data.rides).map(x => Social.readRide(x)).sort((a, b) => b.start - a.start);
    main.append(button(t('‹ Profil'), () => { friend = null; render(); }), card(p, data.avatar), profileStats(p), note(t('Mis à jour : ') + date(p.updated)), title(t('Trajets publics')));
    if (!rides.length) main.append(note(t('Aucun trajet public.')));
    for (const r of rides) main.append(el('div', { class: 'card' }, el('div', { class: 'label' }, date(r.start)), el('div', { class: 'value' }, num(r.km, 2) + ' km'), el('div', { class: 'label' }, duration(r.movingMs) + ' · max ' + num(r.maxKmh) + ' km/h'), track(r.path)));
    main.append(button(t('Retirer cet ami'), () => confirmBox(t('Retirer cet ami ?'), t('Il disparaît de ton classement.'), () => removeFriend(friend))));
    return;
  }
  main.append(banner(t('Profil')));
  if (!me) {
    main.append(el('p', {}, t("Crée ton profil pour comparer tes kilomètres avec tes amis et leur montrer les trajets de ton choix. Aucun compte ni mot de passe : tes amis t'ajoutent avec ton code.")),
      note(t('Seules les personnes à qui tu donnes ton code voient ton profil. Tes trajets restent privés tant que tu ne les rends pas publics.')), button(t('Créer mon profil'), () => editProfile(true), true));
    return;
  }
  const mine = myProfile(), photo = store.get('photo', null);
  main.append(card(mine, photo), button(t('Modifier mon profil'), () => editProfile(false)), button(t('Choisir ma photo'), pickPhoto));
  if (photo) main.append(button(t('Retirer ma photo'), () => { store.del('photo'); render(); syncFriends(); }));
  main.append(profileStats(mine), title(t('Classement des kilomètres')), el('div', { class: 'row' }, [t('Total'), t('7 jours'), t('30 jours')].map((l, i) => button(l, () => { period = i; render(); }, i === period))));
  const all = [['', mine], ...friends().map(c => [c, Social.readProfile((store.get('f_' + c, {})).profile)]).filter(x => x[1])].sort((a, b) => kmFor(b[1]) - kmFor(a[1]));
  all.forEach(([code, p], i) => main.append(el('div', { class: 'card', onclick: code ? () => { friend = code; render(); } : null }, el('div', { style: code ? '' : 'color:var(--accent)' }, `${i + 1}.  ${p.name}${code ? '' : t(' (moi)')}`), el('div', { class: 'value' }, num(kmFor(p)) + ' km'))));
  main.append(title(t('Amis')));
  for (const c of friends()) if (!store.get('f_' + c, null)) main.append(note(t('En attente du profil de ') + c.slice(0, 9) + '…'), button(t('Retirer'), () => removeFriend(c)));
  main.append(button(t('Partager mon code ami'), shareCode, true), button(t('Ajouter un ami'), addFriend), button(syncing ? t('Actualisation…') : t('Actualiser'), () => { syncFailed = false; syncFriends(); render(); }));
  if (syncFailed) main.append(note(t('Actualisation impossible (connexion Internet ?)')));
  main.append(note(t("Pour vous voir tous les deux, chacun ajoute le code de l'autre. Les trajets se rendent publics un par un dans l'onglet Trajets.")),
    button(t('Changer mon code'), () => confirmBox(t('Changer mon code ?'), t("Tes amis actuels ne verront plus tes nouvelles données. Ce qu'ils ont déjà reçu peut rester sur leur téléphone."), () => reset(true))),
    button(t('Supprimer mon profil'), () => confirmBox(t('Supprimer mon profil ?'), t('Tes données sont effacées du relais. Ce que tes amis ont déjà reçu peut rester sur leur téléphone.'), () => reset(false))));
}
function removeFriend(code) { store.set('friends', friends().filter(c => c !== code)); store.del('f_' + code); friend = null; render(); }
async function reset(renew) {
  try {
    await Social.erase(store.get('social', null), [...store.get('public', []), ...store.get('unshared', [])]);
    if (renew) { store.set('social', await Social.create()); syncFriends(); }
    else for (const k of ['social', 'public', 'unshared', 'photo']) store.del(k);
    render();
  } catch (e) { toast(t('Actualisation impossible (connexion Internet ?)')); }
}
function editProfile(creating) {
  const me = store.get('profile', { name: '', phrase: '', color: 0 });
  const name = el('input', { type: 'text', maxlength: 24, placeholder: t('Pseudo'), value: me.name }), phrase = el('input', { type: 'text', maxlength: 80, placeholder: t('Ta phrase (facultatif)'), value: me.phrase });
  let color = me.color;
  const dots = el('div', { class: 'row' }, COLORS.map((c, i) => el('button', { class: 'b', style: 'background:' + c + ';color:#101010', onclick: () => { color = i; [...dots.children].forEach((d, j) => d.textContent = j === i ? '✓' : ' '); } }, i === color ? '✓' : ' ')));
  modal(creating ? t('Créer mon profil') : t('Modifier mon profil'), el('div', {}, name, phrase, dots), [['OK', async () => {
    if (!name.value.trim()) return toast(t('Il faut un pseudo'));
    store.set('profile', { name: name.value.trim(), phrase: phrase.value.trim(), color });
    if (!store.get('social', null)) store.set('social', await Social.create());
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
async function shareCode() {
  const code = await Social.code(store.get('social', null));
  modal(t('Mon code ami'), el('p', { style: 'word-break:break-all;user-select:all' }, code), [[t('Envoyer'), async () => {
    try { if (navigator.share) await navigator.share({ text: code }); else { await navigator.clipboard.writeText(code); toast(t('Code copié. Donne-le seulement à des amis.')); } } catch (e) { }
  }, true], [t('Fermer'), null]]);
}
function addFriend() {
  const input = el('input', { type: 'text', placeholder: t('Colle son code ami'), autocapitalize: 'characters' });
  modal(t('Ajouter un ami'), input, [['OK', async () => {
    const code = normalizeCode(input.value), me = store.get('social', null);
    if (!code) return toast(t('Code invalide'));
    if (code === await Social.code(me) || friends().includes(code) || friends().length >= 30) return toast(t("Impossible d'ajouter ce code"));
    store.set('friends', [...friends(), code]); syncFailed = false; render(); syncFriends();
  }, true], [t('Annuler'), null]]);
}

/* ---------- Réglages ---------- */
function settings(main) {
  const auto = !store.get('lang', null);
  const model = el('select', { onchange: e => { store.set('model', e.target.value); syncFriends(); } }, ['G2', 'G2 Pro', 'G2 Max', 'G2 Master', 'G2 Ultra', 'G3', 'G3 Pro', 'G4', 'G4 Max', 'M4', 'M4 Pro', 'M4 Max', 'M5 Pro', 'T3', 'C1', 'C1 Pro', 'A1', 'S1 Pro', 'S1 Max', 'S3 Pro', 'HX'].map(m => el('option', { value: m, selected: m === store.get('model', 'G2') ? '' : null }, m)));
  main.append(banner(t('Réglages')), title(t('Ma trottinette')), model,
    title(t('Autonomie batterie pleine')), el('input', { type: 'text', inputmode: 'numeric', value: autonomy(), onchange: e => { const n = parseInt(e.target.value); if (n > 0 && n < 300) store.set('autonomy', n); } }),
    button(t('Batterie rechargée'), () => { store.set('used', 0); toast('OK'); }),
    title(t('Carnet d’entretien')), ...CARE.map(c => el('div', { class: 'card' }, el('div', {}, t(c[1])), el('div', { class: 'label' }, careLeft(c) > 0 ? t('Dans ') + Math.round(careLeft(c)) + ' km' : t('À faire maintenant')), button(t('C’est fait'), () => { store.set('care_' + c[0], store.get('life', 0)); render(); }))),
    title(t('Apparence')), el('div', { class: 'row' }, THEMES.map((n, i) => button(t(n), () => { store.set('theme', i); store.set('autoTheme', false); applyTheme(); render(); }, !store.get('autoTheme', false) && store.get('theme', 0) === i))),
    button(t('Thème nuit automatique') + (store.get('autoTheme', false) ? ' ✓' : ''), () => { store.set('autoTheme', !store.get('autoTheme', false)); applyTheme(); render(); }, store.get('autoTheme', false)),
    title(t('Détection de chute')), note(t('Appli ouverte à l’écran seulement. Sur iPhone, c’est toi qui confirmes l’envoi du SMS.')),
    button(store.get('fall', false) ? t('Oui') : t('Non'), toggleFall, store.get('fall', false)), button(t("Test de l'alerte"), async () => { await allowMotion(); raiseAlarm(true); }),
    title('Langue / Language'),
    button(t('Automatique selon le pays') + (auto ? ' ✓' : ''), () => { store.del('lang'); render(); }, auto),
    el('div', { class: 'row' }, NAMES.map((n, i) => button(n, () => { store.set('lang', LANGS[i]); render(); }, !auto && LANGS[i] === lang()))),
    title(t('Annonces vocales')), button(store.get('voice', true) ? t('Oui') : t('Non'), () => { store.set('voice', !store.get('voice', true)); render(); }),
    title(t('Mes données')), note(t('Ajoute l’appli à l’écran d’accueil pour que l’iPhone garde tes données. Fais quand même une sauvegarde de temps en temps.')),
    button(t('Sauvegarder maintenant'), () => {
      const all = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('kk_')) all[k] = localStorage.getItem(k); }
      shareFile('KuKirinDash_sauvegarde.json', 'application/json', JSON.stringify(all));
    }, true), button(t('Restaurer une sauvegarde'), restore), note(t('Le fichier contient tes trajets et ton code ami : ne le partage pas.')));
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
function render() {
  const main = $('#main'), scroll = main.scrollTop, same = main.dataset.tab === String(tab);
  document.documentElement.lang = lang();
  main.replaceChildren(); main.className = tab === 1 ? 'map' : ''; main.dataset.tab = tab;
  [dashboard, mapPage, tripsPage, profilePage, settings][tab](main);
  main.scrollTop = same ? scroll : 0;
  $('#nav').replaceChildren(...TABS.map((n, i) => el('button', { class: i === tab ? 'on' : '', onclick: () => { tab = i; friend = null; openTrip = null; render(); } }, t(n))));
}
applyTheme(); render(); watch(); keepAwake(); syncFriends();
// Après un relancement, iOS exige un appui avant de redonner le capteur de mouvement.
if (store.get('fall', false)) document.addEventListener('pointerdown', () => allowMotion(), { once: true });
if (current) toast(t('Trajet en cours repris'));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
