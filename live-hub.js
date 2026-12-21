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
let meeting=null,recorder=null,recordChunks=[],groupRecorder=null,groupChunks=[],groupAudioContext=null,groupDestination=null,groupSources=new Map();
function head(){return typeof featureHead==="function"?featureHead("AAMORA Live"): '<div style="padding:14px"><b>AAMORA Live</b></div>'}
function back(){if(typeof backSettings==="function")backSettings();else{const b=$("#backsettings");if(b)b.onclick=hub}}
function hub(){
 const v=$("#view");if(!v)return;
 v.innerHTML=head()+'<div class="ahub"><p class="ahub-muted">Broadcast to everyone, record a podcast, or meet privately.</p><div class="ahub-grid"><button class="ahub-tile" id="ah-public"><span class="ico">🔴</span><b>Public Live</b><small>Start a public video broadcast with your existing live tools.</small></button><button class="ahub-tile" id="ah-podcast"><span class="ico">🎙️</span><b>Podcast Studio</b><small>Record an audio episode or start a video podcast broadcast.</small></button><button class="ahub-tile" id="ah-meeting"><span class="ico">👥</span><b>Meeting Room</b><small>Create or join a group video meeting with up to four participants.</small></button><button class="ahub-tile" id="ah-schedule"><span class="ico">🗓️</span><b>Schedule</b><small>Plan a session. Scheduling and reminders are coming next.</small></button></div><div class="ahub-panel"><b>One place to connect</b><p class="ahub-muted">Public Live keeps using your current AAMORA Live engine. Podcast recording and private meeting rooms are separate tools.</p></div></div>';
 back();
 $("#ah-public").onclick=()=>{if(oldLivePage)oldLivePage();else say("The existing Live module is unavailable.")};
 $("#ah-podcast").onclick=podcast;
 $("#ah-meeting").onclick=meetingHome;
 $("#ah-schedule").onclick=()=>say("Session scheduling will be added in the next release.");
}
function podcast(){
 const v=$("#view");v.innerHTML=head()+'<div class="ahub"><h3>🎙️ Podcast Studio</h3><p class="ahub-muted">Create an audio episode or broadcast a video podcast to your audience.</p><div class="ahub-panel"><label>Episode title<input id="ap-title" maxlength="120" placeholder="Give your episode a title"></label><div class="ahub-actions"><button class="go" id="ap-record">● Record Audio</button><button class="go alt" id="ap-live">🔴 Video Podcast Live</button><button class="go alt" id="ap-group">👥 Start Guest Podcast Room</button></div><p id="ap-status" class="ahub-muted">Audio recording stays on this device until you save it.</p><div id="ap-preview"></div></div></div>';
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
 $("#ap-group").onclick=async()=>{try{const r=await meetingApi({action:"create"});await enterMeeting(true,r.code,true,r.room_id)}catch(e){say(e.message||"Could not create guest podcast room.")}};
}
async function meetingApi(payload){
 const {data,error}=await sb.functions.invoke("meeting-admission",{body:payload});
 if(error)throw new Error(error.message||"Meeting service request failed.");
 if(data?.error)throw new Error(data.error);
 return data||{};
}
function waitForAdmission(roomId,code,podcastMode){
 const v=$("#view");let timer=null,stopped=false,checking=false;
 v.innerHTML=head()+'<div class="ahub"><h3>⏳ Waiting for host approval</h3><div class="ahub-panel"><p id="am-wait-status" class="ahub-muted">Your request has been sent. The host must approve before you can enter.</p><button class="go alt" id="am-cancel-wait">Cancel request</button></div></div>';
 back();
 const stop=()=>{stopped=true;if(timer)clearInterval(timer)};
 $("#am-cancel-wait").onclick=async()=>{stop();await meetingApi({action:"leave",room_id:roomId}).catch(()=>{});meetingHome()};
 const check=async()=>{
  if(stopped||checking||!$("#am-wait-status"))return;checking=true;
  try{
   const result=await meetingApi({action:"status",room_id:roomId});
   if(result.status==="approved"){stop();$("#am-wait-status").textContent="Approved! Opening your meeting…";enterMeeting(false,code,podcastMode,roomId);return}
   if(result.status==="rejected"||result.status==="left"||result.status==="expired"){stop();$("#am-wait-status").textContent="Your request was declined or the room has ended.";return}
  }catch(e){if(/Not admitted/i.test(e.message)){stop();$("#am-wait-status").textContent="This room is no longer available.";return}}
  finally{checking=false}
 };
 timer=setInterval(check,2500);check();
}
function meetingHome(){
 const v=$("#view");v.innerHTML=head()+'<div class="ahub"><h3>👥 Meeting Room</h3><p class="ahub-muted">Create a room and share its code, or request to join with a code. The host must approve every guest. Maximum four participants.</p><div class="ahub-panel"><button class="go" id="am-create">Create Meeting Room</button><div style="text-align:center;margin:14px 0;color:var(--mute)">— or request to join —</div><input id="am-code" maxlength="8" autocapitalize="characters" placeholder="Enter 8-character room code"><button class="go alt" id="am-join">Request to Join</button><p class="ahub-muted" id="am-status">Sign in is required. Camera and microphone are requested only after approval.</p></div></div>';
 back();
 $("#am-create").onclick=async()=>{
  const btn=$("#am-create");btn.disabled=true;
  try{const result=await meetingApi({action:"create"});await enterMeeting(true,result.code,false,result.room_id)}
  catch(e){say(e.message||"Could not create meeting room.");btn.disabled=false}
 };
 $("#am-join").onclick=async()=>{
  const btn=$("#am-join"),code=$("#am-code").value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g,"").slice(0,8);
  if(code.length!==8)return say("Enter a valid 8-character room code.");
  btn.disabled=true;$("#am-status").textContent="Sending join request…";
  try{const result=await meetingApi({action:"request_join",code});if(!result.ok)throw new Error("Room code is invalid or expired.");if(result.status==="approved")await enterMeeting(false,code,false,result.room_id);else waitForAdmission(result.room_id,code,false)}
  catch(e){say(e.message||"Could not request to join.");btn.disabled=false;$("#am-status").textContent="Check the room code and try again."}
 };
}
async function enterMeeting(host,room,podcastMode,roomId){
 if(!window.RTCPeerConnection||typeof sb==="undefined")return say("Meeting is not supported or the realtime service is unavailable.");
 if(!roomId)return say("Meeting admission is required before entering this room.");
 const clientId=crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random().toString(36).slice(2);
 const v=$("#view");
 v.innerHTML=head()+'<div class="ahub"><h3>'+(podcastMode?"🎙️ Guest Podcast Room":"👥 Group Meeting")+'</h3><div class="ahub-code">'+(host?room:"APPROVED")+'</div><p class="ahub-muted" style="text-align:center">'+(host?"Share this invite code with up to three guests. Each guest must be approved.":"Your request was approved by the host.")+'</p><div class="ahub-grid" id="am-tiles"><div class="ahub-panel"><b>You</b><video class="ahub-video" id="am-local" autoplay muted playsinline></video></div></div><p id="am-callstatus" class="ahub-muted">Verifying admission…</p>'+(host?'<div class="ahub-panel"><b>Guest join requests</b><div id="am-join-requests" class="ahub-muted">Checking requests…</div></div>':"")+'<div class="ahub-panel"><b>🎙️ Group audio recording</b><input id="am-record-title" maxlength="120" placeholder="Podcast episode title (optional)"><div class="ahub-actions"><button class="go alt" id="am-record">● Start Recording</button></div><p class="ahub-muted" id="am-record-status">The host can record a mixed audio episode locally. Everyone is notified when recording starts.</p><div id="am-record-download"></div></div><div class="ahub-actions"><button class="go alt" id="am-mute">Mute microphone</button><button class="go alt" id="am-camera">Turn camera off</button><button class="go alt" id="am-share">Share screen</button><button class="go" id="am-end">End meeting</button></div></div>';
 back();
 let stream,ch,closed=false,muted=false,cameraOff=false,screen=null,requestPoll=null;
 const peers=new Map(),remoteStreams=new Map(),iceQueues=new Map(),audioSources=new Map();
 const status=$("#am-callstatus"),local=$("#am-local"),tiles=$("#am-tiles");
 const topic="aamora-meeting-"+roomId;
 let config=(typeof ICE_CFG!=="undefined"&&ICE_CFG)||(typeof ICE!=="undefined"?ICE:{iceServers:[{urls:"stun:stun.l.google.com:19302"}]});
 const send=payload=>ch.send({type:"broadcast",event:"signal",payload:{...payload,from:clientId}});
 const addTile=peerId=>{
  let el=$("#am-peer-"+peerId);if(el)return el;
  const wrap=document.createElement("div");wrap.className="ahub-panel";wrap.id="am-peer-"+peerId;
  const label=document.createElement("b");label.textContent="Guest";
  const video=document.createElement("video");video.className="ahub-video";video.autoplay=true;video.playsInline=true;
  wrap.append(label,video);tiles.appendChild(wrap);return wrap;
 };
 const removePeer=peerId=>{
  peers.get(peerId)?.close();peers.delete(peerId);remoteStreams.delete(peerId);iceQueues.delete(peerId);
  if(audioSources.has(peerId)){try{audioSources.get(peerId).disconnect()}catch(_){}audioSources.delete(peerId)}
  $("#am-peer-"+peerId)?.remove();status.textContent="Participants connected: "+(1+peers.size)+"/4";
 };
 const addRemoteAudio=(peerId,remoteStream)=>{
  if(!groupAudioContext||!groupDestination||audioSources.has(peerId))return;
  try{const source=groupAudioContext.createMediaStreamSource(remoteStream);source.connect(groupDestination);audioSources.set(peerId,source)}catch(e){console.warn("Podcast audio mix:",e)}
 };
 const ensurePeer=(peerId,initiator)=>{
  if(peerId===clientId||peers.has(peerId)||closed)return peers.get(peerId);
  if(peers.size>=3){status.textContent="This room is full (maximum 4 participants).";return null}
  const pc=new RTCPeerConnection(config);peers.set(peerId,pc);
  stream.getTracks().forEach(track=>pc.addTrack(track,stream));
  pc.ontrack=e=>{
   const rs=e.streams?.[0]||new MediaStream([e.track]);remoteStreams.set(peerId,rs);
   const tile=addTile(peerId);tile.querySelector("video").srcObject=rs;addRemoteAudio(peerId,rs);
   status.textContent="Participants connected: "+(1+peers.size)+"/4";
  };
  pc.onicecandidate=e=>{if(e.candidate)send({type:"ice",to:peerId,candidate:e.candidate.toJSON()})};
  pc.onconnectionstatechange=()=>{if(pc.connectionState==="failed"||pc.connectionState==="closed")removePeer(peerId)};
  if(initiator)pc.createOffer().then(async offer=>{if(closed||pc.signalingState!=="stable")return;await pc.setLocalDescription(offer);await send({type:"offer",to:peerId,sdp:pc.localDescription})}).catch(e=>console.warn("Meeting offer:",e));
  return pc;
 };
 const syncParticipants=()=>{
  const state=ch.presenceState(),list=Object.values(state).flat();
  for(const p of list){if(!p.client_id||p.client_id===clientId)continue;ensurePeer(p.client_id,clientId.localeCompare(p.client_id)<0)}
  const active=new Set(list.map(p=>p.client_id).filter(id=>id&&id!==clientId));
  for(const id of [...peers.keys()])if(!active.has(id))removePeer(id);
  status.textContent="Participants connected: "+(1+peers.size)+"/4";
 };
 const cleanup=async()=>{
  if(closed)return;closed=true;
  try{
   if(requestPoll)clearInterval(requestPoll);
   if(groupRecorder&&groupRecorder.state==="recording")groupRecorder.stop();
   screen?.getTracks().forEach(t=>t.stop());stream?.getTracks().forEach(t=>t.stop());
   peers.forEach(pc=>pc.close());peers.clear();
   if(ch){await ch.untrack();await sb.removeChannel(ch)}
   if(roomId)await meetingApi({action:"leave",room_id:roomId}).catch(()=>{});
   groupAudioContext?.close();
  }catch(_){}
  if(meeting?.room===roomId)meeting=null;
 };
 try{
  const admission=await meetingApi({action:"status",room_id:roomId});
  if(admission.status!=="approved")throw new Error("The host has not approved this meeting request.");
  stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:{facingMode:"user",width:{ideal:720}}});
  try{const turn=await sb.functions.invoke("turn-credentials");if(!turn.error&&Array.isArray(turn.data?.iceServers)&&turn.data.iceServers.length){config={iceServers:turn.data.iceServers};status.textContent="Secure relay credentials ready. Connecting…"}else{console.warn("AAMORA TURN credentials unavailable; using configured fallback ICE servers.",turn.error||turn.data?.error)}}catch(turnError){console.warn("AAMORA TURN request failed; using fallback ICE servers.",turnError)}
  local.srcObject=stream;
  const {data:sessionData}=await sb.auth.getSession();
  if(!sessionData?.session?.access_token)throw new Error("Please sign in again before joining the meeting.");
  await sb.realtime.setAuth(sessionData.session.access_token);
  ch=sb.channel(topic,{config:{private:true,broadcast:{self:false},presence:{key:clientId}}});
  ch.on("presence",{event:"sync"},syncParticipants);
  ch.on("presence",{event:"join"},syncParticipants);
  ch.on("presence",{event:"leave"},({leftPresences})=>{const left=Array.isArray(leftPresences)?leftPresences:Object.values(leftPresences||{}).flat();for(const p of left)if(p.client_id)removePeer(p.client_id);syncParticipants()});
  ch.on("broadcast",{event:"signal"},async({payload:p})=>{
   if(closed||!p||p.to!==clientId||!p.from)return;
   try{
    if(p.type==="offer"){
     const pc=ensurePeer(p.from,false);if(!pc)return;
     await pc.setRemoteDescription(p.sdp);const answer=await pc.createAnswer();await pc.setLocalDescription(answer);await send({type:"answer",to:p.from,sdp:pc.localDescription});
     const queued=iceQueues.get(p.from)||[];for(const c of queued)await pc.addIceCandidate(c).catch(()=>{});iceQueues.delete(p.from);
    }else if(p.type==="answer"){
     const pc=peers.get(p.from);if(!pc)return;await pc.setRemoteDescription(p.sdp);
     const queued=iceQueues.get(p.from)||[];for(const c of queued)await pc.addIceCandidate(c).catch(()=>{});iceQueues.delete(p.from);
    }else if(p.type==="recording"){
     $("#am-record-status").textContent=p.state==="started"?"🔴 The host is recording this meeting.": "The host has stopped recording.";
    }else if(p.type==="ice"){
     const pc=peers.get(p.from);if(!pc)return;
     if(pc.remoteDescription)await pc.addIceCandidate(p.candidate).catch(()=>{});
     else{const q=iceQueues.get(p.from)||[];q.push(p.candidate);iceQueues.set(p.from,q)}
    }
   }catch(e){status.textContent="Connection setup error: "+(e.message||"try again")}
  });
  await new Promise((resolve,reject)=>{let done=false;ch.subscribe(s=>{if(s==="SUBSCRIBED"&&!done){done=true;resolve()}else if(["CHANNEL_ERROR","TIMED_OUT"].includes(s)&&!done){done=true;reject(new Error("Could not connect to meeting service."))}})});
  await ch.track({client_id:clientId,user_id:typeof me!=="undefined"&&me?.id||null,role:host?"host":"guest",podcast:!!podcastMode,joined_at:new Date().toISOString()});
  meeting={room:roomId,cleanup};syncParticipants();
  if(host){
   const refreshRequests=async()=>{
    if(closed)return;const box=$("#am-join-requests");if(!box)return;
    try{
     const result=await meetingApi({action:"pending",room_id:roomId}),requests=result.requests||[];
     if(!requests.length){box.textContent="No pending requests.";return}
     box.innerHTML=requests.map(item=>'<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 0;border-bottom:1px solid var(--line)"><span>'+esc(item.profile?.full_name||item.profile?.username||("Guest "+String(item.user_id).slice(0,8)))+'</span><span><button class="go" data-guest="'+esc(item.user_id)+'" data-approve="1">Approve</button> <button class="go alt" data-guest="'+esc(item.user_id)+'" data-approve="0">Reject</button></span></div>').join("");
    }catch(e){box.textContent="Could not load join requests."}
   };
   const box=$("#am-join-requests");
   if(box)box.onclick=async event=>{
    const btn=event.target.closest("button[data-guest]");if(!btn)return;
    btn.disabled=true;
    try{const result=await meetingApi({action:"decide",room_id:roomId,guest_id:btn.dataset.guest,approve:btn.dataset.approve==="1"});if(!result.ok)throw new Error(result.reason==="room_full"?"Room is full.":"Request could not be processed.");await refreshRequestsSafe()}
    catch(e){say(e.message||"Could not update request.");btn.disabled=false}
   };
   const refreshRequestsSafe=refreshRequests;
   requestPoll=setInterval(refreshRequestsSafe,3000);refreshRequestsSafe();
  }
  if(podcastMode)status.textContent="Podcast room ready. Share the code and start recording when guests connect.";
  $("#am-mute").onclick=()=>{muted=!muted;stream.getAudioTracks().forEach(t=>t.enabled=!muted);$("#am-mute").textContent=muted?"Unmute microphone":"Mute microphone"};
  $("#am-camera").onclick=()=>{cameraOff=!cameraOff;stream.getVideoTracks().forEach(t=>t.enabled=!cameraOff);$("#am-camera").textContent=cameraOff?"Turn camera on":"Turn camera off"};
  $("#am-share").onclick=async()=>{
   try{
    if(!navigator.mediaDevices.getDisplayMedia)throw new Error("Screen sharing is not supported here.");
    screen=await navigator.mediaDevices.getDisplayMedia({video:true});
    for(const pc of peers.values()){const sender=pc.getSenders().find(x=>x.track&&x.track.kind==="video");if(sender)await sender.replaceTrack(screen.getVideoTracks()[0])}
    screen.getVideoTracks()[0].onended=async()=>{const cam=stream.getVideoTracks()[0];for(const pc of peers.values()){const sender=pc.getSenders().find(x=>x.track&&x.track.kind==="video");if(sender&&cam)await sender.replaceTrack(cam).catch(()=>{})}};
   }catch(e){say(e.message||"Could not share screen.")}
  };
  if(!host){$("#am-record").disabled=true;$("#am-record").textContent="Host controls recording";}
  $("#am-record").onclick=async()=>{
   if(!host)return;
   const btn=$("#am-record"),recStatus=$("#am-record-status");
   if(groupRecorder&&groupRecorder.state==="recording"){groupRecorder.stop();btn.textContent="● Start Recording";return}
   if(!window.confirm("Start recording the audio of everyone in this room? Make sure all participants agree."))return;
   try{
    const AC=window.AudioContext||window.webkitAudioContext;if(!AC||!window.MediaRecorder)throw new Error("Audio recording is not supported in this browser.");
    groupAudioContext=new AC();groupDestination=groupAudioContext.createMediaStreamDestination();
    const localSource=groupAudioContext.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));localSource.connect(groupDestination);audioSources.set("local",localSource);
    for(const [id,rs] of remoteStreams)addRemoteAudio(id,rs);
    await groupAudioContext.resume();groupChunks=[];groupRecorder=new MediaRecorder(groupDestination.stream);
    groupRecorder.ondataavailable=e=>{if(e.data&&e.data.size)groupChunks.push(e.data)};
    groupRecorder.onstop=()=>{
     send({type:"recording",state:"stopped"});
     const blob=new Blob(groupChunks,{type:groupRecorder.mimeType||"audio/webm"}),url=URL.createObjectURL(blob);
     const base=($("#am-record-title")?.value||"aamora-group-podcast").trim().replace(/[^a-z0-9-_]+/gi,"-")||"aamora-group-podcast";
     $("#am-record-download").innerHTML='<audio controls style="width:100%;margin-top:10px" src="'+url+'"></audio><a class="go" style="display:block;text-align:center;text-decoration:none;margin-top:10px;padding:12px;border-radius:12px" download="'+esc(base)+'.webm" href="'+url+'">Download group podcast</a>';
     recStatus.textContent="Recording saved locally. Preview and download it below.";groupAudioContext?.close();groupAudioContext=null;groupDestination=null;audioSources.clear();
    };
    groupRecorder.start(1000);send({type:"recording",state:"started"});btn.textContent="■ Stop Recording";recStatus.textContent="🔴 Recording all connected microphones. All participants have been notified.";
   }catch(e){recStatus.textContent=e.message||"Could not start group recording."}
  };
  $("#am-end").onclick=async()=>{await cleanup();meetingHome()};
 }catch(e){await cleanup();say(e.message||"Could not enter the meeting.")}
}
window.aamoraLiveHub=hub;
window.livePage=hub;
window.aamoraPodcastPage=podcast;
window.aamoraMeetingPage=meetingHome;
window.aamoraEndMeeting=()=>meeting?.cleanup?.();
window.addEventListener("beforeunload",()=>{try{meeting?.cleanup?.();if(recorder?.state==="recording")recorder.stop()}catch(_){}});
})();