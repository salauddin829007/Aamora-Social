/* PC login page (900px+, same breakpoint as the old split layout), laid out on a 1672x941 stage and scaled to the window.
   The app's own inputs and buttons are moved into it, so their handlers keep working. */
(function(){
"use strict";
const mq=matchMedia("(min-width:900px)");
const T={en:{wb:"Welcome Back!",sub:"Login to continue to Aamora Social",em:"Username, email or phone",pw:"Password (6+ characters)",login:"Log In",fp:"Forgot Password?",ca:"Create Account",or:"or continue with",with:"Continue with ",priv:"Your privacy is our priority"},
 bn:{wb:"আবার স্বাগতম!",sub:"Aamora Social-এ লগ ইন করুন",em:"ইউজারনেম, ইমেইল বা ফোন",pw:"পাসওয়ার্ড (৬+ অক্ষর)",login:"লগ ইন",fp:"পাসওয়ার্ড ভুলে গেছেন?",ca:"অ্যাকাউন্ট খুলুন",or:"অথবা",with:"চালিয়ে যান: ",priv:"আপনার গোপনীয়তা আমাদের অগ্রাধিকার"}};
const css=document.createElement("style");
css.textContent=`
html body:has(#app .auth.pc){display:block!important}
html body:has(#app .auth.pc) #auth-hero{display:none!important}
html body #app#app:has(>.auth.pc){width:100%!important;transform:none!important;backdrop-filter:none!important}
#app#app .auth.pc{position:fixed!important;inset:0;z-index:5;width:100%!important;max-width:none!important;height:100%!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;overflow:hidden;background:radial-gradient(60% 70% at 0 0,#7a18e0,transparent 70%),radial-gradient(50% 60% at 100% 100%,#0b63d8,transparent 70%),radial-gradient(50% 50% at 0 100%,#8a14d0,transparent 70%),#1c0668!important}
#app#app .auth.pc>#st{position:absolute!important;left:50%!important;top:50%!important;margin:0!important;max-width:none!important;width:1672px!important;height:941px!important;padding:0!important;color:#fff;text-align:left}
#st *{box-sizing:border-box}#st .a{position:absolute;margin:0;white-space:nowrap}
#st button{font:inherit;cursor:pointer;margin:0;text-transform:none;letter-spacing:0;box-shadow:none}
#st .logo2{border-radius:22px}
#st .card{position:absolute;left:978px;top:90px;width:635px;height:800px;border-radius:36px;border:2px solid #9d7bffaa;background:linear-gradient(160deg,#4638b877,#1c066a99 55%,#3b12a099);box-shadow:0 0 34px #5b7cff66}
#st .c{left:978px;width:635px;text-align:center}
#st .field{left:1026px;width:550px;height:65px;border-radius:33px;border:2px solid #8f78e8aa;background:#ffffff18}
#app#app #st .field input{position:absolute;left:66px;top:4px;width:420px!important;height:54px;margin:0!important;padding:0 8px!important;border:0!important;background:transparent!important;box-shadow:none!important;color:#fff!important;font-size:20px!important}
#st .field input::placeholder{color:#c9bdf5}
#st .field svg{position:absolute;left:24px;top:17px}
#st .eye{position:absolute;right:22px;top:17px;background:none;border:0;padding:0;color:#fff}.eye svg{position:static!important}
#app#app #st #ok{position:absolute;left:1030px;top:474px;width:544px!important;height:61px;padding:0!important;margin:0!important;border:0!important;border-radius:31px!important;color:#fff!important;font-size:25px!important;font-weight:700;background:linear-gradient(90deg,#e014f5,#a80cff 25%,#4f7dff 65%,#14f0f5)!important;box-shadow:0 0 22px #6c5cff88!important}
#app#app #st .link{position:absolute;top:554px;width:270px;text-align:center;color:#4fe9ff!important;font-size:18px;font-weight:700;cursor:pointer}
#app#app #st .soc{position:absolute;left:1032px;width:536px;height:50px;border-radius:25px;border:2px solid #ffffff33;display:flex;align-items:center;justify-content:center;gap:24px;font-size:20px;font-weight:700;padding:0}
#app#app #st .lang{position:absolute;left:1455px;top:24px;width:171px;height:48px;border-radius:14px;border:2px solid #9d86d866;background:#2a1468;color:#fff;font-size:19px;padding:0 14px}
#st .lang option{color:#000;background:#fff}
#st .feat{position:absolute;width:397px;height:97px;border-radius:18px;border:1.5px solid #b98cff77;background:#8a3cf055;color:#fff;text-align:left;padding:0}
#st .feat i{position:absolute;left:20px;top:24px;font-style:normal;font-size:42px;line-height:48px}
#st .feat b{position:absolute;left:94px;top:18px;font-size:21px}#st .feat small{position:absolute;left:94px;top:46px;font-size:17px;line-height:20px;white-space:pre-line;opacity:.92}
#st .feat em{position:absolute;right:16px;top:29px;width:39px;height:39px;border-radius:50%;background:#9150f5;font-style:normal;font-size:30px;line-height:35px;text-align:center}
#st .bl{position:absolute;width:26px;height:26px;border-radius:50%;background:#fff;box-shadow:0 0 14px 6px #fff,0 0 34px 14px #ff8cf0;animation:blink 1.2s ease-in-out infinite}
#st .bl.b2{animation-delay:.6s}@keyframes blink{0%,100%{opacity:0}50%{opacity:1}}
@media(prefers-reduced-motion:reduce){#st .bl{animation:none}}
#st button:focus-visible,#st .link:focus-visible{outline:3px solid #7ff4ff}`;
document.head.appendChild(css);
const ico=d=>`<svg width="28" height="28" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="${d}"/></svg>`;
const USER="M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0 2c-5 0-9 2.500-9 5.500V22h18v-2.500c0-3-4-5.500-9-5.500Z",
 LOCK="M7 9V7a5 5 0 0 1 10 0v2h2v13H5V9Zm2.500 0h5V7a2.500 2.500 0 0 0-5 0Z",
 EYE="M12 5C6 5 2 12 2 12s4 7 10 7 10-7 10-7-4-7-10-7Zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8Z";
const at=(x,y,size,extra="")=>`left:${x}px;top:${y}px;font-size:${size}px;${extra}`;
const feat=(x,y,i,t,d)=>`<button type="button" class="feat" data-f="${t}" style="left:${x}px;top:${y}px"><i aria-hidden="true">${i}</i><b>${t}</b><small>${d}</small><em aria-hidden="true">›</em></button>`;
const soc=(p,name,y,style,mark)=>`<button type="button" class="soc" data-p="${p}" style="top:${y}px;${style}">${mark}<span data-w="${name}"></span></button>`;
let enabled=null;
function providers(){
  if(!enabled)enabled=fetch(SUPABASE_URL+"/auth/v1/settings",{headers:{apikey:SUPABASE_ANON_KEY}}).then(r=>r.json()).then(j=>j.external||{}).catch(()=>{enabled=null;return {}});
  return enabled;
}
async function social(p){
  if(p==="instagram")return toast("Instagram login is not available yet");
  if(!(await providers())[p])return toast((p==="google"?"Google":"Facebook")+" login is not switched on yet");
  const {error}=await sb.auth.signInWithOAuth({provider:p,options:{redirectTo:location.origin+location.pathname}});
  if(error)toast(error.message);
}
function fit(){const s=document.getElementById("st");if(s)s.style.transform=`translate(-50%,-50%) scale(${Math.min(innerWidth/1672,innerHeight/941)})`}
function apply(){
  const a=document.querySelector("#app .auth");
  if(!a||a.classList.contains("pc")||!mq.matches||!a.querySelector("#findaccount"))return;
  const em=a.querySelector("#em"),pw=a.querySelector("#pw"),ok=a.querySelector("#ok"),fp=a.querySelector("#findaccount"),sw=a.querySelector("#sw");
  const st=document.createElement("div");st.id="st";
  st.innerHTML=`<img class="a logo2" src="icon.svg" alt="" style="left:144px;top:56px;width:100px">
<div class="a" style="${at(270,66,44,"font-weight:800")}">AAMORA <span style="color:#a58bff">Social</span></div>
<div class="a" style="${at(270,121,23)}">Connect &nbsp;•&nbsp; Share &nbsp;•&nbsp; Discover</div>
<img class="a" src="login-art.webp" alt="" style="left:24px;top:168px;width:504px">
<span class="bl" style="left:308px;top:400px"></span><span class="bl b2" style="left:338px;top:389px"></span>
<div class="a" style="${at(570,255,57,"font-weight:800")}">আমরা সবাই,</div>
<div class="a" style="${at(580,318,68,"font-weight:800;background:linear-gradient(90deg,#fff,#22e6ff);-webkit-background-clip:text;color:transparent")}">একসাথে</div>
<div class="a" style="${at(567,452,25,"line-height:37px")}">ঘনিষ্ঠ হোন, শেয়ার করুন,<br>নতুন কিছু আবিষ্কার করুন…</div>
${feat(84,584,"📰","Local News","Know what is happening\nnearby")}${feat(499,584,"🩸","Blood Donors","Get alerts when you\nturn them on")}${feat(84,694,"🏠","Mohalla","Talk with your neighbourhood")}${feat(499,694,"🚨","Emergency Numbers","Quick help for your country")}
<img class="a" src="login-city.webp" alt="" style="left:600px;top:812px;width:348px">
<div class="a" style="${at(85,877,18)}"><b>AAMORA Social</b> — A better social platform for a closer community ❤️</div>
<div class="card"></div>
<img class="a logo2" src="icon.svg" alt="" style="left:1257px;top:120px;width:87px">
<div class="a c" data-t="wb" style="${at(978,222,34,"font-weight:800")}"></div>
<div class="a c" data-t="sub" style="${at(978,267,21)}"></div>
<div class="a field" style="top:314px">${ico(USER)}</div>
<div class="a field" style="top:390px">${ico(LOCK)}<button type="button" class="eye" aria-label="Show password">${ico(EYE)}</button></div>
<div class="a" style="left:1303px;top:556px;width:2px;height:28px;background:#ffffff55"></div>
<div class="a c" style="${at(978,605,18)}">——————— &nbsp;<span data-t="or"></span>&nbsp; ———————</div>
${soc("google","Google",644,"background:#f5f6ff;color:#14122b",'<b style="color:#4285f4;font-size:30px">G</b>')}
${soc("facebook","Facebook",706,"background:#0a5cf5;color:#fff",'<b style="background:#fff;color:#0a5cf5;width:32px;height:32px;border-radius:50%;text-align:center;font-size:28px;line-height:36px">f</b>')}
${soc("instagram","Instagram",769,"background:linear-gradient(90deg,#f58529,#dd2a7b 50%,#8134af);color:#fff",'<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r=".8"/></svg>')}
<div class="a c" style="${at(978,843,18)}">🛡️ <span data-t="priv"></span></div>
<select class="lang" aria-label="Language"><option value="en">🌐 English</option><option value="bn">🌐 বাংলা</option></select>`;
  const fields=st.querySelectorAll(".field");fields[0].appendChild(em);fields[1].appendChild(pw);
  fp.className=sw.className="link";fp.style.left="1038px";sw.style.left="1312px";
  [fp,sw].forEach(x=>{x.tabIndex=0;x.setAttribute("role","button");x.onkeydown=e=>{if(e.key==="Enter")x.click()}});
  pw.after(st.querySelector(".eye"));
  st.querySelector(".card").after(ok);st.append(fp,sw);
  a.replaceChildren(st);a.classList.add("pc");
  const sel=st.querySelector(".lang");try{sel.value=localStorage.getItem("aamora-login-lang")||"en"}catch(_){}
  const paint=()=>{const t=T[sel.value]||T.en;
    st.querySelectorAll("[data-t]").forEach(x=>x.textContent=t[x.dataset.t]);
    st.querySelectorAll("[data-w]").forEach(x=>x.textContent=sel.value==="bn"?x.dataset.w+" দিয়ে চালিয়ে যান":t.with+x.dataset.w);
    em.placeholder=t.em;pw.placeholder=t.pw;ok.textContent="⇥  "+t.login;fp.textContent="🔒 "+t.fp;sw.textContent="👤 "+t.ca};
  sel.onchange=()=>{try{localStorage.setItem("aamora-login-lang",sel.value)}catch(_){}paint()};paint();
  pw.onkeydown=em.onkeydown=e=>{if(e.key==="Enter")ok.click()};
  st.addEventListener("click",e=>{
    const f=e.target.closest("[data-f]"),p=e.target.closest("[data-p]");
    if(e.target.closest(".eye"))pw.type=pw.type==="password"?"text":"password";
    else if(f){toast("Log in to open "+f.dataset.f);em.focus()}
    else if(p)social(p.dataset.p);
  });
  fit();providers();
}
/* A social sign-in that the database refused (no account yet, so no date of birth) comes back with an error in the address. */
if(/error_description=[^&]*saving(\+|%20)new(\+|%20)user/i.test(location.search+location.hash)){
  history.replaceState(null,"",location.pathname);
  setTimeout(()=>toast("Create your account first with the same email, then use Google or Facebook"),1500);
}
new MutationObserver(apply).observe(document.getElementById("app"),{childList:true,subtree:true});
mq.addEventListener("change",apply);addEventListener("resize",fit);apply();
})();
