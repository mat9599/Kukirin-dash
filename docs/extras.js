/* Les fonctions annexes, reprises de l'appli Android (Extras.java, Nav.java). */
'use strict';

/* ---------- Guidage ---------- */
const TURNS = { 'slight right': 40, right: 90, 'sharp right': 135, 'slight left': -40, left: -90, 'sharp left': -135, uturn: 180 };
function phrase(s) {
  if (s.type === 'arrive') return t('Arrivée');
  if (s.type && (s.type.startsWith('roundabout') || s.type === 'rotary')) return t('Prends le rond-point');
  const a = TURNS[s.modifier] || 0;
  if (a === 180) return t('Fais demi-tour');
  if (a === 0) return t('Continue tout droit');
  return (Math.abs(a) === 40 ? t('Serre ') : t('Tourne ')) + (a > 0 ? t('à droite') : t('à gauche'));
}
let guide = null, reroutedAt = 0;
async function findRoute(from, to) {
  const r = (await (await fetch(`https://routing.openstreetmap.de/routed-bike/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?steps=true&overview=full&geometries=geojson`)).json()).routes[0];
  return { to, km: r.distance / 1000, minutes: r.duration / 60, path: r.geometry.coordinates.map(c => [c[1], c[0]]),
    steps: r.legs[0].steps.map(s => ({ lat: s.maneuver.location[1], lon: s.maneuver.location[0], type: s.maneuver.type, modifier: s.maneuver.modifier, length: s.distance })) };
}
function startGuide(route) { guide = { route, next: route.steps.length > 1 ? 1 : 0, distance: NaN, closest: Infinity, said: -1, close: -1 }; }
function follow(lat, lon) {
  if (!guide) return;
  const g = guide, steps = g.route.steps, at = s => meters(lat, lon, s.lat, s.lon);
  g.distance = at(steps[g.next]); g.closest = Math.min(g.closest, g.distance);
  const isLast = g.next === steps.length - 1;
  if (isLast && g.distance < 30) { say(t('Tu es arrivé.')); toast(t('Tu es arrivé')); guide = null; return render(); }
  if (!isLast && (g.distance < 18 || (g.closest < 35 && g.distance > g.closest + 15))) { g.next++; g.closest = Infinity; g.distance = at(steps[g.next]); }
  if (g.distance < 30 && g.close !== g.next) { g.close = g.said = g.next; say(phrase(steps[g.next])); }
  else if (g.distance < 120 && g.said !== g.next) { g.said = g.next; say(t('Dans ') + Math.round(g.distance / 10) * 10 + t(' mètres, ') + phrase(steps[g.next])); }
  if (g.closest !== Infinity && g.distance > g.closest + 80 && Date.now() - reroutedAt > 20000) {
    reroutedAt = Date.now();
    findRoute({ lat, lon }, g.route.to).then(r => { if (guide === g) { startGuide(r); say(t('Nouvel itinéraire.')); } }).catch(() => {});
  }
}
function guideText() {
  if (!guide) return '';
  return distanceText(guide.distance || 0) + ' · ' + phrase(guide.route.steps[guide.next]);
}

