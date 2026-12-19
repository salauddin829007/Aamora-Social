/* AAMORA Live: WebRTC fan-out with Supabase Realtime signaling, live comments and optional replay. */
/* Shared camera compatibility + filtered recording pipeline */
const AAMORA_FILTERS=[
 {id:"none",name:"Original",css:"none"},
 {id:"warm",name:"Warm",css:"saturate(1.25) sepia(.18)"},
 {id:"cool",name:"Cool",css:"saturate(1.12) hue-rotate(12deg)"},
 {id:"vintage",name:"Vintage",css:"sepia(.42) contrast(1.08) saturate(.82)"},
 {id:"mono",name:"B&W",css:"grayscale(1) contrast(1.12)"},
 {id:"dream",name:"Dream",css:"brightness(1.12) saturate(1.25) blur(.25px)"},
 {id:"cinema",name:"Cinema",css:"contrast(1.22) saturate(1.18) brightness(.92)"},
 {id:"rose",name:"Rose",css:"sepia(.2) hue-rotate(300deg) saturate(1.25)"}
];
window.AAMORA_FILTERS=AAMORA_FILTERS;
window.aamoraOpenCamera=async function(facing){
 if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)throw new Error("এই অ্যাপে Camera access পাওয়া যাচ্ছে না।");
 const wanted=facing==="environment"?"environment":"user";
 const audio={echoCancellation:true,noiseSuppression:true,autoGainControl:true};
 let devices=[];
 try{devices=await navigator.mediaDevices.enumerateDevices()}catch(_){}
 const cams=devices.filter(d=>d.kind==="videoinput");
 const back=cams.find(d=>/back|rear|environment|facing back/i.test(d.label));
 const front=cams.find(d=>/front|user|facing front/i.test(d.label));
 const chosen=wanted==="environment"?back:front;
 const attempts=[];
 if(chosen&&chosen.deviceId)attempts.push({deviceId:{exact:chosen.deviceId}});
 attempts.push({facingMode:{exact:wanted},width:{ideal:720},height:{ideal:1280}});
 attempts.push({facingMode:{ideal:wanted},width:{ideal:720},height:{ideal:1280}});
 if(wanted==="user")attempts.push({facingMode:{ideal:"user"}});
 let stream=null,last=null;
 for(const video of attempts){
  try{stream=await navigator.mediaDevices.getUserMedia({video,audio});break}catch(e){last=e}
 }
 if(!stream&&wanted==="environment"){
  try{
   const now=await navigator.mediaDevices.enumerateDevices();
   const candidates=now.filter(d=>d.kind==="videoinput");
   const rear=candidates.find(d=>/back|rear|environment|facing back/i.test(d.label));
   if(rear)stream=await navigator.mediaDevices.getUserMedia({video:{deviceId:{exact:rear.deviceId}},audio});
  }catch(e){last=e}
 }
 if(!stream){
  const n=last&&last.name;
  if(n==="NotAllowedError"||n==="PermissionDeniedError")throw new Error("Android Settings → Apps → AAMORA Social → Permissions থেকে Camera Allow করো।");
  if(n==="NotReadableError"||n==="TrackStartError")throw new Error("Camera অন্য অ্যাপ ব্যবহার করছে। অন্য Camera অ্যাপ বন্ধ করে আবার চেষ্টা করো।");
  throw last||new Error(wanted==="environment"?"Back camera পাওয়া যায়নি।":"Front camera পাওয়া যায়নি।");
 }
 if(!stream.getAudioTracks().length){try{const a=await navigator.mediaDevices.getUserMedia({audio:true,video:false});a.getAudioTracks().forEach(t=>stream.addTrack(t))}catch(_){}}
 return stream;
};
function aamoraLiveAdjustFilter(a){
 const beauty=Math.max(0,Math.min(100,Number(a.beauty)||0))/100;
 const smooth=Math.max(0,Math.min(100,Number(a.smooth)||0))/100;
 const sharp=Math.max(0,Math.min(100,Number(a.sharp)||0))/100;
 const brightness=(1+beauty*.07).toFixed(3);
 const saturation=(1+beauty*.12).toFixed(3);
 const contrast=(1+sharp*.28).toFixed(3);
 const blur=(beauty*.35+smooth*.65).toFixed(2);
 return 'brightness('+brightness+') saturate('+saturation+') contrast('+contrast+')'+(blur>0?' blur('+blur+'px)':'');
}
window.aamoraCreateFilteredStream=function(video,source,initial){
 const W=360,H=640,FPS=10,canvas=document.createElement("canvas");
 canvas.width=W;canvas.height=H;
 const ctx=canvas.getContext("2d",{alpha:false,desynchronized:true});
 if(!ctx)throw new Error("Video processing is not supported on this device.");
 let active=initial||"none",adjustments={beauty:0,smooth:0,sharp:0},raf=0,closed=false,lastDraw=0;
 const draw=now=>{
  if(closed)return;
  if(video.readyState>=2&&video.videoWidth&&video.videoHeight&&now-lastDraw>=100){
   lastDraw=now;
   try{
    const vw=video.videoWidth,vh=video.videoHeight,scale=Math.max(W/vw,H/vh);
    const sw=W/scale,sh=H/scale,sx=(vw-sw)/2,sy=(vh-sh)/2;
    const f=AAMORA_FILTERS.find(x=>x.id===active)||AAMORA_FILTERS[0];
    ctx.save();const tune=aamoraLiveAdjustFilter(adjustments);ctx.filter=(f.css==="none"?"":f.css+" ")+tune;
    ctx.drawImage(video,sx,sy,sw,sh,0,0,W,H);ctx.restore();
   }catch(e){console.warn("Live frame render:",e)}
  }
  if(!closed)raf=requestAnimationFrame(draw);
 };
 const canvasStream=canvas.captureStream(FPS);
 source.getAudioTracks().forEach(t=>canvasStream.addTrack(t));
 raf=requestAnimationFrame(draw);
 return {stream:canvasStream,setFilter:id=>{active=id},setAdjustments:value=>{adjustments={...adjustments,...value}},stop:()=>{
  closed=true;if(raf)cancelAnimationFrame(raf);
  try{ctx.clearRect(0,0,W,H)}catch(_){}
  canvasStream.getTracks().forEach(t=>t.stop());
 }};
};
(function(){
"use strict";
const $l=s=>document.querySelector(s);
const MAX_LIVE_VIEWERS=4;
let hostSession=null,viewerSession=null;
const liveTopic=id=>"aamora-live-"+id;
const liveStyle=document.createElement("style");
liveStyle.textContent=".live-wrap{padding:14px}.live-card{border:1px solid var(--line);border-radius:18px;overflow:hidden;margin:12px 0;background:var(--bg)}.live-card-top{display:flex;align-items:center;gap:10px;padding:12px}.live-tag{display:inline-flex;align-items:center;gap:5px;border-radius:20px;padding:5px 10px;background:#ffe8ed;color:#d71943;font-size:11px;font-weight:800}.live-dot{width:7px;height:7px;border-radius:50%;background:#ef234e;display:inline-block}.live-video{display:block;width:100%;height:min(68vh,620px);min-height:320px;aspect-ratio:9/16;object-fit:cover;object-position:center;background:#050505;border-radius:14px}.live-actions{display:flex;gap:8px;margin:10px 0}.live-actions>*{flex:1}.live-comments{border:1px solid var(--line);border-radius:14px;max-height:230px;overflow:auto;padding:8px;margin:10px 0}.live-comment{padding:7px 4px;border-bottom:1px solid var(--line);font-size:13px;word-break:break-word}.live-comment:last-child{border:0}.live-comment b{margin-right:6px}.live-compose{display:flex;gap:8px}.live-compose input{flex:1;min-width:0;padding:11px;border-radius:20px;border:1px solid var(--line);background:var(--chip);color:var(--ink)}.live-compose button{padding:0 16px;border-radius:20px;background:var(--brand);color:white;font-weight:700}.live-float{position:fixed;right:14px;bottom:85px;z-index:9999;background:#d71943;color:white;padding:10px 14px;border-radius:24px;box-shadow:0 6px 20px #0005;font-weight:800}.live-muted{font-size:12px;color:var(--mute);line-height:1.5}.live-filters{display:flex;gap:7px;overflow-x:auto;padding:10px 0;scrollbar-width:none}.live-filters button{white-space:nowrap;border:1px solid var(--line);border-radius:20px;padding:8px 12px;background:var(--chip);color:var(--ink);font-size:12px}.live-filters button.on{background:var(--brand);color:#fff;border-color:transparent}.live-adjustments{padding:12px;border:1px solid var(--line);border-radius:14px;background:var(--chip);display:grid;gap:10px}.live-adjust-title{font-weight:800;font-size:14px}.live-adjustments label{display:grid;grid-template-columns:1fr auto;gap:5px;font-size:13px;font-weight:650}.live-adjustments output{color:var(--brand);font-variant-numeric:tabular-nums}.live-adjustments input{grid-column:1/-1;width:100%;accent-color:var(--brand);margin:0}.live-replay{width:100%;max-height:65vh;background:#000;border-radius:14px}";
document.head.appendChild(liveStyle);
function liveSay(m){if(typeof toast==="function")toast(m);else alert(m)}
function liveErr(e){return e&&e.message?e.message:String(e||"Unknown error")}
function liveSignal(ch,p){return ch.send({type:"broadcast",event:"signal",payload:p})}
function livePeerConfig(){return (typeof ICE_CFG!=="undefined"&&ICE_CFG)||(typeof ICE!=="undefined"?ICE:{iceServers:[{urls:"stun:stun.l.google.com:19302"}]})}
function liveCloseChannel(ch){try{if(ch&&typeof sb!=="undefined")sb.removeChannel(ch)}catch(_){}}
function liveProfileName(p){return (p&& (p.full_name||p.username))||"AAMORA user"}
function liveCommentHtml(c){return '<div class="live-comment"><b>'+esc(liveProfileName(c.profiles||c.profile||{}))+'</b>'+esc(c.body)+'</div>'}
async function liveShareToGroup(streamId,title){
 const link=location.origin+location.pathname;
 try{
  const memberships=await sb.from("group_members").select("group_id").eq("user_id",me.id);
  if(memberships.error)throw memberships.error;
  const ids=(memberships.data||[]).map(x=>x.group_id);
  if(!ids.length){liveSay("তুমি এখনো কোনো Group-এর সদস্য নও।");return}
  const gr=await sb.from("groups").select("id,name").in("id",ids).order("name");
  if(gr.error)throw gr.error;
  const groups=gr.data||[];
  if(!groups.length){liveSay("কোনো Group পাওয়া যায়নি।");return}
  const menu=groups.map((g,i)=>(i+1)+". "+g.name).join("\n");
  const choice=prompt("কোন Group-এ Live শেয়ার করবে? নম্বর লিখো:\n"+menu);
  if(choice===null)return;
  const n=Number(choice),g=groups[n-1];
  if(!Number.isInteger(n)||!g){liveSay("সঠিক Group নম্বর দাও।");return}
  const body="🔴 AAMORA LIVE NOW\n"+(title||"AAMORA Live")+"\n"+link+"\nAAMORA Social → Settings → AAMORA Live থেকে live-টি খুঁজে Watch Live চাপো।";
  const sent=await sb.from("group_posts").insert({group_id:g.id,user_id:me.id,body});
  if(sent.error)throw sent.error;
  liveSay("Live link Group-এ শেয়ার হয়েছে: "+g.name);
 }catch(e){liveSay("Group-এ Live শেয়ার করা যায়নি: "+liveErr(e))}
}
async function livePage(){
 const v=$("#view");if(!v||!me)return;
 v.innerHTML=featureHead("AAMORA Live")+'<div class="live-wrap"><div class="live-card"><div class="live-card-top"><div style="font-size:30px">🔴</div><div style="flex:1"><b>Start a live video</b><div class="live-muted">Go live from your camera and talk with viewers in real time.</div></div></div><div style="padding:0 12px 12px"><input id="live-title" maxlength="120" placeholder="What is your live about?" style="width:100%;padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--chip);color:var(--ink);margin-bottom:9px"><video id="live-local-preview" class="live-video" autoplay muted playsinline></video><div class="live-filters" id="live-filters"></div><div class="live-adjustments" id="live-adjustments"><div class="live-adjust-title">✨ Beauty &amp; image tuning</div><label>Beauty <output id="live-beauty-value">0</output><input id="live-beauty" type="range" min="0" max="100" value="0"></label><label>Smoothness <output id="live-smooth-value">0</output><input id="live-smooth" type="range" min="0" max="100" value="0"></label><label>Sharpness <output id="live-sharp-value">0</output><input id="live-sharp" type="range" min="0" max="100" value="0"></label></div><label class="live-muted" style="display:flex;align-items:center;gap:8px;padding:10px 0"><input id="live-save-replay" type="checkbox" checked> Save this live as a replay when it ends (up to 10 minutes)</label><div class="live-actions"><button class="go alt" id="live-camera">Open camera</button><button class="go alt" id="live-switch" disabled>Switch camera</button><button class="go" id="live-start" disabled>🔴 Go Live</button></div><button class="go alt" id="live-stop-preview" style="display:none">Stop camera preview</button><button class="go" id="live-end" style="display:none;background:#d71943;color:#fff">End Live</button><div class="live-actions" id="live-host-tools" style="display:none"><button class="go alt" id="live-voice-mute">🎙️ Voice On</button><button class="go alt" id="live-share">↗ Share Live</button></div><p id="live-status" class="live-muted">Camera is off. Allow camera and microphone access to start.</p><p id="live-duration" class="live-muted" style="display:none;font-size:15px;font-weight:800;color:#e11d48">LIVE · 00:00</p></div></div><h3 style="margin:18px 0 8px">Live now & replays</h3><div id="live-list"><p class="mut">Loading live videos…</p></div></div>';
 const filterMount=$l("#live-filters");if(filterMount)filterMount.innerHTML=AAMORA_FILTERS.map(f=>'<button type="button" data-live-filter="'+f.id+'">'+f.name+'</button>').join("");
 backSettings();
 let preview=null,filtered=null,selectedFilter="none",cameraFacing="user";
  const endBtn=$l("#live-end");if(endBtn)endBtn.onclick=()=>{endBtn.disabled=true;endAamoraLive(true)};
 const voiceBtn=$l("#live-voice-mute"),shareBtn=$l("#live-share");
 let voiceMuted=false;
 if(voiceBtn)voiceBtn.onclick=()=>{
  voiceMuted=!voiceMuted;
  (preview?preview.getAudioTracks():[]).forEach(t=>t.enabled=!voiceMuted);
  voiceBtn.textContent=voiceMuted?"🔇 Voice Muted":"🎙️ Voice On";
 };
 if(shareBtn)shareBtn.onclick=()=>hostSession&&liveShareToGroup(hostSession.id,$l("#live-title").value.trim());

 const cam=$l("#live-camera"),go=$l("#live-start"),stop=$l("#live-stop-preview"),video=$l("#live-local-preview"),status=$l("#live-status"),switchCam=$l("#live-switch");
 const filterBox=$l("#live-filters");if(filterBox)filterBox.querySelectorAll("[data-live-filter]").forEach(b=>b.onclick=()=>{selectedFilter=b.dataset.liveFilter;filterBox.querySelectorAll("button").forEach(x=>x.classList.toggle("on",x===b));if(filtered)filtered.setFilter(selectedFilter);updateAdjust()});
 const adjust={beauty:0,smooth:0,sharp:0};
 const updateAdjust=()=>{
  const css=aamoraLiveAdjustFilter(adjust);
  if(filtered)filtered.setAdjustments(adjust);
  const preset=(AAMORA_FILTERS.find(x=>x.id===selectedFilter)||AAMORA_FILTERS[0]).css;
  video.style.filter=(preset==="none"?"":preset+" ")+css;
  for(const [key,id] of [["beauty","live-beauty-value"],["smooth","live-smooth-value"],["sharp","live-sharp-value"]]){
   const out=$l("#"+id);if(out)out.textContent=String(adjust[key]);
  }
 };
 [["beauty","live-beauty"],["smooth","live-smooth"],["sharp","live-sharp"]].forEach(([key,id])=>{
  const input=$l("#"+id);if(input)input.oninput=()=>{adjust[key]=Number(input.value)||0;updateAdjust()};
 });

 const stopPreview=()=>{if(filtered)filtered.stop();filtered=null;if(preview)preview.getTracks().forEach(t=>t.stop());preview=null;video.srcObject=null;video.style.filter="none";video.style.transform="none";cam.disabled=false;go.disabled=true;if(switchCam)switchCam.disabled=true;stop.style.display="none";status.textContent="Camera is off."};
 cam.onclick=async()=>{
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)return liveSay("Camera is not supported here. Open AAMORA using HTTPS.");
  cam.disabled=true;
  try{cameraFacing="user";preview=await window.aamoraOpenCamera(cameraFacing);video.srcObject=preview;video.style.aspectRatio="9 / 16";video.style.objectFit="cover";video.style.transform="scaleX(-1)";await video.play().catch(()=>{});go.disabled=false;if(switchCam)switchCam.disabled=false;stop.style.display="block";status.textContent="Camera and microphone are ready. Press Go Live to start broadcasting."}
  catch(e){cam.disabled=false;liveSay("Camera/microphone permission failed: "+liveErr(e))}
 };
 stop.onclick=stopPreview;
 if(switchCam)switchCam.onclick=async()=>{
  if(!preview||hostSession)return;
  switchCam.disabled=true;go.disabled=true;
  const old=preview,oldFacing=cameraFacing,nextFacing=oldFacing==="user"?"environment":"user";
  try{
   old.getTracks().forEach(t=>t.stop());
   preview=null;
   await new Promise(resolve=>setTimeout(resolve,250));
   const next=await window.aamoraOpenCamera(nextFacing);
   preview=next;cameraFacing=nextFacing;video.srcObject=next;
   video.style.transform=cameraFacing==="user"?"scaleX(-1)":"none";
   await video.play().catch(()=>{});
   go.disabled=false;
   status.textContent=(cameraFacing==="user"?"Front":"Back")+" camera ready. Press Go Live to start broadcasting.";
  }catch(e){
   try{preview=await window.aamoraOpenCamera(oldFacing);cameraFacing=oldFacing;video.srcObject=preview;video.style.transform=oldFacing==="user"?"scaleX(-1)":"none";await video.play().catch(()=>{});go.disabled=false}catch(_){preview=null;go.disabled=true;video.srcObject=null;cam.disabled=false}
   liveSay("Could not switch to "+(nextFacing==="environment"?"back":"front")+" camera: "+liveErr(e));
  }finally{switchCam.disabled=false}
 };
 go.onclick=async()=>{
  if(!preview)return;
  go.disabled=true;cam.disabled=true;status.textContent="Connecting to AAMORA Live…";
  let id=null;
  try{
   const title=$l("#live-title").value.trim()||"AAMORA Live";
   const ins=await sb.from("live_streams").insert({host_id:me.id,title:title,status:"ended",heartbeat_at:new Date().toISOString()}).select("id").single();
   if(ins.error)throw ins.error;
   id=ins.data.id;const hostKey="host-"+id+"-"+me.id;
   const ch=sb.channel(liveTopic(id),{config:{broadcast:{self:false},presence:{key:hostKey}}});
   filtered=window.aamoraCreateFilteredStream(video,preview,selectedFilter);const state={id:id,hostKey:hostKey,stream:filtered.stream,sourceStream:preview,filtered:filtered,channel:ch,pcs:new Map(),recorder:null,chunks:[],saveReplay:$l("#live-save-replay").checked,ending:false,heartbeat:null,limitTimer:null,durationTimer:null,startedAt:null};
   ch.on("broadcast",{event:"signal"},async({payload})=>{try{await liveHostSignal(state,payload)}catch(e){console.warn("Live signal:",e)}});
   ch.on("presence",{event:"sync"},()=>liveHostCount(state));
   ch.on("presence",{event:"leave"},({leftPresences})=>{Object.values(leftPresences||{}).flat().forEach(p=>{if(p.role==="viewer"&&p.client_key&&state.pcs.has(p.client_key)){state.pcs.get(p.client_key).close();state.pcs.delete(p.client_key)}});liveHostCount(state)});
   await new Promise((resolve,reject)=>{let done=false;ch.subscribe(st=>{if(st==="SUBSCRIBED"&&!done){done=true;resolve()}else if((st==="CHANNEL_ERROR"||st==="TIMED_OUT")&&!done){done=true;reject(new Error("Could not connect to the live server: "+st))}})});
   await ch.track({role:"host",user_id:me.id,username:(prof&&prof.username)||"host",client_key:hostKey});
   const upd=await sb.from("live_streams").update({status:"live",started_at:new Date().toISOString(),ended_at:null}).eq("id",id).eq("host_id",me.id);
   if(upd.error)throw upd.error;
   try{
    const [f,fr]=await Promise.all([sb.from("follows").select("follower").eq("following",me.id),sb.from("friendships").select("sender_id,receiver_id").eq("status","accepted").or("sender_id.eq."+me.id+",receiver_id.eq."+me.id)]);
    const recipients=new Set((f.data||[]).map(x=>x.follower));
    (fr.data||[]).forEach(x=>recipients.add(x.sender_id===me.id?x.receiver_id:x.sender_id));
    recipients.delete(me.id);
    if(recipients.size)await sb.from("notifications").insert([...recipients].map(user_id=>({user_id,actor_id:me.id,type:"live_started",ref_id:id,body:"started a live video",read:false})));
   }catch(ne){console.warn("Live start notifications:",ne)}
   hostSession=state;state.startedAt=Date.now();const durationEl=$l("#live-duration");if(durationEl){durationEl.style.display="block";const tick=()=>{const sec=Math.floor((Date.now()-state.startedAt)/1000);durationEl.textContent="🔴 LIVE · "+String(Math.floor(sec/60)).padStart(2,"0")+":"+String(sec%60).padStart(2,"0")};tick();state.durationTimer=setInterval(tick,1000)}
   if(state.saveReplay&&window.MediaRecorder){
    try{let mime="";for(const m of ["video/webm;codecs=vp8,opus","video/webm"]){if(MediaRecorder.isTypeSupported(m)){mime=m;break}}
     state.recorder=new MediaRecorder(filtered.stream,{...(mime?{mimeType:mime}:{}),videoBitsPerSecond:160000,audioBitsPerSecond:32000});
     state.recorder.ondataavailable=e=>{if(e.data&&e.data.size)state.chunks.push(e.data)};
     state.recordDone=new Promise(resolve=>{state.recorder.onstop=resolve});
     state.recorder.start(5000);
     state.limitTimer=setTimeout(()=>endAamoraLive(true),10*60*1000);
    }catch(e){state.saveReplay=false;liveSay("Live started, but replay recording is unavailable on this device.")}
   }else state.saveReplay=false;
   state.heartbeat=setInterval(()=>{sb.from("live_streams").update({heartbeat_at:new Date().toISOString()}).eq("id",state.id).eq("host_id",me.id).then(()=>{})},30000);
   video.muted=true;status.textContent="You are LIVE. Viewers can join and comment below.";
   cam.style.display="none";go.style.display="none";stop.style.display="none";if(switchCam)switchCam.style.display="none";if(endBtn)endBtn.style.display="block";const hostTools=$l("#live-host-tools");if(hostTools)hostTools.style.display="flex";
   liveSay("AAMORA Live started!");
  }catch(e){console.error(e);if(id)await sb.from("live_streams").delete().eq("id",id).eq("host_id",me.id);stopPreview();status.textContent="Could not start live: "+liveErr(e);liveSay("Could not start live: "+liveErr(e))}
 };
 await liveLoadList();
}
async function liveDirectory(){
 const v=$("#view");if(!v||!me)return;
 v.innerHTML=featureHead("AAMORA Live")+'<div class="live-wrap"><div style="display:flex;align-items:center;gap:10px;margin:4px 0 14px"><div style="flex:1"><h3 style="margin:0">People live now</h3><p class="live-muted" style="margin:4px 0">Join a live video and watch in real time.</p></div><button class="go" id="live-directory-start" style="width:auto;padding:10px 14px">＋ Go Live</button></div><button class="go alt" id="live-directory-refresh" style="margin-bottom:12px">↻ Refresh</button><div id="live-directory-list"><p class="mut">Checking who is live…</p></div><h3 style="margin:22px 0 8px">Recent replays</h3><div id="live-directory-replays"><p class="mut">Loading replays…</p></div></div>';
 backSettings();
 const start=$l("#live-directory-start");if(start)start.onclick=livePage;
 const refresh=$l("#live-directory-refresh");if(refresh)refresh.onclick=load;
 async function load(){
  const box=$l("#live-directory-list"),replays=$l("#live-directory-replays");if(!box||!replays)return;
  box.innerHTML='<p class="mut">Refreshing live users…</p>';
  const r=await sb.from("live_streams").select("id,host_id,title,status,started_at,created_at,heartbeat_at,profiles!live_streams_host_id_fkey(username,full_name,avatar_url)").eq("status","live").order("started_at",{ascending:false}).limit(50);
  if(r.error){box.innerHTML='<p class="mut">Could not load live users: '+esc(r.error.message)+'</p>';return}
  const rows=(r.data||[]).filter(x=>Date.now()-Date.parse(x.heartbeat_at||x.started_at||x.created_at)<120000);
  box.innerHTML=rows.map(x=>'<div class="live-card"><div class="live-card-top">'+(x.profiles&&x.profiles.avatar_url?'<img src="'+esc(x.profiles.avatar_url)+'" alt="" style="width:46px;height:46px;border-radius:50%;object-fit:cover">':'<div style="width:46px;height:46px;border-radius:50%;background:var(--chip);display:grid;place-items:center">👤</div>')+'<div style="flex:1;min-width:0"><b>'+esc(liveProfileName(x.profiles))+'</b><div class="live-muted">'+esc(x.title||"AAMORA Live")+'</div></div><span class="live-tag"><i class="live-dot"></i> LIVE</span></div><div style="padding:0 12px 12px"><button class="go" data-live-directory-join="'+x.id+'">'+(x.host_id===me.id?"Manage your live":"Join Live")+'</button></div></div>').join("")||'<p class="mut">এখন কেউ Live করছে না। চাইলে Go Live শুরু করতে পারো।</p>';
  box.querySelectorAll("[data-live-directory-join]").forEach(btn=>btn.onclick=()=>Number(btn.dataset.liveDirectoryJoin)===Number(btn.dataset.liveDirectoryJoin)&&liveWatch(Number(btn.dataset.liveDirectoryJoin)));
  const rp=await sb.from("live_streams").select("id,host_id,title,replay_url,started_at,created_at,profiles!live_streams_host_id_fkey(username,full_name,avatar_url)").not("replay_url","is",null).order("created_at",{ascending:false}).limit(12);
  if(rp.error){replays.innerHTML='<p class="mut">Replay list unavailable.</p>';return}
  replays.innerHTML=(rp.data||[]).map(x=>'<div class="live-card"><div class="live-card-top"><div style="flex:1"><b>'+esc(x.title||"Live replay")+'</b><div class="live-muted">'+esc(liveProfileName(x.profiles))+'</div></div><span class="live-tag" style="background:var(--chip);color:var(--mute)">REPLAY</span></div><div style="padding:0 12px 12px"><button class="go alt" data-live-directory-join="'+x.id+'">▶ Watch replay</button></div></div>').join("")||'<p class="mut">No replays yet.</p>';
  replays.querySelectorAll("[data-live-directory-join]").forEach(btn=>btn.onclick=()=>liveWatch(Number(btn.dataset.liveDirectoryJoin)));
 }
 await load();
 const poll=setInterval(()=>{if(!$l("#live-directory-list")){clearInterval(poll);return}load()},30000);
}
async function liveLoadList(){
 const box=$l("#live-list");if(!box)return;
 const r=await sb.from("live_streams").select("id,host_id,title,status,replay_url,replay_type,started_at,created_at,heartbeat_at,profiles!live_streams_host_id_fkey(username,full_name,avatar_url)").or("status.eq.live,replay_url.not.is.null").order("started_at",{ascending:false}).limit(30);
 if(r.error){box.innerHTML='<p class="mut">Live list error: '+esc(r.error.message)+'</p>';return}
 const rows=(r.data||[]).filter(x=>x.status!=="live"||Date.now()-Date.parse(x.heartbeat_at||x.started_at)<120000);
 box.innerHTML=rows.map(x=>'<div class="live-card"><div class="live-card-top"><div style="flex:1;min-width:0"><b>'+esc(x.title)+'</b><div class="live-muted">'+esc(liveProfileName(x.profiles))+' · '+new Date(x.started_at||x.created_at).toLocaleString()+'</div></div>'+(x.status==="live"?'<span class="live-tag"><i class="live-dot"></i> LIVE</span>':'<span class="live-tag" style="background:var(--chip);color:var(--mute)">REPLAY</span>')+'</div><div style="padding:0 12px 12px"><button class="go" data-live-open="'+x.id+'">'+(x.status==="live"?(x.host_id===me.id?"Manage live":"Watch live"):"▶ Watch replay")+'</button></div></div>').join("")||'<p class="mut">No live videos right now. Start the first live video!</p>';
 box.querySelectorAll("[data-live-open]").forEach(b=>b.onclick=()=>liveWatch(Number(b.dataset.liveOpen)));
}
async function liveHostCount(st){
 if(!st||!st.channel)return;
 const state=st.channel.presenceState(),n=Object.values(state).flat().filter(x=>x.role==="viewer").length;
 const el=$l("#live-viewer-count");if(el)el.textContent=String(n);
}
async function liveHostSignal(st,p){
 if(!p||!st||st.ending||p.to!==st.hostKey)return;
 const viewer=p.from;if(!viewer)return;
 if(p.kind==="join"){
  if(st.pcs.has(viewer))return;
  if(st.pcs.size>=MAX_LIVE_VIEWERS){await liveSignal(st.channel,{to:viewer,from:st.hostKey,kind:"reject",reason:"This live has reached its current viewer limit. Please try again later."});return}
  const pc=new RTCPeerConnection(livePeerConfig());st.pcs.set(viewer,pc);
  st.stream.getTracks().forEach(t=>pc.addTrack(t,st.stream));
  pc.onicecandidate=e=>{if(e.candidate)liveSignal(st.channel,{to:viewer,from:st.hostKey,kind:"ice",candidate:e.candidate.toJSON()})};
  pc.onconnectionstatechange=()=>{if(["failed","closed"].includes(pc.connectionState)){pc.close();st.pcs.delete(viewer);liveHostCount(st)}};
  const offer=await pc.createOffer();await pc.setLocalDescription(offer);
  await liveSignal(st.channel,{to:viewer,from:st.hostKey,kind:"offer",sdp:pc.localDescription});
  liveHostCount(st);return;
 }
 const item=st.pcs.get(viewer);if(!item)return;
 if(p.kind==="answer"){await item.setRemoteDescription(new RTCSessionDescription(p.sdp));const pending=item.__pendingIce||[];item.__pendingIce=[];for(const c of pending)await item.addIceCandidate(new RTCIceCandidate(c));}
 else if(p.kind==="ice"){if(item.remoteDescription)await item.addIceCandidate(new RTCIceCandidate(p.candidate));else(item.__pendingIce||(item.__pendingIce=[])).push(p.candidate)}
}
async function endAamoraLive(save){
 const st=hostSession;if(!st||st.ending)return;st.ending=true;
 const endButton=$l("#live-end");if(endButton){endButton.disabled=true;endButton.textContent="Ending live…"}
 const statusEl=$l("#live-status");if(statusEl)statusEl.textContent="Stopping camera and saving your live…";
 clearInterval(st.heartbeat);clearInterval(st.durationTimer);clearTimeout(st.limitTimer);
 const float=$l("#live-float-control");if(float)float.remove();
 try{
  for(const pc of st.pcs.values())try{pc.close()}catch(_){}st.pcs.clear();
  try{await st.channel.untrack()}catch(_){}liveCloseChannel(st.channel);
  let replayUrl=null,replayType=null;
  if(st.recorder&&st.recorder.state!=="inactive"){
   try{st.recorder.stop();await Promise.race([st.recordDone,new Promise(r=>setTimeout(r,5000))])}catch(e){console.warn("Replay finalization:",e)}
  }
  if(save&&st.saveReplay&&st.chunks&&st.chunks.length){
   try{
    const blob=new Blob(st.chunks,{type:(st.recorder&&st.recorder.mimeType)||"video/webm"});
    if(blob.size>95*1024*1024)throw new Error("Replay is larger than the 100 MB media limit.");
    const ext=/mp4/i.test(blob.type)?"mp4":"webm",path=me.id+"/live-replay-"+st.id+"-"+Date.now()+"."+ext;
    const up=await sb.storage.from("media").upload(path,blob,{contentType:blob.type||"video/webm",upsert:false});
    if(up.error)throw up.error;
    replayUrl=sb.storage.from("media").getPublicUrl(path).data.publicUrl;replayType=blob.type;
   }catch(e){liveSay("Live ended, but replay could not be saved: "+liveErr(e))}
  }
  try{if(st.filtered)st.filtered.stop()}catch(_){}
  try{if(st.sourceStream)st.sourceStream.getTracks().forEach(t=>t.stop())}catch(_){}
  try{const pv=$l("#live-local-preview");if(pv){pv.pause();pv.srcObject=null}}catch(_){}
  let updErr=null;
  try{const upd=await sb.from("live_streams").update({status:"ended",ended_at:new Date().toISOString(),replay_url:replayUrl,replay_type:replayType}).eq("id",st.id).eq("host_id",me.id);updErr=upd.error||null}
  catch(e){updErr=e}
  hostSession=null;
  if(updErr)liveSay("Live stopped, but server status update failed: "+liveErr(updErr));
  else liveSay(replayUrl?"Live ended. Replay saved.":"Live ended.");
  if(replayUrl){
   const ask=confirm("Your live replay is saved. Do you want to publish it as a video post now?");
   if(ask){try{
    const post=await sb.from("posts").insert({user_id:me.id,caption:"Live replay: "+(($l("#live-title")&&$l("#live-title").value.trim())||"AAMORA Live"),media_url:replayUrl,media_type:"video",visibility:"public"}).select("id").single();
    if(post.error)throw post.error;
    try{const [f,fr]=await Promise.all([sb.from("follows").select("follower").eq("following",me.id),sb.from("friendships").select("sender_id,receiver_id").eq("status","accepted").or("sender_id.eq."+me.id+",receiver_id.eq."+me.id)]);const ids=new Set((f.data||[]).map(x=>x.follower));(fr.data||[]).forEach(x=>ids.add(x.sender_id===me.id?x.receiver_id:x.sender_id));ids.delete(me.id);if(ids.size)await sb.from("notifications").insert([...ids].map(user_id=>({user_id,actor_id:me.id,type:"live_replay",ref_id:post.data.id,body:"shared a live replay",read:false})));}catch(nerr){console.warn("Replay post notifications:",nerr)}
    liveSay("Your live replay is now published as a video post.");
   }catch(pe){liveSay("Replay saved, but could not publish the post: "+liveErr(pe))}}
  }
 }catch(e){console.error("End live cleanup:",e);hostSession=null;try{if(st.filtered)st.filtered.stop()}catch(_){}try{if(st.sourceStream)st.sourceStream.getTracks().forEach(t=>t.stop())}catch(_){}liveSay("Live camera stopped. Some cleanup could not finish: "+liveErr(e))}
 try{await livePage()}catch(e){console.error("Live screen refresh:",e)}
}
async function liveWatch(id){
 const v=$("#view");if(!v)return;
 const r=await sb.from("live_streams").select("*,profiles!live_streams_host_id_fkey(username,full_name,avatar_url)").eq("id",id).maybeSingle();
 if(r.error||!r.data){liveSay(r.error?r.error.message:"Live video not found");return livePage()}
 const s=r.data;
 if(s.status!=="live"&&s.replay_url){
  v.innerHTML=featureHead("Live Replay")+'<div class="live-wrap"><h3>'+esc(s.title)+'</h3><p class="live-muted">By '+esc(liveProfileName(s.profiles))+'</p><video class="live-replay" controls playsinline src="'+esc(s.replay_url)+'"></video><button class="go alt" id="live-back" style="margin-top:12px">Back to Live</button></div>';
  backSettings();const b=$l("#live-back");if(b)b.onclick=liveDirectory;return;
 }
 if(s.status!=="live"){liveSay("This live stream has ended.");return livePage()}
 v.innerHTML=featureHead("Watching Live")+'<div class="live-wrap"><div class="live-card"><div class="live-card-top"><div style="flex:1"><b>'+esc(s.title)+'</b><div class="live-muted">Live by '+esc(liveProfileName(s.profiles))+'</div></div><span class="live-tag"><i class="live-dot"></i> LIVE</span></div><video id="live-remote-video" class="live-video" autoplay playsinline controls></video><button class="go alt" id="live-sound-mute" style="margin-top:8px">🔊 Sound On</button><div class="live-muted" id="live-watch-status" style="padding:8px 2px">Connecting to broadcaster…</div></div><h3>Live comments</h3><div class="live-comments" id="live-comments"><p class="live-muted">Loading comments…</p></div><div class="live-compose"><input id="live-comment-input" maxlength="500" placeholder="Write a comment…"><button id="live-comment-send">Send</button></div><button class="go alt" id="live-watch-back" style="margin-top:12px">Back to Live</button></div>';
 backSettings();const backBtn=$l("#backsettings");if(backBtn)backBtn.onclick=()=>{liveLeaveViewer();liveDirectory()};
 const remote=$l("#live-remote-video"),watchStatus=$l("#live-watch-status"),comments=$l("#live-comments");
 const soundBtn=$l("#live-sound-mute");
 if(soundBtn)soundBtn.onclick=()=>{remote.muted=!remote.muted;soundBtn.textContent=remote.muted?"🔇 Sound Muted":"🔊 Sound On"};

 const viewerKey="viewer-"+me.id+"-"+Math.random().toString(36).slice(2),hostKey="host-"+id+"-"+s.host_id;
 const ch=sb.channel(liveTopic(id),{config:{broadcast:{self:false},presence:{key:viewerKey}}});
 const st={id:id,channel:ch,pc:null,viewerKey:viewerKey,hostKey:hostKey,pendingIce:[],commentChannel:null};viewerSession=st;
 ch.on("broadcast",{event:"signal"},async({payload})=>{
  if(!payload||payload.to!==viewerKey||payload.from!==hostKey)return;
  try{
   if(payload.kind==="reject"){watchStatus.textContent=payload.reason||"Cannot join this live.";return}
   if(payload.kind==="offer"){
    if(st.pc)st.pc.close();const pc=new RTCPeerConnection(livePeerConfig());st.pc=pc;
    pc.ontrack=e=>{remote.srcObject=(e.streams&&e.streams[0])||new MediaStream([e.track]);remote.play().catch(()=>{});watchStatus.textContent="You are watching live."};
    pc.onicecandidate=e=>{if(e.candidate)liveSignal(ch,{to:hostKey,from:viewerKey,kind:"ice",candidate:e.candidate.toJSON()})};
    pc.onconnectionstatechange=()=>{if(pc.connectionState==="failed"||pc.connectionState==="disconnected")watchStatus.textContent="Connection lost. Try leaving and joining again."};
    await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
    const answer=await pc.createAnswer();await pc.setLocalDescription(answer);
    await liveSignal(ch,{to:hostKey,from:viewerKey,kind:"answer",sdp:pc.localDescription});
    for(const c of st.pendingIce)await pc.addIceCandidate(new RTCIceCandidate(c));st.pendingIce=[];
   }else if(payload.kind==="ice"){
    if(st.pc&&st.pc.remoteDescription)await st.pc.addIceCandidate(new RTCIceCandidate(payload.candidate));else st.pendingIce.push(payload.candidate);
   }
  }catch(e){watchStatus.textContent="Could not connect: "+liveErr(e)}
 });
 await new Promise((resolve,reject)=>{let done=false;ch.subscribe(x=>{if(x==="SUBSCRIBED"&&!done){done=true;resolve()}else if((x==="CHANNEL_ERROR"||x==="TIMED_OUT")&&!done){done=true;reject(new Error("Live server connection failed"))}})});
 await ch.track({role:"viewer",user_id:me.id,client_key:viewerKey});
 await liveSignal(ch,{to:hostKey,from:viewerKey,kind:"join"});
 const cm=await sb.from("live_comments").select("id,body,user_id,created_at,profiles!live_comments_user_id_fkey(username,full_name)").eq("stream_id",id).order("created_at",{ascending:true}).limit(100);
 comments.innerHTML=(cm.data||[]).map(liveCommentHtml).join("")||'<p class="live-muted">No comments yet. Start the conversation!</p>';comments.scrollTop=comments.scrollHeight;
 const commentChannel=sb.channel("live-comments-"+id+"-"+viewerKey).on("postgres_changes",{event:"INSERT",schema:"public",table:"live_comments",filter:"stream_id=eq."+id},async({new:row})=>{
  if(comments.querySelector('[data-live-comment="'+row.id+'"]'))return;
  const pr=await sb.from("profiles").select("username,full_name").eq("id",row.user_id).maybeSingle();
  const el=document.createElement("div");el.dataset.liveComment=row.id;el.className="live-comment";el.innerHTML="<b>"+esc(liveProfileName(pr.data))+"</b>"+esc(row.body);comments.appendChild(el);comments.scrollTop=comments.scrollHeight;
 }).subscribe();
 st.commentChannel=commentChannel;
 const send=async()=>{const input=$l("#live-comment-input"),body=input.value.trim();if(!body)return;input.disabled=true;const x=await sb.from("live_comments").insert({stream_id:id,user_id:me.id,body});input.disabled=false;if(x.error)liveSay(x.error.message);else input.value=""};
 $l("#live-comment-send").onclick=send;$l("#live-comment-input").onkeydown=e=>{if(e.key==="Enter")send()};
 $l("#live-watch-back").onclick=()=>{liveLeaveViewer();liveDirectory()};
}
function liveLeaveViewer(){
 const st=viewerSession;if(!st)return;
 try{st.pc&&st.pc.close()}catch(_){}try{st.channel.untrack()}catch(_){}
 liveCloseChannel(st.channel);liveCloseChannel(st.commentChannel);viewerSession=null;
}
window.addEventListener("pagehide",()=>{
 if(hostSession){try{clearInterval(hostSession.heartbeat);clearInterval(hostSession.durationTimer);clearTimeout(hostSession.limitTimer);hostSession.filtered&&hostSession.filtered.stop();hostSession.sourceStream.getTracks().forEach(t=>t.stop());hostSession.channel.untrack();sb.from("live_streams").update({status:"ended",ended_at:new Date().toISOString(),heartbeat_at:new Date().toISOString()}).eq("id",hostSession.id).eq("host_id",me.id)}catch(_){}}
 if(viewerSession)liveLeaveViewer();
});
window.livePage=livePage;
window.liveWatch=liveWatch;
window.endAamoraLive=endAamoraLive;
})();

