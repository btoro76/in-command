// Classic Risk rules. Pure state + functions, no DOM, so it can be tested in Node.
import { CONTINENTS, TERRITORIES } from './map-data.js?v=4';

export const T = Object.fromEntries(TERRITORIES.map(t => [t.id, t]));
export const IDS = TERRITORIES.map(t => t.id);
export const START_ARMIES = { 2: 40, 3: 35, 4: 30, 5: 25, 6: 20 };
export const CARD_TYPES = ['infantry', 'cavalry', 'artillery'];

export function rng(seed = Date.now()) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

function shuffle(a, rand) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Trade-in values: 4, 6, 8, 10, 12, 15, then +5 each set.
export function tradeValue(n) {
  const fixed = [4, 6, 8, 10, 12, 15];
  return n < fixed.length ? fixed[n] : 15 + 5 * (n - fixed.length + 1);
}

export function newGame({ players, seed = Date.now() }) {
  if (players.length < 2 || players.length > 6) throw new Error('2–6 players');
  const rand = rng(seed);
  const deck = IDS.map((id, i) => ({ id: 'c' + i, territory: id, type: CARD_TYPES[i % 3] }));
  deck.push({ id: 'w1', territory: null, type: 'wild' }, { id: 'w2', territory: null, type: 'wild' });
  shuffle(deck, rand);

  const g = {
    seed, rand: null,
    players: players.map((p, i) => ({ id: i, name: p.name, color: p.color, human: !!p.human, cards: [], alive: true })),
    owner: {}, armies: {},
    current: 0, phase: 'setup', turn: 0,
    reserve: {},               // armies left to place, per player (setup), or for current player
    conquered: false,          // took a territory this turn (earns a card)
    trades: 0,                 // sets traded so far, drives trade value
    deck, discard: [],
    occupy: null,              // { from, to, min }
    lastRoll: null,
    winner: null,
    log: [],
  };
  g.rand = rand;

  // Deal territories round-robin, one army each.
  const order = shuffle([...IDS], rand);
  order.forEach((id, i) => { const pid = i % players.length; g.owner[id] = pid; g.armies[id] = 1; });
  const start = START_ARMIES[players.length];
  g.players.forEach(p => { g.reserve[p.id] = start - owned(g, p.id).length; });
  g.current = g.first = Math.floor(rand() * players.length);
  say(g, `${g.players[g.current].name} goes first.`);
  return g;
}

export function say(g, text, kind = 'info') {
  g.log.push({ text, kind, turn: g.turn });
  if (g.log.length > 200) g.log.shift();
}

export const owned = (g, pid) => IDS.filter(id => g.owner[id] === pid);
export const armiesOf = (g, pid) => owned(g, pid).reduce((s, id) => s + g.armies[id], 0);
export const cur = g => g.players[g.current];

export function continentsOf(g, pid) {
  return CONTINENTS.filter(c => c.territories.every(id => g.owner[id] === pid));
}

export function income(g, pid) {
  const base = Math.max(3, Math.floor(owned(g, pid).length / 3));
  return base + continentsOf(g, pid).reduce((s, c) => s + c.bonus, 0);
}

// ---------- Setup ----------

export function placeSetup(g, id, n = 1) {
  const pid = g.current;
  if (g.phase !== 'setup' || g.owner[id] !== pid) return false;
  n = Math.min(n, g.reserve[pid]);
  if (n <= 0) return false;
  g.armies[id] += n;
  g.reserve[pid] -= n;
  return true;
}

// Called once the current player has placed what they want this pass.
// Setup is played in passes: each player places all remaining armies on their pass.
export function endSetupPass(g) {
  if (g.phase !== 'setup') return;
  const left = g.players.filter(p => g.reserve[p.id] > 0);
  if (left.length === 0) return beginGame(g);
  let next = g.current;
  do { next = (next + 1) % g.players.length; } while (g.reserve[next] === 0);
  g.current = next;
}

function beginGame(g) {
  g.turn = 1;
  g.current = g.first;
  say(g, 'All armies are placed. The war begins.', 'big');
  startTurn(g);
}

// ---------- Turn flow ----------

