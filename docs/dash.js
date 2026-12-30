/* Le dessin de l'appli Android, repris tel quel (Style.java, DashboardView.java, NavView.java,
 * MapHud.java, TrackView.java, ChartView.java, ScooterArt.java). 1 dp de l'appli = 1 px CSS. */
'use strict';

/* ---------- Couleurs ---------- */
const BRIGHT = ['#FF6A00', '#19D3C5', '#4ADE80', '#A78BFA', '#4C9BFF', '#F472B6'];
const DEEP = ['#BF5600', '#0B827A', '#12813A', '#6D4AD8', '#1D5FD6', '#C02670'];
const DANGER = '#FF3B4E', GOOD = '#3DDC84', WARN = '#FFB020';
function mix(a, b, f) {
  const p = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), x = p(a), y = p(b);
  return '#' + x.map((v, i) => Math.round(v * (1 - f) + y[i] * f).toString(16).padStart(2, '0')).join('').toUpperCase();
}
function styleOf(theme, accent) {
  const a = ((accent % 6) + 6) % 6;
  const s = theme === 2 ? { bg: '#F1F4F8', card: '#FFFFFF', stroke: '#D8DFE8', text: '#0D1420', muted: '#556274', accent: DEEP[a], onAccent: '#FFFFFF', light: true }
    : theme === 1 ? { bg: '#0A0E15', card: '#141C28', stroke: '#253041', text: '#F3F7FB', muted: '#8796AA', accent: BRIGHT[a], onAccent: '#041014', light: false }
      : { bg: '#000000', card: '#141414', stroke: '#262626', text: '#FFFFFF', muted: '#8A8A8A', accent: BRIGHT[a], onAccent: '#000000', light: false };
  s.accent2 = a === 0 ? '#FF2D2D' : mix(s.accent, '#B44CFF', 0.6);
  return s;
}
let S = styleOf(0, 0);

/* ---------- Pinceau ---------- */
const FACES = { r: ['', 400, 'KK'], b: ['', 700, 'KK'], c: ['', 700, 'KKC'], s: ['italic ', 700, 'KKC'] };
const font = (face, size) => `${FACES[face][0]}${FACES[face][1]} ${size}px ${FACES[face][2]}, sans-serif`;
function sized(canvas, w, h) {
  const k = window.devicePixelRatio || 1, cw = Math.round(w * k), ch = Math.round(h * k);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  const c = canvas.getContext('2d');
  c.setTransform(k, 0, 0, k, 0, 0);
  c.clearRect(0, 0, w, h);
  return c;
}
/** Texte rétréci s'il dépasse maxWidth. */
function write(c, text, x, y, size, color, align = 'left', face = 'r', maxWidth = 0) {
  c.font = font(face, size);
  const width = c.measureText(text).width;
  if (maxWidth > 0 && width > maxWidth) c.font = font(face, size * maxWidth / width);
  c.fillStyle = color; c.textAlign = align; c.fillText(text, x, y);
}
function rounded(c, r, radius) {
  const rad = Math.min(radius, r.w / 2, r.h / 2);
  c.beginPath(); c.moveTo(r.x + rad, r.y);
  c.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, rad); c.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, rad);
  c.arcTo(r.x, r.y + r.h, r.x, r.y, rad); c.arcTo(r.x, r.y, r.x + r.w, r.y, rad); c.closePath();
}
function box(c, x, y, w, h, color) { c.fillStyle = color; c.fillRect(x, y, w, h); }
function circle(c, x, y, r, fill, stroke, width) {
  c.beginPath(); c.arc(x, y, r, 0, 2 * Math.PI);
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(); }
}
function line(c, x0, y0, x1, y1, color, width, cap = 'butt') {
  c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.strokeStyle = color; c.lineWidth = width; c.lineCap = cap; c.stroke();
}
function poly(c, points, color) {
  c.beginPath(); points.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); c.fillStyle = color; c.fill();
}
/** Parallélogramme penché comme sur une moto. */
const slant = (c, left, top, right, bottom, skew, color) => poly(c, [[left + skew, top], [right, top], [right - skew, bottom], [left, bottom]], color);
const rect = (x, y, w, h) => ({ x, y, w, h });
function arrow(c, cx, cy, angle, tip, wing, neck, stem, tail, color) {
  c.save(); c.translate(cx, cy); c.rotate(angle * Math.PI / 180);
  poly(c, [[0, -tip], [wing, -neck], [stem, -neck], [stem, tail], [-stem, tail], [-stem, -neck], [-wing, -neck]], color);
  c.restore();
}

