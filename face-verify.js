/* AAMORA Face Liveness — on-device challenge only.
   No camera frames, face templates or biometric data are uploaded or persisted.
   This is a liveness signal, not identity verification. */
(function(){
"use strict";
const MODEL="https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const WASM="https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
let active=false,stream=null,raf=0,landmarker=null,loading=null,overlay=null;
const stop=()=>{active=false;if(raf)cancelAnimationFrame(raf);raf=0;try{stream&&stream.getTracks().forEach(t=>t.stop())}catch(_){}stream=null;try{landmarker&&landmarker.close()}catch(_){}landmarker=null};
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
function close(){stop();if(overlay){overlay.remove();overlay=null}}
async function getLandmarker(){
 if(landmarker)return landmarker;
 if(!loading)loading=(async()=>{const mp=await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm");const fileset=await mp.FilesetResolver.forVisionTasks(WASM);return mp.FaceLandmarker.createFromOptions(fileset,{baseOptions:{modelAssetPath:MODEL,delegate:"CPU"},runningMode:"VIDEO",numFaces:1,minFaceDetectionConfidence:0.35,minFacePresenceConfidence:0.35,minTrackingConfidence:0.35,outputFaceBlendshapes:true})})();
 try{landmarker=await loading;return landmarker}catch(e){loading=null;throw e}
}
function open(onDone){
 if(active)return;
 if(!navigator.mediaDevices?.getUserMedia){alert("Camera access is not supported in this browser.");onDone&&onDone({passed:false});return}
 overlay=document.createElement("div");overlay.className="sheet";overlay.style.zIndex="10000";
 overlay.innerHTML='<div style="max-width:520px"><div style="display:flex;justify-content:space-between;align-items:center"><h2>Face liveness check</h2><button type="button" id="fl-close" aria-label="Close">×</button></div><p class="setting-note">Follow the random prompts: blink, turn left and turn right. Your camera stays on this device; no photo or video is uploaded. This does not verify your identity.</p><video id="fl-video" autoplay muted playsinline style="width:100%;max-height:48vh;object-fit:cover;border-radius:16px;background:#101827;transform:scaleX(-1)"></video><div id="fl-prompt" style="text-align:center;font-weight:700;padding:14px 4px">Preparing camera…</div><div id="fl-progress" class="setting-note" style="text-align:center">0 of 3 completed</div><button type="button" class="go alt" id="fl-cancel">Cancel</button></div>';
 document.body.append(overlay);
 const q=s=>overlay.querySelector(s),video=q("#fl-video"),prompt=q("#fl-prompt"),progress=q("#fl-progress");
 const done=(result)=>{close();onDone&&onDone(result)};
 q("#fl-close").onclick=()=>done({passed:false,cancelled:true});q("#fl-cancel").onclick=()=>done({passed:false,cancelled:true});
 active=true;
 (async()=>{try{
  prompt.textContent="Allow camera access…";
  stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:"user",width:{ideal:480},height:{ideal:360},frameRate:{ideal:15,max:20}},audio:false});
  video.srcObject=stream;await video.play();
  prompt.textContent="Loading face detection…";const detector=await getLandmarker();
  const tasks=["blink","left","right"];for(let i=tasks.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[tasks[i],tasks[j]]=[tasks[j],tasks[i]]}let step=0,blinkSeen=false,turnFrames=0,lastTime=-1,lastDetectAt=0;
  const names={blink:"Blink both eyes",left:"Turn your head to your left",right:"Turn your head to your right"};
  let baseline=null,started=performance.now();
  const tick=()=>{if(!active||!overlay)return;
   if(performance.now()-started>90000){done({passed:false,timeout:true});return;}
   if(video.readyState>=2&&video.currentTime!==lastTime&&performance.now()-lastDetectAt>=120){lastTime=video.currentTime;lastDetectAt=performance.now();const r=detector.detectForVideo(video,performance.now());const face=r.faceLandmarks&&r.faceLandmarks[0];
    if(face){const blend=r.faceBlendshapes?.[0]?.categories||[];const score=n=>blend.find(x=>x.categoryName===n)?.score||0;const nose=face[1],left=face[33],right=face[263];const width=Math.max(.001,Math.abs(right.x-left.x));const yaw=(nose.x-(left.x+right.x)/2)/width;
     if(baseline===null)baseline=yaw;
     const task=tasks[step];let ok=false;
     if(task==="blink"){if(score("eyeBlinkLeft")>.55&&score("eyeBlinkRight")>.55)blinkSeen=true;else if(blinkSeen&&score("eyeBlinkLeft")<.35&&score("eyeBlinkRight")<.35)ok=true}
     else if(task==="left"||task==="right"){const turned=task==="left"?yaw-baseline<-.16:yaw-baseline>.16;turnFrames=turned?turnFrames+1:0;ok=turnFrames>=3;}
     if(ok){step++;baseline=yaw;blinkSeen=false;turnFrames=0;progress.textContent=step+" of 3 completed";if(step>=3){prompt.textContent="Liveness prompts completed ✓";setTimeout(()=>done({passed:true}),650)}else prompt.textContent=names[tasks[step]]}
     
    }else prompt.textContent="Face not detected — move closer, face the camera and use brighter lighting";
   }
   if(active)raf=requestAnimationFrame(tick);
  };
  prompt.textContent=names[tasks[0]];raf=requestAnimationFrame(tick);
 }catch(e){console.warn("AAMORA face liveness unavailable",e);done({passed:false,error:true});alert("Face check could not start. Check camera permission and internet, or skip and continue signup.")}})();
}
window.AAMORAFaceVerify={open};
})();