export function startTurn(g) {
  const p = cur(g);
  g.phase = 'reinforce';
  g.conquered = false;
  g.occupy = null;
  g.lastRoll = null;
  g.reserve = { [p.id]: income(g, p.id) };
  const conts = continentsOf(g, p.id);
  say(g, `${p.name}: +${g.reserve[p.id]} armies` + (conts.length ? ` (holds ${conts.map(c => c.name).join(', ')})` : ''), 'turn');
}

export const mustTrade = g => cur(g).cards.length >= 5;

export function reinforce(g, id, n = 1) {
  const pid = g.current;
  if (g.phase !== 'reinforce' || g.owner[id] !== pid) return false;
  n = Math.min(n, g.reserve[pid] || 0);
  if (n <= 0) return false;
  g.armies[id] += n;
  g.reserve[pid] -= n;
  return true;
}

export function endReinforce(g) {
  if (g.phase !== 'reinforce' || (g.reserve[g.current] || 0) > 0 || mustTrade(g)) return false;
  g.phase = 'attack';
  return true;
}

// ---------- Cards ----------

export function isSet(cards) {
  if (cards.length !== 3) return false;
  const wild = cards.filter(c => c.type === 'wild').length;
  if (wild) return true;
  const types = new Set(cards.map(c => c.type));
  return types.size === 1 || types.size === 3;
}

// Best set to trade: prefer sets that keep wilds and match owned territories.
export function bestSet(g, pid) {
  const hand = g.players[pid].cards;
  let best = null, bestScore = -Infinity;
  for (let a = 0; a < hand.length; a++)
    for (let b = a + 1; b < hand.length; b++)
      for (let c = b + 1; c < hand.length; c++) {
        const set = [hand[a], hand[b], hand[c]];
        if (!isSet(set)) continue;
        const score = set.filter(x => x.territory && g.owner[x.territory] === pid).length * 2
          - set.filter(x => x.type === 'wild').length * 3;
        if (score > bestScore) { best = set; bestScore = score; }
      }
  return best;
}

export function trade(g, cardIds) {
  const p = cur(g);
  if (g.occupy) return null;
  if (g.phase !== 'reinforce' && !(g.phase === 'attack' && p.cards.length >= 6)) return null;
  const set = cardIds.map(id => p.cards.find(c => c.id === id));
  if (set.some(c => !c) || !isSet(set)) return null;
  const value = tradeValue(g.trades++);
  p.cards = p.cards.filter(c => !cardIds.includes(c.id));
  g.discard.push(...set);
  // +2 bonus armies on one pictured territory you own (only one bonus per trade).
  const bonusOn = set.find(c => c.territory && g.owner[c.territory] === p.id);
  if (bonusOn) g.armies[bonusOn.territory] += 2;
  if (g.phase === 'attack') g.phase = 'reinforce';   // forced trade after eliminating someone
  g.reserve[p.id] = (g.reserve[p.id] || 0) + value;
  say(g, `${p.name} traded cards for ${value} armies` + (bonusOn ? ` (+2 on ${T[bonusOn.territory].name})` : ''), 'card');
  return { value, bonus: bonusOn ? bonusOn.territory : null };
}

function draw(g) {
  if (!g.deck.length) { g.deck = shuffle(g.discard, g.rand); g.discard = []; }
  return g.deck.pop() || null;
}

// ---------- Attack ----------

export function canAttackFrom(g, id) {
  return g.owner[id] === g.current && g.armies[id] >= 2 && T[id].adj.some(n => g.owner[n] !== g.current);
}

export function canAttack(g, from, to) {
  return g.phase === 'attack' && !g.occupy && g.owner[from] === g.current && g.armies[from] >= 2
    && T[from].adj.includes(to) && g.owner[to] !== g.current;
}

export const maxAttackDice = (g, from) => Math.min(3, g.armies[from] - 1);