/* ---------- Compteur ---------- */
function dashLayout(st, w, h) {
  const pad = 12, L = { tiles: [], gears: [], gauge: null };
  const gearRow = (x0, y, x1, height) => { const width = (x1 - x0 - 18) / 4; for (let i = 0; i < 4; i++) L.gears.push(rect(x0 + i * (width + 6), y, width, height)); };
  const grid = (x0, y, x1, height) => { const width = (x1 - x0 - 16) / 3; for (let i = 0; i < 6; i++) L.tiles.push(rect(x0 + (i % 3) * (width + 8), y + Math.floor(i / 3) * (height + 8), width, height)); };
  const header = (x0, y, x1, height) => {
    const width = Math.min(250, x1 - x0 - 126);
    L.local = rect(x0, y, width * 0.4, height); L.scooter = rect(x0 + width * 0.4, y, width * 0.6, height);
    L.infoRight = x1; L.infoCenter = y + height / 2;
  };
  const buttons = (x0, y, x1, height) => {
    if (!st.recording) L.main = rect(x0, y, x1 - x0, height);
    else { const mid = (x0 + x1) / 2; L.main = rect(x0, y, mid - 4 - x0, height); L.end = rect(mid + 4, y, x1 - mid - 4, height); }
  };
  if (st.compact) {
    let bottom = h - pad;
    if (st.scooterMode) { const width = Math.min(w * 0.56, 440); gearRow((w - width) / 2, bottom - 46, (w + width) / 2, 46); bottom -= 54; }
    L.gauge = rect(pad, pad, w - 2 * pad, bottom - pad);
  } else if (w <= h * 1.15) {
    let y = pad;
    header(pad, y, w - pad, 40); y += 48;
    if (st.scooterMode) { L.link = rect(pad, y, w - 2 * pad, 30); y += 36; }
    const actionHeight = 54, actionTop = h - pad - actionHeight;
    buttons(pad, actionTop, w - pad, actionHeight);
    const tileHeight = h < 640 ? 54 : 66, tilesTop = actionTop - 10 - 2 * tileHeight - 8;
    grid(pad, tilesTop, w - pad, tileHeight);
    let low = tilesTop - 8;
    if (st.scooterMode) { gearRow(pad, low - 46, w - pad, 46); low -= 54; }
    L.battery = rect(pad, low - 30, w - 2 * pad, 30); low -= 36;
    if (st.showChart && low - 58 - y > 240) { L.chart = rect(pad, low - 54, w - 2 * pad, 54); low = L.chart.y - 6; }
    L.gauge = rect(pad, y, w - 2 * pad, low - y);
  } else {
    const split = w * 0.46;
    L.gauge = rect(pad, pad, split - pad, h - 2 * pad);
    const x0 = split + pad, x1 = w - pad;
    let y = pad;
    header(x0, y, x1, 36); y += 44;
    if (st.scooterMode) { L.link = rect(x0, y, x1 - x0, 28); y += 34; gearRow(x0, y, x1, 36); y += 42; }
    const actionHeight = h < 380 ? 44 : 52;
    buttons(x0, h - pad - actionHeight, x1, actionHeight);
    grid(x0, y, x1, Math.min(80, (h - pad - actionHeight - 8 - y - 8) / 2));
  }
  if (st.navText !== null) {
    const g = L.gauge;
    L.nav = rect(g.x, g.y, g.w, 64);
    if (st.compact) { L.nav.x += g.w * 0.2; L.nav.w -= g.w * 0.4; }
    g.y += 70; g.h -= 70;
  }
  return L;
}

const over = st => st.limit > 0 && st.speed !== null && st.speed > st.limit + 0.5;
const digits = st => st.speed === null ? '--' : String(Math.round(st.shown));