/* ===== AAMORA BD GEO v1: Division -> District -> Upazila/Thana dropdowns for Mohalla (Bangladesh only) =====
   Card form: when Country = Bangladesh the free-text State/City boxes become dropdowns, plus an Upazila/Thana dropdown that fills Area.
   Browse filter: district and area get suggestions. Other countries are untouched. Never throws into the app. */
(function(){
"use strict";
if(window.__aamoraBdGeo)return;window.__aamoraBdGeo=1;
const DATA=[["Barishal","বরিশাল",[["Barguna","বরগুনা",["Amtali","Bamna","Barguna Sadar","Betagi","Patharghata","Taltali"]],["Barishal","বরিশাল",["Agailjhara","Babuganj","Bakerganj","Banaripara","Barishal Sadar","Gournadi","Hizla","Mehendiganj","Muladi","Wazirpur"]],["Bhola","ভোলা",["Bhola Sadar","Burhanuddin","Char Fasson","Daulatkhan","Lalmohan","Manpura","Tazumuddin"]],["Jhalokati","ঝালকাঠি",["Jhalokati Sadar","Kathalia","Nalchity","Rajapur"]],["Patuakhali","পটুয়াখালী",["Bauphal","Dashmina","Dumki","Galachipa","Kalapara","Mirzaganj","Patuakhali Sadar","Rangabali"]],["Pirojpur","পিরোজপুর",["Bhandaria","Kawkhali","Mathbaria","Nazirpur","Nesarabad","Pirojpur Sadar","Zianagar"]]]],["Chattogram","চট্টগ্রাম",[["Bandarban","বান্দরবান",["Alikadam","Bandarban Sadar","Lama","Naikhongchhari","Rowangchhari","Ruma","Thanchi"]],["Brahmanbaria","ব্রাহ্মণবাড়িয়া",["Akhaura","Ashuganj","Bancharampur","Bijoynagar","Brahmanbaria Sadar","Kasba","Nabinagar","Nasirnagar","Sarail"]],["Chandpur","চাঁদপুর",["Chandpur Sadar","Faridganj","Haimchar","Haziganj","Kachua","Matlab Dakshin","Matlab Uttar","Shahrasti"]],["Chattogram","চট্টগ্রাম",["Anwara","Banshkhali","Boalkhali","Chandanaish","Fatikchhari","Hathazari","Karnaphuli","Lohagara","Mirsharai","Patiya","Rangunia","Raozan","Sandwip","Satkania","Sitakunda","Akbar Shah","Bakalia","Bandar","Bayazid Bostami","Chandgaon","Chawkbazar","Double Mooring","EPZ","Halishahar","Khulshi","Kotwali","Pahartali","Panchlaish","Patenga","Sadarghat"]],["Cox's Bazar","কক্সবাজার",["Chakaria","Cox's Bazar Sadar","Kutubdia","Maheshkhali","Pekua","Ramu","Teknaf","Ukhia"]],["Cumilla","কুমিল্লা",["Barura","Brahmanpara","Burichang","Chandina","Chauddagram","Cumilla Adarsha Sadar","Cumilla Sadar Dakshin","Daudkandi","Debidwar","Homna","Laksam","Lalmai","Meghna","Monohargonj","Muradnagar","Nangalkot","Titas"]],["Feni","ফেনী",["Chhagalnaiya","Daganbhuiyan","Feni Sadar","Fulgazi","Parshuram","Sonagazi"]],["Khagrachhari","খাগড়াছড়ি",["Dighinala","Guimara","Khagrachhari Sadar","Lakshmichhari","Mahalchhari","Manikchhari","Matiranga","Panchhari","Ramgarh"]],["Lakshmipur","লক্ষ্মীপুর",["Kamalnagar","Lakshmipur Sadar","Raipur","Ramganj","Ramgati"]],["Noakhali","নোয়াখালী",["Begumganj","Chatkhil","Companiganj","Hatiya","Kabirhat","Noakhali Sadar","Senbagh","Sonaimuri","Subarnachar"]],["Rangamati","রাঙামাটি",["Baghaichhari","Barkal","Belaichhari","Juraichhari","Kaptai","Kawkhali","Langadu","Naniarchar","Rajasthali","Rangamati Sadar"]]]],["Dhaka","ঢাকা",[["Dhaka","ঢাকা",["Dhamrai","Dohar","Keraniganj","Nawabganj","Savar","Adabor","Badda","Banani","Bangshal","Bhasantek","Bimanbandar","Cantonment","Chawkbazar","Dakshinkhan","Darus Salam","Demra","Dhanmondi","Gendaria","Gulshan","Hazaribagh","Jatrabari","Kadamtali","Kafrul","Kalabagan","Kamrangirchar","Khilgaon","Khilkhet","Kotwali","Lalbagh","Mirpur","Mohammadpur","Motijheel","Mugda","New Market","Pallabi","Paltan","Ramna","Rampura","Sabujbagh","Shah Ali","Shahbagh","Sher-e-Bangla Nagar","Shyampur","Sutrapur","Tejgaon","Tejgaon Industrial Area","Turag","Uttara Dakshin","Uttara Uttar","Uttarkhan","Vatara"]],["Faridpur","ফরিদপুর",["Alfadanga","Bhanga","Boalmari","Charbhadrasan","Faridpur Sadar","Madhukhali","Nagarkanda","Sadarpur","Saltha"]],["Gazipur","গাজীপুর",["Gazipur Sadar","Kaliakair","Kaliganj","Kapasia","Sreepur","Tongi"]],["Gopalganj","গোপালগঞ্জ",["Gopalganj Sadar","Kashiani","Kotalipara","Muksudpur","Tungipara"]],["Kishoreganj","কিশোরগঞ্জ",["Austagram","Bajitpur","Bhairab","Hossainpur","Itna","Karimganj","Katiadi","Kishoreganj Sadar","Kuliarchar","Mithamain","Nikli","Pakundia","Tarail"]],["Madaripur","মাদারীপুর",["Dasar","Kalkini","Madaripur Sadar","Rajoir","Shibchar"]],["Manikganj","মানিকগঞ্জ",["Daulatpur","Ghior","Harirampur","Manikganj Sadar","Saturia","Shivalaya","Singair"]],["Munshiganj","মুন্সীগঞ্জ",["Gazaria","Lohajang","Munshiganj Sadar","Serajdikhan","Sreenagar","Tongibari"]],["Narayanganj","নারায়ণগঞ্জ",["Araihazar","Bandar","Narayanganj Sadar","Rupganj","Sonargaon"]],["Narsingdi","নরসিংদী",["Belabo","Monohardi","Narsingdi Sadar","Palash","Raipura","Shibpur"]],["Rajbari","রাজবাড়ী",["Baliakandi","Goalanda","Kalukhali","Pangsha","Rajbari Sadar"]],["Shariatpur","শরীয়তপুর",["Bhedarganj","Damudya","Gosairhat","Naria","Shariatpur Sadar","Zajira"]],["Tangail","টাঙ্গাইল",["Basail","Bhuapur","Delduar","Dhanbari","Ghatail","Gopalpur","Kalihati","Madhupur","Mirzapur","Nagarpur","Sakhipur","Tangail Sadar"]]]],["Khulna","খুলনা",[["Bagerhat","বাগেরহাট",["Bagerhat Sadar","Chitalmari","Fakirhat","Kachua","Mollahat","Mongla","Morrelganj","Rampal","Sarankhola"]],["Chuadanga","চুয়াডাঙ্গা",["Alamdanga","Chuadanga Sadar","Damurhuda","Jibannagar"]],["Jashore","যশোর",["Abhaynagar","Bagherpara","Chaugachha","Jashore Sadar","Jhikargachha","Keshabpur","Manirampur","Sharsha"]],["Jhenaidah","ঝিনাইদহ",["Harinakunda","Jhenaidah Sadar","Kaliganj","Kotchandpur","Maheshpur","Shailkupa"]],["Khulna","খুলনা",["Batiaghata","Dacope","Dighalia","Dumuria","Koyra","Paikgachha","Phultala","Rupsha","Terokhada","Khulna Sadar","Sonadanga","Khalishpur","Daulatpur","Khan Jahan Ali","Harintana","Labanchara","Aranghata"]],["Kushtia","কুষ্টিয়া",["Bheramara","Daulatpur","Khoksa","Kumarkhali","Kushtia Sadar","Mirpur"]],["Magura","মাগুরা",["Magura Sadar","Mohammadpur","Shalikha","Sreepur"]],["Meherpur","মেহেরপুর",["Gangni","Meherpur Sadar","Mujibnagar"]],["Narail","নড়াইল",["Kalia","Lohagara","Narail Sadar"]],["Satkhira","সাতক্ষীরা",["Assasuni","Debhata","Kalaroa","Kaliganj","Satkhira Sadar","Shyamnagar","Tala"]]]],["Mymensingh","ময়মনসিংহ",[["Jamalpur","জামালপুর",["Bakshiganj","Dewanganj","Islampur","Jamalpur Sadar","Madarganj","Melandaha","Sarishabari"]],["Mymensingh","ময়মনসিংহ",["Bhaluka","Dhobaura","Fulbaria","Gaffargaon","Gauripur","Haluaghat","Ishwarganj","Muktagachha","Mymensingh Sadar","Nandail","Phulpur","Tarakanda","Trishal"]],["Netrokona","নেত্রকোনা",["Atpara","Barhatta","Durgapur","Kalmakanda","Kendua","Khaliajuri","Madan","Mohanganj","Netrokona Sadar","Purbadhala"]],["Sherpur","শেরপুর",["Jhenaigati","Nakla","Nalitabari","Sherpur Sadar","Sreebardi"]]]],["Rajshahi","রাজশাহী",[["Bogura","বগুড়া",["Adamdighi","Bogura Sadar","Dhunat","Dhupchanchia","Gabtali","Kahaloo","Nandigram","Sariakandi","Shajahanpur","Sherpur","Shibganj","Sonatala"]],["Chapainawabganj","চাঁপাইনবাবগঞ্জ",["Bholahat","Gomastapur","Nachole","Nawabganj Sadar","Shibganj"]],["Joypurhat","জয়পুরহাট",["Akkelpur","Joypurhat Sadar","Kalai","Khetlal","Panchbibi"]],["Naogaon","নওগাঁ",["Atrai","Badalgachhi","Dhamoirhat","Manda","Mohadevpur","Naogaon Sadar","Niamatpur","Patnitala","Porsha","Raninagar","Sapahar"]],["Natore","নাটোর",["Bagatipara","Baraigram","Gurudaspur","Lalpur","Naldanga","Natore Sadar","Singra"]],["Pabna","পাবনা",["Atgharia","Bera","Bhangura","Chatmohar","Faridpur","Ishwardi","Pabna Sadar","Santhia","Sujanagar"]],["Rajshahi","রাজশাহী",["Bagha","Bagmara","Charghat","Durgapur","Godagari","Mohanpur","Paba","Puthia","Tanore","Boalia","Rajpara","Motihar","Shah Makhdum"]],["Sirajganj","সিরাজগঞ্জ",["Belkuchi","Chauhali","Kamarkhanda","Kazipur","Raiganj","Shahjadpur","Sirajganj Sadar","Tarash","Ullahpara"]]]],["Rangpur","রংপুর",[["Dinajpur","দিনাজপুর",["Birampur","Birganj","Biral","Bochaganj","Chirirbandar","Dinajpur Sadar","Fulbari","Ghoraghat","Hakimpur","Kaharole","Khansama","Nawabganj","Parbatipur"]],["Gaibandha","গাইবান্ধা",["Fulchhari","Gaibandha Sadar","Gobindaganj","Palashbari","Sadullapur","Saghata","Sundarganj"]],["Kurigram","কুড়িগ্রাম",["Bhurungamari","Char Rajibpur","Chilmari","Kurigram Sadar","Nageshwari","Phulbari","Rajarhat","Raomari","Ulipur"]],["Lalmonirhat","লালমনিরহাট",["Aditmari","Hatibandha","Kaliganj","Lalmonirhat Sadar","Patgram"]],["Nilphamari","নীলফামারী",["Dimla","Domar","Jaldhaka","Kishoreganj","Nilphamari Sadar","Saidpur"]],["Panchagarh","পঞ্চগড়",["Atwari","Boda","Debiganj","Panchagarh Sadar","Tetulia"]],["Rangpur","রংপুর",["Badarganj","Gangachara","Kaunia","Mithapukur","Pirgachha","Pirganj","Rangpur Sadar","Taraganj"]],["Thakurgaon","ঠাকুরগাঁও",["Baliadangi","Haripur","Pirganj","Ranisankail","Thakurgaon Sadar"]]]],["Sylhet","সিলেট",[["Habiganj","হবিগঞ্জ",["Ajmiriganj","Bahubal","Baniachong","Chunarughat","Habiganj Sadar","Lakhai","Madhabpur","Nabiganj","Sayestaganj"]],["Moulvibazar","মৌলভীবাজার",["Barlekha","Juri","Kamalganj","Kulaura","Moulvibazar Sadar","Rajnagar","Sreemangal"]],["Sunamganj","সুনামগঞ্জ",["Bishwamvarpur","Chhatak","Dakshin Sunamganj","Derai","Dharampasha","Dowarabazar","Jagannathpur","Jamalganj","Madhyanagar","Sullah","Sunamganj Sadar","Tahirpur"]],["Sylhet","সিলেট",["Balaganj","Beanibazar","Bishwanath","Companiganj","Dakshin Surma","Fenchuganj","Golapganj","Gowainghat","Jaintiapur","Kanaighat","Osmaninagar","Sylhet Sadar","Zakiganj","Airport","Jalalabad","Moglabazar","Shah Poran"]]]]];
const ALIAS={chittagong:"chattogram",barisal:"barishal",comilla:"cumilla",jessore:"jashore",bogra:"bogura",coxbazar:"coxsbazar",nawabganj:"chapainawabganj",chapainawabganj:"chapainawabganj",jhalakathi:"jhalokati",brahmanbaria:"brahmanbaria",netrakona:"netrokona",moulvibazar:"moulvibazar",maulvibazar:"moulvibazar",habiganj:"habiganj",narshingdi:"narsingdi",munshiganj:"munshiganj",kishorganj:"kishoreganj",khagrachari:"khagrachhari",sirajgonj:"sirajganj",gaibanda:"gaibandha",thakurgoan:"thakurgaon",patuakhali:"patuakhali"};
const nm=v=>{let s=String(v||"").toLowerCase().replace(/\b(division|district|zila|zilla|upazila|upazilla|thana|metropolitan|city)\b/g,"").replace(/[^a-z]/g,"");return ALIAS[s]||s};
const nu=v=>String(v||"").toLowerCase().replace(/\b(upazila|upazilla|thana)\b/g,"").replace(/[^a-z]/g,"");
const isBD=v=>nm(v)==="bangladesh";
const $=id=>document.getElementById(id);
const E=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const divs=DATA.map(d=>({n:d[0],bn:d[1],ds:d[2].map(x=>({n:x[0],bn:x[1],us:x[2]}))}));
const findDiv=v=>{const k=nm(v);return k&&divs.find(d=>nm(d.n)===k)||null};
const findDist=(div,v)=>{const k=nm(v);return k&&div&&div.ds.find(x=>nm(x.n)===k)||null};
const findDistAny=v=>{const k=nm(v);if(!k)return null;for(const d of divs){const x=d.ds.find(y=>nm(y.n)===k);if(x)return{div:d,dist:x}}return null};
const findUpaAny=v=>{const k=nu(v);if(!k)return null;for(const d of divs)for(const x of d.ds){const u=x.us.find(y=>nu(y)===k);if(u)return{div:d,dist:x,upa:u}}return null};
const ph=t=>'<option value="">'+E(t)+'</option>';

const css=document.createElement("style");css.id="bdg-css";
css.textContent="select.bdg{display:block;width:100%;padding:12px 14px;margin:0 0 8px;font-size:15px;border-radius:14px;border:1px solid var(--line);background:var(--chip);color:var(--ink)}.bdg-hide{display:none!important}";
document.head.appendChild(css);

function enhanceForm(){
 const c=$("mfCountry"),r=$("mfRegion"),d=$("mfDist"),a=$("mfArea");
 if(!c||!r||!d||!a||c.dataset.bdg)return;c.dataset.bdg="1";
 const mk=id=>{const s=document.createElement("select");s.id=id;s.className="bdg";return s};
 const sd=mk("bdgDiv"),sz=mk("bdgDist"),su=mk("bdgUpa");
 r.after(sd);d.after(sz);a.before(su);
 let auto="";
 const curDiv=()=>divs.find(x=>x.n===sd.value)||null;
 const curDist=()=>{const dv=curDiv();return dv&&dv.ds.find(x=>x.n===sz.value)||null};
 function fillDiv(sel){sd.innerHTML=ph("বিভাগ / Division")+divs.map(x=>'<option value="'+E(x.n)+'">'+E(x.bn+" · "+x.n)+'</option>').join("");sd.value=sel||""}
 function fillDist(sel){const dv=curDiv();sz.innerHTML=ph("জেলা / District")+(dv?dv.ds.map(x=>'<option value="'+E(x.n)+'">'+E(x.bn+" · "+x.n)+'</option>').join(""):"");sz.value=sel||"";sz.disabled=!dv}
 function fillUpa(sel){const ds=curDist();su.innerHTML=ph("উপজেলা / থানা · Upazila / Thana")+(ds?ds.us.map(x=>'<option value="'+E(x)+'">'+E(x)+'</option>').join("")+'<option value="__other">অন্য এলাকা (নিজে লিখুন)</option>':"");su.value=sel||"";su.disabled=!ds}
 function show(on){[r,d].forEach(x=>x.classList.toggle("bdg-hide",on));[sd,sz,su].forEach(x=>x.classList.toggle("bdg-hide",!on))}
 function restore(){
  let dv=findDiv(r.value),ds=dv?findDist(dv,d.value):null,up="";
  if(!ds){const hit=findDistAny(d.value)||findUpaAny(d.value);if(hit){dv=hit.div;ds=hit.dist;if(hit.upa)up=hit.upa}}
  if(ds&&!up){const u=ds.us.find(y=>nu(y)===nu(a.value));if(u)up=u}
  fillDiv(dv?dv.n:"");fillDist(ds?ds.n:"");fillUpa(up);
  r.value=dv?dv.n:"";d.value=ds?ds.n:"";
  if(up){a.value=up;auto=up}
 }
 sd.onchange=()=>{r.value=sd.value;d.value="";fillDist("");fillUpa("")};
 sz.onchange=()=>{d.value=sz.value;fillUpa("")};
 su.onchange=()=>{const v=su.value;if(v==="__other"){if(a.value===auto)a.value="";auto="";a.focus()}else if(v){a.value=v;auto=v}else{if(a.value===auto)a.value="";auto=""}};
 const sync=()=>{const on=isBD(c.value);show(on);if(on)restore()};
 c.addEventListener("input",sync);c.addEventListener("change",sync);
 sync();
}

function dl(id){let x=$(id);if(!x){x=document.createElement("datalist");x.id=id;document.body.appendChild(x)}return x}
function enhanceFilter(){
 const fc=$("mohCountry"),fd=$("mohDist"),fa=$("mohArea");
 if(!fc||!fd||!fa||fc.dataset.bdg)return;fc.dataset.bdg="1";
 const dd=dl("bdg-districts"),du=dl("bdg-upazilas");
 dd.innerHTML=divs.flatMap(v=>v.ds).map(x=>'<option value="'+E(x.n)+'" label="'+E(x.bn)+'">').join("");
 const sync=()=>{
  const on=isBD(fc.value);
  if(on){fd.setAttribute("list","bdg-districts");fa.setAttribute("list","bdg-upazilas");
   const hit=findDistAny(fd.value);du.innerHTML=hit?hit.dist.us.map(u=>'<option value="'+E(u)+'">').join(""):""}
  else{fd.removeAttribute("list");fa.removeAttribute("list")}
 };
 fc.addEventListener("input",sync);fc.addEventListener("change",sync);fd.addEventListener("input",sync);fd.addEventListener("change",sync);
 sync();
}

let queued=false;
function run(){queued=false;try{enhanceForm()}catch(_){}try{enhanceFilter()}catch(_){}}
function schedule(){if(queued)return;queued=true;(window.requestAnimationFrame||setTimeout)(run)}
try{new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true})}catch(_){}
run();
window.AamoraBdGeo={divisions:divs,isBD};
})();

