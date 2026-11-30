// In Command rules. Pure state + functions, no DOM, so it can be tested in Node.
import { CONTINENTS, TERRITORIES } from './map-data.js?v=17';

export const T = Object.fromEntries(TERRITORIES.map(t => [t.id, t]));
export const IDS = TERRITORIES.map(t => t.id);
export const START_ARMIES = { 2: 40, 3: 35, 4: 30, 5: 25, 6: 20 };
export const CARD_TYPES = ["recruitment","intelligence","fortifications","offensive-surge","mobilization","espionage","naval-expedition","imperial-treasury","continental-army","relentless-advance"];
export const CARD_WEIGHTS = [0,24,12,12,24,12,4,4,4,4];
export const SIGNATURES=['naval-expedition','imperial-treasury','continental-army','relentless-advance'];
export const playableCards=(g,p)=>[...p.cards,...(g.mode==='empires'&&p.signatureUses>0?[{id:'signature-'+p.id,type:({'Napoleon':'naval-expedition','Washington':'continental-army','Xerxes':'imperial-treasury','Genghis Khan':'relentless-advance'}[p.name]??SIGNATURES[p.id]),signature:true}]:[])];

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

export const EMPIRES = [{"name":"Europe","territories":["iceland","uk","scandinavia","northern_europe","ukraine","ural","siberia","yakutsk","southern_europe","irkutsk","greenland"]},{"name":"Africa & Middle East","territories":["north_africa","egypt","east_africa","congo","south_africa","madagascar","middle_east","afghanistan","india","western_europe"]},{"name":"Americas","territories":["northwest_territory","ontario","quebec","western_us","eastern_us","central_america","venezuela","peru","argentina","brazil","alberta"]},{"name":"Asia & Australia","territories":["kamchatka","mongolia","japan","china","siam","indonesia","new_guinea","western_australia","eastern_australia","alaska"]}];

export function newGame({ players, seed = Date.now(), mode = 'classic' }) {
  if (players.length !== 4) throw new Error('Four players required');
  const rand = rng(seed);
  const g = {
    seed, rand: null, mode: mode === 'empires' ? 'empires' : 'classic',
    players: players.map((p, i) => ({ id: i, name: p.name, color: p.color, human: !!p.human, cards: [], alive: true, cash: 100, fortUsed:false, signatureUses:mode==='empires'?4:0 })),
    owner: {}, armies: {},
    current: 0, phase: 'setup', turn: 0,
    reserve: {},               // armies left to place, per player (setup), or for current player
    conquered: false,          // took a territory this turn (earns a card)
    fortified: {}, damage: {}, temporary: {}, truces: [], cardSerial: 0, bought: false, played: false, extraMove: false,
    occupy: null,              // { from, to, min }
    lastRoll: null,
    winner: null,
    log: [],
  };
  g.rand = rand;

  // Deal territories round-robin, one army each.
  if(g.mode === 'empires') {
    const regions={'Napoleon':0,'Xerxes':1,'Washington':2,'Genghis Khan':3};
    g.players.forEach(p=>EMPIRES[regions[p.name]??p.id].territories.forEach(id=>{g.owner[id]=p.id;g.armies[id]=1;}));
  } else {
    const order = shuffle([...IDS], rand);
    order.forEach((id, i) => { const pid = i % players.length; g.owner[id] = pid; g.armies[id] = 1; });
  }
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
  g.bought = false; g.played = 0; g.doubleCash=false; g.naval=null; g.navalSurvivors={}; g.extraMove = false; g.temporary = {};
  g.truces = []; g.damage={};
  g.conquered = false;
  g.occupy = null;
  g.lastRoll = null;
  g.reserve = { [p.id]: income(g, p.id) };
  const conts = continentsOf(g, p.id);
  say(g, `${p.name}: +${g.reserve[p.id]} armies` + (conts.length ? ` (holds ${conts.map(c => c.name).join(', ')})` : ''), 'turn');
}

export const mustTrade = () => false;
export const bestSet = () => null;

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