function arcGauge(c, st, cx, cy, radius, thick, start, sweep, fraction) {
  const rad = a => a * Math.PI / 180;
  const stroke = (from, to, style, width) => { c.beginPath(); c.arc(cx, cy, radius, rad(from), rad(to)); c.strokeStyle = style; c.lineWidth = width; c.lineCap = 'round'; c.stroke(); };
  stroke(start, start + sweep, S.stroke, thick);
  const lit = sweep * fraction;
  if (lit < 0.5) return;
  const from = over(st) ? DANGER : S.accent, to = over(st) ? DANGER : S.accent2;
  let paint = from;
  if (c.createConicGradient) { paint = c.createConicGradient(rad(start), cx, cy); paint.addColorStop(0, from); paint.addColorStop(sweep / 360, to); paint.addColorStop(1, from); }
  c.globalAlpha = 50 / 255; stroke(start, start + lit, paint, thick * 1.8);
  c.globalAlpha = 1; stroke(start, start + lit, paint, thick);
}
function limitMark(c, st, cx, cy, radius, thick, start, sweep) {
  if (st.limit <= 0 || st.limit > st.scale) return;
  const a = (start + sweep * st.limit / st.scale) * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
  line(c, cx + cos * (radius - thick), cy + sin * (radius - thick), cx + cos * (radius + thick), cy + sin * (radius + thick), DANGER, 3.5, 'round');
}
function badge(c, text, cx, cy, size, color) {
  c.font = font('s', size);
  const half = c.measureText(text).width / 2 + size;
  slant(c, cx - half, cy - size, cx + half, cy + size, size * 0.7, mix(S.bg, color, 0.22));
  write(c, text, cx, cy + size * 0.36, size, color, 'center', 's');
}
function drawDial(c, st, g, fraction) {
  const r = Math.min(g.w / 2, g.h / 1.76) - 8;
  if (r <= 20) return;
  const cx = g.x + g.w / 2, cy = g.y + (g.h - 1.72 * r) / 2 + r, thick = r * 0.11, radius = r - thick;
  arcGauge(c, st, cx, cy, radius, thick, 135, 270, fraction);
  const inner = radius - thick - 4;
  for (let i = 0; i <= 30; i++) {
    const a = (135 + 9 * i) * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a), to = inner - (i % 5 === 0 ? 9 : 5);
    line(c, cx + cos * inner, cy + sin * inner, cx + cos * to, cy + sin * to, S.stroke, 2);
  }
  limitMark(c, st, cx, cy, radius, thick, 135, 270);
  if (st.gearName) write(c, st.gearName, cx, cy - r * 0.34, r * 0.11, S.accent, 'center', 's');
  write(c, digits(st), cx, cy + r * 0.24, r * 0.72, over(st) ? DANGER : S.text, 'center', 's', r * 1.1);
  write(c, 'KM/H', cx, cy + r * 0.45, r * 0.11, S.muted, 'center', 's');
  badge(c, st.source, cx, cy + r * 0.66, Math.max(10, r * 0.065), over(st) ? DANGER : S.accent);
}
/** Style « Barres » : la montée en puissance façon moto. */
function drawBars(c, st, g, fraction, color) {
  const barsHeight = g.h * 0.34, count = 22, width = g.w / count, bottom = g.y + 8 + barsHeight;
  for (let i = 0; i < count; i++) {
    const high = barsHeight * (0.3 + 0.7 * Math.pow(i / (count - 1), 1.6));
    const lit = i < Math.round(fraction * count) ? (i > count * 0.8 ? S.accent2 : color) : S.stroke;
    const x = g.x + i * width;
    slant(c, x, bottom - high, x + width + 2, bottom, 5, lit);
  }
  const end = g.y + g.h, room = end - bottom, size = Math.min(room * 0.78, g.w * 0.55);
  write(c, digits(st), g.x + g.w / 2, bottom + room * 0.45 + size * 0.34, size, over(st) ? DANGER : S.text, 'center', 's', g.w * 0.66);
  write(c, 'KM/H', g.x + g.w - 4, end - 8, 17, S.accent, 'right', 's');
  write(c, st.source, g.x + 4, end - 8, 11, S.muted, 'left', 's', g.w * 0.3);
}
function drawDigits(c, st, g, color, fraction) {
  const cx = g.x + g.w / 2, size = Math.min(g.h * 0.62, g.w * 0.62), end = g.y + g.h;
  write(c, digits(st), cx, g.y + g.h * 0.40 + size * 0.36, size, over(st) ? DANGER : S.text, 'center', 's', g.w * 0.92);
  badge(c, 'KM/H · ' + st.source, cx, end - 40, 12, color);
  const count = 30, left = g.x + 6, width = (g.w - 12) / count, bottom = end - 4, lit = Math.round(fraction * count);
  for (let i = 0; i < count; i++) {
    const x = left + i * width;
    slant(c, x, bottom - 16, x + width + 2, bottom, 4, i < lit ? mix(color, S.accent2, i / count) : S.stroke);
  }
}
function drawBattery(c, st, b) {
  const p = st.battery, volts = st.voltage;
  write(c, st.scooterMode ? t('BATTERIE') : t('BATTERIE ESTIMÉE'), b.x + 2, b.y + 11, 12, S.muted, 'left', 'c', b.w * 0.5);
  let value = p === null ? '--' : Math.round(p) + ' %';
  if (volts !== null) value += ' · ' + num(volts) + ' V';
  write(c, value, b.x + b.w - 2, b.y + 11, 14, S.text, 'right', 'c', b.w * 0.5);
  const lit = p === null ? 0 : Math.ceil(p / 10 - 0.05), color = p <= 20 ? DANGER : p <= 35 ? WARN : GOOD, width = b.w / 10, bottom = b.y + b.h;
  for (let i = 0; i < 10; i++) { const x = b.x + i * width; slant(c, x, bottom - 13, x + width + 1, bottom, 4, i < lit ? color : S.stroke); }
}
/** Paysage : demi-arc au centre, une case de chaque côté. */
function drawWide(c, st, g, fraction) {
  const r = Math.min(g.h / 1.25, g.w * 0.27);
  if (r <= 30) return;
  const cx = g.x + g.w / 2, cy = g.y + (g.h - 1.2 * r) / 2 + r * 0.98, thick = r * 0.11;
  arcGauge(c, st, cx, cy, r - thick, thick, 180, 180, fraction);
  limitMark(c, st, cx, cy, r - thick, thick, 180, 180);
  write(c, digits(st), cx, cy, r * 0.82, over(st) ? DANGER : S.text, 'center', 's', r * 1.2);
  write(c, 'KM/H' + (st.gearName ? ' · ' + st.gearName : ''), cx, cy + r * 0.20, r * 0.11, S.muted, 'center', 's', r * 1.6);
  const side = g.w / 2 - r - 8;
  if (side < 60) return;
  const width = Math.min(150, side), y = cy - r * 0.55;
  const card = (x, label, value, color) => {
    box(c, x, y, width, 82, S.card); box(c, x, y, 4, 82, S.accent);
    write(c, label, x + width / 2, y + 26, 12, S.muted, 'center', 'c', width - 16);
    write(c, value, x + width / 2, y + 64, 34, color, 'center', 's', width - 16);
  };
  if (st.scooterMode) {
    card(g.x, t('BATTERIE'), st.battery === null ? '--' : Math.round(st.battery) + ' %', GOOD);
    card(g.x + g.w - width, t('AUTONOMIE'), Math.round(st.range) + ' km', S.text);
  } else {
    card(g.x, t('TRAJET'), st.trip, S.text);
    card(g.x + g.w - width, t('DURÉE'), st.duration, S.text);
  }
}
function drawDash(c, st, L, w, h) {
  box(c, 0, 0, w, h, S.bg);
  const fraction = Math.max(0, Math.min(1, st.shown / st.scale)), color = over(st) ? DANGER : S.accent;
  if (L.nav) {
    const n = L.nav, cy = n.y + n.h / 2, x = n.x + 66, room = n.x + n.w - x - 10;
    rounded(c, n, 16); c.fillStyle = S.card; c.fill(); c.strokeStyle = S.accent; c.lineWidth = 1.5; c.stroke();
    arrow(c, n.x + 34, cy, st.navAngle, 20, 14, 3, 5, 18, S.accent);
    write(c, st.navDistance, x, cy - 1, 26, S.text, 'left', 'c', room);
    write(c, st.navText, x, cy + 20, 13, S.muted, 'left', 'r', room);
  }
  const gears = () => L.gears.forEach((r, i) => {
    const selected = i === st.gear;
    rounded(c, r, 3); c.fillStyle = selected ? S.accent : S.card; c.fill();
    const big = Math.min(13, r.h * 0.32), small = Math.min(9.5, r.h * 0.24), cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    write(c, st.gearNames[i], cx, cy - small * 0.15, big, selected ? S.onAccent : st.g2 ? S.text : S.muted, 'center', 'b', r.w - 6);
    write(c, st.gearMax[i] + ' km/h', cx, cy + small * 1.25, small, selected ? S.onAccent : S.muted, 'center', 'r', r.w - 6);
  });
  if (st.compact) { drawWide(c, st, L.gauge, fraction); gears(); return; }
  // En-tête
  const a = L.local, b = L.scooter, sel = st.scooterMode ? b : a, base = a.y + a.h / 2 + 5;
  slant(c, a.x, a.y, b.x + b.w, a.y + a.h, 12, S.card);
  slant(c, sel.x, sel.y, sel.x + sel.w, sel.y + sel.h, 12, S.accent);
  write(c, t('LOCAL'), a.x + a.w / 2, base, 14, st.scooterMode ? S.muted : S.onAccent, 'center', 's', a.w - 16);
  write(c, t('TROTTINETTE'), b.x + b.w / 2, base, 14, st.scooterMode ? S.onAccent : S.muted, 'center', 's', b.w - 16);
  write(c, st.phone === null ? '' : Math.round(st.phone) + '%', L.infoRight, L.infoCenter + 4, 12, S.muted, 'right', 'r', 34);
  write(c, st.clock, L.infoRight - (st.phone === null ? 0 : 40), L.infoCenter + 5.5, 15, S.text, 'right', 'b', 46);
  const bars = st.accuracy === null ? 0 : st.accuracy <= 8 ? 3 : st.accuracy <= 20 ? 2 : 1, x = L.infoRight - (st.phone === null ? 70 : 110);
  for (let i = 0; i < 3; i++) box(c, x + i * 6, L.infoCenter + 7 - (6 + 4 * i), 4, 6 + 4 * i, i < bars ? (bars === 3 ? GOOD : bars === 2 ? WARN : DANGER) : S.stroke);
  if (L.link) {
    const l = L.link, cy = l.y + l.h / 2;
    circle(c, l.x + 8, cy, 4.5, st.connected ? GOOD : WARN);
    write(c, st.linkText.toLocaleUpperCase(), l.x + 20, cy + 5, 13, S.text, 'left', 'c', l.w - 100);
    write(c, t('CHOISIR ›'), l.x + l.w - 2, cy + 5, 13, S.accent, 'right', 's', 76);
  }
  if (st.gaugeStyle === 2) drawDigits(c, st, L.gauge, color, fraction);
  else if (st.gaugeStyle === 1) drawBars(c, st, L.gauge, fraction, color);
  else drawDial(c, st, L.gauge, fraction);
  if (L.battery) drawBattery(c, st, L.battery);
  gears();
  if (L.chart) {
    const r = L.chart;
    rounded(c, r, 12); c.fillStyle = S.card; c.fill(); c.strokeStyle = S.stroke; c.lineWidth = 1; c.stroke();
    write(c, t('VITESSE · 2 DERNIÈRES MIN'), r.x + 10, r.y + 15, 9.5, S.muted, 'left', 'b', r.w - 20);
    const v = st.history;
    if (v.length >= 2) {
      const top = Math.max(20, ...v), x0 = r.x + 8, x1 = r.x + r.w - 8, y0 = r.y + r.h - 5, height = r.h - 25, step = (x1 - x0) / 119, start = x1 - step * (v.length - 1);
      c.beginPath(); v.forEach((s, i) => i ? c.lineTo(start + i * step, y0 - s / top * height) : c.moveTo(start, y0 - s / top * height));
      c.strokeStyle = S.accent; c.lineWidth = 2; c.lineCap = c.lineJoin = 'round'; c.stroke();
      c.lineTo(x1, y0); c.lineTo(start, y0); c.closePath(); c.globalAlpha = 36 / 255; c.fillStyle = S.accent; c.fill(); c.globalAlpha = 1;
    }
  }
  L.tiles.forEach((r, i) => {
    const [name, value, unit] = st.tiles[i], cx = r.x + r.w / 2, width = r.w - 14;
    box(c, r.x, r.y, r.w, r.h, S.card); box(c, r.x, r.y, 3.5, r.h, S.accent);
    write(c, name.toLocaleUpperCase(), cx, r.y + r.h * 0.27, Math.min(10.5, r.h * 0.17), S.muted, 'center', 'c', width);
    write(c, value, cx, r.y + r.h * 0.70, Math.min(29, r.h * 0.43), S.text, 'center', 's', width);
    write(c, unit, cx, r.y + r.h * 0.90, Math.min(10, r.h * 0.15), S.muted, 'center', 'r', width);
  });
  const act = (r, label, icon, background, foreground) => {
    slant(c, r.x, r.y, r.x + r.w, r.y + r.h, 16, background);
    c.font = font('s', 18);
    const width = Math.min(c.measureText(label).width, r.w - 44), px = r.x + r.w / 2 - (width + 22) / 2, y = r.y + r.h / 2;
    if (icon === 0) poly(c, [[px, y - 7], [px + 12, y], [px, y + 7]], foreground);
    else if (icon === 1) { box(c, px, y - 7, 4, 14, foreground); box(c, px + 8, y - 7, 4, 14, foreground); }
    else box(c, px, y - 6, 12, 12, foreground);
    write(c, label, px + 22, y + 6.5, 18, foreground, 'left', 's', width);
  };
  if (!st.recording) act(L.main, 'GO', 0, S.accent, S.onAccent);
  else {
    if (st.recording === 1) act(L.main, t('PAUSE'), 1, S.card, S.text); else act(L.main, t('REPRENDRE'), 0, S.accent, S.onAccent);
    act(L.end, t('TERMINER'), 2, DANGER, '#FFFFFF');
  }
}

