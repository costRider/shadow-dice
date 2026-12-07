import { GameEngine } from './gameEngine.js';
import { getRoomWithMapInfo, beginGameRoom, updateRoomStatus, leaveRoom, getRoomById } from './roomModel.js';
import { updateUserStatusWithSocket, getUserProfile } from './userModel.js';
import { roomEvents } from '../events.js';
const games=new Map();
export const gameChannel=id=>`game:${id}`;
export const getGame=id=>games.get(id);
export function startGame(io,roomId,expectedIds){
  if(games.has(roomId))throw Error('이미 시작된 게임');
  // beginGameRoom performs DB validation, assignment and status change in one transaction.
  const room=getRoomWithMapInfo(roomId);if(!room||room.status!=='WAITING')throw Error('대기 중인 방이 아닙니다');
  let engine;
  try { beginGameRoom(roomId,expectedIds,players=>{
    engine=new GameEngine({roomId,map:room.mapInfo,players:players.map(p=>({...p,equippedItems:getUserProfile(p.id)?.equippedItems||[]})),onState:s=>io.to(gameChannel(roomId)).emit('game:state',s),onFinish:()=>{updateRoomStatus(roomId,'FINISHED');roomEvents.emit('list-changed');}});
  }); } catch(e){engine?.close();throw e;}
  games.set(roomId,engine);roomEvents.emit('list-changed');return engine.snapshot();
}
export function getGameData(roomId,userId){
  const engine=getGame(roomId);if(!engine)return null;
  const state=engine.snapshot();if(!state.players.some(p=>p.id===userId&&!p.disconnected))return null;
  const room=getRoomWithMapInfo(roomId);if(!room)return null;
  const {password: _password,...safeRoom}=room;
  return {room:{...safeRoom,players:state.players,mapInfo:engine.map,currentTurnPlayerId:state.currentTurnPlayerId},players:state.players,state};
}
export function departGame(roomId,userId,status='OFFLINE',socketId=null){
  const engine=getGame(roomId);if(!engine||!engine.state.players.some(p=>p.id===userId))return;
  engine.depart(userId);
  const room=getRoomById(roomId);
  if(room?.players.some(p=>p.userId===userId)){leaveRoom(roomId,userId);roomEvents.emit('list-changed');}
  updateUserStatusWithSocket(userId,status,socketId);
  if(!getRoomById(roomId))releaseGame(roomId);
}
export function releaseGame(roomId){const engine=getGame(roomId);if(engine){engine.close();games.delete(roomId);}}
