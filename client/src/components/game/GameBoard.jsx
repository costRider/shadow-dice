import React from 'react';
import TileMap from './TileMap';
import PlayerPiece from './PlayerPiece';
import DicePanel from './DicePanel';
export default function GameBoard({players,tiles,map,cameraPos,currentPlayer,isMyTurn,currentUserId,dice,isMoving,isWaitingDirection,awaitingTaxRoll,awaitingAbilityRoll,awaitingDOARoll,jokerTempMap,questionTileMap,shufflingTileMap,onRollDice,onTaxRoll,onAbilityDiceRoll,onDOADiceRoll,availableDirections,onChooseDirection,gameEnded,showTurnBanner,setShowTurnBanner,battle,onBattleAction,effect,pending,result,error,ready,busy}){
 const enabled=ready&&!busy;const actor=battle&&(['item-attacker','attacker'].includes(battle.phase)?battle.attackerId:battle.defenderId);
 const name=id=>players.find(p=>p.id===id)?.nickname||id||'없음';
 return <div className="relative flex-1 min-h-0 w-full overflow-hidden bg-[url('/resources/bg/gameBackground.png')] bg-repeat" style={{backgroundSize:'1024px 1024px'}}>
  <div className="absolute left-1/2 top-1/2" style={{width:map?.width||1600,height:map?.height||900,transform:`translate(${-cameraPos.x}px, ${-cameraPos.y}px)`,transition:'transform 400ms linear'}}>
   <TileMap tiles={tiles} jokerTempMap={jokerTempMap} questionTileMap={questionTileMap} shufflingTileMap={shufflingTileMap}/>
   {players.filter(p=>!p.disconnected).map(p=><PlayerPiece key={p.id} tile={tiles.find(t=>t.id===p.position)} nickname={p.nickname}/>)}
  </div>
  {showTurnBanner&&currentPlayer&&!isMoving&&!gameEnded&&<button className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-black/70 text-white text-3xl px-6 py-3 rounded z-40" onClick={()=>setShowTurnBanner(false)}>{currentPlayer.nickname} 님의 턴입니다!</button>}
  <DicePanel currentPlayer={currentPlayer} isMyTurn={isMyTurn} onRoll={onRollDice} diceValue={dice} disabled={!enabled||isMoving||gameEnded}/>
  {effect&&<div className="absolute top-2 left-1/2 -translate-x-1/2 bg-black/80 text-white p-2 z-40">{name(effect.playerId)} · {effect.type}{effect.roll!=null?` · 주사위 ${effect.roll}`:''}{effect.rolls?` · ${effect.rolls.join(', ')}`:''}{effect.unsupported?' (미구현 효과)':''}</div>}
  {isWaitingDirection&&<div className="absolute bottom-24 left-1/2 -translate-x-1/2 bg-black/80 p-3 text-white z-[60]">{isMyTurn?Object.keys(availableDirections||{}).map(dir=><button className="bg-blue-600 px-3 py-2 m-1 rounded disabled:opacity-50" key={dir} disabled={!enabled} onClick={()=>onChooseDirection(dir)}>{dir}</button>):`${name(currentPlayer?.id)} 님의 방향 선택 대기 중`}</div>}
  {awaitingTaxRoll&&<Modal title="세금 주사위" canAct={isMyTurn&&enabled} waiting={!isMyTurn} onRoll={onTaxRoll}/>}
  {awaitingAbilityRoll&&<Modal title={`어빌리티 주사위 (${pending?.rolls?.length||0}/2)`} canAct={isMyTurn&&enabled} waiting={!isMyTurn} onRoll={onAbilityDiceRoll}/>}
  {awaitingDOARoll&&<Modal title={`DOA 목표: ${pending?.target}`} canAct={isMyTurn&&enabled} waiting={!isMyTurn} onRoll={onDOADiceRoll}/>}
  {battle&&<div className="absolute inset-0 z-[60] bg-black/70 flex items-center justify-center"><div className="bg-white text-black p-6 rounded text-center space-y-3"><h3 className="font-bold text-xl">전투 · {battle.round}라운드</h3><p>{name(battle.attackerId)} ({battle.attackRoll??'-'}) vs {name(battle.defenderId)} ({battle.defenseRoll??'-'})</p>{battle.phase==='end'?<p>{battle.result?.tie?'무승부 — 재전투':`${name(battle.result?.loserId)} 패배`}</p>:actor===currentUserId?<button disabled={!enabled} className="bg-blue-600 text-white px-4 py-2 rounded disabled:opacity-50" onClick={onBattleAction}>{battle.phase.startsWith('item-')?'준비 완료 (아이템 사용 미구현)':'전투 주사위 굴리기'}</button>:<p>{name(actor)} 님의 입력 대기 중</p>}</div></div>}
  {error&&<div className="absolute top-14 left-2 z-[70] bg-red-900 text-white p-2">{error}</div>}
  {gameEnded&&<div className="absolute inset-0 bg-black/80 flex items-center justify-center z-[80] text-white"><div className="text-center"><h2 className="text-3xl font-bold">게임 종료</h2><p>승자: {name(result?.winnerId)} · {result?.reason}</p>{result?.scores?.map(p=><p key={p.id}>{name(p.id)}: {p.gp} GP</p>)}</div></div>}
 </div>;
}
function Modal({title,canAct,waiting,onRoll}){return <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-[60]"><div className="bg-white text-black p-6 rounded text-center"><p className="font-bold mb-4">{title}</p>{waiting?<p>다른 플레이어의 입력 대기 중</p>:<button className="bg-blue-600 text-white px-6 py-3 rounded disabled:opacity-50" disabled={!canAct} onClick={onRoll}>주사위 굴리기</button>}</div></div>}
