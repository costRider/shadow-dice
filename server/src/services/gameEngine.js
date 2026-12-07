// Server-owned per-match state. No React or Socket.IO dependencies.
import { randomInt, randomUUID } from 'node:crypto';
const DIRECTIONS = ['UP','DOWN','LEFT','RIGHT'];
const RANDOM_TYPES = ['NORMAL','BLESS','CURSE','TREASURE','PLUS3','PLUS4','SPADE','CLOVER','TAX','ABIL25','ABIL','DOA','PRISON','DISK','WAND','SWORD','CUP'];
const ITEM_NAMES = ['4칸전후진','어빌-50','왕폭탄','여신의신발','어빌+25','저주','체인지','키퍼A','키퍼B','키퍼C','홀수저주','짝수저주','비둘기','어빌+50','어빌-25','오리발','자폭','아마게돈','날개','지혜의반지'];
const clone = v => structuredClone(v);
const parse = (v, fallback) => typeof v === 'string' ? JSON.parse(v) : v ?? fallback;
export function normalizeMap(map) {
  if (!Array.isArray(map?.tiles) || !map.tiles.length) throw Error('맵 타일 없음');
  const tiles = map.tiles.map(t => {
    const directions = parse(t.directions, {});
    if (!directions || typeof directions !== 'object' || Array.isArray(directions)) throw Error(`잘못된 방향: ${t.id}`);
    if (t.id == null || !Number.isFinite(Number(t.x)) || !Number.isFinite(Number(t.y))) throw Error('잘못된 타일 좌표/ID');
    return {...t, x:Number(t.x), y:Number(t.y), directions:Object.fromEntries(Object.entries(directions).map(([k,v]) => {
      if (!DIRECTIONS.includes(k) || v == null) throw Error(`잘못된 방향: ${t.id}/${k}`);
      return [k,v];
    }))};
  });
  const byId = new Map(tiles.map(t=>[String(t.id),t]));
  if (byId.size !== tiles.length || tiles.filter(t=>t.type==='START').length !== 1 || !tiles.some(t=>t.type==='GOAL')) throw Error('중복 ID 또는 START/GOAL 오류');
  for (const t of tiles) for (const [k,v] of Object.entries(t.directions)) {
    if (!byId.has(String(v))) throw Error(`없는 목적지: ${t.id}/${k}/${v}`);
    t.directions[k]=byId.get(String(v)).id;
  }
  const start=tiles.find(t=>t.type==='START'), visited=new Set(), queue=[start.id];
  while(queue.length){const id=queue.pop();if(visited.has(id))continue;visited.add(id);queue.push(...Object.values(byId.get(String(id)).directions));}
  if(!tiles.some(t=>t.type==='GOAL'&&visited.has(t.id)))throw Error('START에서 GOAL까지 연결된 경로 없음');
  return {...map,tiles};
}
export class GameEngine {
  constructor({roomId, map, players, random = (a,b)=>randomInt(a,b+1), schedule = setTimeout, cancel = clearTimeout, onState=()=>{}, onFinish=()=>{}, moveMs=450, effectMs=1000, inputMs=45000}) {
    this.map=normalizeMap(map); this.byId=new Map(this.map.tiles.map(t=>[t.id,t])); this.start=this.map.tiles.find(t=>t.type==='START');
    this.random=random; this.schedule=schedule; this.cancel=cancel; this.onState=onState; this.onFinish=onFinish; this.moveMs=moveMs; this.effectMs=effectMs; this.inputMs=inputMs; this.timer=null; this.inputTimer=null; this.closed=false;
    const ordered=[...players].sort((a,b)=>a.turnOrder-b.turnOrder);
    if (ordered.length<2 || new Set(ordered.map(p=>p.id)).size!==ordered.length || ordered.some((p,i)=>p.id==null || p.turnOrder!==i)) throw Error('턴 순서/참가자 오류');
    this.state={roomId, gameId:randomUUID(), revision:0, turnNumber:1, phase:'ROLL', currentTurnPlayerId:ordered[0].id, players:ordered.map(p=>({...p, selectedCharacters:parse(p.selectedCharacters,[]), position:this.start.id, movePath:[this.start.id], gp:0, taxRate:0, abilityGauge:0, items:Array.from({length:3},()=>this.item()), prisonTurns:0, diceLimit:null, disconnected:false})), dice:null, remainingSteps:0, availableDirections:null, mapAttribute:'NONE', questionTileMap:{}, jokerTempMap:{}, shufflingTileMap:{}, cameraPos:{x:this.start.x,y:this.start.y}, effect:null, battle:null, pending:null, result:null};
    this.chains=0; this.armInput();
  }
  item(){return {id:randomUUID(),name:ITEM_NAMES[this.random(0,ITEM_NAMES.length-1)]};}
  snapshot(){return clone(this.state);}
  player(id=this.state.currentTurnPlayerId){return this.state.players.find(p=>p.id===id);}
  tile(id){const t=this.byId.get(id); if(!t) throw Error(`없는 타일 ${id}`); return t;}
  focus(id){const t=this.tile(id);this.state.cameraPos={x:t.x,y:t.y};}
  clearTimers(){if(this.timer!=null)this.cancel(this.timer);if(this.inputTimer!=null)this.cancel(this.inputTimer);this.timer=this.inputTimer=null;}
  close(){this.closed=true;this.clearTimers();}
  publish(){if(this.closed)return;this.state.revision++;this.onState(this.snapshot());this.armInput();}
  later(fn,ms=this.moveMs){if(this.timer!=null)this.cancel(this.timer);this.timer=this.schedule(()=>{this.timer=null;if(this.closed||this.state.phase==='ENDED')return;try{fn();}catch(e){this.fail(e);}},ms);}
  fail(e){console.error('[game engine]',e);this.finish(null,'ENGINE_ERROR');}
  actor(){const s=this.state;if(s.phase==='BATTLE')return ['item-attacker','attacker'].includes(s.battle.phase)?s.battle.attackerId:s.battle.defenderId;return ['ROLL','DIRECTION','TAX','ABIL','DOA'].includes(s.phase)?s.currentTurnPlayerId:null;}
  armInput(){if(this.inputTimer!=null)this.cancel(this.inputTimer);this.inputTimer=null;const actor=this.actor();if(this.closed||!actor)return;const revision=this.state.revision;this.inputTimer=this.schedule(()=>{this.inputTimer=null;if(this.closed||revision!==this.state.revision)return;try{this.depart(actor,'TIMEOUT');}catch(e){this.fail(e);}},this.inputMs);}
  command(userId, {gameId,revision,action,direction}={}) {
    const s=this.state;
    if(this.closed||s.phase==='ENDED') throw Error('종료된 게임');
    if(gameId!==s.gameId||revision!==s.revision) throw Error('오래된 요청');
    if(this.actor()!==userId||!this.player(userId)||this.player(userId).disconnected) throw Error('조작 권한 없음');
    const expected={ROLL:'roll',DIRECTION:'direction',TAX:'tax',ABIL:'ability',DOA:'doa',BATTLE:'battle'}[s.phase];
    if(action!==expected)throw Error('현재 단계에서 실행할 수 없는 요청');
    if(action==='direction'&&!Object.hasOwn(s.availableDirections||{},direction))throw Error('잘못된 방향');
    // Synchronous phase mutation before publishing prevents double clicks.
    switch(action){case 'roll':this.roll();break;case 'direction':this.choose(direction);break;case 'tax':this.tax();break;case 'ability':this.ability();break;case 'doa':this.doa();break;case 'battle':this.battleAction();break;}
    return this.snapshot();
  }
  roll(){const p=this.player(),s=this.state;this.chains=0;s.effect=null;s.phase='MOVING';
    if(p.prisonTurns>0){const rolls=[this.random(1,6),this.random(1,6)];s.effect={type:'PRISON_ROLL',playerId:p.id,rolls};if(rolls[0]!==rolls[1]){p.prisonTurns--;s.dice=rolls[1];this.publish();this.later(()=>this.endTurn(),this.effectMs);return;}p.prisonTurns=0;}
    let n=p.diceLimit==='SPADE'?this.random(1,3):p.diceLimit==='CLOVER'?this.random(4,6):this.random(1,6);p.diceLimit=null;
    if(p.chessmanType==='DISK')n+=s.mapAttribute==='DISK'?2:s.mapAttribute==='WAND'?-2:0;
    s.dice=Math.max(0,n);s.remainingSteps=s.dice;this.publish();this.later(()=>s.remainingSteps?this.step():this.endTurn());
  }
  step(){const s=this.state,p=this.player();if(!p||p.disconnected)return this.endTurn();const t=this.tile(p.position);if(t.type==='GOAL')return this.finish(p.id,'GOAL');
    if(s.remainingSteps<=0)return this.resolveTile(t);const dirs=t.directions;const keys=Object.keys(dirs);
    if(!keys.length){s.effect={type:'DEAD_END',playerId:p.id,tileId:t.id};this.pauseEnd();return;}
    if(keys.length>1){s.phase='DIRECTION';s.availableDirections=dirs;this.publish();return;}
    this.moveForward(dirs[keys[0]]);
  }
  choose(dir){const s=this.state,id=s.availableDirections[dir];s.availableDirections=null;s.phase='MOVING';this.publish();this.later(()=>this.moveForward(id));}
  moveForward(id){const s=this.state,p=this.player();this.move(p,id,'forward');s.remainingSteps--;this.publish();this.later(()=>{const t=this.tile(id);if(t.type==='GOAL')return this.finish(p.id,'GOAL');if((s.questionTileMap[id]||s.jokerTempMap[id]||t.type)==='BATTLE'&&this.startBattle())return;if(s.remainingSteps>0)this.step();else this.resolveTile(t);});}
  move(p,id,kind){this.tile(id);p.position=id;if(kind==='forward'){p.gp++;p.movePath.push(id);}else if(kind==='warp'){p.movePath.push(id);}else if(kind==='start'){p.movePath=[id];}this.focus(id);}
  pauseEnd(){this.state.phase='EFFECT';this.publish();this.later(()=>this.endTurn(),this.effectMs);}
  resolveTile(tile, forcedType){const s=this.state,p=this.player();const type=forcedType||s.jokerTempMap[tile.id]||s.questionTileMap[tile.id]||tile.type;s.phase='EFFECT';s.effect={type,playerId:p.id,tileId:tile.id};
    if(++this.chains>100){s.effect={type:'CHAIN_LIMIT',playerId:p.id};return this.pauseEnd();}
    switch(type){
      case 'GOAL':return this.finish(p.id,'GOAL');
      case 'QUESTION':case 'JOKER': {const next=RANDOM_TYPES[this.random(0,RANDOM_TYPES.length-1)];s.shufflingTileMap[tile.id]=true;this.publish();this.later(()=>{delete s.shufflingTileMap[tile.id];(type==='QUESTION'?s.questionTileMap:s.jokerTempMap)[tile.id]=next;this.resolveTile(tile,next);},2000);return;}
      case 'TREASURE':if(p.items.length<5)p.items.push(this.item());break;
      case 'BLESS':while(p.items.length<5)p.items.push(this.item());break;
      case 'CURSE':p.items=[];break;
      case 'SPADE':case 'CLOVER':p.diceLimit=type;break;
      case 'ABIL25':p.abilityGauge=Math.min(100,p.abilityGauge+25);break;
      case 'PRISON':p.prisonTurns=3;break;
      case 'DISK':case 'WAND':case 'SWORD':case 'CUP':s.mapAttribute=type;break;
      case 'PLUS3':case 'PLUS4':s.remainingSteps=type==='PLUS3'?3:4;this.publish();this.later(()=>{s.phase='MOVING';this.publish();this.step();},this.effectMs);return;
      case 'TAX':s.phase='TAX';this.publish();return;
      case 'ABIL':s.phase='ABIL';s.pending={rolls:[]};this.publish();return;
      case 'DOA':s.phase='DOA';s.pending={target:this.random(1,6)};this.publish();return;
      case 'WARP1':case 'WARP2':case 'WARP3':{const n=tile.warp_order;let a=this.map.tiles.filter(t=>t.type===type&&t.id!==tile.id&&t.warp_order!=null&&n!=null&&(type==='WARP1'?t.warp_order===n:type==='WARP2'?t.warp_order<n:t.warp_order>n));a.sort((x,y)=>type==='WARP2'?y.warp_order-x.warp_order:x.warp_order-y.warp_order);const target=type==='WARP1'&&a.length?a[this.random(0,a.length-1)]:a[0];this.publish();this.later(()=>{if(target){this.move(p,target.id,'warp');this.publish();}this.later(()=>this.endTurn());},this.effectMs);return;}
      case 'BATTLE':if(this.startBattle())return;break;
      case 'START':case 'NORMAL':case 'PRACTICE':break;
      default:s.effect.unsupported=true;break;
    }this.pauseEnd();
  }
  tax(){const s=this.state,p=this.player(),r=this.random(1,6);p.taxRate=Math.min(100,p.taxRate+r*3);s.effect={...s.effect,roll:r,taxRate:p.taxRate};this.pauseEnd();}
  ability(){const s=this.state,p=this.player(),r=this.random(1,6);s.pending.rolls.push(r);s.effect={...s.effect,rolls:[...s.pending.rolls]};if(s.pending.rolls.length===2){if(s.pending.rolls[0]===r)p.abilityGauge=100;this.pauseEnd();}else this.publish();}
  doa(){const s=this.state,p=this.player(),r=this.random(1,6),d=Math.abs(s.pending.target-r);s.effect={...s.effect,target:s.pending.target,roll:r};s.phase='EFFECT';this.publish();this.later(()=>{if(d===0)this.endTurn();else if(d<=2)this.retreat(p,d*2,()=>this.endTurn());else{this.move(p,this.start.id,'start');this.publish();this.later(()=>this.endTurn());}},this.effectMs);}
  retreat(p,steps,done){const s=this.state;s.phase='MOVING';if(steps<=0||p.movePath.length<=1)return done();p.movePath.pop();this.move(p,p.movePath.at(-1),'back');this.publish();this.later(()=>this.retreat(p,steps-1,done));}
  startBattle(){const s=this.state,p=this.player();const d=s.players.find(x=>x.id!==p.id&&!x.disconnected&&x.position===p.position&&(!p.team||x.team!==p.team));if(!d)return false;s.phase='BATTLE';s.effect={type:'BATTLE',playerId:p.id,tileId:p.position};s.battle={attackerId:p.id,defenderId:d.id,phase:'item-attacker',attackRoll:null,defenseRoll:null,round:1};this.publish();return true;}
  battleAction(){const s=this.state,b=s.battle,a=this.player(b.attackerId),d=this.player(b.defenderId);if(b.phase==='item-attacker')b.phase='item-defender';else if(b.phase==='item-defender')b.phase='attacker';else if(b.phase==='attacker'){b.attackRoll=this.random(1,6)+(a.chessmanType==='SWORD'?(s.mapAttribute==='SWORD'?2:s.mapAttribute==='CUP'?-2:0):0);b.phase='defender';}else if(b.phase==='defender'){b.defenseRoll=this.random(1,6)+(d.chessmanType==='WAND'?(s.mapAttribute==='WAND'?2:s.mapAttribute==='DISK'?-2:0):0);b.phase='end';s.phase='EFFECT';const diff=Math.abs(b.attackRoll-b.defenseRoll);b.result={tie:!diff,loserId:!diff?null:b.attackRoll>b.defenseRoll?d.id:a.id,stepsBack:diff>=7?0:diff,backToStart:diff>=7};this.publish();this.later(()=>{if(!diff){b.phase='item-attacker';b.attackRoll=b.defenseRoll=null;delete b.result;b.round++;s.phase='BATTLE';this.publish();return;}const loser=this.player(b.result.loserId);s.battle=null;if(diff>=7){this.move(loser,this.start.id,'start');this.publish();this.later(()=>this.endTurn());}else this.retreat(loser,diff,()=>this.endTurn());},this.effectMs);return;}this.publish();}
  endTurn(){const s=this.state;if(s.phase==='ENDED')return;this.clearTimers();const active=s.players.filter(p=>!p.disconnected);if(active.length<=1)return this.finish(active[0]?.id??null,'LAST_PLAYER');const i=s.players.findIndex(p=>p.id===s.currentTurnPlayerId);const next=Array.from({length:s.players.length},(_,k)=>s.players[(i+k+1)%s.players.length]).find(p=>!p.disconnected);s.currentTurnPlayerId=next.id;s.turnNumber++;s.phase='ROLL';s.dice=null;s.remainingSteps=0;s.pending=null;s.availableDirections=null;s.effect=null;s.battle=null;s.jokerTempMap={};s.shufflingTileMap={};this.focus(next.position);this.publish();}
  depart(userId,reason='LEFT'){const s=this.state,p=this.player(userId);if(!p||p.disconnected||s.phase==='ENDED')return;p.disconnected=true;const active=s.players.filter(x=>!x.disconnected);if(active.length<=1)return this.finish(active[0]?.id??null,reason);if(userId===s.currentTurnPlayerId)return this.endTurn();if(s.battle?.defenderId===userId){s.battle=null;return this.endTurn();}this.publish();}
  finish(winnerId,reason){const s=this.state;if(s.phase==='ENDED'||this.closed)return;this.clearTimers();s.phase='ENDED';s.availableDirections=null;s.battle=null;s.pending=null;s.remainingSteps=0;s.shufflingTileMap={};s.jokerTempMap={};s.result={winnerId,reason,scores:s.players.map(p=>({id:p.id,gp:Math.max(0,Math.floor(p.gp*(1-p.taxRate/100)))}))};this.publish();this.onFinish(this.snapshot());}
}
