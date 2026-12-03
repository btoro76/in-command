import { CONTINENTS, TERRITORIES, SEA_ROUTES } from './map-data.js?v=17';
import * as E from './engine.js?v=17';
import * as AI from './ai.js?v=17';

const COLORS = [
  { name: 'Blue', hex: '#688cb1' }, { name: 'Red', hex: '#b96d68' }, { name: 'Green', hex: '#759b7d' },
  { name: 'Yellow', hex: '#c6a552' }, { name: 'Purple', hex: '#a855f7' }, { name: 'Orange', hex: '#f97316' },
];
const LEADERS = ['Xerxes', 'Washington', 'Genghis Khan', 'Catherine', 'Isabella', 'Bismarck', 'Cleopatra'];
const CARD_GLYPH = { infantry: '⚔', cavalry: '♞', artillery: '✸', wild: '★' };
const CONT_COLOR = { north_america: '#d9a441', south_america: '#d0654a', europe: '#5b8fd0', africa: '#c98a3a', asia: '#4fa36b', australia: '#a06cc0' };
const SAVE_KEY = 'in-command-save-v1';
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
  landBounds = { x: b.x - pad, y: b.y - pad, w: b.width + pad * 2, h: b.height + pad * 2 };
  base = fittedBounds();
  const sea = $('#sea-rect');
  Object.entries({ x: base.x - 2000, y: base.y - 2000, width: base.w + 4000, height: base.h + 4000 }).forEach(([k, v]) => sea.setAttribute(k, v));
  vb = { ...base };
  setViewBox();
  $('#board').style.setProperty('--map-ar', (landBounds.w / landBounds.h).toFixed(3));
  resizeMap();
}

// ---------- Pan & zoom ----------

