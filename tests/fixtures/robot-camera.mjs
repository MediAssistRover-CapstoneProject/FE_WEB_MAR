// Play a local 4:3 stream through the real observer UI without requesting any device.
export const cameraSdk = `
export const RoomEvent = Object.fromEntries(['TrackSubscribed','TrackUnsubscribed','TrackMuted','TrackUnmuted','Reconnecting','Reconnected','Disconnected','DataReceived'].map(x=>[x,x]));
export const Track = {Kind:{Video:'video'},Source:{Camera:'camera'}};
export const DisconnectReason = {DUPLICATE_IDENTITY:2};
export class Room {
 constructor(){this.events=new Map();window.fakeRooms.push(this);this.localParticipant={setMicrophoneEnabled(){throw Error('Local microphone must stay off');}};}
 on(event,listener){this.events.set(event,listener);return this;}
 emit(event,...args){this.events.get(event)?.(...args);}
 removeAllListeners(){this.events.clear();}
 async connect(url,token){this.token=token;this.url=url;
  const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;const context=canvas.getContext('2d');
  // Reference floor with 20 cm tiles for visually checking camera alignment at 18 cm / 70°.
  const f=160/Math.tan(35*Math.PI/180);
  const floor=context.createLinearGradient(0,130,0,240);
  floor.addColorStop(0,'#c3ced7');floor.addColorStop(1,'#edf1f4');
  let count=0;this.draw=()=>{
    context.fillStyle='#44607a';context.fillRect(0,0,320,240);
    context.fillStyle='#29465e';context.fillRect(0,124,320,6);
    context.fillStyle=floor;context.fillRect(0,130,320,110);
    context.beginPath();context.strokeStyle='#8ca3b5';context.lineWidth=.6;
    for(let i=-14;i<=14;i++){
      context.moveTo(160+i*10*.2/.18,130);context.lineTo(160+i*120*.2/.18,240);
    }
    for(let i=2;i<=20;i++){
      const y=120+f*.18/(.2*i);context.moveTo(0,y);context.lineTo(320,y);
    }
    context.stroke();context.fillStyle='#e2f3ff';context.font='10px Arial';
    context.fillText('Camera mô phỏng · '+(++count),10,18);
  };
  this.draw();this.animation=setInterval(this.draw,70);this.stream=canvas.captureStream(15);
  this.track={kind:'video',attach:element=>{element.srcObject=this.stream;},detach:element=>{element.srcObject=null;}};
  this.emit('TrackSubscribed',this.track,{source:'camera'},{identity:'robot-'+token.slice('fixture-'.length)});
 }
 async disconnect(){this.disconnected=true;clearInterval(this.animation);this.stream?.getTracks().forEach(track=>track.stop());}
}`;
