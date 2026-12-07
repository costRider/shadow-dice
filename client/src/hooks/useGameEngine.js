import {useState,useEffect,useRef,useCallback} from 'react';
import {useSocket} from '@/hooks/useSocket';
// All game rules execute only on the server. No local random roll or effect mutation.
export default function useGameEngine(room){
 const {socket,isConnected}=useSocket(); const roomId=room?.id;
 const [packet,setPacket]=useState(null);const [map,setMap]=useState(null);const [error,setError]=useState(null);const [ready,setReady]=useState(false);const [busy,setBusy]=useState(false);
 const latest=useRef(null); const locked=useRef(false);
 useEffect(()=>{
  if(!roomId)return;let active=true;latest.current=null;locked.current=false;setPacket(null);setMap(null);setReady(false);setBusy(false);setError(null);
  const accept=s=>{if(!active||s?.roomId!==roomId)return;const prev=latest.current;if(prev&&(prev.gameId!==s.gameId||s.revision<=prev.revision))return;latest.current=s;setPacket(s);};
  const join=()=>{if(!active)return;setReady(false);socket.timeout(8000).emit('game:join',{roomId},(err,res)=>{if(!active)return;if(err||!res?.ok){setError(res?.error||'게임 연결 실패');return;}setMap(res.room.mapInfo);accept(res.state);setReady(true);setError(null);});};
  const disconnected=()=>{setReady(false);setError('게임 연결 종료');locked.current=false;setBusy(false);};
  socket.on('game:state',accept);socket.on('connect',join);socket.on('disconnect',disconnected);if(socket.connected)join();else socket.connect();
  return()=>{active=false;socket.off('game:state',accept);socket.off('connect',join);socket.off('disconnect',disconnected);};
 },[roomId,socket]);
 const action=useCallback((name,extra={})=>{const s=latest.current;if(!roomId||!s||!socket.connected||!ready||locked.current)return;locked.current=true;setBusy(true);setError(null);socket.timeout(8000).emit('game:action',{roomId,gameId:s.gameId,revision:s.revision,action:name,...extra},(err,res)=>{locked.current=false;setBusy(false);if(err||!res?.ok)setError(res?.error||'행동 응답 시간 초과');});},[roomId,socket,ready]);
 const leaveGame=()=>new Promise(resolve=>{if(!socket.connected||!roomId)return resolve(false);socket.timeout(3000).emit('game:leave',{roomId},(err,res)=>resolve(!err&&res?.ok===true));});
 const s=packet||{};const phase=s.phase;
 return {map,tiles:map?.tiles||[],players:s.players||[],currentTurnPlayerId:s.currentTurnPlayerId??null,turnNumber:s.turnNumber??0,cameraPos:s.cameraPos||{x:0,y:0},dice:s.dice??null,isMoving:phase!=='ROLL',isWaitingDirection:phase==='DIRECTION',availableDirections:s.availableDirections,awaitingTaxRoll:phase==='TAX',awaitingAbilityRoll:phase==='ABIL',awaitingDOARoll:phase==='DOA',questionTileMap:s.questionTileMap||{},jokerTempMap:s.jokerTempMap||{},shufflingTileMap:s.shufflingTileMap||{},mapAttribute:s.mapAttribute||'NONE',gameEnded:phase==='ENDED',battle:s.battle,effect:s.effect,pending:s.pending,result:s.result,error,ready:ready&&isConnected,busy,handleRollDice:()=>action('roll'),handleChooseDirection:direction=>action('direction',{direction}),handleTaxRoll:()=>action('tax'),handleAbilityDiceRoll:()=>action('ability'),handleDOADiceRoll:()=>action('doa'),handleBattleAction:()=>action('battle'),leaveGame};
}
