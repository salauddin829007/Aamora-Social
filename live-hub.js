/* AAMORA Live Hub v1 — Podcast tools + private 1:1 meeting rooms.
   Uses the existing Live module for public broadcasts. Meeting signaling uses Supabase Realtime;
   production deployment should add TURN credentials and server-side room authorization. */
(function(){
"use strict";
if(window.__AAMORA_LIVE_HUB__)return;window.__AAMORA_LIVE_HUB__=true;
const oldLivePage=window.livePage;
const $=s=>document.querySelector(s);
const say=m=>{if(typeof toast==="function")toast(m);else alert(m)};
const esc=s=>String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const style=document.createElement("style");
style.textContent=".ahub{padding:14px;max-width:900px;margin:auto}.ahub-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.ahub-tile{border:1px solid var(--line);background:var(--chip);color:var(--ink);border-radius:18px;padding:18px;text-align:left;min-height:142px;cursor:pointer}.ahub-tile .ico{font-size:28px;display:block;margin-bottom:12px}.ahub-tile b{display:block;font-size:16px}.ahub-tile small{display:block;color:var(--mute);margin-top:6px;line-height:1.45}.ahub-panel{border:1px solid var(--line);border-radius:18px;padding:14px;margin-top:14px;background:var(--bg)}.ahub-panel input{width:100%;box-sizing:border-box;padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--chip);color:var(--ink);margin:7px 0}.ahub-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.ahub-actions button{flex:1;min-width:120px}.ahub-video{width:100%;max-height:55vh;aspect-ratio:16/9;object-fit:cover;background:#080808;border-radius:14px;margin-top:10px}.ahub-code{font-size:25px;font-weight:850;letter-spacing:5px;text-align:center;padding:14px;background:var(--chip);border-radius:12px}.ahub-muted{font-size:12px;color:var(--mute);line-height:1.5}@media(max-width:420px){.ahub-grid{grid-template-columns:1fr}.ahub-tile{min-height:112px}}";
document.head.appendChild(style);
let meeting=null,recorder=null,recordChunks=[];
function head(){return typeof featureHead==="function"?featureHead("AAMORA Live"): '<div style="padding:14px"><b>AAMORA Live</b></div>'}
function back(){if(typeof backSettings==="function")backSettings();else{const b=$("#backsettings");if(b)b.onclick=hub}}
function hub(){
 const v=$("#view");if(!v)return;
 v.innerHTML=head()+'<div class="ahub"><p class="ahub-muted">Broadcast to everyone, record a podcast, or meet privately.</p><div class="ahub-grid"><button class="ahub-tile" id="ah-public"><span class="ico">🔴</span><b>Public Live</b><small>Start a public video broadcast with your existing live tools.</small></button><button class="ahub-tile" id="ah-podcast"><span class="ico">🎙️</span><b>Podcast Studio</b><small>Record an audio episode or start a video podcast broadcast.</small></button><button class="ahub-tile" id="ah-meeting"><span class="ico">👥</span><b>Meeting Room</b><small>Create or join an invite-code one-to-one video meeting.</small></button><button class="ahub-tile" id="ah-schedule"><span class="ico">🗓️</span><b>Schedule</b><small>Plan a session. Scheduling and reminders are coming next.</small></button></div><div class="ahub-panel"><b>One place to connect</b><p class="ahub-muted">Public Live keeps using your current AAMORA Live engine. Podcast recording and private meeting rooms are separate tools.</p></div></div>';
 back();
 $("#ah-public").onclick=()=>{if(oldLivePage)oldLivePage();else say("The existing Live module is unavailable.")};
 $("#ah-podcast").onclick=podcast;
 $("#ah-meeting").onclick=meetingHome;
 $("#ah-schedule").onclick=()=>say("Session scheduling will be added in the next release.");
}
function podcast(){
 const v=$("#view");v.innerHTML=head()+'<div class="ahub"><h3>🎙️ Podcast Studio</h3><p class="ahub-muted">Create an audio episode or broadcast a video podcast to your audience.</p><div class="ahub-panel"><label>Episode title<input id="ap-title" maxlength="120" placeholder="Give your episode a title"></label><div class="ahub-actions"><button class="go" id="ap-record">● Record Audio</button><button class="go alt" id="ap-live">🔴 Video Podcast Live</button></div><p id="ap-status" class="ahub-muted">Audio recording stays on this device until you save it.</p><div id="ap-preview"></div></div></div>';
 back();
 let stream=null;
 const status=$("#ap-status"),record=$("#ap-record");
 record.onclick=async()=>{
  if(recorder&&recorder.state==="recording"){recorder.stop();record.textContent="● Record Audio";return}
  try{
   if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw new Error("Audio recording is not supported in this browser.");
   stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
   recordChunks=[];recorder=new MediaRecorder(stream);
   recorder.ondataavailable=e=>{if(e.data&&e.data.size)recordChunks.push(e.data)};
   recorder.onstop=()=>{
    const blob=new Blob(recordChunks,{type:recorder.mimeType||"audio/webm"}),url=URL.createObjectURL(blob),name=(($("#ap-title")?.value||"aamora-podcast").trim().replace(/[^a-z0-9-_]+/gi,"-")||"aamora-podcast")+".webm";
    $("#ap-preview").innerHTML='<audio controls style="width:100%;margin-top:12px" src="'+url+'"></audio><a class="go" style="display:block;text-align:center;text-decoration:none;margin-top:10px;padding:12px;border-radius:12px" download="'+esc(name)+'" href="'+url+'">Download episode</a>';
    status.textContent="Recording finished. Preview and download your episode.";
    stream?.getTracks().forEach(t=>t.stop());stream=null;
   };
   recorder.start(1000);record.textContent="■ Stop Recording";status.textContent="Recording… Keep this page open until you stop and save.";
  }catch(e){status.textContent=e.message||"Could not start recording."}
 };
 $("#ap-live").onclick=()=>{if(oldLivePage){oldLivePage();setTimeout(()=>{const t=$("#live-title");if(t)t.value="🎙️ "+($("#ap-title")?.value.trim()||"AAMORA Podcast Live")},0)}else say("The existing Live module is unavailable.")};
}
function meetingHome(){
 const v=$("#view");v.innerHTML=head()+'<div class="ahub"><h3>👥 Meeting Room</h3><p class="ahub-muted">Create a room and share its code, or enter a code to join. This first version supports the host and one guest. Anyone with the room code can attempt to join; do not use it for confidential meetings.</p><div class="ahub-panel"><button class="go" id="am-create">Create Meeting Room</button><div style="text-align:center;margin:14px 0;color:var(--mute)">— or join a room —</div><input id="am-code" maxlength="8" autocapitalize="characters" placeholder="Enter 8-character room code"><button class="go alt" id="am-join">Join Meeting</button><p class="ahub-muted" id="am-status">Camera and microphone permission are requested only when you enter a room.</p></div></div>';
 back();
 $("#am-create").onclick=()=>enterMeeting(true);
 $("#am-join").onclick=()=>{const code=$("#am-code").value.replace(/\D/g,"").slice(0,6);if(code.length!==6)return say("Enter a valid 6-digit room code.");enterMeeting(false,code)};
}
async function enterMeeting(host,room){
 if(!window.RTCPeerConnection||typeof sb==="undefined")return say("Meeting is not supported or the realtime service is unavailable.");
 room=room||Array.from(crypto.getRandomValues(new Uint8Array(8)),b=>"ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b%32]).join("");
 const v=$("#view");v.innerHTML=head()+'<div class="ahub"><h3>Meeting Room</h3><div class="ahub-code">'+room+'</div><p class="ahub-muted" style="text-align:center">Share this code with one guest. Keep this page open.</p><video class="ahub-video" id="am-local" autoplay muted playsinline></video><video class="ahub-video" id="am-remote" autoplay playsinline></video><p id="am-callstatus" class="ahub-muted">Connecting…</p><div class="ahub-actions"><button class="go alt" id="am-mute">Mute microphone</button><button class="go alt" id="am-camera">Turn camera off</button><button class="go alt" id="am-share">Share screen</button><button class="go" id="am-end">End meeting</button></div></div>';
 back();
 let stream,pc,ch,closed=false,muted=false,cameraOff=false,screen=null;
 const status=$("#am-callstatus"),local=$("#am-local"),remote=$("#am-remote");
 const topic="aamora-meeting-"+room;
 const config=(typeof ICE_CFG!=="undefined"&&ICE_CFG)||(typeof ICE!=="undefined"?ICE:{iceServers:[{urls:"stun:stun.l.google.com:19302"}]});
 const send=payload=>ch.send({type:"broadcast",event:"signal",payload});
 const cleanup=async()=>{
  if(closed)return;closed=true;
  try{screen?.getTracks().forEach(t=>t.stop());stream?.getTracks().forEach(t=>t.stop());pc?.close();if(ch)await sb.removeChannel(ch)}catch(_){}
  if(meeting?.room===room)meeting=null;
 };
 try{
  stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:{facingMode:"user",width:{ideal:720}}});
  local.srcObject=stream;pc=new RTCPeerConnection(config);
  stream.getTracks().forEach(t=>pc.addTrack(t,stream));
  pc.ontrack=e=>{remote.srcObject=e.streams[0];status.textContent="Connected. You are in a private meeting."};
  pc.onicecandidate=e=>{if(e.candidate)send({type:"ice",candidate:e.candidate.toJSON(),to:host?"guest":"host"})};
  pc.onconnectionstatechange=()=>{if(pc.connectionState==="connected")status.textContent="Meeting connected.";if(["failed","disconnected"].includes(pc.connectionState))status.textContent="Connection interrupted. Check network and try again."};
  ch=sb.channel(topic,{config:{broadcast:{self:false}}});
  ch.on("broadcast",{event:"signal"},async({payload:p})=>{
   if(closed||!p)return;
   try{
    if(p.type==="join"&&host){if(pc.signalingState!=="stable")return;const offer=await pc.createOffer();await pc.setLocalDescription(offer);await send({type:"offer",sdp:pc.localDescription})}
    else if(p.type==="offer"&&!host){await pc.setRemoteDescription(p.sdp);const answer=await pc.createAnswer();await pc.setLocalDescription(answer);await send({type:"answer",sdp:pc.localDescription})}
    else if(p.type==="answer"&&host){await pc.setRemoteDescription(p.sdp)}
    else if(p.type==="ice"&&p.candidate){try{await pc.addIceCandidate(p.candidate)}catch(e){console.warn("Meeting ICE candidate:",e)}}
   }catch(e){status.textContent="Meeting setup error: "+(e.message||"try again")}
  });
  await new Promise((resolve,reject)=>{let done=false;ch.subscribe(s=>{if(s==="SUBSCRIBED"&&!done){done=true;resolve()}else if(["CHANNEL_ERROR","TIMED_OUT"].includes(s)&&!done){done=true;reject(new Error("Could not connect to meeting service."))}})});
  meeting={room,cleanup};
  if(!host)await send({type:"join"});
  status.textContent=host?"Room created. Waiting for one guest…":"Joining room…";
  $("#am-mute").onclick=()=>{muted=!muted;stream.getAudioTracks().forEach(t=>t.enabled=!muted);$("#am-mute").textContent=muted?"Unmute microphone":"Mute microphone"};
  $("#am-camera").onclick=()=>{cameraOff=!cameraOff;stream.getVideoTracks().forEach(t=>t.enabled=!cameraOff);$("#am-camera").textContent=cameraOff?"Turn camera on":"Turn camera off"};
  $("#am-share").onclick=async()=>{
   try{
    if(!navigator.mediaDevices.getDisplayMedia)throw new Error("Screen sharing is not supported here.");
    screen=await navigator.mediaDevices.getDisplayMedia({video:true});
    const sender=pc.getSenders().find(x=>x.track&&x.track.kind==="video");
    if(sender)await sender.replaceTrack(screen.getVideoTracks()[0]);
    screen.getVideoTracks()[0].onended=async()=>{const cam=stream.getVideoTracks()[0];if(sender&&cam)await sender.replaceTrack(cam).catch(()=>{})};
   }catch(e){say(e.message||"Could not share screen.")}
  };
  $("#am-end").onclick=async()=>{await cleanup();meetingHome()};
 }catch(e){await cleanup();say(e.message||"Could not enter the meeting.")}
}
window.livePage=hub;
window.aamoraPodcastPage=podcast;
window.aamoraMeetingPage=meetingHome;
window.aamoraEndMeeting=()=>meeting?.cleanup?.();
window.addEventListener("beforeunload",()=>{try{meeting?.cleanup?.();if(recorder?.state==="recording")recorder.stop()}catch(_){}});
})();