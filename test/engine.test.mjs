import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';
import { TERRITORIES, CONTINENTS } from '../js/map-data.js';
import { playAITurn, placeSetupAI } from '../js/ai.js';

const COLORS = ['#3b82f6', '#ef4444', '#f59e0b', '#10b981', '#a855f7', '#ec4899'];
const mk = (n, seed = 42) => E.newGame({ seed, players: Array.from({ length: n }, (_, i) => ({ name: 'P' + i, color: COLORS[i] })) });

test('map: 42 territories, symmetric adjacency, classic continent bonuses', () => {
  assert.equal(TERRITORIES.length, 42);
  for (const t of TERRITORIES) for (const n of t.adj) assert.ok(E.T[n].adj.includes(t.id), `${t.id}-${n}`);
  assert.deepEqual(Object.fromEntries(CONTINENTS.map(c => [c.name, [c.territories.length, c.bonus]])), {
    'North America': [9, 5], 'South America': [4, 2], Europe: [7, 5], Africa: [6, 3], Asia: [12, 7], Australia: [4, 2],
  });
});

test('setup deals every territory and the classic starting armies', () => {
  for (const n of [3, 4, 5, 6]) {
    const g = mk(n);
    assert.equal(Object.keys(g.owner).length, 42);
    for (const p of g.players) assert.equal(E.owned(g, p.id).length + g.reserve[p.id], E.START_ARMIES[n]);
    assert.equal(g.deck.length, 44);
  }
});

test('income is max(3, territories/3) plus continent bonuses', () => {
  const g = mk(3);
  for (const id of E.IDS) g.owner[id] = 1;
  for (const id of CONTINENTS.find(c => c.id === 'australia').territories) g.owner[id] = 0;
  assert.equal(E.income(g, 0), 3 + 2);
  g.owner.siam = 0; g.owner.india = 0; g.owner.china = 0; g.owner.japan = 0; g.owner.ural = 0;
  assert.equal(E.income(g, 0), 3 + 2); // 9 territories -> 3
  g.owner.mongolia = 0; g.owner.peru = 0; g.owner.egypt = 0;
  assert.equal(E.income(g, 0), 4 + 2); // 12 -> 4
});

test('trade values escalate 4,6,8,10,12,15,20,25', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(E.tradeValue), [4, 6, 8, 10, 12, 15, 20, 25]);
});

test('set rules', () => {
  const c = t => ({ type: t });
  assert.ok(E.isSet([c('infantry'), c('infantry'), c('infantry')]));
  assert.ok(E.isSet([c('infantry'), c('cavalry'), c('artillery')]));
  assert.ok(E.isSet([c('infantry'), c('infantry'), c('wild')]));
  assert.ok(!E.isSet([c('infantry'), c('infantry'), c('cavalry')]));
});

function toAttack(g) {
  while (g.phase === 'setup') { placeSetupAI(g); E.endSetupPass(g); }
  return g;
}

test('dice: attacker max 3, defender max 2, ties to defender, losses add up', () => {
  const g = toAttack(mk(3, 7));
  const pid = g.current;
  const from = E.owned(g, pid).find(id => E.T[id].adj.some(n => g.owner[n] !== pid));
  const to = E.T[from].adj.find(n => g.owner[n] !== pid);
  g.reserve[pid] = 0; g.phase = 'attack';
  for (let i = 0; i < 300; i++) {
    g.armies[from] = 10; g.armies[to] = 10; g.owner[to] = (pid + 1) % 3; g.occupy = null;
    const r = E.attack(g, from, to, 3);
    assert.equal(r.att.length, 3); assert.equal(r.def.length, 2);
    assert.equal(r.attLoss + r.defLoss, 2);
    const expectDef = (r.att[0] > r.def[0]) + (r.att[1] > r.def[1]);
    assert.equal(r.defLoss, expectDef);
  }
  g.armies[from] = 2; g.armies[to] = 1;
  const r = E.attack(g, from, to, 3);
  assert.equal(r.att.length, 1); assert.equal(r.def.length, 1);
  g.armies[from] = 1; g.occupy = null; g.owner[to] = (pid + 1) % 3; g.armies[to] = 1;
  assert.equal(E.attack(g, from, to), null, 'cannot attack with one army');
});