function awardCard(g,type){ const card={id:'card-'+(++g.cardSerial),type}; cur(g).cards.push(card); return card; }
export function buyCard(g) {
  const p = cur(g);
  if (!canUseCards(g) || g.bought || p.cash < 10) return null;
  let r = g.rand() * 100, i = 0;
  while (i < CARD_WEIGHTS.length-1 && r >= CARD_WEIGHTS[i]) r -= CARD_WEIGHTS[i++];
  const card = awardCard(g,CARD_TYPES[i]);
  p.cash -= 10; g.bought = true;
  say(g, p.name + ' purchased a card', 'card');
  return card;
}
export const canUseCards = g => ['reinforce','attack','fortify'].includes(g.phase) && !g.occupy;
export const truce = (g,a,b) => g.truces.some(t => (t.initiator===a && t.other===b)||(t.initiator===b && t.other===a));
// Board-game coastal territories, not extra permanent adjacency.
export const COASTAL = new Set(IDS.filter(id=>!['alberta','ontario','afghanistan','ural','mongolia','irkutsk','congo'].includes(id)));
export function navalTargets(g,from){return COASTAL.has(from)&&g.owner[from]===g.current&&g.armies[from]>1?IDS.filter(to=>COASTAL.has(to)&&g.owner[to]!==g.current):[];}
export const cardLimit=g=>g.mode==='empires'?2:1;
export const cardsPlayed=g=>Number(g.played||0);
export const cardCount=(g,p)=>p.cards.length+(g.mode==='empires'&&p.alive?(p.signatureUses||0):0);
export function cardUnavailable(g,p,c){
 if(g.current!==p.id||!canUseCards(g))return 'Available during your turn after occupation.';
 if(cardsPlayed(g)>=cardLimit(g))return 'Card limit reached this turn.';
 if(c.type==='recruitment'&&p.cash<10)return 'Recruitment costs $10 per division.';
 if(c.type==='fortifications'&&p.fortUsed)return 'Fortifications already used this game.';
 if(['offensive-surge','naval-expedition'].includes(c.type)&&g.phase==='fortify')return 'Use before ending attacks.';
 if(c.type==='naval-expedition'&&g.naval)return 'A naval expedition is already active.';
 if(c.type==='mobilization'&&g.extraMove)return 'Mobilization is already active.';
 if(c.type==='relentless-advance'&&g.doubleCash)return 'Relentless Advance is already active.';
 if(c.type==='naval-expedition'&&!owned(g,p.id).some(id=>navalTargets(g,id).length))return 'Need a coastal territory with spare divisions.';
 if(c.type==='espionage'&&!g.players.some(x=>x.alive&&x.id!==p.id&&x.cards.length))return 'No opponent has cards.';
 return '';
}
export function playCard(g,id,opts={}) {
  const p=cur(g), c=playableCards(g,p).find(x=>x.id===id);
  if (!c || cardUnavailable(g,p,c)) return false;
  const n=Number(opts.n), cost=c.type==='recruitment'?10*n:0;
  if (!Number.isInteger(cost)||cost<0||p.cash<cost) return false;
  const target=g.players[opts.target], territory=opts.territory;
  const validTarget=target && target.alive && target.id!==p.id;
  const own= territory && g.owner[territory]===p.id;
  if(c.type==='recruitment' && (!Number.isInteger(n)||n<1||n>5||!own)) return false;
  if(c.type==='fortifications' && (!own||g.fortified[territory]||p.fortUsed)) return false;
  if(c.type==='offensive-surge' && !own) return false;
  if(c.type==='naval-expedition'&&(!navalTargets(g,territory).includes(opts.to)||!Number.isInteger(n)||n<1||n>=g.armies[territory]))return false;
  if(c.type==='continental-army'&&!own)return false;
  if(c.type==='espionage'&&(!validTarget||!target.cards.some(x=>x.id===opts.steal)))return false;
  const opponents=g.players.filter(x=>x.alive&&x.id!==p.id);
  p.cash-=cost; if(c.signature)p.signatureUses--;else p.cards=p.cards.filter(x=>x.id!==id);g.played=cardsPlayed(g)+1;
  const steal=(victim,chosen)=>{
    const intel=victim.cards.find(x=>x.type==='intelligence');
    if(intel){victim.cards=victim.cards.filter(x=>x.id!==intel.id);say(g,victim.name+' blocked card theft','card');return;}
    if(!victim.cards.length)return;
    const taken=[chosen?victim.cards.find(x=>x.id===chosen):victim.cards[Math.floor(g.rand()*victim.cards.length)]];
    victim.cards=victim.cards.filter(x=>!taken.includes(x));p.cards.push(...taken);
  };
  switch(c.type){
    case 'intelligence': steal(opponents[Math.floor(g.rand()*opponents.length)],false);break;
    case 'espionage': steal(target,opts.steal);break;
    case 'recruitment':g.armies[territory]+=n;break;
    case 'fortifications':g.fortified[territory]=true;p.fortUsed=true;g.damage[territory]=0;break;
    case 'offensive-surge':g.temporary[territory]=(g.temporary[territory]||0)+4;break;
    case 'naval-expedition':g.naval={from:territory,to:opts.to,permanent:n,temporary:5};break;
    case 'imperial-treasury':p.cash+=50;break;
    case 'continental-army':g.armies[territory]+=5;break;
    case 'relentless-advance':g.doubleCash=true;break;
    case 'mobilization':g.extraMove=true;break;
  }
  say(g,p.name+' played '+c.type,'card');return true;
}
export const offensiveStrength=(g,id)=>g.armies[id]+(g.temporary[id]||0)+(g.naval?.from===id?g.naval.temporary:0);
export const isNaval=(g,from,to)=>g.naval?.from===from&&g.naval?.to===to;
export const navalReady=(g)=>!!g.naval&&g.naval.permanent>0&&g.owner[g.naval.from]===g.current&&g.owner[g.naval.to]!==g.current;
export const attackStrength=(g,from,to)=>isNaval(g,from,to)?1+g.naval.permanent+g.naval.temporary:g.armies[from]+(g.temporary[from]||0);
export const defenseStrength=(g,id)=>g.fortified[id]?g.armies[id]+Math.max(0,Math.min(4,g.armies[id])-(g.damage[id]||0)):g.armies[id];

