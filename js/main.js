import { CONTINENTS, TERRITORIES, SEA_ROUTES } from './map-data.js?v=5';
import * as E from './engine.js?v=5';
import * as AI from './ai.js?v=5';

const COLORS = [
  { name: 'Blue', hex: '#3b82f6' }, { name: 'Red', hex: '#ef4444' }, { name: 'Green', hex: '#22c55e' },
  { name: 'Yellow', hex: '#eab308' }, { name: 'Purple', hex: '#a855f7' }, { name: 'Orange', hex: '#f97316' },
];
const LEADERS = ['Elizabeth I', 'Washington', 'Genghis Khan', 'Catherine', 'Isabella', 'Bismarck', 'Cleopatra'];
const CARD_GLYPH = { infantry: '⚔', cavalry: '♞', artillery: '✸', wild: '★' };
const CONT_COLOR = { north_america: '#d9a441', south_america: '#d0654a', europe: '#5b8fd0', africa: '#c98a3a', asia: '#4fa36b', australia: '#a06cc0' };
const SAVE_KEY = 'risk-save-v2';
const HUMAN = 0;
// Where each army token sits, offset from the original label anchor; a few hand nudges.
const NUDGE = {
  eastern_australia: [4, -4], western_australia: [-4, 0], kamchatka: [0, 4], greenland: [0, 0], japan: [0, 2],
  madagascar: [0, -2], iceland: [0, 2], uk: [0, 2], indonesia: [0, 0], new_guinea: [0, 2],
};

const $ = s => document.querySelector(s);
const svg = $('#map'), lands = $('#lands'), tokens = $('#tokens');
const el = {}, tok = {};

let g = null;
let speed = 1;
let ui = freshUI();
let aiRunning = false, skipAI = false, aiFocus = null;
let setupChoice = { color: 0, opponents: 3 };

function freshUI() {
  return { sel: null, target: null, amount: 1, dice: 3, fortTo: null, fortN: 1, occN: null, showRoll: null };
}

// ---------- Map construction ----------

const pos = {};
function buildMap() {
  const NS = 'http://www.w3.org/2000/svg';
  const routes = $('#routes');
  for (const d of SEA_ROUTES) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    routes.append(p);
  }
  for (const t of TERRITORIES) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', t.d);
    p.setAttribute('class', 'land');
    p.dataset.id = t.id;
    lands.append(p);
    el[t.id] = p;
  }
  for (const t of TERRITORIES) {
    const [nx, ny] = NUDGE[t.id] || [0, 0];
    pos[t.id] = [t.label[0] + 7 + nx, t.label[1] - 6 + ny];
    const grp = document.createElementNS(NS, 'g');
    grp.setAttribute('class', 'token');
    grp.setAttribute('transform', `translate(${pos[t.id][0]} ${pos[t.id][1]})`);
    grp.innerHTML = '<circle r="8"/><text></text>';
    tokens.append(grp);
    tok[t.id] = grp;
  }
  const b = lands.getBBox();
  const pad = 14;
  base = { x: b.x - pad, y: b.y - pad, w: b.width + pad * 2, h: b.height + pad * 2 };
  const sea = $('#sea-rect');
  Object.entries({ x: base.x - 2000, y: base.y - 2000, width: base.w + 4000, height: base.h + 4000 }).forEach(([k, v]) => sea.setAttribute(k, v));
  vb = { ...base };
  setViewBox();
  $('#board').style.setProperty('--map-ar', (base.w / base.h).toFixed(3));
}

// ---------- Pan & zoom ----------

let base, vb;
function setViewBox() {
  svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  $('#board').classList.toggle('zoomed', vb.w < base.w * 0.98);
  scaleTokens();
}
// Keep army tokens readable on small screens: never smaller than ~16px across on screen.
let tokenScale = 1;
function scaleTokens() {
  const r = svg.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const unitsPerPx = Math.max(vb.w / r.width, vb.h / r.height);
  const s = Math.max(1, unitsPerPx * 1.05);
  if (Math.abs(s - tokenScale) < 0.01) return;
  tokenScale = s;
  for (const id in tok) tok[id].setAttribute('transform', `translate(${pos[id][0]} ${pos[id][1]}) scale(${s.toFixed(3)})`);
}
new ResizeObserver(() => scaleTokens()).observe(document.querySelector('#board'));
function toSvg(cx, cy) {
  const pt = svg.createSVGPoint(); pt.x = cx; pt.y = cy;
  return pt.matrixTransform(svg.getScreenCTM().inverse());
}
function zoomAt(cx, cy, factor) {
  const p = toSvg(cx, cy);
  const w = Math.min(base.w, Math.max(base.w / 6, vb.w / factor));
  const k = w / vb.w;
  vb = { x: p.x - (p.x - vb.x) * k, y: p.y - (p.y - vb.y) * k, w, h: vb.h * k };
  clampView(); setViewBox();
}
function clampView() {
  const mx = base.w * 0.25, my = base.h * 0.25;
  vb.x = Math.min(base.x + base.w - vb.w + mx, Math.max(base.x - mx, vb.x));
  vb.y = Math.min(base.y + base.h - vb.h + my, Math.max(base.y - my, vb.y));
}
function resetView() { vb = { ...base }; setViewBox(); }