/* ===== AAMORA WORLD GEO v1: worldwide State -> City -> Area suggestions for Mohalla (every country except Bangladesh) =====
   Boxes stay free text; the browser just offers suggestions while you type, so any place on Earth can still be written by hand.
   States / cities: countriesnow.space (free). Areas / localities: photon.komoot.io (OpenStreetMap data, free).
   If a service is slow or down the boxes simply stay plain text. Bangladesh keeps its own dropdowns (AAMORA BD GEO above).
   Never throws into the app. */
(function(){
"use strict";
if(window.__aamoraWorldGeo)return;window.__aamoraWorldGeo=1;
const $=id=>document.getElementById(id);
const E=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const norm=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9\u0080-\uffff ]/g,"").trim();
const isBD=v=>{try{if(window.AamoraBdGeo&&window.AamoraBdGeo.isBD)return !!window.AamoraBdGeo.isBD(v)}catch(_){}return norm(v)==="bangladesh"};
const ALIAS={usa:"United States",us:"United States","united states of america":"United States",uk:"United Kingdom","great britain":"United Kingdom",czechia:"Czech Republic",turkiye:"Turkey",uae:"United Arab Emirates"};
const cname=v=>{const t=String(v||"").trim();return ALIAS[norm(t)]||t};
const mem=new Map(),bad=new Map();
function timed(url,opt,ms){const ctl=new AbortController(),t=setTimeout(()=>ctl.abort(),ms||10000);return fetch(url,Object.assign({},opt,{signal:ctl.signal})).finally(()=>clearTimeout(t))}
async function cn(path,body){
 const k=path+"|"+JSON.stringify(body);
 if(mem.has(k))return mem.get(k);
 if((bad.get(k)||0)>Date.now())return null;
 try{const r=await timed("https://countriesnow.space/api/v0.1"+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const j=await r.json();if(j&&!j.error&&j.data){mem.set(k,j.data);return j.data}}catch(_){}
 bad.set(k,Date.now()+60000);return null}
const getStates=async country=>{const d=await cn("/countries/states",{country:cname(country)});return d&&Array.isArray(d.states)?d.states.map(s=>s&&s.name).filter(Boolean):[]};
const getCities=async(country,state)=>{
 if(state){const d=await cn("/countries/state/cities",{country:cname(country),state});if(Array.isArray(d)&&d.length)return d}
 const d=await cn("/countries/cities",{country:cname(country)});return Array.isArray(d)?d:[]};
const geoMem=new Map(),geoBad=new Map(),centreMem=new Map();
async function photon(q,extra){
 const k=q+"|"+(extra||"");
 if(geoMem.has(k))return geoMem.get(k);
 if((geoBad.get(k)||0)>Date.now())return null;
 try{const r=await timed("https://photon.komoot.io/api/?lang=en&q="+encodeURIComponent(q)+(extra||""),{},8000);const j=await r.json();const f=(j&&j.features)||[];geoMem.set(k,f);return f}
 catch(_){geoBad.set(k,Date.now()+30000);return null}}
async function centre(ctx){
 const key=[ctx.country,ctx.region,ctx.city].map(norm).join("|");
 if(centreMem.has(key))return centreMem.get(key);
 const q=[ctx.city,ctx.region,ctx.country].filter(Boolean).join(", ");
 const f=await photon(q,(ctx.city||ctx.region)?"&limit=1":"&limit=1&osm_tag=place:country");
 const x=f&&f[0],c=x&&x.geometry&&x.geometry.coordinates,p=x&&x.properties||{};
 if(!c||!p.countrycode)return null;
 const out={lon:c[0],lat:c[1],cc:String(p.countrycode).toUpperCase()};centreMem.set(key,out);return out}
async function areas(term,ctx){
 const ce=await centre(ctx);if(!ce)return[];
 const f=await photon(term,"&limit=20&lat="+ce.lat+"&lon="+ce.lon+"&location_bias_scale=0.5");if(!f)return[];
 const out=[],seen=new Set();
 for(const x of f){const p=x.properties||{},name=String(p.name||"").trim();
  if(name.length<2||name.length>80)continue;
  if(p.countrycode&&String(p.countrycode).toUpperCase()!==ce.cc)continue;
  const sub=[p.district||p.locality||p.city||p.county,p.state].filter(Boolean).join(", "),k=norm(name)+"|"+norm(sub);
  if(seen.has(k))continue;seen.add(k);out.push({v:name,l:sub})}
 return out.slice(0,10)}
const rank=(items,term,max)=>{const t=norm(term);if(!t)return items.slice(0,max);const s=[],c=[];for(const it of items){const n=norm(it);if(n.startsWith(t))s.push(it);else if(n.includes(t))c.push(it);if(s.length>=max)break}return s.concat(c).slice(0,max)};
function dl(id){let x=$(id);if(!x){x=document.createElement("datalist");x.id=id;document.body.appendChild(x)}return x}

function wire(c,r,d,a,isForm){
 const tag=isForm?"f":"b",lr=r?dl("wg-r-"+tag):null,ld=dl("wg-c-"+tag),la=dl("wg-a-"+tag);
 let states=[],cities=[],cityKey="",sseq=0,cseq=0,aseq=0,prev=norm(c.value),t1=null,t2=null,t3=null;
 const on=()=>{const v=c.value.trim();return !!v&&!isBD(v)};
 const lists=flag=>{[[r,lr],[d,ld],[a,la]].forEach(p=>{const el=p[0],l=p[1];if(!el||!l)return;if(flag)el.setAttribute("list",l.id);else if(el.getAttribute("list")===l.id)el.removeAttribute("list")})};
 const defer=f=>setTimeout(f,0);
 const paintR=()=>{if(r)lr.innerHTML=rank(states,r.value,80).map(x=>'<option value="'+E(x)+'">').join("")};
 const paintD=()=>{ld.innerHTML=rank(cities,d.value,60).map(x=>'<option value="'+E(x)+'">').join("")};
 const paintA=items=>{la.innerHTML=items.map(x=>'<option value="'+E(x.v)+'"'+(x.l?' label="'+E(x.l)+'"':"")+'>').join("")};
 const matchState=v=>{const t=norm(v);return t&&states.find(s=>norm(s)===t)||""};
 async function loadCities(){
  const my=++cseq,st=r?matchState(r.value):"",key=norm(c.value)+"|"+norm(st);
  if(key===cityKey&&cities.length)return;
  const list=await getCities(c.value,st);
  if(my!==cseq||!on())return;
  cityKey=list.length?key:"";cities=list;paintD()}
 async function loadCountry(){
  const my=++sseq;states=[];cities=[];cityKey="";paintR();paintD();paintA([]);
  if(!on()){lists(false);return}
  lists(true);
  if(r){const s=await getStates(c.value);if(my!==sseq)return;states=s;paintR()}
  loadCities()}
 function onCountry(e){
  clearTimeout(t1);
  if(isForm&&e.type==="change"){
   const now=norm(c.value),known=[].some.call(document.querySelectorAll("#aamora-countries option"),o=>norm(o.value)===now);
   if(now&&known&&prev&&now!==prev){if(r)r.value="";d.value="";a.value=""}
   if(now)prev=now}
  t1=setTimeout(loadCountry,e.type==="change"?0:500);defer(()=>lists(on()))}
 c.addEventListener("input",onCountry);c.addEventListener("change",onCountry);
 if(r){const f=()=>{paintR();clearTimeout(t2);t2=setTimeout(loadCities,600);defer(()=>lists(on()))};r.addEventListener("input",f);r.addEventListener("change",f)}
 d.addEventListener("input",()=>{paintD();defer(()=>lists(on()))});
 a.addEventListener("input",()=>{
  defer(()=>lists(on()));clearTimeout(t3);const v=a.value.trim();
  if(!on()||v.length<3){paintA([]);return}
  t3=setTimeout(async()=>{const my=++aseq,items=await areas(v,{country:cname(c.value),region:r?r.value.trim():"",city:d.value.trim()});if(my!==aseq||!on())return;paintA(items)},350)});
 if(on())loadCountry();
}

let queued=false;
function run(){
 queued=false;
 try{const c=$("mfCountry"),r=$("mfRegion"),d=$("mfDist"),a=$("mfArea");if(c&&r&&d&&a&&!c.dataset.wg){c.dataset.wg="1";wire(c,r,d,a,true)}}catch(_){}
 try{const c=$("mohCountry"),d=$("mohDist"),a=$("mohArea");if(c&&d&&a&&!c.dataset.wg){c.dataset.wg="1";wire(c,null,d,a,false)}}catch(_){}
}
function schedule(){if(queued)return;queued=true;(window.requestAnimationFrame||setTimeout)(run)}
try{new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true})}catch(_){}
run();
})();