/* ---------- Autonomie ---------- */
const autonomy = () => store.get('autonomy', 35);
const batteryPercent = () => Date.now() - scooter.at < 60000 && scooter.voltage ? Math.max(0, Math.min(100, (scooter.voltage - 39) / 15.6 * 100)) : null;
const rangeKm = () => { const p = batteryPercent(); return p !== null ? autonomy() * p / 100 : Math.max(0, autonomy() - store.get('used', 0)); };
function reach(km, range) {
  if (range >= km * 2 * 1.15) return t('✅ Aller-retour possible sans recharger.');
  if (range >= km * 1.15) return t("⚠️ L'aller passe, mais il faudra recharger avant de rentrer.");
  if (range >= km) return t("⚠️ Très juste, même pour l'aller.");
  return t('❌ Pas assez de batterie : il manque environ ') + Math.round(km - range + 1) + ' km.';
}
function offerRoute(route, label) {
  modal(t("Est-ce que j'arrive ?"), el('div', {}, el('p', {}, label), el('p', {}, num(route.km) + t(' km · environ ') + Math.round(route.minutes) + ' min'),
    el('p', {}, t('Autonomie restante estimée : ') + Math.round(rangeKm()) + ' km'), el('p', {}, reach(route.km, rangeKm())), note(t('\n\nItinéraire vélo © contributeurs OpenStreetMap.').trim())),
  [[t('Guider sur le compteur'), () => { startGuide(route); say(t("C'est parti. ") + num(route.km) + t(' kilomètres.')); follow(pos.lat, pos.lon); tab = 0; render(); }, true],
    ['Apple Plans', () => location.href = `https://maps.apple.com/?daddr=${route.to.lat},${route.to.lon}`], [t('Fermer'), null]]);
}
async function goTo(to, label) {
  if (!pos) return toast(t('Attends que le GPS te trouve'));
  toast(t("Recherche de l'itinéraire…"));
  try { offerRoute(await findRoute(pos, to), label); } catch (e) { toast(t('Itinéraire impossible (connexion Internet ?)')); }
}
function askDestination() {
  if (!pos) return toast(t('Attends que le GPS te trouve'));
  const input = el('input', { type: 'text', placeholder: t('Adresse ou lieu') });
  modal(t('Destination'), input, [['OK', async () => {
    if (!input.value.trim()) return;
    try {
      const box = `${pos.lon - 0.5},${pos.lat + 0.5},${pos.lon + 0.5},${pos.lat - 0.5}`;
      const found = await (await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&viewbox=${box}&accept-language=${lang()}&q=${encodeURIComponent(input.value)}`)).json();
      if (!found.length) return toast(t('Adresse introuvable'));
      goTo({ lat: +found[0].lat, lon: +found[0].lon }, found[0].display_name);
    } catch (e) { toast(t('Itinéraire impossible (connexion Internet ?)')); }
  }, true], [t('Annuler'), null]]);
}

/* ---------- Ma trottinette ---------- */
function park() { if (pos) store.set('parked', { lat: pos.lat, lon: pos.lon, at: Date.now() }); }
function findScooter() {
  const p = store.get('parked', null);
  if (!p) return modal(t('Position inconnue'), el('p', {}, t('La position est retenue dès que tu roules avec la trottinette connectée ') + t("ou que tu termines un trajet. Tu peux aussi l'enregistrer maintenant.")),
    [[t('Je suis à côté : enregistrer'), () => { park(); toast(pos ? t('Position enregistrée') : t('Pas encore de position GPS')); }, true], [t('Fermer'), null]]);
  modal(t('Ma trottinette'), el('p', {}, t('Vue ') + date(p.at) + '.' + (pos ? t('\nÀ ') + distanceText(meters(pos.lat, pos.lon, p.lat, p.lon)) + t(" d'ici (à vol d'oiseau).") : '')),
    [[t("M'y guider à pied"), () => location.href = `https://maps.apple.com/?daddr=${p.lat},${p.lon}&dirflg=w`, true], [t('Enregistrer ici'), park], [t('Fermer'), null]]);
}

/* ---------- Entretien ---------- */
const CARE = [['pneus', 'Pression des pneus', 50], ['freins', 'Freins', 150], ['vis', 'Serrage potence et vis', 100]];
const careLeft = c => { let done = store.get('care_' + c[0], null); if (done === null) { done = store.get('life', 0); store.set('care_' + c[0], done); } return c[2] - (store.get('life', 0) - done); };

/* ---------- Nuit ---------- */
function night(ms, lat, lon) {
  const d = new Date(ms);
  if (lat === undefined) return d.getHours() >= 19 || d.getHours() < 7;
  const day = Math.floor((ms - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000), hour = d.getUTCHours() + d.getUTCMinutes() / 60;
  const g = 2 * Math.PI / 365 * (day - 1 + (hour - 12) / 24);
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const angle = ((hour * 60 + eq + 4 * lon) / 4 - 180) * Math.PI / 180, phi = lat * Math.PI / 180;
  return Math.asin(Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(angle)) * 180 / Math.PI < -0.83;
}
const THEMES = ['Sport', 'Nuit', 'Jour'];
function applyTheme() {
  let theme = store.get('theme', 0);
  if (store.get('autoTheme', false)) theme = night(Date.now(), pos ? pos.lat : undefined, pos ? pos.lon : 0) ? 1 : 2;
  document.documentElement.dataset.theme = theme;
}

/* ---------- Chute ---------- */
function fallDetector() {
  let movingAt = -1e15, impactAt = -1, samples = 0, calm = 0;
  return {
    speed(now, kmh) { if (kmh >= 8) movingAt = now; },
    sample(now, x, y, z) {
      const force = Math.hypot(x, y, z);
      if (impactAt < 0) { if (force > 3.5 * 9.81 && now - movingAt < 8000) { impactAt = now; samples = calm = 0; } return false; }
      const since = now - impactAt;
      if (since < 2000) return false;
      samples++; if (Math.abs(force - 9.81) < 2) calm++;
      if (since < 7000) return false;
      impactAt = -1;
      return movingAt < now - 5000 && samples > 0 && calm >= samples * 0.8;
    }
  };
}
const detector = fallDetector();
let alarm = null, audio = null;
window.addEventListener('devicemotion', e => {
  const a = e.accelerationIncludingGravity;
  if (store.get('fall', false) && !alarm && a && a.x !== null && detector.sample(Date.now(), a.x, a.y, a.z)) raiseAlarm(false);
});
/* iOS demande l'accord à chaque lancement, et seulement après un appui. */
async function allowMotion() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume();
    if (window.DeviceMotionEvent && DeviceMotionEvent.requestPermission) return await DeviceMotionEvent.requestPermission() === 'granted';
    return !!window.DeviceMotionEvent;
  } catch (e) { return false; }
}
function beep() {
  if (navigator.vibrate) navigator.vibrate(400);
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = 1200; g.gain.value = 0.5; o.connect(g); g.connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.5);
}
function raiseAlarm(test) {
  const contact = store.get('contact', ''), text = el('p');
  let left = 30;
  const stop = () => { clearInterval(alarm); alarm = null; };
  const box = modal(test ? t("Test de l'alerte") : t('Chute détectée ?'), text, [[t('Je vais bien'), stop, true]], true);
  const tick = () => {
    if (left <= 0) {
      stop(); box.close();
      if (test) return toast(t('Fin du test : aucun message envoyé'));
      const message = t("Alerte KuKirin Dash : j'ai peut-être fait une chute en trottinette.") + (pos ? t(' Ma position : https://maps.google.com/?q=%.6f,%.6f').replace('%.6f', pos.lat.toFixed(6)).replace('%.6f', pos.lon.toFixed(6)) : '');
      say(message);
      if (contact) modal(t('Chute détectée ?'), el('p', {}, message), [[t('Envoyer le SMS'), () => location.href = 'sms:' + contact + '&body=' + encodeURIComponent(message), true], [t('Je vais bien'), null]], true);
      return;
    }
    text.textContent = (test ? t('Aucun message ne partira.\n') : t('Message à ') + contact + t(' dans ')) + left + ' s';
    beep(); left--;
  };
  alarm = setInterval(tick, 1000); tick();
}
async function toggleFall() {
  if (store.get('fall', false)) { store.set('fall', false); return render(); }
  if (!await allowMotion()) return toast(t('Capteur de mouvement refusé'));
  const input = el('input', { type: 'text', inputmode: 'tel', placeholder: t('Numéro du proche à prévenir'), value: store.get('contact', '') });
  modal(t('Qui prévenir ?'), input, [[t('Enregistrer'), () => { const n = input.value.replace(/[^0-9+]/g, ''); if (n) { store.set('contact', n); store.set('fall', true); render(); } }, true], [t('Annuler'), null]]);
}

/* ---------- Courbe de vitesse et CSV ---------- */
function speeds(points) {
  const out = [];
  for (let i = 1; i < points.length; i++) { const dt = points[i][2] - points[i - 1][2]; if (dt > 0 && dt < 20000) out.push(Math.min(120, meters(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]) * 3600 / dt)); }
  return out;
}
function chart(points) {
  const v = speeds(points), s = svg('svg', { class: 'track', viewBox: '0 0 100 100', preserveAspectRatio: 'none' });
  if (v.length > 1) { const max = Math.max(...v, 5); s.append(svg('polyline', { points: v.map((y, i) => i * 100 / (v.length - 1) + ',' + (100 - y / max * 95)).join(' '), fill: 'none', stroke: '#ff6a00', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' })); }
  return s;
}
const csv = x => 'heure_utc,latitude,longitude\n' + x.points.map(p => new Date(p[2] || x.start).toISOString() + ',' + p[0] + ',' + p[1]).join('\n') + '\n';
if (typeof module !== 'undefined') module.exports = { night, fallDetector };