// One roll. Returns { att, def, attLoss, defLoss, conquered }.
export function attack(g, from, to, dice = 3) {
  if (!canAttack(g, from, to)) return null;
  const a = Math.max(1, Math.min(dice, maxAttackDice(g, from)));
  const d = Math.min(2, g.armies[to]);
  const roll = n => Array.from({ length: n }, () => 1 + Math.floor(g.rand() * 6)).sort((x, y) => y - x);
  const att = roll(a), def = roll(d);
  let attLoss = 0, defLoss = 0;
  for (let i = 0; i < Math.min(a, d); i++) {
    if (att[i] > def[i]) defLoss++; else attLoss++;
  }
  g.armies[from] -= attLoss;
  g.armies[to] -= defLoss;
  const res = { from, to, att, def, attLoss, defLoss, conquered: false };
  g.lastRoll = res;
  if (g.armies[to] === 0) {
    const loser = g.owner[to];
    g.owner[to] = g.current;
    g.conquered = true;
    res.conquered = true;
    // Must move in at least as many armies as dice rolled; the dice are "standing" on it.
    g.occupy = { from, to, min: Math.min(a, g.armies[from] - 1) };
    say(g, `${cur(g).name} took ${T[to].name}`, 'capture');
    if (owned(g, loser).length === 0) eliminate(g, loser);
  }
  return res;
}

// Attack repeatedly until conquered or the attacker can't continue.
export function blitz(g, from, to, stopAt = 1) {
  const rolls = [];
  while (canAttack(g, from, to) && g.armies[from] > stopAt) {
    const r = attack(g, from, to, 3);
    rolls.push(r);
    if (r.conquered) break;
  }
  return rolls;
}

export function occupy(g, n) {
  if (!g.occupy) return false;
  const { from, to, min } = g.occupy;
  n = Math.max(min, Math.min(n, g.armies[from] - 1));
  g.armies[from] -= n;
  g.armies[to] = n;
  g.occupy = null;
  checkWin(g);
  return true;
}

function eliminate(g, pid) {
  const p = g.players[pid];
  p.alive = false;
  const taker = cur(g);
  say(g, `${p.name} has been eliminated by ${taker.name}` + (p.cards.length ? ` and lost ${p.cards.length} card(s)` : ''), 'big');
  taker.cards.push(...p.cards);
  p.cards = [];
}

function checkWin(g) {
  const alive = g.players.filter(p => p.alive);
  if (alive.length === 1) {
    g.phase = 'gameover';
    g.winner = alive[0].id;
    say(g, `${alive[0].name} conquers the world!`, 'big');
  }
}

export function endAttack(g) {
  if (g.phase !== 'attack' || g.occupy) return false;
  if (cur(g).cards.length >= 6) return false; // must trade down first
  g.phase = 'fortify';
  return true;
}

// ---------- Fortify ----------

// Territories reachable from `from` through your own territories.
export function reachable(g, from) {
  const pid = g.owner[from], seen = new Set([from]), q = [from];
  while (q.length) {
    const id = q.shift();
    for (const n of T[id].adj) if (g.owner[n] === pid && !seen.has(n)) { seen.add(n); q.push(n); }
  }
  seen.delete(from);
  return seen;
}

export function fortify(g, from, to, n) {
  if (g.phase !== 'fortify' || g.owner[from] !== g.current || !reachable(g, from).has(to)) return false;
  n = Math.min(n, g.armies[from] - 1);
  if (n <= 0) return false;
  g.armies[from] -= n;
  g.armies[to] += n;
  say(g, `${cur(g).name} moved ${n} from ${T[from].name} to ${T[to].name}`);
  endTurn(g);
  return true;
}

export function endTurn(g) {
  if (g.phase === 'gameover' || g.occupy) return false;
  if (!['attack', 'fortify'].includes(g.phase)) return false;
  const p = cur(g);
  if (g.conquered) {
    const c = draw(g);
    if (c) p.cards.push(c);
  }
  let next = g.current;
  do { next = (next + 1) % g.players.length; } while (!g.players[next].alive);
  if (next <= g.current) g.turn++;
  g.current = next;
  startTurn(g);
  return true;
}

// Plain-object snapshot for saving (rand is rebuilt from a fresh seed on load).
export function serialize(g) {
  const { rand, ...rest } = g;
  return JSON.stringify(rest);
}

export function deserialize(json) {
  const g = JSON.parse(json);
  g.rand = rng(Date.now());
  return g;
}