/* ===== AAMORA MOHALLA I18N v1: Mohalla cards speak the user's language =====
   Bangladesh (Bangla) stays exactly as it was. Every other country sees Mohalla in its own language
   (en hi ja ar zh fr es de pt ru tr id ms ur th; any other language falls back to English).
   Language comes from the same place the Today's-10 / Community screens use (AamoraFeatureI18n), so Settings -> Feature language still overrides it.
   Only fixed app text is translated: what people write in a card (title, details, place names) is never touched.
   Times use the browser's own Intl, money shows the card country's currency. Never throws into the app. */
(function(){
"use strict";
if(window.__aamoraMohI18n)return;window.__aamoraMohI18n=1;
const LANGS=["en","hi","ja","ar","zh","fr","es","de","pt","ru","tr","id","ms","ur","th"];
const D={"রক্ত":["Blood","रक्त","献血","دم","血液","Sang","Sangre","Blut","Sangue","Кровь","Kan","Darah","Darah","خون","เลือด"],"হারানো-পাওয়া":["Lost & Found","खोया-पाया","落とし物","المفقودات","失物招领","Objets trouvés","Objetos perdidos","Fundsachen","Achados e perdidos","Находки","Kayıp-Buluntu","Barang hilang","Barang hilang","گم شدہ اور ملا ہوا","ของหาย-ของเจอ"],"বাড়ি ভাড়া":["Rentals","मकान किराया","賃貸","إيجار","租房","Location","Alquiler","Vermietung","Aluguel","Аренда","Kiralık","Sewa rumah","Sewa rumah","کرایہ","เช่าที่พัก"],"টিউশন":["Tuition","ट्यूशन","家庭教師","دروس خصوصية","补习","Cours particuliers","Clases particulares","Nachhilfe","Aulas particulares","Репетиторство","Özel ders","Les privat","Tuisyen","ٹیوشن","ติวเตอร์"],"হারিয়েছে":["Lost","खो गया","紛失","مفقود","丢失","Perdu","Perdido","Verloren","Perdido","Потеряно","Kayıp","Hilang","Hilang","گم ہو گیا","หาย"],"পাওয়া গেছে":["Found","मिल गया","発見","تم العثور عليه","已找到","Trouvé","Encontrado","Gefunden","Encontrado","Найдено","Bulundu","Ditemukan","Dijumpai","مل گیا","เจอแล้ว"],"ভাড়া দেওয়া হবে":["For rent","किराये के लिए उपलब्ध","貸します","للإيجار","出租","À louer","Se alquila","Zu vermieten","Para alugar","Сдаётся","Kiralık","Disewakan","Untuk disewa","کرائے کے لیے","ให้เช่า"],"ভাড়া চাই":["Looking to rent","किराये पर चाहिए","借りたい","أبحث عن إيجار","求租","Cherche à louer","Busco alquiler","Suche Mietobjekt","Procuro alugar","Ищу аренду","Kiralık arıyorum","Cari sewa","Mencari sewa","کرایہ پر چاہیے","ต้องการเช่า"],"টিউটর চাই":["Need a tutor","ट्यूटर चाहिए","先生を探しています","أبحث عن مدرس","寻找老师","Cherche un tuteur","Busco tutor","Suche Nachhilfelehrer","Procuro professor","Нужен репетитор","Öğretmen arıyorum","Cari tutor","Cari tutor","ٹیوٹر چاہیے","ต้องการติวเตอร์"],"পড়াতে চাই":["Offering tutoring","पढ़ाना चाहता हूँ","教えます","أقدّم دروسًا","提供辅导","Propose des cours","Ofrezco clases","Biete Nachhilfe","Ofereço aulas","Предлагаю занятия","Ders veriyorum","Menawarkan les","Menawarkan tuisyen","پڑھانا چاہتا ہوں","รับสอนพิเศษ"],"চাই":["Wanted","चाहिए","募集","مطلوب","需要","Recherché","Se busca","Gesucht","Procura-se","Нужно","Aranıyor","Dicari","Dicari","چاہیے","ต้องการ"],"দেওয়া হবে":["Offered","उपलब्ध","提供","متاح","提供","Proposé","Se ofrece","Angeboten","Oferecido","Предлагается","Sunuluyor","Ditawarkan","Ditawarkan","دستیاب","เสนอ"],"মহল্লা":["Mohalla","मोहल्ला","近所","الحي","邻里","Quartier","Vecindario","Nachbarschaft","Vizinhança","Соседи","Mahalle","Lingkungan","Kejiranan","محلہ","ชุมชน"],"কার্ড":["Card","कार्ड","カード","بطاقة","卡片","Carte","Tarjeta","Karte","Cartão","Карточка","Kart","Kartu","Kad","کارڈ","การ์ด"],"আমার কার্ড":["My cards","मेरे कार्ड","自分のカード","بطاقاتي","我的卡片","Mes cartes","Mis tarjetas","Meine Karten","Meus cartões","Мои карточки","Kartlarım","Kartu saya","Kad saya","میرے کارڈ","การ์ดของฉัน"],"লোড হচ্ছে…":["Loading…","लोड हो रहा है…","読み込み中…","جارٍ التحميل…","正在加载…","Chargement…","Cargando…","Wird geladen…","Carregando…","Загрузка…","Yükleniyor…","Memuat…","Memuatkan…","لوڈ ہو رہا ہے…","กำลังโหลด…"],"লোড করা যায়নি":["Could not load","लोड नहीं हो सका","読み込めませんでした","تعذّر التحميل","无法加载","Chargement impossible","No se pudo cargar","Konnte nicht geladen werden","Não foi possível carregar","Не удалось загрузить","Yüklenemedi","Gagal memuat","Gagal dimuatkan","لوڈ نہیں ہو سکا","โหลดไม่สำเร็จ"],"আপনি এখনো কোনো কার্ড দেননি।":["You haven’t posted any cards yet.","आपने अभी तक कोई कार्ड नहीं डाला है।","まだカードを投稿していません。","لم تنشر أي بطاقة بعد.","你还没有发布任何卡片。","Vous n’avez encore publié aucune carte.","Aún no has publicado ninguna tarjeta.","Du hast noch keine Karte veröffentlicht.","Você ainda não publicou nenhum cartão.","Вы ещё не опубликовали ни одной карточки.","Henüz hiç kart paylaşmadınız.","Anda belum memposting kartu apa pun.","Anda belum menyiarkan sebarang kad.","آپ نے ابھی تک کوئی کارڈ نہیں دیا۔","คุณยังไม่ได้โพสต์การ์ดใดๆ"],"এই ফিল্টারে এখনো কোনো কার্ড নেই।":["No cards match this filter yet.","इस फ़िल्टर में अभी कोई कार्ड नहीं है।","この条件に合うカードはまだありません。","لا توجد بطاقات تطابق هذا الفلتر بعد.","暂无符合此筛选条件的卡片。","Aucune carte ne correspond à ce filtre.","Aún no hay tarjetas con este filtro.","Noch keine Karten für diesen Filter.","Ainda não há cartões neste filtro.","По этому фильтру пока нет карточек.","Bu filtreye uygun kart henüz yok.","Belum ada kartu untuk filter ini.","Belum ada kad untuk penapis ini.","اس فلٹر میں ابھی کوئی کارڈ نہیں۔","ยังไม่มีการ์ดตามตัวกรองนี้"],"প্রথম কার্ডটি আপনিই দিন।":["Be the first to post one.","पहला कार्ड आप ही डालें।","最初のカードを投稿しましょう。","كن أول من ينشر بطاقة.","来发布第一张卡片吧。","Soyez le premier à en publier une.","Sé el primero en publicar una.","Poste die erste Karte.","Seja o primeiro a publicar.","Опубликуйте первую карточку.","İlk kartı siz paylaşın.","Jadilah yang pertama memposting.","Jadilah yang pertama menyiarkan.","پہلا کارڈ آپ دیں۔","มาโพสต์การ์ดแรกกันเลย"],"মহল্লা কার্ড দিন":["Post a Mohalla card","मोहल्ला कार्ड डालें","近所カードを投稿","انشر بطاقة حي","发布邻里卡片","Publier une carte de quartier","Publicar tarjeta del vecindario","Nachbarschaftskarte posten","Publicar cartão da vizinhança","Опубликовать карточку района","Mahalle kartı paylaş","Kirim kartu lingkungan","Siarkan kad kejiranan","محلہ کارڈ دیں","โพสต์การ์ดชุมชน"],"আরও দেখুন":["Show more","और देखें","もっと見る","عرض المزيد","查看更多","Voir plus","Ver más","Mehr anzeigen","Ver mais","Показать ещё","Daha fazla","Lihat lainnya","Lihat lagi","مزید دیکھیں","ดูเพิ่มเติม"],"হয়ে গেছে":["Done","हो गया","完了","تم","已完成","Terminé","Hecho","Erledigt","Concluído","Готово","Tamamlandı","Selesai","Selesai","ہو گیا","เสร็จแล้ว"],"রিপোর্টে সাময়িকভাবে লুকানো":["Temporarily hidden after reports","रिपोर्ट के कारण अस्थायी रूप से छिपा","報告により一時的に非表示","مخفية مؤقتًا بسبب البلاغات","因举报暂时隐藏","Masquée temporairement après signalements","Oculta temporalmente por denuncias","Nach Meldungen vorübergehend ausgeblendet","Ocultado temporariamente após denúncias","Временно скрыто из-за жалоб","Şikâyetler nedeniyle geçici olarak gizlendi","Disembunyikan sementara karena laporan","Disembunyikan sementara selepas laporan","رپورٹس کی وجہ سے عارضی طور پر چھپایا گیا","ซ่อนชั่วคราวหลังมีการรายงาน"],"মেয়াদ শেষ":["Expired","समय समाप्त","期限切れ","منتهية","已过期","Expiré","Caducado","Abgelaufen","Expirado","Истёк срок","Süresi doldu","Kedaluwarsa","Tamat tempoh","میعاد ختم","หมดอายุ"],"/মাস":["/month","/माह","/月","/شهر","/月","/mois","/mes","/Monat","/mês","/мес.","/ay","/bulan","/bulan","/ماہ","/เดือน"],"মেসেজ":["Message","संदेश","メッセージ","رسالة","私信","Message","Mensaje","Nachricht","Mensagem","Сообщение","Mesaj","Pesan","Mesej","پیغام","ข้อความ"],"কল":["Call","कॉल","電話","اتصال","致电","Appeler","Llamar","Anrufen","Ligar","Позвонить","Ara","Telepon","Panggil","کال","โทร"],"মুছুন":["Delete","हटाएँ","削除","حذف","删除","Supprimer","Eliminar","Löschen","Excluir","Удалить","Sil","Hapus","Padam","حذف کریں","ลบ"],"রিপোর্ট":["Report","रिपोर्ट","報告","إبلاغ","举报","Signaler","Denunciar","Melden","Denunciar","Пожаловаться","Şikâyet et","Laporkan","Lapor","رپورٹ","รายงาน"],"মেসেজ খোলা যায়নি":["Couldn’t open the message","संदेश नहीं खुल सका","メッセージを開けませんでした","تعذّر فتح الرسالة","无法打开私信","Impossible d’ouvrir le message","No se pudo abrir el mensaje","Nachricht konnte nicht geöffnet werden","Não foi possível abrir a mensagem","Не удалось открыть сообщение","Mesaj açılamadı","Tidak dapat membuka pesan","Tidak dapat membuka mesej","پیغام نہیں کھل سکا","เปิดข้อความไม่ได้"],"আপডেট করা যায়নি":["Couldn’t update","अपडेट नहीं हो सका","更新できませんでした","تعذّر التحديث","无法更新","Mise à jour impossible","No se pudo actualizar","Aktualisierung fehlgeschlagen","Não foi possível atualizar","Не удалось обновить","Güncellenemedi","Gagal memperbarui","Gagal mengemas kini","اپ ڈیٹ نہیں ہو سکا","อัปเดตไม่สำเร็จ"],"ধন্যবাদ! কার্ডটি বন্ধ করা হয়েছে":["Thanks! The card has been closed.","धन्यवाद! कार्ड बंद कर दिया गया।","ありがとうございます！カードを終了しました。","شكرًا! تم إغلاق البطاقة.","谢谢！卡片已关闭。","Merci ! La carte a été fermée.","¡Gracias! La tarjeta se ha cerrado.","Danke! Die Karte wurde geschlossen.","Obrigado! O cartão foi encerrado.","Спасибо! Карточка закрыта.","Teşekkürler! Kart kapatıldı.","Terima kasih! Kartu telah ditutup.","Terima kasih! Kad telah ditutup.","شکریہ! کارڈ بند کر دیا گیا۔","ขอบคุณ! ปิดการ์ดแล้ว"],"কার্ডটি মুছে ফেলবেন?":["Delete this card?","इस कार्ड को हटाएँ?","このカードを削除しますか？","هل تريد حذف هذه البطاقة؟","要删除这张卡片吗？","Supprimer cette carte ?","¿Eliminar esta tarjeta?","Diese Karte löschen?","Excluir este cartão?","Удалить эту карточку?","Bu kart silinsin mi?","Hapus kartu ini?","Padam kad ini?","کیا یہ کارڈ حذف کریں؟","ลบการ์ดนี้หรือไม่?"],"মোছা যায়নি":["Couldn’t delete","हटाया नहीं जा सका","削除できませんでした","تعذّر الحذف","无法删除","Suppression impossible","No se pudo eliminar","Löschen fehlgeschlagen","Não foi possível excluir","Не удалось удалить","Silinemedi","Gagal menghapus","Gagal memadam","حذف نہیں ہو سکا","ลบไม่สำเร็จ"],"মুছে ফেলা হয়েছে":["Deleted","हटा दिया गया","削除しました","تم الحذف","已删除","Supprimée","Eliminada","Gelöscht","Excluído","Удалено","Silindi","Dihapus","Dipadam","حذف کر دیا گیا","ลบแล้ว"],"রিপোর্ট করুন":["Report this card","कार्ड रिपोर्ट करें","このカードを報告","الإبلاغ عن البطاقة","举报此卡片","Signaler cette carte","Denunciar esta tarjeta","Diese Karte melden","Denunciar este cartão","Пожаловаться на карточку","Bu kartı şikâyet et","Laporkan kartu ini","Laporkan kad ini","اس کارڈ کی رپورٹ کریں","รายงานการ์ดนี้"],"ভুয়া বা প্রতারণা":["Fake or scam","फर्जी या धोखाधड़ी","偽物・詐欺","احتيال أو مزيف","虚假或诈骗","Faux ou arnaque","Falso o estafa","Fake oder Betrug","Falso ou golpe","Фейк или мошенничество","Sahte veya dolandırıcılık","Palsu atau penipuan","Palsu atau penipuan","جعلی یا دھوکہ","ปลอมหรือหลอกลวง"],"স্প্যাম বা বিজ্ঞাপন":["Spam or advertising","स्पैम या विज्ञापन","スパム・広告","بريد مزعج أو إعلان","垃圾信息或广告","Spam ou publicité","Spam o publicidad","Spam oder Werbung","Spam ou propaganda","Спам или реклама","Spam veya reklam","Spam atau iklan","Spam atau iklan","اسپیم یا اشتہار","สแปมหรือโฆษณา"],"অনুপযুক্ত কথা":["Inappropriate content","अनुचित सामग्री","不適切な内容","محتوى غير لائق","不当内容","Contenu inapproprié","Contenido inapropiado","Unangemessener Inhalt","Conteúdo inapropriado","Неприемлемое содержание","Uygunsuz içerik","Konten tidak pantas","Kandungan tidak sesuai","نامناسب مواد","เนื้อหาไม่เหมาะสม"],"ইতিমধ্যে হয়ে গেছে":["Already taken care of","पहले ही हो चुका है","すでに解決済み","تم الأمر بالفعل","已经解决","Déjà réglé","Ya resuelto","Bereits erledigt","Já resolvido","Уже решено","Zaten halledildi","Sudah selesai","Sudah selesai","پہلے ہی ہو چکا ہے","เสร็จเรียบร้อยแล้ว"],"আপনি আগেই রিপোর্ট করেছেন":["You already reported this","आप पहले ही रिपोर्ट कर चुके हैं","すでに報告済みです","لقد أبلغت عن هذا من قبل","你已举报过","Vous l’avez déjà signalé","Ya lo denunciaste","Du hast das bereits gemeldet","Você já denunciou isto","Вы уже пожаловались","Zaten şikâyet ettiniz","Anda sudah melaporkan ini","Anda sudah melaporkan ini","آپ پہلے ہی رپورٹ کر چکے ہیں","คุณรายงานไปแล้ว"],"নিজের কার্ড রিপোর্ট করা যাবে না":["You can’t report your own card","आप अपना कार्ड रिपोर्ट नहीं कर सकते","自分のカードは報告できません","لا يمكنك الإبلاغ عن بطاقتك","不能举报自己的卡片","Vous ne pouvez pas signaler votre propre carte","No puedes denunciar tu propia tarjeta","Du kannst deine eigene Karte nicht melden","Você não pode denunciar seu próprio cartão","Нельзя пожаловаться на свою карточку","Kendi kartınızı şikâyet edemezsiniz","Anda tidak dapat melaporkan kartu sendiri","Anda tidak boleh melaporkan kad sendiri","آپ اپنا کارڈ رپورٹ نہیں کر سکتے","คุณรายงานการ์ดของตัวเองไม่ได้"],"রিপোর্ট পাঠানো হয়েছে। ধন্যবাদ":["Report sent. Thank you.","रिपोर्ट भेज दी गई। धन्यवाद।","報告を送信しました。ありがとうございます。","تم إرسال البلاغ. شكرًا لك.","举报已提交，谢谢。","Signalement envoyé. Merci.","Denuncia enviada. Gracias.","Meldung gesendet. Danke.","Denúncia enviada. Obrigado.","Жалоба отправлена. Спасибо.","Şikâyet gönderildi. Teşekkürler.","Laporan terkirim. Terima kasih.","Laporan dihantar. Terima kasih.","رپورٹ بھیج دی گئی۔ شکریہ۔","ส่งรายงานแล้ว ขอบคุณ"],"কিসের কার্ড?":["What kind of card?","किस तरह का कार्ड?","何のカードですか？","نوع البطاقة؟","什么类型的卡片？","Quel type de carte ?","¿Qué tipo de tarjeta?","Welche Art von Karte?","Que tipo de cartão?","Какая карточка?","Ne tür bir kart?","Kartu apa ini?","Kad jenis apa?","کس قسم کا کارڈ؟","การ์ดประเภทใด"],"রক্তের গ্রুপ":["Blood group","ब्लड ग्रुप","血液型","فصيلة الدم","血型","Groupe sanguin","Grupo sanguíneo","Blutgruppe","Tipo sanguíneo","Группа крови","Kan grubu","Golongan darah","Kumpulan darah","بلڈ گروپ","หมู่เลือด"],"বিস্তারিত":["Details","विवरण","詳細","التفاصيل","详情","Détails","Detalles","Details","Detalhes","Подробности","Ayrıntılar","Detail","Butiran","تفصیل","รายละเอียด"],"ফোন নম্বর":["Phone number","फ़ोन नंबर","電話番号","رقم الهاتف","电话号码","Numéro de téléphone","Número de teléfono","Telefonnummer","Número de telefone","Номер телефона","Telefon numarası","Nomor telepon","Nombor telefon","فون نمبر","หมายเลขโทรศัพท์"],"নম্বর দিলে অ্যাপের সবাই দেখতে পাবে। না চাইলে ফাঁকা রাখুন, মেসেজে যোগাযোগ করা যাবে।":["If you add a number, everyone in the app can see it. Leave it blank if you prefer — people can contact you by message.","नंबर देने पर ऐप में सभी इसे देख सकेंगे। न चाहें तो खाली छोड़ें — लोग संदेश से संपर्क कर सकते हैं।","番号を入力すると、アプリの全員に表示されます。公開したくない場合は空欄のままにしてください。メッセージで連絡できます。","إذا أضفت رقمًا فسيراه الجميع في التطبيق. اتركه فارغًا إن شئت — يمكن التواصل معك عبر الرسائل.","填写号码后，应用内所有人都能看到。不想公开请留空，对方可通过私信联系你。","Si vous ajoutez un numéro, tout le monde dans l’app pourra le voir. Laissez vide si vous préférez : on pourra vous écrire par message.","Si añades un número, todos en la app podrán verlo. Déjalo en blanco si prefieres: podrán escribirte por mensaje.","Wenn du eine Nummer angibst, kann sie jeder in der App sehen. Lass das Feld leer, wenn du das nicht möchtest – man kann dich per Nachricht erreichen.","Se você informar um número, todos no app poderão vê-lo. Deixe em branco se preferir — poderão falar com você por mensagem.","Если указать номер, его увидят все в приложении. Оставьте поле пустым, если не хотите — с вами можно связаться через сообщения.","Numara eklerseniz uygulamadaki herkes görebilir. İstemezseniz boş bırakın; size mesajla ulaşılabilir.","Jika Anda menambahkan nomor, semua orang di aplikasi dapat melihatnya. Kosongkan jika tidak mau — orang bisa menghubungi lewat pesan.","Jika anda menambah nombor, semua orang dalam aplikasi boleh melihatnya. Biarkan kosong jika tidak mahu — orang boleh menghubungi melalui mesej.","نمبر دینے پر ایپ میں سب اسے دیکھ سکیں گے۔ نہ چاہیں تو خالی چھوڑیں — لوگ پیغام کے ذریعے رابطہ کر سکتے ہیں۔","หากใส่หมายเลข ทุกคนในแอปจะเห็น หากไม่ต้องการให้เว้นว่างไว้ — ผู้อื่นติดต่อคุณทางข้อความได้"],"কার্ড দিন":["Post card","कार्ड डालें","カードを投稿","نشر البطاقة","发布卡片","Publier la carte","Publicar tarjeta","Karte posten","Publicar cartão","Опубликовать","Kartı paylaş","Kirim kartu","Siarkan kad","کارڈ دیں","โพสต์การ์ด"],"কোনটি?":["Which one?","कौन सा?","どちらですか？","أيّهما؟","是哪一种？","Lequel ?","¿Cuál?","Welche?","Qual?","Что именно?","Hangisi?","Yang mana?","Yang mana satu?","کون سا؟","อันไหน"],"কী চান?":["What do you need?","आपको क्या चाहिए?","何をご希望ですか？","ماذا تريد؟","您需要什么？","Que souhaitez-vous ?","¿Qué necesitas?","Was möchtest du?","O que você quer?","Что вам нужно?","Ne istiyorsunuz?","Apa yang Anda butuhkan?","Apa yang anda perlukan?","آپ کیا چاہتے ہیں؟","คุณต้องการอะไร"],"কী হারিয়েছে / পেয়েছেন?":["What was lost / found?","क्या खोया / मिला?","何をなくした／見つけましたか？","ماذا فُقد / وُجد؟","丢失/拾到了什么？","Qu’est-ce qui est perdu / trouvé ?","¿Qué se perdió / encontró?","Was wurde verloren / gefunden?","O que foi perdido / encontrado?","Что потеряно / найдено?","Ne kayboldu / bulundu?","Apa yang hilang / ditemukan?","Apa yang hilang / dijumpai?","کیا کھویا / ملا؟","อะไรหาย / เจอ"],"যেমন: কালো ওয়ালেট":["e.g. black wallet","जैसे: काला बटुआ","例：黒い財布","مثال: محفظة سوداء","例如：黑色钱包","ex. : portefeuille noir","p. ej.: cartera negra","z. B. schwarze Geldbörse","ex.: carteira preta","напр.: чёрный кошелёк","örn. siyah cüzdan","mis. dompet hitam","cth. dompet hitam","مثلاً: کالا بٹوا","เช่น กระเป๋าสตางค์สีดำ"],"কী ভাড়া?":["What’s for rent?","क्या किराये पर है?","何を貸しますか？","ما المعروض للإيجار؟","租什么？","Qu’est-ce qui est à louer ?","¿Qué se alquila?","Was wird vermietet?","O que está para alugar?","Что сдаётся?","Ne kiralık?","Apa yang disewakan?","Apa yang disewakan?","کیا کرائے پر ہے؟","ให้เช่าอะไร"],"যেমন: ২ বেডরুম ফ্ল্যাট, সিট, রুম":["e.g. 2-bedroom flat, a seat, a room","जैसे: 2 बेडरूम फ्लैट, सीट, कमरा","例：2LDKのアパート、1室","مثال: شقة غرفتين، سرير، غرفة","例如：两居室、床位、单间","ex. : appartement 2 chambres, une place, une chambre","p. ej.: piso de 2 habitaciones, una cama, una habitación","z. B. 2-Zimmer-Wohnung, Platz, Zimmer","ex.: apartamento de 2 quartos, vaga, quarto","напр.: 2-комнатная квартира, место, комната","örn. 2+1 daire, yatak, oda","mis. apartemen 2 kamar, tempat tidur, kamar","cth. pangsapuri 2 bilik, katil, bilik","مثلاً: 2 بیڈ روم فلیٹ، سیٹ، کمرہ","เช่น แฟลต 2 ห้องนอน ที่นอน ห้อง"],"ক্লাস ও বিষয়":["Class and subject","कक्षा और विषय","学年と科目","الصف والمادة","年级和科目","Classe et matière","Curso y materia","Klasse und Fach","Série e matéria","Класс и предмет","Sınıf ve ders","Kelas dan mata pelajaran","Kelas dan subjek","کلاس اور مضمون","ระดับชั้นและวิชา"],"যেমন: ক্লাস ৮ · গণিত":["e.g. Grade 8 · Math","जैसे: कक्षा 8 · गणित","例：中学2年 · 数学","مثال: الصف 8 · رياضيات","例如：八年级 · 数学","ex. : 4e · Maths","p. ej.: 2.º ESO · Matemáticas","z. B. Klasse 8 · Mathe","ex.: 8.º ano · Matemática","напр.: 8 класс · математика","örn. 8. sınıf · matematik","mis. kelas 8 · matematika","cth. Tingkatan 2 · Matematik","مثلاً: آٹھویں جماعت · ریاضی","เช่น ม.2 · คณิตศาสตร์"],"হাসপাতাল / কোথায় লাগবে":["Hospital / where it’s needed","अस्पताल / कहाँ चाहिए","病院／必要な場所","المستشفى / مكان الحاجة","医院 / 需要地点","Hôpital / lieu du besoin","Hospital / dónde se necesita","Krankenhaus / wo benötigt","Hospital / onde é necessário","Больница / где нужно","Hastane / nerede gerekli","Rumah sakit / lokasi dibutuhkan","Hospital / lokasi diperlukan","ہسپتال / کہاں ضرورت ہے","โรงพยาบาล / สถานที่ที่ต้องการ"],"কোথায়, কখন?":["Where and when?","कहाँ और कब?","いつ、どこで？","أين ومتى؟","在哪里、什么时候？","Où et quand ?","¿Dónde y cuándo?","Wo und wann?","Onde e quando?","Где и когда?","Nerede, ne zaman?","Di mana dan kapan?","Di mana dan bila?","کہاں اور کب؟","ที่ไหน เมื่อไร"],"ঠিকানা / ল্যান্ডমার্ক":["Address / landmark","पता / लैंडमार्क","住所／目印","العنوان / معلم قريب","地址 / 地标","Adresse / repère","Dirección / punto de referencia","Adresse / Orientierungspunkt","Endereço / ponto de referência","Адрес / ориентир","Adres / yer işareti","Alamat / patokan","Alamat / mercu tanda","پتہ / نشانی","ที่อยู่ / จุดสังเกต"],"ভাড়া (টাকা / মাস)":["Rent per month","मासिक किराया","月額家賃","الإيجار الشهري","月租金","Loyer mensuel","Alquiler mensual","Monatsmiete","Aluguel mensal","Аренда в месяц","Aylık kira","Sewa per bulan","Sewa sebulan","ماہانہ کرایہ","ค่าเช่าต่อเดือน"],"বেতন (টাকা / মাস)":["Fee per month","मासिक शुल्क","月謝","الأجر الشهري","每月费用","Tarif mensuel","Tarifa mensual","Monatliches Honorar","Valor mensal","Оплата в месяц","Aylık ücret","Biaya per bulan","Bayaran sebulan","ماہانہ فیس","ค่าตอบแทนต่อเดือน"],"যেমন: ১২০০০":["e.g. 12000","जैसे: 12000","例：12000","مثال: 12000","例如：12000","ex. : 12000","p. ej.: 12000","z. B. 12000","ex.: 12000","напр.: 12000","örn. 12000","mis. 12000","cth. 12000","مثلاً: 12000","เช่น 12000"],"রক্তের গ্রুপ বেছে নিন":["Select a blood group","ब्लड ग्रुप चुनें","血液型を選択してください","اختر فصيلة الدم","请选择血型","Choisissez un groupe sanguin","Elige un grupo sanguíneo","Blutgruppe wählen","Escolha um tipo sanguíneo","Выберите группу крови","Kan grubunu seçin","Pilih golongan darah","Pilih kumpulan darah","بلڈ گروپ منتخب کریں","เลือกหมู่เลือด"],"কী সেটা অন্তত ৩ অক্ষরে লিখুন":["Describe it in at least 3 characters","कम से कम 3 अक्षरों में लिखें","3文字以上で入力してください","اكتب 3 أحرف على الأقل","请至少输入3个字符","Saisissez au moins 3 caractères","Escribe al menos 3 caracteres","Mindestens 3 Zeichen eingeben","Digite pelo menos 3 caracteres","Введите не менее 3 символов","En az 3 karakter yazın","Tulis minimal 3 karakter","Taip sekurang-kurangnya 3 aksara","کم از کم 3 حروف لکھیں","พิมพ์อย่างน้อย 3 ตัวอักษร"],"দেশের নাম লিখুন":["Enter the country","देश का नाम लिखें","国名を入力してください","أدخل اسم الدولة","请输入国家","Saisissez le pays","Escribe el país","Land eingeben","Digite o país","Введите страну","Ülkeyi yazın","Masukkan negara","Masukkan negara","ملک کا نام لکھیں","กรอกชื่อประเทศ"],"শহর বা জেলার নাম লিখুন":["Enter the city or district","शहर या ज़िले का नाम लिखें","市区町村を入力してください","أدخل المدينة أو المنطقة","请输入城市或区","Saisissez la ville ou le district","Escribe la ciudad o distrito","Stadt oder Bezirk eingeben","Digite a cidade ou distrito","Введите город или район","Şehir veya ilçeyi yazın","Masukkan kota atau distrik","Masukkan bandar atau daerah","شہر یا ضلع کا نام لکھیں","กรอกเมืองหรือเขต"],"এলাকার নাম লিখুন":["Enter the area","इलाके का नाम लिखें","エリア名を入力してください","أدخل اسم الحي","请输入区域","Saisissez le quartier","Escribe la zona","Gebiet eingeben","Digite a área","Введите район","Bölgeyi yazın","Masukkan area","Masukkan kawasan","علاقے کا نام لکھیں","กรอกชื่อพื้นที่"],"ফোন নম্বর ঠিক নয়":["The phone number isn’t valid","फ़ोन नंबर सही नहीं है","電話番号が正しくありません","رقم الهاتف غير صحيح","电话号码无效","Le numéro de téléphone n’est pas valide","El número de teléfono no es válido","Die Telefonnummer ist ungültig","O número de telefone é inválido","Неверный номер телефона","Telefon numarası geçersiz","Nomor telepon tidak valid","Nombor telefon tidak sah","فون نمبر درست نہیں","หมายเลขโทรศัพท์ไม่ถูกต้อง"],"টাকার পরিমাণ ঠিক নয়":["The amount isn’t valid","राशि सही नहीं है","金額が正しくありません","المبلغ غير صحيح","金额无效","Le montant n’est pas valide","El importe no es válido","Der Betrag ist ungültig","O valor é inválido","Неверная сумма","Tutar geçersiz","Jumlah tidak valid","Jumlah tidak sah","رقم درست نہیں","จำนวนเงินไม่ถูกต้อง"],"পাঠানো হচ্ছে…":["Sending…","भेजा जा रहा है…","送信中…","جارٍ الإرسال…","正在发送…","Envoi…","Enviando…","Wird gesendet…","Enviando…","Отправка…","Gönderiliyor…","Mengirim…","Menghantar…","بھیجا جا رہا ہے…","กำลังส่ง…"],"কার্ড দেওয়া হয়েছে ✅":["Card posted ✅","कार्ड डाल दिया गया ✅","カードを投稿しました ✅","تم نشر البطاقة ✅","卡片已发布 ✅","Carte publiée ✅","Tarjeta publicada ✅","Karte gepostet ✅","Cartão publicado ✅","Карточка опубликована ✅","Kart paylaşıldı ✅","Kartu terkirim ✅","Kad disiarkan ✅","کارڈ دے دیا گیا ✅","โพสต์การ์ดแล้ว ✅"],"মহল্লা কার্ড · Mohalla":["Mohalla Cards","मोहल्ला कार्ड","近所カード","بطاقات الحي","邻里卡片","Cartes de quartier","Tarjetas del vecindario","Nachbarschaftskarten","Cartões da vizinhança","Карточки района","Mahalle kartları","Kartu lingkungan","Kad kejiranan","محلہ کارڈ","การ์ดชุมชน"],"রক্ত লাগবে, হারানো-পাওয়া, বাড়ি ভাড়া, টিউশন — আপনার এলাকার জন্য":["Blood requests, lost & found, rentals, tuition — for your area","रक्त की ज़रूरत, खोया-पाया, मकान किराया, ट्यूशन — आपके इलाके के लिए","献血募集、落とし物、賃貸、家庭教師 — あなたの地域向け","طلبات الدم، المفقودات، الإيجار، الدروس — لمنطقتك","献血求助、失物招领、租房、补习——面向你的地区","Besoins en sang, objets trouvés, locations, cours — pour votre quartier","Sangre, objetos perdidos, alquileres, clases — para tu zona","Blutspenden, Fundsachen, Mieten, Nachhilfe — für deine Gegend","Sangue, achados e perdidos, aluguéis, aulas — para a sua região","Кровь, находки, аренда, репетиторы — для вашего района","Kan ihtiyacı, kayıp eşya, kiralık, özel ders — bölgeniz için","Kebutuhan darah, barang hilang, sewa, les privat — untuk area Anda","Keperluan darah, barang hilang, sewa, tuisyen — untuk kawasan anda","خون، گم شدہ سامان، کرایہ، ٹیوشن — آپ کے علاقے کے لیے","ขอเลือด ของหาย เช่าที่พัก ติวเตอร์ — สำหรับพื้นที่ของคุณ"],"সব দেখুন":["See all","सब देखें","すべて見る","عرض الكل","查看全部","Tout voir","Ver todo","Alle ansehen","Ver tudo","Смотреть все","Tümünü gör","Lihat semua","Lihat semua","سب دیکھیں","ดูทั้งหมด"],"অপরিচিত কাউকে অগ্রিম টাকা পাঠাবেন না। ৩টি পৃথক রিপোর্ট পেলে কার্ড সাময়িকভাবে লুকানো হয়; Admin যাচাই না করা পর্যন্ত তথ্যকে Verified ভাববেন না।":["Never send money in advance to strangers. A card is hidden temporarily after 3 separate reports; don’t treat information as Verified until an admin has checked it.","अजनबी को पहले से पैसे न भेजें। 3 अलग रिपोर्ट मिलने पर कार्ड अस्थायी रूप से छिपा दिया जाता है; एडमिन की जाँच तक जानकारी को सत्यापित न मानें।","見知らぬ人に前払いで送金しないでください。3件の別々の報告でカードは一時的に非表示になります。管理者が確認するまで情報を「確認済み」と考えないでください。","لا ترسل مالًا مقدمًا لأشخاص لا تعرفهم. تُخفى البطاقة مؤقتًا بعد 3 بلاغات منفصلة؛ ولا تعتبر المعلومات موثّقة حتى يراجعها المشرف.","不要向陌生人提前转账。收到3次不同的举报后卡片会被暂时隐藏；管理员核实前请勿将信息视为已验证。","N’envoyez jamais d’argent à l’avance à des inconnus. Une carte est masquée temporairement après 3 signalements distincts ; ne considérez pas une information comme vérifiée avant le contrôle d’un administrateur.","No envíes dinero por adelantado a desconocidos. Una tarjeta se oculta temporalmente tras 3 denuncias distintas; no consideres la información como verificada hasta que un administrador la revise.","Sende Fremden niemals im Voraus Geld. Eine Karte wird nach 3 getrennten Meldungen vorübergehend ausgeblendet; betrachte Angaben erst als verifiziert, wenn ein Admin sie geprüft hat.","Nunca envie dinheiro adiantado a desconhecidos. Um cartão é ocultado temporariamente após 3 denúncias distintas; não considere a informação verificada até que um administrador a confira.","Никогда не отправляйте деньги вперёд незнакомым людям. После 3 отдельных жалоб карточка временно скрывается; не считайте информацию проверенной, пока её не проверит администратор.","Tanımadığınız kişilere asla peşin para göndermeyin. 3 ayrı şikâyet sonrası kart geçici olarak gizlenir; bir yönetici kontrol edene kadar bilgiyi doğrulanmış saymayın.","Jangan pernah mengirim uang di muka kepada orang asing. Kartu disembunyikan sementara setelah 3 laporan terpisah; jangan anggap informasi terverifikasi sebelum admin memeriksanya.","Jangan sekali-kali menghantar wang terlebih dahulu kepada orang asing. Kad disembunyikan sementara selepas 3 laporan berasingan; jangan anggap maklumat disahkan sehingga admin menyemaknya.","اجنبیوں کو پیشگی رقم ہرگز نہ بھیجیں۔ 3 الگ رپورٹس ملنے پر کارڈ عارضی طور پر چھپا دیا جاتا ہے؛ ایڈمن کی جانچ تک معلومات کو تصدیق شدہ نہ سمجھیں۔","ห้ามโอนเงินล่วงหน้าให้คนแปลกหน้า การ์ดจะถูกซ่อนชั่วคราวเมื่อมีการรายงาน 3 ครั้งแยกกัน อย่าถือว่าข้อมูลได้รับการยืนยันจนกว่าแอดมินจะตรวจสอบ"],"Country / দেশ":["Country","देश","国","الدولة","国家/地区","Pays","País","Land","País","Страна","Ülke","Negara","Negara","ملک","ประเทศ"],"City / জেলা":["City / District","शहर / जिला","市 / 地区","المدينة / المنطقة","城市 / 区","Ville / district","Ciudad / distrito","Stadt / Bezirk","Cidade / distrito","Город / район","Şehir / ilçe","Kota / distrik","Bandar / daerah","شہر / ضلع","เมือง / เขต"],"Area / এলাকা":["Area / locality","इलाका / मोहल्ला","エリア","الحي / المنطقة","区域","Quartier / zone","Zona / barrio","Gebiet / Ortsteil","Área / bairro","Район / местность","Semt / mahalle","Area / lingkungan","Kawasan","علاقہ / محلہ","พื้นที่ / ย่าน"],"দেশ":["Country","देश","国","الدولة","国家/地区","Pays","País","Land","País","Страна","Ülke","Negara","Negara","ملک","ประเทศ"],"শহর":["City","शहर","市","المدينة","城市","Ville","Ciudad","Stadt","Cidade","Город","Şehir","Kota","Bandar","شہر","เมือง"],"01XXXXXXXXX":["+00 000 000 000","+00 000 000 000","+00 000 000 000","+00 000 000 000","+00 000 000 000","+00 000 000 000","+00 000 000 000","+00 000 000 000","+00 000 000 000","+00 000 000 000","+00 000 000 000","+00 000 000 000","+00 000 000 000","+00 000 000 000","+00 000 000 000"],"মহল্লা এখনো চালু হয়নি — Supabase-এ 20261222_mohalla.sql চালাতে হবে":["Mohalla isn’t set up yet — run 20261222_mohalla.sql in Supabase","Mohalla isn’t set up yet — run 20261222_mohalla.sql in Supabase","Mohalla isn’t set up yet — run 20261222_mohalla.sql in Supabase","Mohalla isn’t set up yet — run 20261222_mohalla.sql in Supabase","Mohalla isn’t set up yet — run 20261222_mohalla.sql in Supabase","Mohalla isn’t set up yet — run 20261222_mohalla.sql in Supabase","Mohalla isn’t set up yet — run 20261222_mohalla.sql in Supabase","Mohalla isn’t set up yet — run 20261222_mohalla.sql in Supabase","Mohalla isn’t set up yet — run 20261222_mohalla.sql in Supabase","Mohalla isn’t set up yet — run 20261222_mohalla.sql in Supabase","Mohalla isn’t set up yet — run 20261222_mohalla.sql in Supabase","Mohalla isn’t set up yet — run 20261222_mohalla.sql in Supabase","Mohalla isn’t set up yet — run 20261222_mohalla.sql in Supabase","Mohalla isn’t set up yet — run 20261222_mohalla.sql in Supabase","Mohalla isn’t set up yet — run 20261222_mohalla.sql in Supabase"]};
const T={"blood":["{g} blood needed","{g} रक्त चाहिए","{g}の血液が必要です","مطلوب دم {g}","需要{g}血液","Besoin de sang {g}","Se necesita sangre {g}","{g}-Blut benötigt","Precisa-se de sangue {g}","Нужна кровь {g}","{g} kan gerekiyor","Butuh darah {g}","Perlukan darah {g}","{g} خون درکار ہے","ต้องการเลือดหมู่ {g}"],"none":["No open Mohalla cards in “{c}” yet.","“{c}” में अभी कोई खुला मोहल्ला कार्ड नहीं है।","「{c}」にはまだ公開中のカードがありません。","لا توجد بطاقات حي مفتوحة في «{c}» حتى الآن.","“{c}”暂时没有开放的邻里卡片。","Aucune carte de quartier ouverte pour « {c} » pour l’instant.","Aún no hay tarjetas abiertas en «{c}».","In „{c}“ gibt es noch keine offenen Karten.","Ainda não há cartões abertos em “{c}”.","В «{c}» пока нет открытых карточек.","“{c}” için henüz açık kart yok.","Belum ada kartu terbuka di “{c}”.","Belum ada kad terbuka di “{c}”.","“{c}” میں ابھی کوئی کھلا کارڈ نہیں ہے۔","ยังไม่มีการ์ดที่เปิดอยู่ใน “{c}”"],"opt":["(optional)","(वैकल्पिक)","（任意）","(اختياري)","（可选）","(facultatif)","(opcional)","(optional)","(opcional)","(необязательно)","(isteğe bağlı)","(opsional)","(pilihan)","(اختیاری)","(ไม่บังคับ)"]};
const CUR={"Bangladesh":"BDT","India":"INR","Pakistan":"PKR","Nepal":"NPR","Sri Lanka":"LKR","United States":"USD","Canada":"CAD","Australia":"AUD","New Zealand":"NZD","United Kingdom":"GBP","Ireland":"EUR","Germany":"EUR","France":"EUR","Spain":"EUR","Italy":"EUR","Portugal":"EUR","Netherlands":"EUR","Belgium":"EUR","Austria":"EUR","Finland":"EUR","Greece":"EUR","Japan":"JPY","China":"CNY","Hong Kong":"HKD","Taiwan":"TWD","South Korea":"KRW","Singapore":"SGD","Malaysia":"MYR","Indonesia":"IDR","Thailand":"THB","Philippines":"PHP","Vietnam":"VND","Saudi Arabia":"SAR","United Arab Emirates":"AED","UAE":"AED","Qatar":"QAR","Kuwait":"KWD","Oman":"OMR","Bahrain":"BHD","Egypt":"EGP","Jordan":"JOD","Iraq":"IQD","Lebanon":"LBP","Morocco":"MAD","Algeria":"DZD","Tunisia":"TND","Turkey":"TRY","Russia":"RUB","Brazil":"BRL","Mexico":"MXN","Argentina":"ARS","Colombia":"COP","Chile":"CLP","Peru":"PEN","South Africa":"ZAR","Nigeria":"NGN","Ghana":"GHS","Kenya":"KES","Switzerland":"CHF","Sweden":"SEK","Norway":"NOK","Denmark":"DKK","Poland":"PLN"};
const BND="০১২৩৪৫৬৭৮৯";
const toEn=s=>String(s).replace(/[০-৯]/g,d=>BND.indexOf(d));
const norm=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9 ]/g,"").trim();
const CURN={};Object.keys(CUR).forEach(k=>{CURN[norm(k)]=CUR[k]});

