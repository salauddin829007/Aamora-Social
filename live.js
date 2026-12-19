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