const pointers = new Map();
let drag = null;
svg.addEventListener('pointerdown', e => {
  svg.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) drag = { x: e.clientX, y: e.clientY, moved: false, target: e.target };
  else drag && (drag.moved = true);
});
svg.addEventListener('pointermove', e => {
  if (!pointers.has(e.pointerId)) return hover(e);
  const prev = pointers.get(e.pointerId);
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d0 = Math.hypot(a.x - b.x, a.y - b.y);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const [c, d] = [...pointers.values()];
    const d1 = Math.hypot(c.x - d.x, c.y - d.y);
    if (d0 > 0) zoomAt((c.x + d.x) / 2, (c.y + d.y) / 2, d1 / d0);
    return;
  }
  if (!drag) return;
  if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
  drag.moved = true;
  svg.classList.add('dragging');
  const p0 = toSvg(prev.x, prev.y), p1 = toSvg(e.clientX, e.clientY);
  vb.x -= p1.x - p0.x; vb.y -= p1.y - p0.y;
  clampView(); setViewBox();
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  hideTip();
});
function endPointer(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (pointers.size === 0) {
    svg.classList.remove('dragging');
    if (drag && !drag.moved && e.type === 'pointerup') {
      const id = drag.target?.dataset?.id;
      if (id) onTerritory(id, e);
    }
    drag = null;
  }
}
svg.addEventListener('pointerup', endPointer);
svg.addEventListener('pointercancel', endPointer);
svg.addEventListener('pointerleave', hideTip);
svg.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
const boardRect = () => $('#board').getBoundingClientRect();
$('#zoom-in').onclick = () => { const r = boardRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1.4); };
$('#zoom-out').onclick = () => { const r = boardRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1 / 1.4); };
$('#zoom-reset').onclick = resetView;

// ---------- Tooltip ----------

const tip = $('#tooltip');
function hover(e) {
  if (e.pointerType !== 'mouse' || !g) return;
  const id = e.target?.dataset?.id;
  if (!id) return hideTip();
  const t = E.T[id], p = g.players[g.owner[id]];
  const r = boardRect();
  tip.innerHTML = `<b>${t.name}</b><span class="c">${CONTINENTS.find(c => c.id === t.continent).name}</span> · <span style="color:${p.color}">${p.name}</span> · ${g.armies[id]} armies`;
  tip.style.left = e.clientX - r.left + 'px';
  tip.style.top = e.clientY - r.top + 'px';
  tip.hidden = false;
}
function hideTip() { tip.hidden = true; }

let toastTimer;
function toast(msg, color) {
  const t = $('#toast');
  t.textContent = msg;
  t.style.borderLeftColor = color || 'var(--accent)';
  t.hidden = false;
  t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2200);
}

// ---------- Rendering ----------

const human = () => g.players[HUMAN];
const myTurn = () => g && g.current === HUMAN && g.phase !== 'gameover' && !aiRunning;
const prevArmies = {};

function renderMap() {
  const me = myTurn();
  const reach = me && g.phase === 'fortify' && ui.sel ? E.reachable(g, ui.sel) : null;
  for (const t of TERRITORIES) {
    const id = t.id, p = g.players[g.owner[id]], node = el[id];
    node.style.fill = p.color;
    let dim = false, target = false;
    if (me && g.phase === 'attack' && ui.sel && !g.occupy) {
      target = E.canAttack(g, ui.sel, id);
      dim = id !== ui.sel && !target;
    }
    if (reach) { target = reach.has(id); dim = id !== ui.sel && !target; }
    if (g.occupy && g.current === HUMAN) { dim = id !== g.occupy.from && id !== g.occupy.to; }
    if (ui.hoverContinent) dim = t.continent !== ui.hoverContinent;
    node.classList.toggle('sel', id === ui.sel || id === ui.target || id === ui.fortTo || (aiFocus && (id === aiFocus.from || id === aiFocus.to)));
    node.classList.toggle('target', target && id !== ui.target && id !== ui.fortTo);
    node.classList.toggle('dim', dim);

    const n = g.armies[id], tk = tok[id];
    tk.querySelector('text').textContent = n;
    const c = tk.querySelector('circle');
    c.setAttribute('r', n >= 100 ? 11 : n >= 10 ? 9.5 : 8);
    c.style.stroke = p.color;
    if (prevArmies[id] !== undefined && prevArmies[id] !== n) {
      tk.classList.remove('bump'); void tk.getBBox(); tk.classList.add('bump');
      if (!skipAI) floatNum(id, n - prevArmies[id]);
    }
    prevArmies[id] = n;
  }
}