/* ---------- Barre de navigation ---------- */
function navIcon(canvas, which, color) {
  const c = sized(canvas, 34, 34), x = 17, y = 14;
  c.strokeStyle = c.fillStyle = color; c.lineWidth = 2; c.lineCap = c.lineJoin = 'round';
  const arc = (cx, cy, r, a, b) => { c.beginPath(); c.arc(cx, cy, r, a * Math.PI / 180, b * Math.PI / 180); c.stroke(); };
  if (which === 0) { arc(x, y + 2, 10, 150, 390); line(c, x, y + 2, x + 5, y - 3, color, 2, 'round'); }
  else if (which === 1) { arc(x, y - 3, 6.5, 0, 360); c.beginPath(); c.moveTo(x - 5, y + 1); c.lineTo(x, y + 9); c.lineTo(x + 5, y + 1); c.stroke(); }
  else if (which === 2) {
    arc(x - 7, y + 6, 2.5, 0, 360); arc(x + 7, y - 6, 2.5, 0, 360);
    c.beginPath(); c.moveTo(x - 4, y + 6); c.bezierCurveTo(x + 10, y + 6, x - 10, y - 6, x + 4, y - 6); c.stroke();
  } else if (which === 3) { arc(x, y - 4, 5, 0, 360); arc(x, y + 11, 8.5, 180, 360); }
  else[-3, 5, -1].forEach((knob, i) => { const ly = y + (i - 1) * 7; line(c, x - 9, ly, x + 9, ly, color, 2, 'round'); circle(c, x + knob, ly, 3, color); });
}

