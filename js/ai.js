// Computer opponents. nextAction() returns one step at a time so the UI can animate it;
// playAITurn() runs a whole turn instantly (used by tests and the fast-forward).
import { CONTINENTS } from './map-data.js?v=15';
import * as E from './engine.js?v=15';

const enemyAdj = (g, id) => E.T[id].adj.filter(n => g.owner[n] !== g.owner[id]);
const enemyPressure = (g, id) => enemyAdj(g, id).reduce((s, n) => s + g.armies[n], 0);

// The continent this player should be working on.
function goalContinent(g, pid) {
  let best = null, bestScore = -Infinity;
  for (const c of CONTINENTS) {
    const mine = c.territories.filter(id => g.owner[id] === pid).length;
    if (mine === c.territories.length) continue;
    const theirs = c.territories.filter(id => g.owner[id] !== pid).reduce((s, id) => s + g.armies[id], 0);
    const score = (mine / c.territories.length) * 10 + c.bonus / c.territories.length * 3 - theirs / c.territories.length;
    if (score > bestScore) { best = c; bestScore = score; }
  }
  return best;
}

function placementScores(g, pid) {
  const goal = goalContinent(g, pid);
  const held = new Set(E.continentsOf(g, pid).map(c => c.id));
  return E.owned(g, pid)
    .filter(id => enemyAdj(g, id).length)
    .map(id => {
      const t = E.T[id];
      let s = enemyPressure(g, id) - g.armies[id] * 0.6;
      if (goal && t.continent === goal.id) s += 6;
      if (goal && t.adj.some(n => E.T[n].continent === goal.id && g.owner[n] !== pid)) s += 4;
      if (held.has(t.continent)) s += 5; // guard a continent we hold
      return { id, s };
    })
    .sort((a, b) => b.s - a.s);
}

export function placeSetupAI(g) {
  const pid = g.current;
  while (g.reserve[pid] > 0) {
    const top = placementScores(g, pid).slice(0, 4);
    const pick = top.length ? top[Math.floor(g.rand() * top.length)].id : E.owned(g, pid)[0];
    E.placeSetup(g, pid === g.current ? pick : pick, Math.min(g.reserve[pid], 1 + Math.floor(g.rand() * 3)));
  }
}

function bestAttack(g, pid) {
  const goal = goalContinent(g, pid);
  const weak = new Set(g.players.filter(p => p.alive && p.id !== pid && E.owned(g, p.id).length <= 2).map(p => p.id));
  const enemyHeld = new Set(CONTINENTS.filter(c => c.territories.every(id => g.owner[id] === g.owner[c.territories[0]] && g.owner[id] !== pid)).map(c => c.id));
  let best = null, bestScore = 0;
  for (const from of E.owned(g, pid)) {
    if (E.offensiveStrength(g,from) < 3) continue;
    for (const to of new Set([...E.T[from].adj,...(E.navalReady(g)&&g.naval.from===from?[g.naval.to]:[])])) {
      if (!E.canAttack(g,from,to)) continue;
      const a = E.attackStrength(g,from,to), d = g.armies[to];
      const edge = a - 1 - d;
      if (edge < 2 && !(a >= 4 && a / d >= 2)) continue;
      let s = edge + a / d;
      if (goal && E.T[to].continent === goal.id) s += 5;
      if (enemyHeld.has(E.T[to].continent)) s += 6;
      if (weak.has(g.owner[to])) s += 8;
      if (!g.conquered) s += 3; // always try to earn a card
      if (s > bestScore) { best = { from, to }; bestScore = s; }
    }
  }
  return best;
}

function occupyAmount(g) {
  const { from, to, min } = g.occupy;
  const max = g.occupy.max??g.armies[from]-1;
  const fromThreat = enemyAdj(g, from).length, toThreat = enemyAdj(g, to).length;
  if (fromThreat === 0) return max;
  if (toThreat === 0) return min;
  return Math.max(min, Math.ceil(max * 0.6));
}

function fortifyMove(g, pid) {
  const interior = E.owned(g, pid).filter(id => !enemyAdj(g, id).length && g.armies[id] > 1)
    .sort((a, b) => g.armies[b] - g.armies[a]);
  for (const from of interior) {
    const dest = [...E.reachable(g, from)].filter(id => enemyAdj(g, id).length)
      .sort((a, b) => (enemyPressure(g, b) - g.armies[b]) - (enemyPressure(g, a) - g.armies[a]))[0];
    if (dest) return { type: 'fortify', from, to: dest, n: g.armies[from] - 1 };
  }
  return { type: 'endTurn' };
}