// ---------- Map effects: floating +/- numbers and move arrows ----------

const NS = 'http://www.w3.org/2000/svg';
const fx = $('#fx');
function floatNum(id, delta) {
  const s = tokenScale, [x, y] = pos[id];
  const t = document.createElementNS(NS, 'text');
  t.setAttribute('class', 'float ' + (delta > 0 ? 'up' : 'down'));
  t.setAttribute('x', x + 9 * s); t.setAttribute('y', y - 7 * s);
  t.style.fontSize = 11 * s + 'px';
  t.style.setProperty('--rise', -16 * s + 'px');
  t.textContent = (delta > 0 ? '+' : '−') + Math.abs(delta);
  fx.append(t);
  setTimeout(() => t.remove(), 1500);
}
let arrowEls = [];
function clearArrow() { arrowEls.forEach(e => e.remove()); arrowEls = []; }
function drawArrow(from, to, color) {
  clearArrow();
  const s = tokenScale, r = 10 * s;
  let [x1, y1] = pos[from], [x2, y2] = pos[to];
  const segs = [];
  if (Math.abs(x2 - x1) > base.w / 2) {            // Alaska <-> Kamchatka wraps around the world
    const dir = x2 > x1 ? -1 : 1;
    segs.push([x1, y1, x1 + dir * 40 * s, y1, false], [x2 - dir * 40 * s, y2, x2, y2, true]);
  } else segs.push([x1, y1, x2, y2, true]);
  for (const [ax, ay, bx, by, head] of segs) {
    const len = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / len, uy = (by - ay) / len;
    const sx = ax + ux * r * 0.9, sy = ay + uy * r * 0.9;
    const ex = head ? bx - ux * r * 1.1 : bx, ey = head ? by - uy * r * 1.1 : by;
    for (const cls of ['arrow-shadow', 'arrow']) {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', `M${sx} ${sy} L${ex} ${ey}`);
      p.setAttribute('class', cls);
      p.style.strokeWidth = (cls === 'arrow' ? 2.6 : 5.5) * s + 'px';
      if (cls === 'arrow') { p.style.stroke = color; p.style.setProperty('--dash', 6 * s); }
      fx.append(p); arrowEls.push(p);
    }
    if (head) {
      const h = 7 * s, px = -uy, py = ux;
      const tip = `M${ex + ux * h * 0.6} ${ey + uy * h * 0.6} L${ex - ux * h + px * h * 0.7} ${ey - uy * h + py * h * 0.7} L${ex - ux * h - px * h * 0.7} ${ey - uy * h - py * h * 0.7}Z`;
      const a = document.createElementNS(NS, 'path');
      a.setAttribute('d', tip); a.setAttribute('class', 'arrow-head'); a.style.fill = color;
      a.style.strokeWidth = 1.5 * s + 'px';
      fx.append(a); arrowEls.push(a);
    }
  }
}

function flash(id) {
  const n = el[id];
  n.classList.remove('hit'); void n.getBBox(); n.classList.add('hit');
}

function renderPhases() {
  const order = ['reinforce', 'attack', 'fortify'];
  const i = order.indexOf(g.phase);
  document.querySelectorAll('#phases li').forEach((li, k) => {
    li.classList.toggle('on', k === i);
    li.classList.toggle('done', i > -1 && k < i);
  });
  document.documentElement.style.setProperty('--accent', E.cur(g).color);
  $('#turn').textContent = g.phase === 'setup' ? 'Opening placement' : `Round ${g.turn}`;
}

function renderPlayers() {
  const total = E.IDS.reduce((s, id) => s + g.armies[id], 0);
  $('#players').innerHTML = g.players.map(p => {
    const terr = E.owned(g, p.id).length, arm = E.armiesOf(g, p.id);
    return `<li class="${p.id === g.current ? 'now' : ''} ${p.alive ? '' : 'out'}">
      <span class="dot" style="background:${p.color}"></span>
      <span class="pname">${esc(p.name)}${p.human ? ' (you)' : ''}</span>
      <span class="pincome" title="Income next turn">+${p.alive ? E.income(g, p.id) : 0}</span>
      <span class="pstats"><span>${plural(terr, 'territory', 'territories')}</span><span>${plural(arm, 'army', 'armies')}</span><span>${plural(p.cards.length, 'card')}</span></span>
      <span class="pbar"><i style="width:${(arm / total) * 100}%;background:${p.color}"></i></span>
    </li>`;
  }).join('');
}

