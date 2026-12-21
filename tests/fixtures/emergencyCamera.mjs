export const sdk = `
export const RoomEvent=Object.fromEntries(['TrackSubscribed','TrackUnsubscribed','TrackMuted','TrackUnmuted','Reconnecting','Reconnected','Disconnected'].map(x=>[x,x]));
export const Track={Kind:{Video:'video',Audio:'audio'},Source:{Camera:'camera'}};
export const DisconnectReason={DUPLICATE_IDENTITY:2};
export class Room {
 constructor(){this.events=new Map();window.fakeRooms.push(this);this.localParticipant={setMicrophoneEnabled:async value=>{window.microphoneChanges.push(value);}};}
 on(event,handler){this.events.set(event,handler);return this;}
 emit(event,...args){this.events.get(event)?.(...args);}
 removeAllListeners(){this.events.clear();}
 async connect(url,token){
  const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;const c=canvas.getContext('2d');let frame=0;
  this.draw=()=>{c.fillStyle='#18334c';c.fillRect(0,0,640,360);c.fillStyle='#d4e3ee';c.font='23px Arial';c.fillText('CAMERA KIEM THU - KHONG PHAI ROBOT THAT',25,160);c.font='15px Arial';c.fillText('Video frame '+(++frame),25,195);};
  this.draw();this.animation=setInterval(this.draw,70);this.stream=canvas.captureStream(15);
  this.track={kind:'video',sid:'video',isMuted:false,attach:element=>{element.srcObject=this.stream;},detach:element=>{element.srcObject=null;}};
  this.emit('TrackSubscribed',this.track,{source:'camera'},{identity:'robot-'+token.slice('fixture-'.length)});
 }
 async disconnect(){clearInterval(this.animation);this.stream?.getTracks().forEach(t=>t.stop());}
}`;