test('conquest forces a move of at least the dice rolled and leaves one behind', () => {
  const g = toAttack(mk(3, 9));
  const pid = g.current;
  const from = E.owned(g, pid).find(id => E.T[id].adj.some(n => g.owner[n] !== pid));
  const to = E.T[from].adj.find(n => g.owner[n] !== pid);
  g.reserve[pid] = 0; g.phase = 'attack';
  g.armies[from] = 50; g.armies[to] = 1;
  let r; do { r = E.attack(g, from, to, 3); } while (!r.conquered);
  assert.equal(g.occupy.min, 3);
  assert.equal(E.endAttack(g), false, 'cannot end attack mid-occupation');
  E.occupy(g, 1);
  assert.equal(g.armies[to], 3);
  assert.ok(g.armies[from] >= 1);
});

test('fortify only along a connected chain you own', () => {
  const g = toAttack(mk(2, 3));
  const pid = g.current;
  for (const id of E.IDS) { g.owner[id] = 1 - pid; g.armies[id] = 1; }
  for (const id of ['alaska', 'alberta', 'ontario', 'kamchatka']) g.owner[id] = pid;
  g.armies.alaska = 8;
  g.phase = 'fortify';
  assert.ok(E.reachable(g, 'alaska').has('ontario'));
  assert.ok(!E.reachable(g, 'alaska').has('quebec'));
  assert.ok(E.fortify(g, 'alaska', 'ontario', 99));
  assert.equal(g.armies.alaska, 1);
  assert.equal(g.armies.ontario, 8);
});

test('earning a card, trading gives armies and +2 on a pictured territory', () => {
  const g = toAttack(mk(3, 11));
  const p = E.cur(g);
  g.phase = 'attack'; g.conquered = true; g.reserve[p.id] = 0;
  const before = p.cards.length;
  E.endTurn(g);
  assert.equal(p.cards.length, before + 1);
  // Hand-craft a set on the next turn of that player.
  while (g.current !== p.id) { g.phase = 'attack'; g.conquered = false; E.endTurn(g); }
  const mine = E.owned(g, p.id)[0];
  p.cards = [{ id: 'x1', type: 'infantry', territory: mine }, { id: 'x2', type: 'infantry', territory: null }, { id: 'x3', type: 'infantry', territory: null }];
  const reserve = g.reserve[p.id], armies = g.armies[mine];
  const res = E.trade(g, ['x1', 'x2', 'x3']);
  assert.equal(res.value, 4);
  assert.equal(g.reserve[p.id], reserve + 4);
  assert.equal(g.armies[mine], armies + 2);
  assert.equal(p.cards.length, 0);
});

test('five cards forces a trade before attacking', () => {
  const g = toAttack(mk(3, 5));
  const p = E.cur(g);
  p.cards = ['infantry', 'cavalry', 'artillery', 'infantry', 'cavalry'].map((type, i) => ({ id: 'k' + i, type, territory: null }));
  g.reserve[p.id] = 0;
  assert.equal(E.endReinforce(g), false);
  const set = E.bestSet(g, p.id);
  E.trade(g, set.map(c => c.id));
  assert.equal(E.endReinforce(g), false, 'still has armies to place');
  E.reinforce(g, E.owned(g, p.id)[0], 99);
  assert.equal(E.endReinforce(g), true);
});

test('eliminating a player takes their cards', () => {
  const g = toAttack(mk(3, 13));
  const pid = g.current, victim = (pid + 1) % 3;
  for (const id of E.IDS) { g.owner[id] = pid; g.armies[id] = 1; }
  g.owner.japan = victim; g.armies.japan = 1; g.armies.kamchatka = 40;
  g.players[victim].cards = [{ id: 'v1', type: 'wild', territory: null }];
  g.phase = 'attack'; g.reserve[pid] = 0;
  let r; do { r = E.attack(g, 'kamchatka', 'japan', 3); } while (!r.conquered);
  assert.equal(g.players[victim].alive, false);
  assert.ok(E.cur(g).cards.some(c => c.id === 'v1'));
});

test('full AI-only games finish with a single winner and no rule breaks', () => {
  for (const [n, seed] of [[3, 1], [4, 2], [5, 3], [6, 4], [6, 99], [2, 5]]) {
    const g = mk(n, seed);
    while (g.phase === 'setup') { placeSetupAI(g); E.endSetupPass(g); }
    let steps = 0;
    while (g.phase !== 'gameover' && steps++ < 3000) {
      playAITurn(g);
      for (const id of E.IDS) assert.ok(g.armies[id] >= 1, `${id} has ${g.armies[id]}`);
    }
    assert.equal(g.phase, 'gameover', `game ${n}/${seed} ended after ${steps} turns`);
    assert.equal(new Set(Object.values(g.owner)).size, 1);
  }
});