function renderContinents() {
  $('#continents').innerHTML = CONTINENTS.map(c => {
    const counts = {};
    c.territories.forEach(id => { counts[g.owner[id]] = (counts[g.owner[id]] || 0) + 1; });
    const holder = Object.keys(counts).length === 1 ? g.players[+Object.keys(counts)[0]] : null;
    const bars = Object.entries(counts).sort((a, b) => b[1] - a[1])
      .map(([pid, n]) => `<i style="width:${(n / c.territories.length) * 100}%;background:${g.players[pid].color}"></i>`).join('');
    const mine = counts[HUMAN] || 0;
    return `<li data-c="${c.id}">
      <span class="cname">${c.name}</span><span class="bonus">+${c.bonus}</span>
      <span class="shares">${bars}</span>
      <span class="held">${holder ? `Held by <b style="color:${holder.color}">${esc(holder.name)}</b>` : `You hold ${mine} of ${c.territories.length}`}</span>
    </li>`;
  }).join('');
}

function renderAction() {
  const box = $('#action');
  const p = E.cur(g);
  const head = `<div class="who"><span class="dot" style="background:${p.color}"></span><span class="name">${esc(p.name)}</span><span class="tag">${phaseName()}</span></div>`;

  if (g.phase === 'gameover') { box.innerHTML = head + `<p class="hint">Game over.</p>`; return; }

  if (!myTurn()) {
    box.innerHTML = head + `<p class="hint">${aiHint()}</p>${rollHTML()}
      <div class="row"><button class="btn ghost" id="skip">${skipAI ? 'Skipping…' : 'Skip to my turn'}</button></div>`;
    $('#skip').onclick = () => { skipAI = true; renderAction(); };
    return;
  }

  const res = g.reserve[HUMAN] || 0;
  const amountSeg = `<div class="seg" id="amount">${[1, 5, 'All'].map(v => `<button data-v="${v}" class="${ui.amount === v ? 'on' : ''}">${v === 'All' ? 'All' : '+' + v}</button>`).join('')}</div>`;

  if (g.phase === 'setup') {
    box.innerHTML = head + `<div class="stat-row"><span class="big-num">${res}</span><small>armies to place</small><button class="btn push" id="auto">Auto-place</button></div>
      <p class="hint">Tap your territories to station your starting armies.</p>${amountSeg}`;
    bindAmount();
    $('#auto').onclick = () => { AI.placeSetupAI(g); afterSetupPlace(); };
    return;
  }

  if (g.phase === 'reinforce') {
    const cards = human().cards.length, forced = E.mustTrade(g), hasSet = !!E.bestSet(g, HUMAN);
    box.innerHTML = head + `<div class="stat-row"><span class="big-num">${res}</span><small>reinforcements</small>${res ? '<button class="btn push" id="auto">Auto-place</button>' : ''}</div>
      <p class="hint">${forced ? 'You hold 5+ cards and must trade a set first.' : res ? 'Tap your territories to place armies.' : 'All placed. Trade another set or start attacking.'}</p>
      ${res ? amountSeg : ''}
      <div class="row">
        <button class="btn badge ${forced ? 'warn' : ''}" id="cards" ${cards ? `data-n="${cards}"` : ''}>Cards</button>
        ${res ? '' : `<button class="btn primary" id="go-attack" ${forced ? 'disabled' : ''}>Attack ›</button>`}
      </div>`;
    bindAmount();
    $('#cards').onclick = openCards;
    if ($('#auto')) $('#auto').onclick = autoReinforce;
    if ($('#go-attack')) $('#go-attack').onclick = () => { E.endReinforce(g); ui = { ...freshUI(), amount: ui.amount }; render(); };
    if (!res && !forced && !hasSet && E.endReinforce(g)) { render(); }
    return;
  }

  if (g.phase === 'attack' && g.occupy) {
    const { from, to, min } = g.occupy, max = g.armies[from] - 1;
    if (ui.occN == null || ui.occN < min || ui.occN > max) ui.occN = max;
    box.innerHTML = head + `<p class="hint">You took <b>${E.T[to].name}</b>. Move armies in from ${E.T[from].name}.</p>
      ${rollHTML()}
      <div class="stat-row"><span class="slider-val" id="occ-v">${ui.occN}</span><small>of ${max} (min ${min})</small></div>
      ${min < max ? `<input type="range" id="occ" min="${min}" max="${max}" value="${ui.occN}">` : ''}
      <div class="row"><button class="btn primary" id="occ-go">Move in</button></div>`;
    const r = $('#occ');
    if (r) r.oninput = () => { ui.occN = +r.value; $('#occ-v').textContent = r.value; };
    $('#occ-go').onclick = () => {
      E.occupy(g, ui.occN); ui.occN = null;
      ui.sel = canStillAttack(ui.target) ? ui.target : canStillAttack(ui.sel) ? ui.sel : null; ui.target = null;
      save(); render(); checkEnd();
    };
    return;
  }

  if (g.phase === 'attack') {
    const mustCards = human().cards.length >= 6;
    let body;
    if (mustCards) {
      body = `<p class="hint">You captured cards and hold 6 or more. Trade down before continuing.</p>
        <div class="row"><button class="btn primary warn" id="cards">Trade cards</button></div>`;
    } else if (ui.sel && ui.target && E.canAttack(g, ui.sel, ui.target)) {
      const maxD = E.maxAttackDice(g, ui.sel);
      ui.dice = Math.min(ui.dice, maxD) || maxD;
      const def = g.players[g.owner[ui.target]];
      body = `<div class="matchup">
          <div class="side-box"><b>${E.T[ui.sel].name}</b><span style="color:${p.color}">${g.armies[ui.sel]}</span></div>
          <span class="vs">vs</span>
          <div class="side-box"><b>${E.T[ui.target].name}</b><span style="color:${def.color}">${g.armies[ui.target]}</span></div>
        </div>
        ${rollHTML()}
        <div class="seg" id="dice">${[1, 2, 3].map(n => `<button data-v="${n}" ${n > maxD ? 'disabled' : ''} class="${ui.dice === n ? 'on' : ''}">${n} ${n === 1 ? 'die' : 'dice'}</button>`).join('')}</div>
        <div class="row">
          <button class="btn danger" id="roll">Roll</button>
          <button class="btn" id="blitz" title="Keep rolling until it falls or you're down to 1">Blitz</button>
        </div>
        <div class="row"><button class="btn ghost" id="cancel">Change target</button></div>`;
    } else {
      body = `<p class="hint">${ui.sel ? `Attacking from <b>${E.T[ui.sel].name}</b>. Tap a highlighted enemy.` : 'Tap one of your territories with 2+ armies to attack from.'}</p>${rollHTML()}`;
    }
    box.innerHTML = head + body + (mustCards ? '' : `<div class="row"><button class="btn primary" id="to-fortify">End attacks ›</button></div>`);
    if ($('#cards')) $('#cards').onclick = openCards;
    if ($('#dice')) $('#dice').onclick = e => { const v = +e.target.dataset.v; if (v) { ui.dice = v; renderAction(); } };
    if ($('#roll')) $('#roll').onclick = () => humanRoll(false);
    if ($('#blitz')) $('#blitz').onclick = () => humanRoll(true);
    if ($('#cancel')) $('#cancel').onclick = () => { ui.target = null; ui.showRoll = null; render(); };
    if ($('#to-fortify')) $('#to-fortify').onclick = () => { if (E.endAttack(g)) { ui = { ...freshUI(), amount: ui.amount }; render(); } };
    return;
  }

  if (g.phase === 'fortify') {
    let body;
    if (ui.sel && ui.fortTo) {
      const max = g.armies[ui.sel] - 1;
      ui.fortN = Math.min(Math.max(1, ui.fortN), max);
      body = `<p class="hint">Move from <b>${E.T[ui.sel].name}</b> to <b>${E.T[ui.fortTo].name}</b>.</p>
        <div class="stat-row"><span class="slider-val" id="fort-v">${ui.fortN}</span><small>of ${max}</small></div>
        ${max > 1 ? `<input type="range" id="fort" min="1" max="${max}" value="${ui.fortN}">` : ''}
        <div class="row"><button class="btn ghost" id="fort-cancel">Back</button><button class="btn primary" id="fort-go">Move &amp; end turn</button></div>`;
    } else {
      body = `<p class="hint">${ui.sel ? `Moving from <b>${E.T[ui.sel].name}</b>. Tap a highlighted territory.` : 'Optionally move armies once between connected territories you own.'}</p>`;
    }
    box.innerHTML = head + body + `<div class="row"><button class="btn ${ui.fortTo ? '' : 'primary'}" id="end-turn">End turn</button></div>`;
    const r = $('#fort');
    if (r) r.oninput = () => { ui.fortN = +r.value; $('#fort-v').textContent = r.value; };
    if ($('#fort-go')) $('#fort-go').onclick = () => { E.fortify(g, ui.sel, ui.fortTo, ui.fortN); afterHumanTurn(); };
    if ($('#fort-cancel')) $('#fort-cancel').onclick = () => { ui.fortTo = null; render(); };
    $('#end-turn').onclick = () => { E.endTurn(g); afterHumanTurn(); };
  }
}