function lang(){
 try{
  const ov=localStorage.getItem("aamora-feature-language")||"auto";
  let l;
  if(ov!=="auto")l=ov;
  else{
   let p={};try{p=JSON.parse(localStorage.getItem("aamora-world-place")||"{}")}catch(_){}
   if(!p||!p.country)return "bn";
   l=window.AamoraFeatureI18n&&window.AamoraFeatureI18n.getLang?window.AamoraFeatureI18n.getLang():"en"}
  if(l==="bn")return "bn";
  return LANGS.indexOf(l)>=0?l:"en"
 }catch(_){return "bn"}
}
const BOUND=/^((?:[^\p{L}\p{M}\p{N}]|[\uFE0F\u200D])*)([\s\S]*?)((?:[^\p{L}\p{M}\p{N}]|[\uFE0F\u200D])*)$/u;
function key(t,i){const r=D[t];return r?r[i]:null}
function rtf(l,n,u){try{return new Intl.RelativeTimeFormat(l,{numeric:"auto"}).format(n,u)}catch(_){return null}}
function money(n,country,l){
 const code=CURN[norm(country)];
 try{if(code)return new Intl.NumberFormat(l,{style:"currency",currency:code,maximumFractionDigits:0}).format(n)}catch(_){}
 try{return n.toLocaleString(l)}catch(_){return String(n)}
}
function tr(raw,l,node){
 const i=LANGS.indexOf(l),t=raw.trim();
 if(!t||i<0)return null;
 if(t==="এইমাত্র")return rtf(l,0,"second");
 let m=t.match(/^([০-৯]+) (মিনিট|ঘণ্টা|দিন) আগে$/);
 if(m)return rtf(l,-Number(toEn(m[1])),{"মিনিট":"minute","ঘণ্টা":"hour","দিন":"day"}[m[2]]);
 m=t.match(/^৳([০-৯,]+)$/);
 if(m){const n=Number(toEn(m[1]).replace(/,/g,""));if(!isFinite(n))return null;
  let c="Bangladesh";const card=node&&node.parentElement&&node.parentElement.closest(".moh-card");
  if(card){const sp=card.querySelector(".moh-meta span");if(sp){const parts=sp.textContent.replace(/^[^\p{L}\p{N}]+/u,"").split(",");c=(parts[parts.length-1]||"").trim()}}
  return money(n,c,l)}
 m=t.match(/^“(.+)” দেশে এখনো কোনো খোলা মহল্লা কার্ড পাওয়া যায়নি।$/);
 if(m)return T.none[i].replace("{c}",m[1]);
 m=t.match(/^(\S+) রক্ত লাগবে$/);
 if(m&&/^(A|B|AB|O)[+-]$/.test(m[1]))return T.blood[i].replace("{g}",m[1]);
 let d=key(t,i);if(d)return d;
 m=t.match(/^(.+) \(ঐচ্ছিক\)$/);
 if(m){const b=key(m[1],i);if(b)return b+" "+T.opt[i]}
 m=t.match(BOUND);
 if(m&&m[2]&&m[2]!==t){
  const whole=key(m[2]+m[3],i);if(whole)return m[1]+whole;
  let core=m[2],suf=m[3];
  const o=core.match(/^(.+) \(ঐচ্ছিক\)$/);
  const c2=o?key(o[1],i):key(core,i);
  if(c2)return m[1]+(o?c2+" "+T.opt[i]:c2)+suf}
 return null
}
const ROOTS=".moh,#moh-strip,.studio-option[data-mohalla],.toast";
function scan(){
 const l=lang();if(l==="bn")return;
 const roots=Array.prototype.slice.call(document.querySelectorAll(ROOTS));
 document.querySelectorAll(".sheet").forEach(s=>{if(s.querySelector("[data-r]"))roots.push(s)});
 roots.forEach(root=>{
  const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),nodes=[];
  while(w.nextNode())nodes.push(w.currentNode);
  nodes.forEach(n=>{
   const p=n.parentElement;if(!p||p.closest("script,style,textarea"))return;
   if(p.closest(".moh-card p, .moh-by"))return;
   const sp=p.closest(".moh-meta span");if(sp&&sp.textContent.indexOf("💰")<0)return;
   const raw=n.nodeValue;if(!raw||!raw.trim())return;
   const out=tr(raw,l,n);
   if(out&&out!==raw.trim())n.nodeValue=raw.replace(raw.trim(),out)});
  const attrs=(root.matches&&root.matches("[placeholder],[aria-label]")?[root]:[]).concat(Array.prototype.slice.call(root.querySelectorAll("[placeholder],[aria-label]")));
  attrs.forEach(el=>["placeholder","aria-label"].forEach(a=>{
   const v=el.getAttribute(a);if(!v)return;
   const out=tr(v,l,null);if(out&&out!==v)el.setAttribute(a,out)}))
 })
}
let timer=0;
function schedule(){if(timer)return;timer=setTimeout(()=>{timer=0;try{scan()}catch(_){}},60)}
try{new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true,characterData:true})}catch(_){}
try{
 const oc=window.confirm;
 if(typeof oc==="function"&&!oc.__moh){
  const nc=function(m){try{const l=lang();if(l!=="bn"&&typeof m==="string"){const r=tr(m,l,null);if(r)m=r}}catch(_){}return oc.call(window,m)};
  nc.__moh=1;window.confirm=nc}
}catch(_){}
window.AamoraMohI18n={lang:lang,refresh:scan};
schedule();
})();