// ---------- Attack ----------

export function canOccupyFrom(g,id){return g.armies[id]>1 || [...reachable(g,id)].some(t=>g.armies[t]>1) || (g.navalSurvivors?.[id]||0)>0;}
export function canAttackFrom(g, id) {
  return g.owner[id]===g.current && ((navalReady(g)&&g.naval.from===id)|| (g.armies[id]+(g.temporary[id]||0)>=2&&canOccupyFrom(g,id)&&T[id].adj.some(n=>g.owner[n]!==g.current)));
}

export function canAttack(g, from, to) {
  return g.phase==='attack'&&!g.occupy&&g.owner[from]===g.current&&g.owner[to]!==g.current&&(isNaval(g,from,to)?navalReady(g):T[from].adj.includes(to)&&attackStrength(g,from,to)>=2&&canOccupyFrom(g,from));
}

export const maxAttackDice = (g,from,to) => Math.min(3,attackStrength(g,from,to)-1);

// One roll. Returns { att, def, attLoss, defLoss, conquered }.
export function attack(g, from, to, dice = 3) {
  if (!canAttack(g, from, to)) return null;
  const a = Math.max(1, Math.min(dice, maxAttackDice(g, from,to)));
  const d = Math.min(2, defenseStrength(g,to));
  const roll = n => Array.from({ length: n }, () => 1 + Math.floor(g.rand() * 6)).sort((x, y) => y - x);
  const att = roll(a), def = roll(d);
  let attLoss = 0, defLoss = 0;
  for (let i = 0; i < Math.min(a, d); i++) {
    if (att[i] > def[i]) defLoss++; else attLoss++;
  }
  const naval=isNaval(g,from,to);
  if(naval){const absorbed=Math.min(attLoss,g.naval.temporary);g.naval.temporary-=absorbed;const loss=attLoss-absorbed;g.naval.permanent-=loss;g.armies[from]-=loss;}
  else {const absorbed=Math.min(attLoss,g.temporary[from]||0);const ordinary=Math.max(0,(g.temporary[from]||0)-(g.navalSurvivors?.[from]||0));g.navalSurvivors??={};g.navalSurvivors[from]=Math.max(0,(g.navalSurvivors[from]||0)-Math.max(0,absorbed-ordinary));g.temporary[from]=(g.temporary[from]||0)-absorbed;g.armies[from]-=attLoss-absorbed;}
  if(g.fortified[to]){const shield=Math.max(0,Math.min(4,g.armies[to])-(g.damage[to]||0));const absorbed=Math.min(shield,defLoss);g.damage[to]=(g.damage[to]||0)+absorbed;g.armies[to]-=defLoss-absorbed;}else g.armies[to]-=defLoss;
  const res = { from, to, att, def, attLoss, defLoss, conquered: false };
  g.lastRoll = res;
  if (g.armies[to] === 0) {
    const loser = g.owner[to];
    g.owner[to] = g.current;
    cur(g).cash += g.doubleCash?10:5; delete g.fortified[to]; delete g.damage[to];
    g.conquered = true;
    res.conquered = true;
    // Must move in at least as many armies as dice rolled; the dice are "standing" on it.
    if(g.armies[from]===1&&!naval){const donor=[...reachable(g,from)].find(t=>t!==to&&g.armies[t]>1); if(donor){g.armies[donor]--;g.armies[from]++;}else if((g.navalSurvivors?.[from]||0)>0){g.navalSurvivors[from]--;g.temporary[from]--;g.armies[from]++;}}
    g.occupy = { from, to, min: naval?g.naval.permanent:Math.max(1,Math.min(a,g.armies[from]-1)), max:naval?g.naval.permanent:g.armies[from]-1, naval };
    say(g, `${cur(g).name} took ${T[to].name}`, 'capture');
    if (owned(g, loser).length === 0) eliminate(g, loser);
  }
  if(naval&&!res.conquered&&g.naval.permanent<=0)g.naval=null;
  return res;
}