export function nextAction(g) {
  const pid = g.current, p = g.players[pid];
  switch (g.phase) {
    case 'setup':
      return g.reserve[pid] > 0 ? { type: 'setupAll' } : { type: 'endSetupPass' };
    case 'reinforce': {
      if(!p.human && !g.bought && p.cash>=10) return {type:'buyCard'};
      if(!p.human && E.cardsPlayed(g)<E.cardLimit(g)){
        const own=placementScores(g,pid).map(x=>x.id), target=g.players.filter(x=>x.alive&&x.id!==pid).sort((a,b)=>b.cards.length-a.cards.length)[0];
        for(const c of E.playableCards(g,p)){
          if(E.cardUnavailable(g,p,c))continue;
          if(c.type==='naval-expedition'&&g.naval)continue;
          if(c.type==='mobilization'&&g.extraMove)continue;
          if(c.type==='relentless-advance'&&g.doubleCash)continue;
          let opts=null;
          if(c.type==='recruitment'&&own.length&&p.cash>=10)opts={territory:own[0],n:Math.min(5,Math.floor(p.cash/10))};
          if(c.type==='fortifications'&&!p.fortUsed){const t=own.find(id=>!g.fortified[id]);if(t)opts={territory:t};}
          if(c.type==='offensive-surge'){const t=own.find(id=>E.canOccupyFrom(g,id));if(t)opts={territory:t};}
          if(c.type==='naval-expedition'){const from=E.owned(g,pid).filter(id=>E.navalTargets(g,id).length&&g.armies[id]>=3).sort((x,y)=>g.armies[y]-g.armies[x])[0];if(from){const to=E.navalTargets(g,from).sort((x,y)=>g.armies[x]-g.armies[y])[0];opts={territory:from,to,n:Math.min(5,g.armies[from]-1)};}}
          if(c.type==='espionage'&&target?.cards.length)opts={target:target.id,steal:target.cards[Math.floor(g.rand()*target.cards.length)].id};
          if(c.type==='mobilization')opts={};
          if(c.type==='imperial-treasury'||c.type==='relentless-advance')opts={};
          if(c.type==='continental-army'&&own.length)opts={territory:own[0]};
          if(c.type==='intelligence'&&target?.cards.length&&p.cards.filter(x=>x.type==='intelligence').length>1)opts={};
          if(opts)return {type:'playCard',id:c.id,opts};
        }
      }
      if (g.reserve[pid] > 0) {
        const top = placementScores(g, pid);
        const id = top.length ? top[0].id : E.owned(g, pid)[0];
        const n = g.reserve[pid] > 6 && top.length > 1 ? Math.ceil(g.reserve[pid] * 0.6) : g.reserve[pid];
        return { type: 'place', id, n };
      }
      return { type: 'endReinforce' };
    }
    case 'attack': {
      if (g.occupy) return { type: 'occupy', n: occupyAmount(g) };
      const a = bestAttack(g, pid);
      return a ? { type: 'attack', ...a } : { type: 'endAttack' };
    }
    case 'fortify':
      return fortifyMove(g, pid);
  }
  return null;
}

export function apply(g, a) {
  switch (a.type) {
    case 'setupAll': placeSetupAI(g); return true;
    case 'endSetupPass': E.endSetupPass(g); return true;
    case 'buyCard': return !!E.buyCard(g);
    case 'playCard': return E.playCard(g,a.id,a.opts);
    case 'place': return E.reinforce(g, a.id, a.n);
    case 'endReinforce': return E.endReinforce(g);
    case 'attack': return !!E.attack(g, a.from, a.to, 3);
    case 'occupy': return E.occupy(g, a.n);
    case 'endAttack': return E.endAttack(g);
    case 'fortify': return E.fortify(g, a.from, a.to, a.n);
    case 'endTurn': return E.endTurn(g);
  }
  return false;
}

export function playAITurn(g, maxSteps = 2000) {
  const start = g.current, startTurn = g.turn;
  for (let i = 0; i < maxSteps; i++) {
    if (g.phase === 'gameover' || g.current !== start || g.turn !== startTurn) return;
    const a = nextAction(g);
    if (!a || !apply(g, a)) throw new Error(`AI stuck: ${JSON.stringify(a)} in ${g.phase}`);
  }
  throw new Error('AI turn did not finish');
}