function bindAmount() {
  const seg = $('#amount');
  if (seg) seg.onclick = e => { const v = e.target.dataset.v; if (v) { ui.amount = v === 'All' ? 'All' : +v; renderAction(); } };
}

function rollHTML() {
  const r = ui.showRoll;
  if (!r) return '';
  const pair = Math.min(r.att.length, r.def.length);
  const att = r.att.map((v, i) => `<span class="die att ${i < pair && v <= r.def[i] ? 'lost' : ''}">${v}</span>`).join('');
  const def = r.def.map((v, i) => `<span class="die def ${i < pair && r.att[i] > v ? 'lost' : ''}">${v}</span>`).join('');
  return `<div class="die-row"><div class="dice">${att}</div><small>${r.summary}</small><div class="dice">${def}</div></div>`;
}

function phaseName() {
  return { setup: 'Opening placement', reinforce: 'Reinforce', attack: g.occupy ? 'Occupy' : 'Attack', fortify: 'Fortify', gameover: 'Game over' }[g.phase];
}

function aiHint() {
  const p = E.cur(g);
  if (g.phase === 'setup') return `${esc(p.name)} is stationing armies…`;
  if (g.phase === 'reinforce') return `${esc(p.name)} is reinforcing.`;
  if (g.phase === 'attack') return `${esc(p.name)} is on the attack.`;
  return `${esc(p.name)} is regrouping.`;
}