let base, vb, landBounds;
function fittedBounds(){
 const b=landBounds, rect=svg.getBoundingClientRect();
 if(!rect.width||!rect.height)return {...b};
 const ar=rect.width/rect.height, w=Math.max(b.w,b.h*ar), h=w/ar;
 return {x:b.x+(b.w-w)/2,y:b.y+(b.h-h)/2,w,h};
}
function resizeMap(){
 if(!landBounds||!vb||!base)return;
 const old=base, next=fittedBounds(), fraction=Math.min(1,vb.w/old.w);
 if(Math.abs(next.w-old.w)<.01&&Math.abs(next.h-old.h)<.01)return;
 const cx=vb.x+vb.w/2, cy=vb.y+vb.h/2;
 base=next;
 if(fraction>=.999)vb={...base};else{const w=base.w*fraction,h=base.h*fraction;vb={x:cx-w/2,y:cy-h/2,w,h};clampView();}
 setViewBox();
}
function setViewBox() {
  svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  $('#board').classList.toggle('zoomed', vb.w < base.w * 0.98);
  scaleTokens();
}
// Keep army tokens readable on small screens: never smaller than ~16px across on screen.
let tokenScale = 1;
function scaleTokens() {
  if(!vb)return;
  const r = svg.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const unitsPerPx = Math.max(vb.w / r.width, vb.h / r.height);
  const s = Math.max(1, unitsPerPx * 1.05);
  if (Math.abs(s - tokenScale) < 0.01) return;
  tokenScale = s;
  for (const id in tok) tok[id].setAttribute('transform', `translate(${pos[id][0]} ${pos[id][1]}) scale(${s.toFixed(3)})`);
}
new ResizeObserver(() => {resizeMap();scaleTokens();}).observe(document.querySelector('#board'));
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
  if(vb.w>=base.w*0.999){vb={...base};return;}
  const b=landBounds||base;
  const mx=Math.max(0,(vb.w-b.w)/2),my=Math.max(0,(vb.h-b.h)/2);
  vb.x=vb.w>=b.w?b.x-mx:Math.min(b.x+b.w-vb.w,Math.max(b.x,vb.x));
  vb.y=vb.h>=b.h?b.y-my:Math.min(b.y+b.h-vb.h,Math.max(b.y,vb.y));
}
function resetView() { base=fittedBounds();vb = { ...base }; setViewBox(); }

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
  if(vb.w>=base.w*0.999){if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>=6)drag.moved=true;return;}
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
svg.addEventListener('lostpointercapture',e=>{pointers.delete(e.pointerId);if(!pointers.size){drag=null;svg.classList.remove('dragging');}});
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
    if(cardTarget?.kind==='territory'){target=eligibleCardTerritory(cardTarget.card,id);dim=!target;}
    if(cardTarget?.kind==='naval-target'){target=E.navalTargets(g,cardTarget.opts.territory).includes(id);dim=!target&&id!==cardTarget.opts.territory;}
    if (ui.hoverContinent && !cardTarget) dim = t.continent !== ui.hoverContinent;
    node.classList.toggle('sel', id === ui.sel || id === ui.target || id === ui.fortTo || (aiFocus && (id === aiFocus.from || id === aiFocus.to)));
    node.classList.toggle('target', target && id !== ui.target && id !== ui.fortTo);
    node.classList.toggle('dim', dim);

    const n = g.armies[id], tk = tok[id];
    tk.querySelector('text').textContent = n;
    const c = tk.querySelector('circle');
    c.setAttribute('r', n >= 100 ? 11 : n >= 10 ? 9.5 : 8);
    c.style.stroke = p.color;
    tk.classList.toggle('fortified',g.owner[id]===HUMAN && !!g.fortified[id]);
    tk.querySelector('text').textContent = n + (g.owner[id]===HUMAN && g.temporary[id] ? '+'+g.temporary[id] : '');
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
  $('#players').innerHTML = g.players.map(p => {
    return `<li data-pid="${p.id}" style="${cardTarget?.kind==='opponent'&&p.alive&&p.id!==HUMAN?'outline:1px solid '+p.color+';cursor:pointer':''}" class="${p.id===g.current?'now':''} ${p.alive?'':'out'}"><span class="pname"><i class="dot" style="background:${p.color}"></i>${esc(p.name)}</span><span>${E.owned(g,p.id).length}</span><span>${E.armiesOf(g,p.id)}</span><span>${E.cardCount(g,p)}</span><span>$${p.cash}</span></li>`;
  }).join('');
  $('#hand-open').textContent='Cards '+E.cardCount(g,human());
  $('#buy-card').disabled=!myTurn()||!E.canUseCards(g)||g.bought||human().cash<10;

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
  const head = !myTurn() ? `<div class="who"><span class="dot" style="background:${p.color}"></span><span class="name">${esc(p.name)}</span><span class="tag">${phaseName()}</span></div>` : "";

  if (g.phase === 'gameover') { box.innerHTML = head + `<p class="hint">Game over.</p>`; return; }

  if (!myTurn()) {
    box.innerHTML = head + `<p class="hint">${aiHint()}</p>${rollHTML()}
      <div class="row"><button class="btn ghost" id="skip">${skipAI ? 'Skipping…' : 'Skip to my turn'}</button></div>`;
    $('#skip').onclick = () => { skipAI = true; renderAction(); };
    return;
  }

  if(cardTarget?.kind==='naval-amount'){
    const max=g.armies[cardTarget.opts.territory]-1;
    box.innerHTML='<p class="hint">Allocate permanent divisions (+5 temporary)</p><div class="stat-row"><span id="naval-v">'+max+'</span><small> of '+max+'</small></div><input type="range" id="naval-n" min="1" max="'+max+'" value="'+max+'"><div class="row"><button class="btn ghost" id="card-target-cancel">Cancel</button><button class="btn primary" id="naval-next">Choose destination</button></div>';
    $('#naval-n').oninput=ev=>$('#naval-v').textContent=ev.target.value;
    $('#card-target-cancel').onclick=cancelCardTarget;
    $('#naval-next').onclick=()=>{cardTarget.opts.n=Number($('#naval-n').value);cardTarget.kind='naval-target';render();};return;
  }
  if(cardTarget){box.innerHTML=`<p class="hint">${cardTarget.kind==='naval-target'?'Tap an enemy coastal destination':cardTarget.kind==='territory'?'Tap a highlighted territory':'Tap a colored opponent row'} to play ${names[E.CARD_TYPES.indexOf(cardTarget.card.type)]}.</p><button class="btn ghost" id="card-target-cancel">Cancel</button>`;$('#card-target-cancel').onclick=cancelCardTarget;return;}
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
    const forced = false;
    box.innerHTML = head + `<div class="stat-row"><span class="big-num">${res}</span><small>reinforcements</small>${res ? '<button class="btn push" id="auto">Auto-place</button>' : ''}</div>
      <p class="hint">${forced ? 'You hold 5+ cards and must trade a set first.' : res ? 'Tap your territories to place armies.' : 'All placed. Start attacking.'}</p>
      ${res ? amountSeg : ''}
      <div class="row">
        ${res ? '' : `<button class="btn primary" id="go-attack" ${forced ? 'disabled' : ''}>Attack ›</button>`}
      </div>`;
    bindAmount();
    if ($('#auto')) $('#auto').onclick = autoReinforce;
    if ($('#go-attack')) $('#go-attack').onclick = () => { E.endReinforce(g); ui = { ...freshUI(), amount: ui.amount }; save(); render(); };

    return;
  }

  if (g.phase === 'attack' && g.occupy) {
    const { from, to, min } = g.occupy, max = g.occupy.max??g.armies[from]-1;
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
    const mustCards = false;
    let body;
    if (mustCards) {
      body = `<p class="hint">You captured cards and hold 6 or more. Trade down before continuing.</p>
        <div class="row"><button class="btn primary warn" id="cards">Trade cards</button></div>`;
    } else if (ui.sel && ui.target && E.canAttack(g, ui.sel, ui.target)) {
      const maxD = E.maxAttackDice(g, ui.sel,ui.target);
      ui.dice = Math.min(ui.dice, maxD) || maxD;
      const def = g.players[g.owner[ui.target]];
      body = `<div class="matchup">
          <div class="side-box"><b>${E.T[ui.sel].name}</b><span style="color:${p.color}">${E.attackStrength(g,ui.sel,ui.target)}</span></div>
          <span class="vs">vs</span>
          <div class="side-box"><b>${E.T[ui.target].name}</b><span style="color:${def.color}">${g.armies[ui.target]}</span></div>
        </div>
        ${rollHTML()}
        <div class="seg" id="dice">${[1, 2, 3].map(n => `<button data-v="${n}" ${n > maxD ? 'disabled' : ''} class="${ui.dice === n ? 'on' : ''}">${n} ${n === 1 ? 'die' : 'dice'}</button>`).join('')}</div>
        <div class="row">
          <button class="btn danger" id="roll">Roll</button>
          <button class="btn" id="blitz" title="Keep rolling until it falls or you're down to 1">Blitz</button>
        </div>
        <button class="btn ghost" id="cancel">Change target</button>`;
    } else {
      body = `<p class="hint">${ui.sel ? `Attacking from <b>${E.T[ui.sel].name}</b>. Tap a highlighted enemy.` : 'Tap one of your territories with 2+ armies to attack from.'}</p>${rollHTML()}`;
    }
    box.innerHTML = head + body + (mustCards ? '' : `<div class="row"><button class="btn primary" id="to-fortify">End attacks ›</button></div>`);
    if($('#cancel'))$('#to-fortify').parentElement.prepend($('#cancel'));
    if ($('#cards')) $('#cards').onclick = openCards;
    if ($('#dice')) $('#dice').onclick = e => { const v = +e.target.dataset.v; if (v) { ui.dice = v; renderAction(); } };
    if ($('#roll')) $('#roll').onclick = () => humanRoll(false);
    if ($('#blitz')) $('#blitz').onclick = () => humanRoll(true);
    if ($('#cancel')) $('#cancel').onclick = () => { ui.target = null; ui.showRoll = null; render(); };
    if ($('#to-fortify')) $('#to-fortify').onclick = () => { if (E.endAttack(g)) { ui = { ...freshUI(), amount: ui.amount }; save(); render(); } };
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
        <div class="row"><button class="btn ghost" id="fort-cancel">Back</button><button class="btn primary" id="fort-go">Move armies</button></div>`;
    } else {
      body = `<p class="hint">${ui.sel ? `Moving from <b>${E.T[ui.sel].name}</b>. Tap a highlighted territory.` : g.extraMove ? 'Mobilization: unlimited moves between connected friendly territories.' : 'Optionally move armies once between connected territories you own.'}</p>`;
    }
    box.innerHTML = head + body + `<div class="row"><button class="btn ${ui.fortTo ? '' : 'primary'}" id="end-turn">End turn</button></div>`;
    const r = $('#fort');
    if (r) r.oninput = () => { ui.fortN = +r.value; $('#fort-v').textContent = r.value; };
    if ($('#fort-go')) $('#fort-go').onclick = () => { E.fortify(g, ui.sel, ui.fortTo, ui.fortN); if(g.current===HUMAN){ui=freshUI();save();render();}else afterHumanTurn(); };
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
  if(cardTarget){
    if(cardTarget.kind==='naval-target'&&E.navalTargets(g,cardTarget.opts.territory).includes(id)){const from=cardTarget.opts.territory;if(finishCard(cardTarget.card,{...cardTarget.opts,to:id})&&g.phase==='attack'){ui.sel=from;ui.target=id;render();}}
    else if(cardTarget.kind==='territory'&&eligibleCardTerritory(cardTarget.card,id)){if(cardTarget.card.type==='naval-expedition'){cardTarget.opts.territory=id;cardTarget.kind='naval-amount';render();}else finishCard(cardTarget.card,{...cardTarget.opts,territory:id});}
    else toast('Choose a highlighted target');return;}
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

    if (mine) {
      if (E.offensiveStrength(g,id) < 2) return toast('Need at least 2 offensive divisions');
      if(!E.canOccupyFrom(g,id)&&!(E.navalReady(g)&&g.naval.from===id)) return toast('Need a spare permanent division to occupy captured territory');
      if (!E.canAttackFrom(g,id)) return toast('No enemies next to ' + E.T[id].name);
      ui.sel = ui.sel === id ? null : id; ui.target = null; ui.showRoll = null;
    } else if (ui.sel) {
      if (!E.T[ui.sel].adj.includes(id)&&!E.isNaval(g,ui.sel,id)) return toast(`${E.T[id].name} doesn't border ${E.T[ui.sel].name}`);
      if(E.truce(g,HUMAN,g.owner[id])) return toast('Diplomacy prevents this attack');
      if (!E.canAttack(g, ui.sel, id)) return toast('Not enough available divisions to attack and occupy');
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

let picked=null;
let cardTarget=null;
function eligibleCardTerritory(c,id){if(c.type==='naval-expedition')return E.navalTargets(g,id).length>0;return g.owner[id]===HUMAN && (c.type!=='fortifications'||(!human().fortUsed&&!g.fortified[id]));}
function cancelCardTarget(){cardTarget=null;render();}
const names=["Recruitment","Intelligence","Fortifications","Offensive Surge","Mobilization","Espionage","Naval Expedition","Imperial Treasury","Continental Army","Relentless Advance"];
const descriptions=["Buy up to five permanent divisions for $10 each.","Steal one random card from a random opponent, or automatically block theft.","Once per game: permanently add up to four defensive divisions, at most doubling strength.","Add four temporary offensive divisions this turn.","Unlimited troop movements during Fortify.","Reveal an opponent’s entire hand and choose one card to steal.","Launch a coastal attack with five temporary divisions plus allocated permanent divisions. Survivors advance; one can become a permanent garrison if needed.","Add $50 to your war chest.","Receive five permanent divisions for free.","Earn $10 per captured territory this turn."];
const artIndex=[1,0,6,7,4,3,null,null,null,null];
function openCards(){cardTarget=null;picked=null;renderCards();$('#cards-modal').hidden=false;}
function renderCards(){
  const hand=E.playableCards(g,human());
  $('#cards-sub').textContent='War chest $'+human().cash+(' · '+E.cardsPlayed(g)+'/'+E.cardLimit(g)+' cards played this turn');
  $('#hand').innerHTML=E.CARD_TYPES.map((type,i)=>{
    const n=hand.filter(c=>c.type===type&&!c.signature).length+(hand.some(c=>c.type===type&&c.signature)?human().signatureUses:0);
    return `<button class="preview-card" data-type="${type}" ${n?'':'disabled'}>${artIndex[i]===null?`<div class="rare-card-art"><b>RARE</b><strong>${names[i]}</strong></div>`:`<img src="assets/preview-${artIndex[i]}.webp" alt="${names[i]}">`}<span>${n}</span></button>`;
  }).join('');
  const c=hand.find(x=>x.id===picked), detail=$('#card-detail');detail.hidden=!c;
  $('#hand').hidden=!!c;
  if(c){
    const i=E.CARD_TYPES.indexOf(c.type), opponents=g.players.filter(p=>p.alive&&p.id!==HUMAN);
    const territory=['recruitment','fortifications','offensive-surge'].includes(c.type);
    const opponent=['espionage','diplomacy','treaty'].includes(c.type);
    detail.innerHTML=`${artIndex[i]===null?`<div class="rare-card-art large"><b>RARE</b><strong>${names[i]}</strong></div>`:`<img class="detail-art" src="assets/preview-${artIndex[i]}.webp" alt="${names[i]}">`}<p>${descriptions[i]}</p>${c.signature?`<p>Signature ability: ${human().signatureUses} uses remaining</p>`:""}
    ${c.type==='recruitment'?`<label>Divisions <select id="card-n">${[1,2,3,4,5].filter(n=>n*10<=human().cash).map(n=>`<option>${n}</option>`).join('')}</select></label>`:''}
    <button class="btn ghost" id="card-back">Back to cards</button>`;
    $('#card-back').onclick=()=>{picked=null;renderCards()};
  }
  const reason=c?E.cardUnavailable(g,human(),c):'';
  $('#cards-trade').disabled=!c||!myTurn()||!!reason;
  if(reason)$('#cards-sub').textContent=reason;
  $('#cards-trade').textContent=c?.type==='recruitment'?'Recruit · $10 each':'Play card';
}
$('#hand').onclick=e=>{const type=e.target.closest('[data-type]')?.dataset.type;if(type){picked=E.playableCards(g,human()).find(c=>c.type===type)?.id;renderCards()}};
function finishCard(c,opts){
 const before=new Set(human().cards.map(x=>x.id));
 if(!E.playCard(g,c.id,opts)){toast('Card cannot be played with this target');return false;}
 cardTarget=null;picked=null;ui=freshUI();save();render();renderCards();
 const acquired=human().cards.filter(x=>!before.has(x.id));
 if(['intelligence','espionage'].includes(c.type)){ $('#cards-modal').hidden=false;$('#cards-sub').textContent=acquired.length?'Received: '+acquired.map(x=>names[E.CARD_TYPES.indexOf(x.type)]).join(', '):'No cards received.';}else $('#cards-modal').hidden=true;
 return true;
}
$('#cards-trade').onclick=()=>{
 const c=E.playableCards(g,human()).find(x=>x.id===picked);if(!c)return;
 if(!myTurn()||!E.canUseCards(g)||E.cardsPlayed(g)>=E.cardLimit(g)){$('#cards-sub').textContent='Play up to '+E.cardLimit(g)+' cards during your turn, after completing any occupation.';return;}
 const opts={n:Number($('#card-n')?.value),offer:$('#card-offer')?.value};
 if(c.type==='recruitment'&&(!opts.n||human().cash<10)){$('#cards-sub').textContent='Recruitment requires $10 per division.';return;}
 if(['offensive-surge','naval-expedition'].includes(c.type)&&g.phase==='fortify'){$('#cards-sub').textContent='Offensive Surge must be used before attacks end.';return;}
 if(c.type==='fortifications'&&human().fortUsed){$('#cards-sub').textContent='Fortifications may only be used once per game.';return;}
 const kind=['recruitment','fortifications','offensive-surge','naval-expedition','continental-army'].includes(c.type)?'territory':c.type==='espionage'?'opponent':null;
 if(kind){cardTarget={card:c,opts,kind};ui=freshUI();$('#cards-modal').hidden=true;render();}else finishCard(c,opts);
};
$('#players').addEventListener('click',ev=>{
 const row=ev.target.closest('[data-pid]');if(!row||cardTarget?.kind!=='opponent'||!myTurn())return;
 const target=Number(row.dataset.pid);if(target===HUMAN||!g.players[target].alive)return;
 const {card,opts}=cardTarget;
 const hand=g.players[target].cards;
 if(!hand.length){toast('Opponent has no cards');return;}
 cardTarget=null;render();$('#cards-modal').hidden=false;$('#hand').hidden=true;
 $('#card-detail').hidden=false;$('#cards-sub').textContent='Choose one card from '+g.players[target].name;
 $('#card-detail').innerHTML=hand.map((x,i)=>'<button class="btn ghost" data-steal="'+i+'">'+names[E.CARD_TYPES.indexOf(x.type)]+'</button>').join('')+'<button class="btn ghost" id="esp-cancel">Cancel</button>';
 $('#cards-trade').disabled=true;
 $('#card-detail').querySelectorAll('[data-steal]').forEach(b=>b.onclick=()=>finishCard(card,{...opts,target,steal:hand[Number(b.dataset.steal)].id}));
 $('#esp-cancel').onclick=()=>{picked=null;renderCards();};return;
 finishCard(card,{...opts,target});
});
$('#cards-close').onclick=()=>{$('#cards-modal').hidden=true};
$('#hand-open').onclick=openCards;
$('#buy-card').onclick=()=>{if(!myTurn())return;const c=E.buyCard(g);if(c){save();render();openCards();picked=c.id;renderCards()}};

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
      save();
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
      if (a.type === 'buyCard' || a.type === 'playCard') toast(`${p.name} ${a.type==='buyCard'?'bought':'played'} a card`, p.color);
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

function save() { if(!g || g.phase==='gameover' || !human().alive)return; try { localStorage.setItem(SAVE_KEY, E.serialize(g)); } catch {} }
function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch {} }
function loadSave() { try { const s = localStorage.getItem(SAVE_KEY); return s ? E.deserialize(s) : null; } catch { return null; } }