// Attack repeatedly until conquered or the attacker can't continue.
export function blitz(g, from, to, stopAt = 1) {
  const rolls = [];
  while (canAttack(g, from, to) && attackStrength(g,from,to) > stopAt) {
    const r = attack(g, from, to, 3);
    rolls.push(r);
    if (r.conquered) break;
  }
  return rolls;
}

export function occupy(g, n) {
  if (!g.occupy) return false;
  const { from, to, min, max, naval } = g.occupy;
  n = Math.max(min, Math.min(n, max??g.armies[from]-1));
  g.armies[from] -= n;
  g.armies[to] = n;
  g.navalSurvivors??={};if(naval){g.temporary[to]=(g.temporary[to]||0)+(g.naval?.temporary||0);g.navalSurvivors[to]=(g.navalSurvivors[to]||0)+(g.naval?.temporary||0);g.naval=null;}else{g.temporary[to]=(g.temporary[to]||0)+(g.temporary[from]||0);g.navalSurvivors[to]=(g.navalSurvivors[to]||0)+(g.navalSurvivors[from]||0);g.navalSurvivors[from]=0;g.temporary[from]=0;}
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
  g.temporary = {};g.naval=null;g.navalSurvivors={};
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
  if(!g.extraMove) endTurn(g);
  return true;
}

export function endTurn(g) {
  if (g.phase === 'gameover' || g.occupy) return false;
  if (!['attack', 'fortify'].includes(g.phase)) return false;
  const p = cur(g);
  if(g.conquered){const card=awardCard(g,g.rand()<0.5?'recruitment':'mobilization');say(g,p.name+' earned a '+card.type+' card','card');}
  g.temporary = {};g.naval=null;g.navalSurvivors={};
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
  if(g.players.length!==4 || !g.fortified) throw new Error('Old save incompatible');
  g.played=cardsPlayed(g); if(!g.navalSurvivors){g.navalSurvivors={};const recent=[];for(let i=g.log.length-1;i>=0;i--){if(g.log[i].kind==='turn')break;recent.push(g.log[i].text);}if(recent.includes(cur(g).name+' played naval-expedition')&&!recent.includes(cur(g).name+' played offensive-surge')){for(const id of owned(g,g.current))g.navalSurvivors[id]=g.temporary[id]||0;}} g.truces=[]; for(const p of g.players){if(p.name==='Elizabeth I')p.name='Xerxes';p.color=['#688cb1','#b96d68','#759b7d','#c6a552'][p.id];p.cards=p.cards.map(c=>c.type==='grand-offensive'?{...c,type:'naval-expedition'}:c).filter(c=>CARD_TYPES.includes(c.type));p.fortUsed??=Object.keys(g.fortified).some(id=>g.owner[id]===p.id);p.signatureUses??=g.mode==='empires'?4:0;} g.rand = rng(Date.now());
  return g;
}