function render() {
  if (!g) return;
  renderPhases(); renderMap(); renderAction(); renderPlayers(); renderContinents();
}

// ---------- Human input ----------

const amountNow = () => (ui.amount === 'All' ? Infinity : ui.amount);

function onTerritory(id) {
  if (!myTurn()) return;
  const mine = g.owner[id] === HUMAN;

  if (g.phase === 'setup') {
    if (!mine) return toast('Place armies on your own territories');
    E.placeSetup(g, id, amountNow());
    afterSetupPlace();
    return;
  }
  if (g.phase === 'reinforce') {
    if (E.mustTrade(g)) { openCards(); return; }
    if (!mine) return toast('Reinforce your own territories');
    if (!E.reinforce(g, id, amountNow())) return;
    save(); render();
    return;
  }
  if (g.phase === 'attack') {
    if (g.occupy) return;
    if (human().cards.length >= 6) return openCards();
    if (mine) {
      if (g.armies[id] < 2) return toast('Need at least 2 armies to attack');
      if (!E.T[id].adj.some(n => g.owner[n] !== HUMAN)) return toast('No enemies next to ' + E.T[id].name);
      ui.sel = ui.sel === id ? null : id; ui.target = null; ui.showRoll = null;
    } else if (ui.sel) {
      if (!E.canAttack(g, ui.sel, id)) return toast(`${E.T[id].name} doesn't border ${E.T[ui.sel].name}`);
      ui.target = id; ui.showRoll = null;
    } else return toast('First pick one of your territories to attack from');
    render();
    return;
  }
  if (g.phase === 'fortify') {
    if (!mine) return toast('Move armies between your own territories');
    if (ui.sel && id !== ui.sel && E.reachable(g, ui.sel).has(id)) { ui.fortTo = id; ui.fortN = g.armies[ui.sel] - 1; }
    else if (id === ui.sel) { ui.sel = null; ui.fortTo = null; }
    else if (g.armies[id] < 2) return toast('Need at least 2 armies to move from here');
    else { ui.sel = id; ui.fortTo = null; }
    render();
  }
}

function afterSetupPlace() {
  save();
  if (g.reserve[HUMAN] === 0) { E.endSetupPass(g); runAI(); }
  else render();
}

function autoReinforce() {
  while ((g.reserve[HUMAN] || 0) > 0) {
    const a = AI.nextAction(g);
    if (a?.type !== 'place') break;
    E.reinforce(g, a.id, a.n);
  }
  save(); render();
}

function canStillAttack(id) { return id && E.canAttackFrom(g, id); }

function describe(r) {
  if (r.conquered) return 'Captured!';
  return [r.defLoss && `defender −${r.defLoss}`, r.attLoss && `attacker −${r.attLoss}`].filter(Boolean).join(' · ');
}

function humanRoll(blitz) {
  const from = ui.sel, to = ui.target;
  const rolls = blitz ? E.blitz(g, from, to) : [E.attack(g, from, to, ui.dice)];
  const last = rolls[rolls.length - 1];
  if (!last) return;
  const lost = rolls.reduce((s, r) => s + r.attLoss, 0), killed = rolls.reduce((s, r) => s + r.defLoss, 0);
  ui.showRoll = { ...last, summary: blitz ? `${plural(rolls.length, 'roll')} · they lost ${killed}, you lost ${lost}` : describe(last) };
  flash(to); if (last.attLoss) flash(from);
  if (last.conquered) {
    toast(`${E.T[to].name} captured`, human().color);
  } else if (!E.canAttack(g, from, to)) {
    ui.target = null;
    if (!canStillAttack(from)) ui.sel = null;
  }
  save(); render(); checkEnd();
}

// ---------- Cards ----------