// ---------- Setup screen ----------

let gameMode = 'classic';
$('#game-mode').onclick = ev => { const mode = ev.target.dataset.v; if(!['classic','empires'].includes(mode))return; gameMode=mode; segOn('#game-mode',mode); $('#mode-hint').textContent=mode==='empires'?'Four connected regional empires.':'Randomly distributed territories.'; };
function showSetup() {
  $('#setup').hidden = false;
  $('#continue').hidden = !loadSave();
}
$('#speed').onclick = e => { const v = e.target.dataset.v; if (!v) return; speed = +v; segOn('#speed', v); };
function segOn(sel, v) { document.querySelectorAll(sel + ' button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); }

$('#setup-form').onsubmit = e => {
  e.preventDefault();
  const players = (gameMode==='empires'?['Washington','Xerxes','Napoleon','Genghis Khan']:['Napoleon','Xerxes','Washington','Genghis Khan']).map((name,i)=>({name,color:COLORS[i].hex,human:i===0}));
  g = E.newGame({ players, mode: gameMode });
  start();
};
$('#continue').onclick = () => { g = loadSave(); if (g) start(); };

function start() {
  $('#setup').hidden = true;
  $('#exit-modal').hidden=true;
  armBackGuard();
  save();
  $('#end-modal').hidden = true;
  Object.keys(prevArmies).forEach(k => delete prevArmies[k]);
  ui = freshUI();
  g.players.forEach((p,i)=>{p.color=COLORS[i].hex;});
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
$('#intro-rules').onclick = () => { $('#rules-modal').hidden = false; };
$('#btn-rules').onclick = () => { $('#rules-modal').hidden = false; };
$('#rules-close').onclick = () => { $('#rules-modal').hidden = true; };
$('#btn-menu').onclick = () => { if (!aiRunning) showSetup(); else skipAI = true; };
$('#end-new').onclick = () => { $('#end-modal').hidden = true; showSetup(); };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if(!$('#exit-modal').hidden){$('#exit-modal').hidden=true;return;}
    if(cardTarget){cancelCardTarget();return;}
    if (!$('#cards-modal').hidden && !$('#cards-close').disabled) $('#cards-modal').hidden = true;
    else if (!$('#rules-modal').hidden) $('#rules-modal').hidden = true;
    else if (myTurn()) { ui.sel = ui.target = ui.fortTo = null; render(); }
  }
});