/* ---------- Carte : virage à venir, vitesse et arrivée ---------- */
function drawHud(canvas, w, h, hud) {
  const c = sized(canvas, w, h), pad = 14, radius = 52, cx = pad + radius, cy = h - pad - radius;
  circle(c, cx, cy, radius, S.bg, S.accent, 3);
  write(c, hud.speed, cx, cy + 10, 46, S.text, 'center', 's', radius * 1.6);
  write(c, 'KM/H', cx, cy + 32, 11, S.muted, 'center', 's');
  const credit = t('© les contributeurs OpenStreetMap');
  c.font = font('s', 9);
  const cw = c.measureText(credit).width;
  box(c, w - cw - 10, h - 13, cw + 10, 13, mix(S.bg, S.card, 0.5));
  write(c, credit, w - 5, h - 3.5, 9, S.text, 'right', 's');
  if (hud.turnText === null) return null;
  const card = r => { rounded(c, r, 8); c.fillStyle = S.card; c.fill(); };
  const turn = rect(pad, pad, Math.min(w - 2 * pad, 460), 90);
  card(turn); rounded(c, turn, 8); c.strokeStyle = S.accent; c.lineWidth = 1.5; c.stroke();
  const ay = turn.y + 45, x = turn.x + 82;
  arrow(c, turn.x + 42, ay, hud.turnAngle, 26, 18, 4, 6, 24, S.accent);
  write(c, hud.turnDistance, x, ay + 2, 34, S.text, 'left', 's', turn.x + turn.w - x - 12);
  write(c, hud.turnText, x, ay + 28, 14, S.muted, 'left', 's', turn.x + turn.w - x - 12);
  const from = cx + radius + 12, info = rect(from, h - pad - 104, Math.min(w - pad - from, 300), 104);
  card(info);
  const tx = info.x + 14, room = info.w - 24;
  write(c, hud.arrival, tx, info.y + 28, 19, S.text, 'left', 's', room);
  write(c, hud.left, tx, info.y + 50, 13, S.muted, 'left', 's', room);
  write(c, hud.verdict, tx, info.y + 72, 13, hud.verdictColor, 'left', 's', room);
  write(c, t('TOUCHE ICI POUR ARRÊTER'), tx, info.y + 94, 11, S.accent, 'left', 's', room);
  return info;
}