let picked = [];
function openCards() {
  picked = (E.bestSet(g, HUMAN) || []).map(c => c.id);
  renderCards();
  $('#cards-modal').hidden = false;
}
function renderCards() {
  const hand = human().cards;
  const canTrade = myTurn() && (g.phase === 'reinforce' || (g.phase === 'attack' && hand.length >= 6)) && !g.occupy;
  $('#cards-sub').textContent = `Next set is worth ${E.tradeValue(g.trades)} armies.` + (hand.length >= 5 ? ' You must trade.' : '');
  $('#hand').innerHTML = hand.length ? hand.map(cardHTML).join('') : '<p class="empty">No cards yet. Capture a territory on your turn to earn one.</p>';
  const sel = hand.filter(c => picked.includes(c.id));
  const btn = $('#cards-trade');
  btn.disabled = !(canTrade && E.isSet(sel));
  btn.textContent = canTrade ? `Trade for ${E.tradeValue(g.trades)}` : 'Trade on your reinforce phase';
  $('#cards-close').disabled = canTrade && (hand.length >= 6 || (g.phase === 'reinforce' && hand.length >= 5));
}
function cardHTML(c) {
  const on = picked.includes(c.id) ? 'on' : '';
  if (!c.territory) {
    return `<button class="card wild ${on}" data-id="${c.id}" style="--cc:#e2b93b">
      <span class="card-name">Wild</span>
      <span class="card-art wild-art"><span>⚔</span><span>♞</span><span>✸</span></span>
      <span class="card-foot"><span class="card-unit">★</span><span class="card-type">Any set</span></span>
    </button>`;
  }
  const t = E.T[c.territory], b = el[t.id].getBBox(), pad = Math.max(b.width, b.height) * 0.08;
  const mine = g.owner[t.id] === HUMAN;
  return `<button class="card ${on} ${mine ? 'mine' : ''}" data-id="${c.id}" style="--cc:${CONT_COLOR[t.continent]}">
    <span class="card-name">${t.name}</span>
    <svg class="card-art" viewBox="${b.x - pad} ${b.y - pad} ${b.width + pad * 2} ${b.height + pad * 2}" preserveAspectRatio="xMidYMid meet"><path d="${t.d}"/></svg>
    <span class="card-foot"><span class="card-unit">${CARD_GLYPH[c.type]}</span><span class="card-type">${c.type}</span></span>
    ${mine ? '<span class="card-badge">+2</span>' : ''}
  </button>`;
}
$('#hand').onclick = e => {
  const id = e.target.closest('.card')?.dataset.id;
  if (!id) return;
  picked = picked.includes(id) ? picked.filter(x => x !== id) : [...picked, id].slice(-3);
  renderCards();
};
$('#cards-trade').onclick = () => {
  const r = E.trade(g, picked);
  if (!r) return;
  toast(`+${r.value} armies` + (r.bonus ? ` · +2 on ${E.T[r.bonus].name}` : ''), human().color);
  picked = (E.bestSet(g, HUMAN) || []).map(c => c.id);
  save(); render();
  if (human().cards.length < 5 && g.phase === 'reinforce') $('#cards-modal').hidden = true;
  else renderCards();
};
$('#cards-close').onclick = () => { $('#cards-modal').hidden = true; };

// ---------- AI turns ----------

const sleep = ms => new Promise(r => setTimeout(r, ms));
// Base pauses (ms) at Normal speed; Relaxed and Fast scale these.
const DELAY = { setupAll: 450, place: 950, trade: 1500, attack: 1050, occupy: 800, fortify: 1500, endTurn: 500, endReinforce: 350, endAttack: 450, endSetupPass: 100 };

let announced = null;
async function runAI() {
  if (aiRunning) return;
  aiRunning = true;
  ui = { ...freshUI(), amount: ui.amount };
  render();
  try {
    while (g.phase !== 'gameover' && g.current !== HUMAN) {
      if (!human().alive) break;
      const p = E.cur(g);
      if (!skipAI && g.phase === 'reinforce' && announced !== `${g.turn}:${p.id}`) {
        announced = `${g.turn}:${p.id}`;
        toast(`${p.name}'s turn`, p.color);
        render();
        await sleep(900 / speed);
      }
      const a = AI.nextAction(g);
      // Show the intent first: highlight both territories and draw the arrow, then act.
      if (!skipAI && (a?.type === 'attack' || a?.type === 'fortify') && (aiFocus?.from !== a.from || aiFocus?.to !== a.to)) {
        aiFocus = { from: a.from, to: a.to };
        drawArrow(a.from, a.to, a.type === 'attack' ? p.color : '#e6edf3');
        ui.showRoll = null;
        render();
        await sleep((a.type === 'attack' ? 750 : 600) / speed);
      }
      const owner = a?.type === 'attack' ? g.owner[a.to] : null;
      if (!a || !AI.apply(g, a)) { console.error('AI stuck', a); break; }
      if (skipAI) continue;
      let extra = 0;
      if (a.type === 'attack') {
        const r = g.lastRoll;
        ui.showRoll = { ...r, summary: describe(r) };
        flash(a.to);
        if (r.attLoss) flash(a.from);
        if (r.conquered) {
          toast(`${p.name} took ${E.T[a.to].name}` + (owner === HUMAN ? ' from you' : ''), p.color);
          extra = 500;
        }
      }
      if (a.type === 'trade') toast(`${p.name} traded cards for armies`, p.color);
      if (a.type === 'place') flash(a.id);
      if (['endAttack', 'endTurn', 'fortify', 'place', 'endReinforce'].includes(a.type)) { aiFocus = null; ui.showRoll = a.type === 'fortify' ? null : ui.showRoll; }
      render();
      await sleep(((DELAY[a.type] ?? 300) + extra) / speed);
      if (a.type === 'fortify' || a.type === 'endAttack') clearArrow();
    }
  } finally {
    aiRunning = false;
    skipAI = false;
    aiFocus = null;
    clearArrow();
    ui = { ...freshUI(), amount: ui.amount };
    save();
    render();
    checkEnd();
    if (g.phase === 'setup' && g.current === HUMAN) toast('Place your starting armies', human().color);
    else if (g.current === HUMAN && g.phase === 'reinforce') toast(`Your turn · +${g.reserve[HUMAN]} armies`, human().color);
  }
}