/* ===== AAMORA CALL + CHAT POLISH v1 =====
   1) Call screen: the grey "play button" box was Android's default empty-video picture. Videos now stay invisible until real frames arrive,
      and a clean avatar placeholder shows instead (incoming, calling and connecting).
   2) Chat header: old emoji call buttons -> clean line icons that match the camera / attach buttons.
   3) Online status: re-announces "I'm online" when the app comes back to the screen / network returns and every 40 s,
      so people stop showing "Offline" while the app is open. Never throws into the app. */
(function(){
"use strict";
if(window.__aamoraPolish)return;window.__aamoraPolish=1;
const $=s=>document.querySelector(s);
const css=document.createElement("style");css.id="aamora-polish-css";
css.textContent=[
"#callui video{background:#080812}",
"#callui video::-webkit-media-controls,#callui video::-webkit-media-controls-start-playback-button,#callui video::-webkit-media-controls-overlay-play-button,#callui video::-webkit-media-controls-panel{display:none!important;-webkit-appearance:none}",
"#callui .vcall-stage #cremote:not(.lv),#callui .vcall-stage #clocal:not(.lv){opacity:0;pointer-events:none}",
"#callui .cph{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;color:#fff;background:radial-gradient(circle at 50% 30%,#3d2c9c,#0b0a2e 70%);transition:opacity .3s}",
"#callui .cph.hide{opacity:0;pointer-events:none}",
"#callui .cph b{width:104px;height:104px;border-radius:50%;display:grid;place-items:center;font-size:46px;font-weight:700;background:linear-gradient(135deg,#22d3ee,#8b5cf6);box-shadow:0 0 0 8px rgba(255,255,255,.07),0 0 0 18px rgba(255,255,255,.04);animation:cphp 2s ease-in-out infinite}",
"#callui .cph small{opacity:.75;font-size:14px}",
"@keyframes cphp{50%{box-shadow:0 0 0 12px rgba(255,255,255,.09),0 0 0 26px rgba(255,255,255,.03)}}",
".chat-tool.hd{width:42px;height:42px;min-width:42px}"
].join("");
document.head.appendChild(css);
const GIF="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
let poll=0;
function live(v){return !!(v&&v.srcObject&&v.readyState>=2&&v.videoWidth>0&&!v.paused)}
function prep(v){
 if(v.dataset.pp)return;v.dataset.pp="1";
 v.setAttribute("poster",GIF);v.setAttribute("disablepictureinpicture","");v.setAttribute("controlslist","nodownload nofullscreen noremoteplayback");v.removeAttribute("controls");
 v.setAttribute("disableremoteplayback","")
}
function callTick(){
 const ui=document.getElementById("callui");
 if(!ui){clearInterval(poll);poll=0;return}
 const st=ui.querySelector(".vcall-stage");if(!st)return;
 st.querySelectorAll("video").forEach(prep);
 const r=st.querySelector("#cremote"),l=st.querySelector("#clocal");
 if(r)r.classList.toggle("lv",live(r));
 if(l)l.classList.toggle("lv",live(l));
 let ph=st.querySelector(".cph");
 if(!ph){
  const h=ui.querySelector("h2"),nm=(h?h.textContent:"").replace(/^@/,"").trim();
  ph=document.createElement("div");ph.className="cph";
  const b=document.createElement("b");b.textContent=(nm.charAt(0)||"A").toUpperCase();
  const s=document.createElement("small");s.textContent=nm?"@"+nm:"";
  ph.appendChild(b);ph.appendChild(s);st.insertBefore(ph,st.firstChild)}
 ph.classList.toggle("hide",live(r))
}
function watchCall(){
 if(document.getElementById("callui")&&!poll){callTick();poll=setInterval(callTick,350)}
}
const ICON={
 callbtn:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8.1 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z"/></svg>',
 videocallbtn:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M23 7l-7 5 7 5V7Z"/><rect x="1" y="5" width="15" height="14" rx="2.5"/></svg>',
 chatmore:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5h.01M12 12h.01M12 19h.01" stroke-width="3"/></svg>'
};
function upgradeChat(){
 Object.keys(ICON).forEach(id=>{
  const b=document.getElementById(id);if(!b||b.dataset.ic)return;b.dataset.ic="1";
  b.className="chat-tool hd";b.removeAttribute("style");b.innerHTML=ICON[id]
 })
}
let q=0;
function run(){q=0;try{upgradeChat();watchCall()}catch(_){}}
try{new MutationObserver(()=>{if(!q)q=setTimeout(run,40)}).observe(document.body,{childList:true,subtree:true})}catch(_){}
run();

/* online status keep-alive */
function presCh(){try{return typeof sb!=="undefined"&&sb.getChannels&&sb.getChannels().find(c=>/aamora-online$/.test(c.topic))}catch(_){return null}}
function keep(){
 try{
  if(localStorage.getItem("aamora-hide-online")==="1")return;
  if(typeof sb!=="undefined"&&sb.realtime&&sb.realtime.isConnected&&!sb.realtime.isConnected()&&sb.realtime.connect)sb.realtime.connect();
  const c=presCh();if(c&&c.state==="joined")c.track({at:Date.now()}).catch(()=>{})
 }catch(_){}
}
document.addEventListener("visibilitychange",()=>{if(!document.hidden){keep();setTimeout(keep,2500)}});
window.addEventListener("online",()=>{keep();setTimeout(keep,2500)});
window.addEventListener("focus",keep);
window.addEventListener("pageshow",keep);
setInterval(()=>{if(!document.hidden)keep()},40000);
})();