/* ---------- Tracé et courbe d'un trajet ---------- */
/** Un canvas qui se dessine dès qu'il est affiché. */
function drawing(height, draw) {
  const canvas = document.createElement('canvas');
  canvas.className = 'drawing'; canvas.style.height = height + 'px';
  requestAnimationFrame(() => { const w = canvas.clientWidth; if (w) draw(sized(canvas, w, height), w, height); });
  return canvas;
}
/** points : [latitude, longitude, heure] */
const track = (points, height = 240) => drawing(height, (c, w, h) => {
  rounded(c, rect(0, 0, w, h), 16); c.fillStyle = S.card; c.fill();
  if (points.length < 2) return write(c, t('Le tracé du trajet apparaîtra ici'), w / 2, h / 2, 14, S.muted, 'center');
  const lats = points.map(p => p[0]), lons = points.map(p => p[1]);
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2, midLon = (Math.min(...lons) + Math.max(...lons)) / 2, squeeze = Math.cos(midLat * Math.PI / 180);
  const scale = Math.min((w - 40) / Math.max((Math.max(...lons) - Math.min(...lons)) * squeeze, 0.0004), (h - 40) / Math.max(Math.max(...lats) - Math.min(...lats), 0.0004));
  const xy = points.map(p => [w / 2 + (p[1] - midLon) * squeeze * scale, h / 2 - (p[0] - midLat) * scale]);
  c.beginPath(); xy.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]));
  c.strokeStyle = S.accent; c.lineWidth = 4; c.lineCap = c.lineJoin = 'round'; c.stroke();
  circle(c, xy[0][0], xy[0][1], 6, GOOD); circle(c, xy[xy.length - 1][0], xy[xy.length - 1][1], 6, DANGER);
});
const chart = points => drawing(180, (c, w, h) => {
  rounded(c, rect(0, 0, w, h), 16); c.fillStyle = S.card; c.fill();
  const v = [];
  for (let i = 1; i < points.length; i++) { const dt = points[i][2] - points[i - 1][2]; if (dt > 0 && dt < 20000) v.push([points[i][2], Math.min(120, meters(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]) * 3600 / dt)]); }
  if (v.length < 2) return;
  const top = Math.ceil(Math.max(10, ...v.map(p => p[1])) / 10) * 10, x0 = 34, x1 = w - 10, y0 = h - 12, height = h - 24;
  for (let s = 0; s <= top; s += 10) { const y = y0 - s / top * height; write(c, String(s), x0 - 6, y + 3.5, 10, S.muted, 'right'); box(c, x0, y, x1 - x0, 1, S.stroke); }
  const start = v[0][0], span = Math.max(1, v[v.length - 1][0] - start);
  c.beginPath(); v.forEach((p, i) => { const x = x0 + (x1 - x0) * (p[0] - start) / span, y = y0 - p[1] / top * height; if (i) c.lineTo(x, y); else c.moveTo(x, y); });
  c.strokeStyle = S.accent; c.lineWidth = 2; c.lineJoin = 'round'; c.stroke();
});