function afterHumanTurn() {
  ui = { ...freshUI(), amount: ui.amount };
  save();
  render();
  checkEnd();
  if (g.phase !== 'gameover') runAI();
}

function checkEnd() {
  if (!g) return;
  if (g.phase === 'gameover' || !human().alive) {
    const won = g.winner === HUMAN;
    $('#end-title').textContent = won ? 'World conquered' : 'Defeat';
    $('#end-sub').textContent = won
      ? `You took all 42 territories in ${g.turn} rounds.`
      : g.phase === 'gameover' ? `${g.players[g.winner].name} conquered the world.` : 'Your last territory has fallen.';
    $('#end-modal').hidden = false;
    clearSave();
  }
}

// ---------- Save ----------

function save() { try { localStorage.setItem(SAVE_KEY, E.serialize(g)); } catch {} }
function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch {} }
function loadSave() { try { const s = localStorage.getItem(SAVE_KEY); return s ? E.deserialize(s) : null; } catch { return null; } }

// ---------- Setup screen ----------

function showSetup() {
  $('#setup').hidden = false;
  $('#continue').hidden = !loadSave();
  $('#swatches').innerHTML = COLORS.map((c, i) => `<button type="button" title="${c.name}" style="background:${c.hex}" class="${i === setupChoice.color ? 'on' : ''}" data-i="${i}"></button>`).join('');
}
$('#swatches').onclick = e => { const i = e.target.dataset.i; if (i != null) { setupChoice.color = +i; showSetup(); } };
$('#opp-count').onclick = e => { const v = e.target.dataset.v; if (!v) return; setupChoice.opponents = +v; segOn('#opp-count', v); };
$('#speed').onclick = e => { const v = e.target.dataset.v; if (!v) return; speed = +v; segOn('#speed', v); };
function segOn(sel, v) { document.querySelectorAll(sel + ' button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); }

$('#setup-form').onsubmit = e => {
  e.preventDefault();
  const name = new FormData(e.target).get('name').trim() || 'You';
  const colors = [COLORS[setupChoice.color].hex, ...COLORS.filter((_, i) => i !== setupChoice.color).map(c => c.hex)];
  const leaders = [...LEADERS].sort(() => Math.random() - 0.5);
  const players = [{ name, color: colors[0], human: true }];
  for (let i = 0; i < setupChoice.opponents; i++) players.push({ name: leaders[i], color: colors[i + 1] });
  g = E.newGame({ players });
  start();
};
$('#continue').onclick = () => { g = loadSave(); if (g) start(); };

function start() {
  $('#setup').hidden = true;
  $('#end-modal').hidden = true;
  Object.keys(prevArmies).forEach(k => delete prevArmies[k]);
  ui = freshUI();
  resetView();
  render();
  if (g.current !== HUMAN || (g.phase === 'setup' && g.reserve[HUMAN] === 0)) {
    if (g.phase === 'setup' && g.current === HUMAN) E.endSetupPass(g);
    runAI();
  } else if (g.phase === 'setup') toast('Place your starting armies', human().color);
}

// ---------- Misc wiring ----------

$('#continents').addEventListener('pointerover', e => {
  const c = e.target.closest('li')?.dataset.c;
  if (c !== ui.hoverContinent) { ui.hoverContinent = c; renderMap(); }
});
$('#continents').addEventListener('pointerleave', () => { ui.hoverContinent = null; renderMap(); });
$('#btn-rules').onclick = () => { $('#rules-modal').hidden = false; };
$('#rules-close').onclick = () => { $('#rules-modal').hidden = true; };
$('#btn-menu').onclick = () => { if (!aiRunning) showSetup(); else skipAI = true; };
$('#end-new').onclick = () => { $('#end-modal').hidden = true; showSetup(); };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!$('#cards-modal').hidden && !$('#cards-close').disabled) $('#cards-modal').hidden = true;
    else if (!$('#rules-modal').hidden) $('#rules-modal').hidden = true;
    else if (myTurn()) { ui.sel = ui.target = ui.fortTo = null; render(); }
  }
});

function plural(n, one, many = one + 's') { return `${n} ${n === 1 ? one : many}`; }
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }

// Expose for automated checks.
window.__risk = { get g() { return g; }, E, AI };

buildMap();
showSetup();