/* ===== AAMORA LOCATION OPTIONAL v1 =====
   Sign-up no longer forces location. The location screen now speaks the device language, explains what is lost without it,
   and has a "Not now" button. Skipping keeps the app fully usable; only location features (your area's Mohalla, local language, prayer-quiet) are off.
   Choosing a country later (AAMORA World / Mohalla) switches them on. Never throws into the app. */
(function(){
"use strict";
if(window.__aamoraGeoOpt)return;window.__aamoraGeoOpt=1;
const L=["bn", "en", "hi", "ja", "ar", "zh", "fr", "es", "de", "pt", "ru", "tr", "id", "ms", "ur", "th"];
const S={"title":["📍 লোকেশন অনুমতি","📍 Share your location","📍 अपनी लोकेशन साझा करें","📍 位置情報の共有","📍 مشاركة موقعك","📍 分享你的位置","📍 Partager votre position","📍 Comparte tu ubicación","📍 Standort teilen","📍 Compartilhar localização","📍 Поделиться местоположением","📍 Konumunuzu paylaşın","📍 Bagikan lokasi Anda","📍 Kongsi lokasi anda","📍 اپنی لوکیشن شیئر کریں","📍 แชร์ตำแหน่งของคุณ"],"why":["AAMORA আপনার লোকেশন (দেশ, রাজ্য/বিভাগ ও শহর) ব্যবহার করে আপনার ভাষা ঠিক করে, আপনার এলাকার মহল্লা কমিউনিটি দেখায় এবং নামাজের সময় চুপ থাকার নোটিফিকেশন ঠিক করে। পরে AAMORA World থেকে বদলাতে পারবেন।","AAMORA uses your location (country, state and city) to set your language, show Mohalla communities in your area and time prayer-quiet notifications. You can change it later in AAMORA World.","AAMORA आपकी लोकेशन (देश, राज्य और शहर) से आपकी भाषा तय करता है, आपके इलाके की मोहल्ला कम्युनिटी दिखाता है और प्रार्थना के समय शांत नोटिफ़िकेशन सेट करता है। आप इसे बाद में AAMORA World में बदल सकते हैं।","AAMORAは位置情報（国・州・市）を使って、言語の設定、お住まいの地域のご近所コミュニティの表示、礼拝時間の通知オフの設定を行います。後からAAMORA Worldで変更できます。","يستخدم AAMORA موقعك (الدولة والولاية والمدينة) لضبط لغتك وعرض مجتمعات الحي في منطقتك وتوقيت إشعارات الهدوء وقت الصلاة. يمكنك تغييره لاحقًا من AAMORA World.","AAMORA 使用你的位置（国家、州/省和城市）来设置语言、显示你所在地区的邻里社区，并安排祈祷时段的静音通知。你之后可在 AAMORA World 中更改。","AAMORA utilise votre position (pays, région et ville) pour définir votre langue, afficher les communautés Mohalla de votre secteur et programmer les notifications silencieuses des heures de prière. Vous pourrez la modifier plus tard dans AAMORA World.","AAMORA usa tu ubicación (país, estado y ciudad) para configurar tu idioma, mostrar las comunidades Mohalla de tu zona y programar las notificaciones silenciosas en horas de oración. Puedes cambiarla después en AAMORA World.","AAMORA nutzt deinen Standort (Land, Bundesland und Stadt), um deine Sprache festzulegen, Mohalla-Communities in deiner Nähe anzuzeigen und Ruhe-Benachrichtigungen zu den Gebetszeiten zu planen. Du kannst ihn später in AAMORA World ändern.","O AAMORA usa sua localização (país, estado e cidade) para definir seu idioma, mostrar comunidades Mohalla da sua região e programar notificações silenciosas nos horários de oração. Você pode alterá-la depois no AAMORA World.","AAMORA использует ваше местоположение (страна, регион и город), чтобы выбрать язык, показать сообщества Mohalla рядом и настроить тихие уведомления на время молитвы. Позже это можно изменить в AAMORA World.","AAMORA, konumunuzu (ülke, eyalet ve şehir) dilinizi ayarlamak, bölgenizdeki Mohalla topluluklarını göstermek ve namaz vakti sessiz bildirimleri planlamak için kullanır. Daha sonra AAMORA World’den değiştirebilirsiniz.","AAMORA menggunakan lokasi Anda (negara, provinsi, dan kota) untuk mengatur bahasa, menampilkan komunitas Mohalla di area Anda, dan menjadwalkan notifikasi senyap saat waktu ibadah. Anda dapat mengubahnya nanti di AAMORA World.","AAMORA menggunakan lokasi anda (negara, negeri dan bandar) untuk menetapkan bahasa, memaparkan komuniti Mohalla di kawasan anda dan menjadualkan pemberitahuan senyap waktu solat. Anda boleh mengubahnya kemudian di AAMORA World.","AAMORA آپ کی لوکیشن (ملک، صوبہ اور شہر) سے آپ کی زبان طے کرتا ہے، آپ کے علاقے کی محلہ کمیونٹیز دکھاتا ہے اور نماز کے اوقات میں خاموش نوٹیفکیشن ترتیب دیتا ہے۔ آپ اسے بعد میں AAMORA World میں بدل سکتے ہیں۔","AAMORA ใช้ตำแหน่งของคุณ (ประเทศ รัฐ และเมือง) เพื่อตั้งค่าภาษา แสดงชุมชน Mohalla ในพื้นที่ของคุณ และตั้งเวลาปิดเสียงแจ้งเตือนช่วงเวลาละหมาด คุณเปลี่ยนได้ภายหลังใน AAMORA World"],"allow":["লোকেশন দিন","Allow location","लोकेशन की अनुमति दें","位置情報を許可","السماح بالموقع","允许获取位置","Autoriser la position","Permitir ubicación","Standort erlauben","Permitir localização","Разрешить доступ","Konuma izin ver","Izinkan lokasi","Benarkan lokasi","لوکیشن کی اجازت دیں","อนุญาตตำแหน่ง"],"skip":["এখন না","Not now","अभी नहीं","今はしない","ليس الآن","暂不","Pas maintenant","Ahora no","Nicht jetzt","Agora não","Не сейчас","Şimdi değil","Nanti saja","Bukan sekarang","ابھی نہیں","ไว้ก่อน"],"note":["লোকেশন না দিলে আপনি এই সুবিধাগুলো পাবেন না: আপনার এলাকার মহল্লা কমিউনিটি ও কার্ড, স্থানীয় ভাষা এবং নামাজের সময় চুপ থাকা। চাইলে যেকোনো সময় AAMORA World থেকে চালু করতে পারবেন।","If you don’t share your location, you won’t get these features: Mohalla communities and cards for your area, your local language and prayer-quiet times. You can turn it on any time in AAMORA World.","लोकेशन न देने पर आपको ये सुविधाएँ नहीं मिलेंगी: आपके इलाके की मोहल्ला कम्युनिटी और कार्ड, स्थानीय भाषा और प्रार्थना-समय की शांति। आप कभी भी AAMORA World में इसे चालू कर सकते हैं।","位置情報を共有しない場合、次の機能は利用できません：地域のご近所コミュニティとカード、地域の言語、礼拝時間の通知オフ。AAMORA Worldでいつでも有効にできます。","إذا لم تشارك موقعك فلن تحصل على هذه الميزات: مجتمعات وبطاقات الحي في منطقتك، واللغة المحلية، وأوقات الهدوء للصلاة. يمكنك تفعيله في أي وقت من AAMORA World.","如果不分享位置，你将无法使用这些功能：你所在地区的邻里社区和卡片、本地语言以及祈祷时段静音。你可以随时在 AAMORA World 中开启。","Si vous ne partagez pas votre position, vous n’aurez pas accès à : communautés et cartes Mohalla de votre secteur, langue locale et heures de prière silencieuses. Vous pourrez l’activer à tout moment dans AAMORA World.","Si no compartes tu ubicación, no tendrás: comunidades y tarjetas Mohalla de tu zona, idioma local y horas de oración en silencio. Puedes activarla en cualquier momento en AAMORA World.","Wenn du deinen Standort nicht teilst, stehen diese Funktionen nicht zur Verfügung: Mohalla-Communities und Karten in deiner Nähe, lokale Sprache und Ruhezeiten zu den Gebetszeiten. Du kannst ihn jederzeit in AAMORA World aktivieren.","Se você não compartilhar a localização, não terá: comunidades e cartões Mohalla da sua região, idioma local e horários de oração em silêncio. Você pode ativá-la a qualquer momento no AAMORA World.","Если не делиться местоположением, будут недоступны: сообщества и карточки Mohalla рядом, местный язык и тихие часы на время молитвы. Включить это можно в любой момент в AAMORA World.","Konumunuzu paylaşmazsanız şu özellikleri kullanamazsınız: bölgenizdeki Mohalla toplulukları ve kartları, yerel dil ve namaz vakti sessizliği. İstediğiniz zaman AAMORA World’den açabilirsiniz.","Jika Anda tidak membagikan lokasi, Anda tidak akan mendapatkan: komunitas dan kartu Mohalla di area Anda, bahasa lokal, dan waktu senyap ibadah. Anda dapat mengaktifkannya kapan saja di AAMORA World.","Jika anda tidak berkongsi lokasi, anda tidak akan mendapat: komuniti dan kad Mohalla di kawasan anda, bahasa tempatan dan waktu senyap solat. Anda boleh mengaktifkannya bila-bila masa di AAMORA World.","لوکیشن شیئر نہ کرنے پر یہ سہولتیں نہیں ملیں گی: آپ کے علاقے کی محلہ کمیونٹیز اور کارڈ، مقامی زبان اور نماز کے اوقات میں خاموشی۔ آپ کسی بھی وقت AAMORA World میں اسے آن کر سکتے ہیں۔","หากไม่แชร์ตำแหน่ง คุณจะไม่ได้ฟีเจอร์เหล่านี้: ชุมชนและการ์ด Mohalla ในพื้นที่ของคุณ ภาษาท้องถิ่น และช่วงเวลาปิดเสียงละหมาด คุณเปิดได้ทุกเมื่อใน AAMORA World"],"manual":["নিজে দেশ বেছে নিন","Choose my country myself","खुद देश चुनें","国を自分で選ぶ","اختيار الدولة يدويًا","手动选择国家","Choisir mon pays","Elegir mi país","Land selbst wählen","Escolher meu país","Выбрать страну вручную","Ülkemi kendim seçeyim","Pilih negara sendiri","Pilih negara sendiri","ملک خود منتخب کریں","เลือกประเทศเอง"],"country":["দেশ","Country","देश","国","الدولة","国家/地区","Pays","País","Land","País","Страна","Ülke","Negara","Negara","ملک","ประเทศ"],"selc":["দেশ বেছে নিন","Select country","देश चुनें","国を選択","اختر الدولة","选择国家","Choisir un pays","Seleccionar país","Land wählen","Selecionar país","Выберите страну","Ülke seçin","Pilih negara","Pilih negara","ملک منتخب کریں","เลือกประเทศ"],"state":["রাজ্য / বিভাগ (ঐচ্ছিক)","State / region (optional)","राज्य / क्षेत्र (वैकल्पिक)","州／地域（任意）","الولاية / المنطقة (اختياري)","州/省/地区（可选）","Région (facultatif)","Estado / región (opcional)","Bundesland / Region (optional)","Estado / região (opcional)","Регион (необязательно)","Eyalet / bölge (isteğe bağlı)","Provinsi / wilayah (opsional)","Negeri / wilayah (pilihan)","صوبہ / علاقہ (اختیاری)","รัฐ / ภูมิภาค (ไม่บังคับ)"],"cont":["চালিয়ে যান","Continue","जारी रखें","続ける","متابعة","继续","Continuer","Continuar","Weiter","Continuar","Продолжить","Devam","Lanjutkan","Teruskan","جاری رکھیں","ดำเนินการต่อ"],"finding":["লোকেশন খোঁজা হচ্ছে…","Finding your location…","आपकी लोकेशन खोजी जा रही है…","位置情報を取得中…","جارٍ تحديد موقعك…","正在获取你的位置…","Recherche de votre position…","Buscando tu ubicación…","Standort wird ermittelt…","Procurando sua localização…","Определяем местоположение…","Konumunuz bulunuyor…","Mencari lokasi Anda…","Mencari lokasi anda…","آپ کی لوکیشن تلاش کی جا رہی ہے…","กำลังค้นหาตำแหน่งของคุณ…"],"retry":["আবার চেষ্টা করুন","Try again","फिर कोशिश करें","もう一度試す","حاول مرة أخرى","重试","Réessayer","Reintentar","Erneut versuchen","Tentar novamente","Повторить","Tekrar dene","Coba lagi","Cuba lagi","دوبارہ کوشش کریں","ลองอีกครั้ง"],"fail":["লোকেশন পাওয়া যায়নি। আবার চেষ্টা করুন, নিজে দেশ বেছে নিন, অথবা “এখন না” চাপুন।","We couldn’t get your location. Try again, choose your country yourself, or tap “Not now”.","लोकेशन नहीं मिल सकी। फिर कोशिश करें, खुद देश चुनें या “अभी नहीं” दबाएँ।","位置情報を取得できませんでした。もう一度試すか、国を自分で選ぶか、「今はしない」を押してください。","تعذّر الحصول على موقعك. حاول مرة أخرى أو اختر الدولة بنفسك أو اضغط «ليس الآن».","无法获取你的位置。请重试、手动选择国家，或点击“暂不”。","Impossible d’obtenir votre position. Réessayez, choisissez votre pays ou appuyez sur « Pas maintenant ».","No pudimos obtener tu ubicación. Reintenta, elige tu país o toca «Ahora no».","Dein Standort konnte nicht ermittelt werden. Versuche es erneut, wähle dein Land selbst oder tippe auf „Nicht jetzt“.","Não foi possível obter sua localização. Tente novamente, escolha seu país ou toque em “Agora não”.","Не удалось определить местоположение. Повторите, выберите страну вручную или нажмите «Не сейчас».","Konumunuz alınamadı. Tekrar deneyin, ülkenizi kendiniz seçin veya “Şimdi değil”e dokunun.","Lokasi Anda tidak dapat diperoleh. Coba lagi, pilih negara sendiri, atau ketuk “Nanti saja”.","Lokasi anda tidak dapat diperoleh. Cuba lagi, pilih negara sendiri atau ketik “Bukan sekarang”.","آپ کی لوکیشن نہیں مل سکی۔ دوبارہ کوشش کریں، ملک خود منتخب کریں یا “ابھی نہیں” دبائیں۔","ไม่สามารถรับตำแหน่งของคุณได้ ลองอีกครั้ง เลือกประเทศเอง หรือแตะ “ไว้ก่อน”"],"nolabel":["লোকেশন দেওয়া হয়নি","Location not shared","लोकेशन साझा नहीं की गई","位置情報は未共有","لم تتم مشاركة الموقع","未分享位置","Position non partagée","Ubicación no compartida","Standort nicht geteilt","Localização não compartilhada","Местоположение не указано","Konum paylaşılmadı","Lokasi tidak dibagikan","Lokasi tidak dikongsi","لوکیشن شیئر نہیں کی گئی","ไม่ได้แชร์ตำแหน่ง"]};
const SK="aamora-geo-skipped",AK="aamora-geo-lang-auto",FK="aamora-feature-language";
const E=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function dev(){try{const c=(navigator.languages&&navigator.languages[0])||navigator.language||"en";const b=String(c).toLowerCase().split("-")[0];return L.indexOf(b)>=0?b:"en"}catch(_){return "en"}}
const t=k=>{const r=S[k];return r?(r[L.indexOf(dev())]||r[1]):""};
const skipped=()=>{try{return localStorage.getItem(SK)==="1"}catch(_){return false}};
const say=m=>{try{if(typeof toast==="function")toast(m)}catch(_){}};
function refreshI18n(){try{window.AamoraFeatureI18n&&window.AamoraFeatureI18n.refresh&&window.AamoraFeatureI18n.refresh()}catch(_){}}
function clearSkip(){try{localStorage.removeItem(SK);if(localStorage.getItem(FK)===localStorage.getItem(AK)){localStorage.removeItem(FK)}localStorage.removeItem(AK)}catch(_){}refreshI18n()}
function doSkip(){
 try{localStorage.setItem(SK,"1");
  if((localStorage.getItem(FK)||"auto")==="auto"){const d=dev();localStorage.setItem(FK,d);localStorage.setItem(AK,d)}}catch(_){}
 refreshI18n()}
/* keep the app's own checks happy */
const oReady=window.geoReady,oLabel=window.geoLabel,oInit=window.initWorldLocationPermission;
window.geoReady=function(){let r=false;try{r=oReady?!!oReady():false}catch(_){}return r||skipped()};
window.geoLabel=function(){let r="";try{r=oLabel?oLabel():""}catch(_){}return r||(skipped()?t("nolabel"):"")};
if(typeof oInit==="function")window.initWorldLocationPermission=function(){if(skipped())return Promise.resolve();return oInit.apply(this,arguments)};
function gate(next){
 const app=document.getElementById("app");if(!app)return;
 const G=window.AAMORA_GEO||{countries:[],states:{}},lg=dev(),rtl=lg==="ar"||lg==="ur";
 app.innerHTML='<div class="auth" dir="'+(rtl?"rtl":"ltr")+'"><img class="big" src="icon.svg" alt=""><h1 class="logo">AAMORA Social</h1><h3>'+E(t("title"))+'</h3>'
  +'<p id="geoWhy" style="text-align:center">'+E(t("why"))+'</p>'
  +'<button class="go" id="geoAllow">'+E(t("allow"))+'</button>'
  +'<button class="go alt" id="geoSkip" style="margin-top:8px">'+E(t("skip"))+'</button>'
  +'<p id="geoNote" style="text-align:center;font-size:12px;opacity:.75;margin:10px 0 6px">'+E(t("note"))+'</p>'
  +'<div class="sw"><b id="geoMan">'+E(t("manual"))+'</b></div>'
  +'<div id="geoManual" style="display:none;width:100%"><label class="gl" for="geoCountry">'+E(t("country"))+'</label><select id="geoCountry"><option value="">'+E(t("selc"))+'</option>'+(G.countries||[]).map(c=>'<option>'+E(c)+'</option>').join("")+'</select><div id="geoStateBox"></div><button class="go alt" id="geoSave" style="margin-top:10px">'+E(t("cont"))+'</button></div></div>';
 const $=id=>document.getElementById(id),box=$("geoStateBox"),man=$("geoManual");
 $("geoMan").onclick=()=>{man.style.display=man.style.display==="block"?"none":"block"};
 $("geoCountry").onchange=e=>{
  const c=e.target.value,list=(G.states||{})[c];
  box.innerHTML=list?'<label class="gl" for="geoState">'+E(t("state"))+'</label><select id="geoState"><option value="">—</option>'+list.map(s=>'<option>'+E(s)+'</option>').join("")+'</select>'
   :(c?'<label class="gl" for="geoState">'+E(t("state"))+'</label><input id="geoState" maxlength="80">':"")};
 $("geoSave").onclick=()=>{
  const c=$("geoCountry").value;if(!c)return say(t("selc"));
  const st=$("geoState"),s=st?String(st.value||"").trim():"";
  try{saveGeoPlace(c,s,"","manual")}catch(_){return}
  clearSkip();next()};
 $("geoSkip").onclick=()=>{doSkip();next()};
 $("geoAllow").onclick=async()=>{
  const b=$("geoAllow");b.disabled=true;b.textContent=t("finding");
  try{
   const label=await getPlace(),parts=String(label).split(",").map(x=>x.trim()).filter(Boolean);
   if(!parts.length||!isNaN(parseFloat(parts[parts.length-1])))throw new Error("no country");
   const country=parts.pop(),division=parts.pop()||"",district=parts.join(", ");
   saveGeoPlace(country,division,district,"gps");clearSkip();next()
  }catch(e){b.disabled=false;b.textContent=t("retry");$("geoWhy").textContent=t("fail");man.style.display="block"}}
}
window.geoGate=gate;
/* if the old screen was already drawn before this file loaded, swap it */
try{if(document.getElementById("geoAllow")&&!document.getElementById("geoSkip"))gate(()=>{if(typeof authView==="function")authView("login")})}catch(_){}
/* once a real country is saved, drop the skip + the temporary language */
setInterval(()=>{try{
 if(!localStorage.getItem(SK)&&!localStorage.getItem(AK))return;
 const p=JSON.parse(localStorage.getItem("aamora-world-place")||"{}");
 if(p&&p.country)clearSkip()}catch(_){}},4000);
})();
