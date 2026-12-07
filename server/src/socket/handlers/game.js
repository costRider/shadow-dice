import { gameChannel,getGame,getGameData,departGame } from '../../services/gameSessions.js';
// Authenticate from the same express-session used by HTTP, never from a supplied playerId.
export default function handleGame(io,socket){
  const userId=()=>socket.request.session?.user?.id;
  const respond=(ack,body)=>{if(typeof ack==='function')ack(body);};
  socket.on('game:join',async (payload,ack)=>{
    try{const {roomId}=payload||{};const id=userId();const data=id&&getGameData(roomId,id);if(!data)throw Error('게임에 참여할 수 없습니다');
      if(socket.data.gameRoomId&&socket.data.gameRoomId!==roomId)throw Error('이미 다른 게임에 참여 중');
      await socket.join(gameChannel(roomId));socket.data.gameRoomId=roomId;
      // Read again after joining, so no state update can be lost during join.
      const latest=getGameData(roomId,id);if(!latest)throw Error('게임이 종료되었거나 이탈했습니다');
      respond(ack,{ok:true,...latest});
    }catch(e){respond(ack,{ok:false,error:e.message});}
  });
  socket.on('game:action',(payload,ack)=>{
    try{const {roomId,...command}=payload||{};const id=userId();if(!id||socket.data.gameRoomId!==roomId||!socket.rooms.has(gameChannel(roomId)))throw Error('게임 참여 필요');const game=getGame(roomId);if(!game)throw Error('게임 없음');game.command(id,command);respond(ack,{ok:true});}
    catch(e){respond(ack,{ok:false,error:e.message});}
  });
  socket.on('game:leave',(payload,ack)=>{
    try {const {roomId}=payload||{};const id=userId();if(id&&socket.data.gameRoomId===roomId){departGame(roomId,id,'LOBBY',socket.id);socket.leave(gameChannel(roomId));delete socket.data.gameRoomId;if(socket.data.roomId===roomId)delete socket.data.roomId;respond(ack,{ok:true});}else respond(ack,{ok:false,error:'게임 참여 필요'});} catch(e){respond(ack,{ok:false,error:e.message});}
  });
  socket.on('disconnecting',()=>{
    const roomId=socket.data.gameRoomId||socket.data.roomId,id=userId();if(!roomId||!id||!getGame(roomId))return;
    socket.data.gameDisconnectHandled=true;
    // Duplicate tabs do not cause departure while another authenticated game socket remains.
    const others=[...(io.sockets.adapter.rooms.get(gameChannel(roomId))||[])].some(sid=>sid!==socket.id&&io.sockets.sockets.get(sid)?.request.session?.user?.id===id);
    if(!others)try{departGame(roomId,id);}catch(e){console.error('game disconnect',e);}
  });
}