function plural(n, one, many = one + 's') { return `${n} ${n === 1 ? one : many}`; }
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }

// Best-effort browser Back protection. The OS may still close a PWA without
// delivering an event, so save at each completed action and on page hiding.
let allowLeave=false;
function armBackGuard(){
  if(history.state?.inCommandGuard)return;
  try{history.pushState({...(history.state||{}),inCommandGuard:true},'',location.href);}catch{}
}
function handleBack(){
  save();
  if(!$('#exit-modal').hidden){$('#exit-modal').hidden=true;return;}
  if(!$('#rules-modal').hidden){$('#rules-modal').hidden=true;return;}
  if(!$('#cards-modal').hidden){$('#cards-modal').hidden=true;return;}
  if(cardTarget){cancelCardTarget();return;}
  const continents=document.querySelector('.continent-details');
  if(continents?.open){continents.open=false;return;}
  if(!$('#end-modal').hidden){$('#end-modal').hidden=true;showSetup();return;}
  $('#exit-modal').hidden=false;
}
window.addEventListener('popstate',()=>{
  if(allowLeave)return;
  armBackGuard();
  handleBack();
});
$('#exit-stay').onclick=()=>{$('#exit-modal').hidden=true;};
$('#exit-menu').onclick=()=>{
  $('#exit-modal').hidden=true;
  save();
  if(aiRunning){toast('Finish or skip the computer turn first.');return;}
  cardTarget=null;showSetup();
};
$('#exit-leave').onclick=()=>{
  save();allowLeave=true;$('#exit-modal').hidden=true;
  history.back();
};
window.addEventListener('pagehide',save);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')save();});
document.addEventListener('pointerup',()=>{if(!allowLeave)armBackGuard();},{once:true,capture:true});

// Expose for automated checks.
window.__inCommand = { get g() { return g; }, E, AI };

buildMap();
showSetup();