/* ---------- Trottinettes : photos et dessins ---------- */
const SEAT = 1, OFFROAD = 2, SPRINGS = 4, ORANGE = '#FF8A1F', RED = '#E5484D', YELLOW = '#F5C518', TEAL = '#21C7A8', BLUE = '#4C8DFF';
const MODELS = [['G2', 13, SPRINGS, ORANGE], ['G2 Pro', 12, SPRINGS, RED], ['G2 Max', 13, SPRINGS | OFFROAD, YELLOW], ['G2 Master', 14, SPRINGS | OFFROAD, RED], ['G2 Ultra', 13, SPRINGS | OFFROAD, ORANGE],
  ['G3', 14, SPRINGS | OFFROAD, BLUE], ['G3 Pro', 14, SPRINGS | OFFROAD, ORANGE], ['G4', 15, SPRINGS | OFFROAD, ORANGE], ['G4 Max', 16, SPRINGS | OFFROAD, RED], ['M4', 12, SEAT | SPRINGS, TEAL], ['M4 Pro', 12, SEAT | SPRINGS, BLUE],
  ['M4 Max', 13, SPRINGS, YELLOW], ['M5 Pro', 14, SPRINGS | OFFROAD, TEAL], ['T3', 14, SPRINGS | OFFROAD, YELLOW], ['C1', 14, SEAT | SPRINGS, BLUE], ['C1 Pro', 15, SEAT | SPRINGS, ORANGE], ['A1', 11, SEAT, TEAL],
  ['S1 Pro', 9, 0, BLUE], ['S1 Max', 9, 0, TEAL], ['S3 Pro', 9, 0, YELLOW], ['HX', 9, 0, ORANGE]];
