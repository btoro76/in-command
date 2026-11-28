import assert from 'node:assert/strict';
import * as E from '../js/engine.js';
import * as AI from '../js/ai.js';
const players=['Napoleon','Elizabeth I','Washington','Genghis Khan'].map((name,i)=>({name,color:['#688cb1','#b96d68','#759b7d','#c6a552'][i]}));
function ready(seed=1){const g=E.newGame({players,seed});while(g.phase==='setup'){AI.placeSetupAI(g);E.endSetupPass(g)}return g}
function give(g,type,id='test'){E.cur(g).cards.push({id,type});return id}
function enemy(g){return g.players.find(p=>p.id!==g.current)}
assert.equal(E.CARD_WEIGHTS.reduce((a,b)=>a+b,0),100);
assert(E.CARD_WEIGHTS.every(x=>x>=10));
assert.equal(E.IDS.length,42);
{
 const g=ready(),p=E.cur(g),id=E.owned(g,p.id)[0];assert.equal(p.cash,100);
 assert(E.playCard(g,give(g,'recruitment'),{territory:id,n:5}));assert.equal(p.cash,50);
 assert(!E.playCard(g,give(g,'mobilization','next')));assert(E.buyCard(g));assert.equal(p.cash,40);assert(!E.buyCard(g));
 assert.equal(E.deserialize(E.serialize(g)).players.length,4);
}
{
 const g=ready(),p=E.cur(g),id=E.owned(g,p.id)[0],n=g.armies[id];
 assert(E.playCard(g,give(g,'fortifications'),{territory:id}));assert.equal(E.defenseStrength(g,id),2*n);assert.equal(E.offensiveStrength(g,id),n);
}
{
 const g=ready(),p=E.cur(g),other=enemy(g);other.cards=[{id:'a',type:'recruitment'},{id:'b',type:'mobilization'}];
 assert(E.playCard(g,give(g,'espionage'),{target:other.id}));assert.equal(other.cards.length,0);assert.equal(p.cards.length,2);
}
{
 const g=ready(),p=E.cur(g),other=enemy(g);other.cards=[{id:'i',type:'intelligence'},{id:'b',type:'mobilization'}];const cash=other.cash;
 assert(E.playCard(g,give(g,'espionage'),{target:other.id}));assert.equal(other.cards.length,1);assert.equal(other.cards[0].id,'b');assert.equal(other.cash,cash);assert.equal(p.cards.length,0);
}
{
 const g=ready(),p=E.cur(g),other=enemy(g);assert(E.playCard(g,give(g,'diplomacy'),{target:other.id}));assert(E.truce(g,p.id,other.id));E.startTurn(g);assert(!E.truce(g,p.id,other.id));
}
{
 const g=ready(),p=E.cur(g),id=E.owned(g,p.id)[0];g.armies[id]=3;
 assert(E.playCard(g,give(g,'offensive-surge'),{territory:id}));assert.equal(E.offensiveStrength(g,id),8);assert.equal(E.defenseStrength(g,id),3);g.phase='attack';assert(E.endAttack(g));assert.equal(E.offensiveStrength(g,id),3);
}
for(let seed=1;seed<=12;seed++){const g=ready(seed);for(let i=0;i<700&&g.phase!=='gameover';i++){const a=AI.nextAction(g);assert(a&&AI.apply(g,a),JSON.stringify(a));assert(g.players.every(p=>p.cash>=0));assert(E.IDS.every(id=>g.armies[id]>=0));}}
console.log('Passed: card weights, costs, limits, fortifications, espionage, counterintelligence, diplomacy, surge and 12 AI simulations.');