const PHOTOS = ['G2', 'G2 Pro', 'G2 Max', 'G2 Master', 'G2 Ultra', 'G4'];
function scooterPicture(name, height, width) {
  if (PHOTOS.includes(name)) {
    const img = document.createElement('img');
    img.src = 'img/photo_' + name.toLowerCase().replace(/ /g, '_') + '.jpg';
    img.className = 'photo'; img.alt = ''; img.style.height = height + 'px';
    if (width) img.style.width = width + 'px';
    return img;
  }
  const [, r, flags, color] = MODELS.find(m => m[0] === name) || MODELS[0];
  const canvas = drawing(height, (c, w, h) => {
    const u = Math.min(w, h) / 100, x = (w - 100 * u) / 2, y = (h - 100 * u) / 2, axle = 88 - r, rear = 6 + r, front = 94 - r, deck = axle - 4;
    const seg = (x0, y0, x1, y1, ink, size) => line(c, x + x0 * u, y + y0 * u, x + x1 * u, y + y1 * u, ink, size * u, 'round');
    for (const wheel of [rear, front]) circle(c, x + wheel * u, y + axle * u, (r - 3) * u, null, S.text, (flags & OFFROAD ? 7 : 5) * u);
    seg(front, axle, front - 14, 16, S.text, 5); seg(front - 22, 16, front - 7, 14, S.text, 6);
    seg(rear + 4, deck, front - 12, deck, color, 8); seg(front - 12, deck, front - 6, axle - r, color, 4); seg(rear + 4, deck, rear, axle, color, 4);
    if (flags & SPRINGS) { seg(front - 4, axle - 3, front - 9, axle - r - 3, color, 3); seg(rear + 2, axle - 3, rear + 10, deck - 8, color, 3); }
    if (flags & SEAT) { seg(rear + 14, deck, rear + 10, 46, S.text, 4); seg(rear + 2, 45, rear + 19, 45, S.text, 8); }
  });
  if (width) canvas.style.width = width + 'px';
  return canvas;
}
