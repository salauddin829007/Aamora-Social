/* Phone login page (below 900px). The app's own inputs and buttons are moved in, so their handlers keep working. */
(function(){
"use strict";
const mq=matchMedia("(max-width:899px)");
const css=document.createElement("style");
css.textContent=`
html body:has(#app .auth.mb) #auth-hero{display:none!important}
html body #app#app:has(>.auth.mb){width:100%!important;max-width:none!important;transform:none!important;backdrop-filter:none!important;margin:0!important;padding:0!important}
#app#app .auth.mb{position:fixed!important;inset:0;z-index:5;overflow:hidden auto;display:block!important;width:100%!important;max-width:none!important;height:100%!important;margin:0!important;border:0!important;border-radius:0!important;color:#fff;text-align:center;font-size:14px;
padding:calc(18px + env(safe-area-inset-top,0px)) 14px calc(8px + env(safe-area-inset-bottom,0px))!important;background:radial-gradient(70% 35% at 0 0,#9a00e6,transparent),radial-gradient(60% 30% at 100% 12%,#0a62e8,transparent),radial-gradient(70% 40% at 0 100%,#7a10d8,transparent),#14056a!important}
#mb{max-width:420px;margin:0 auto}#mb *{box-sizing:border-box}
#mb .hd{display:flex;justify-content:center;align-items:center;gap:12px}#mb .hd img{width:56px;border-radius:14px}#mb .hd b{font-size:26px;display:block}#mb .hd em{font-style:normal;color:#b07cff}
#mb .art{display:block;width:74%;max-height:24vh;object-fit:contain;margin:6px auto}
#mb h2{margin:0;font-size:25px;color:#fff}#mb h2 span{color:#25e6ff}#mb p{margin:4px 0 12px;color:#fff}
#app#app #mb .card{color:#fff!important;margin:0;padding:16px 16px 12px;border-radius:26px;border:1px solid #a98bff88;background:linear-gradient(160deg,#5a2fc0aa,#1a0a78cc 55%,#2a22b0aa);box-shadow:0 0 24px #6c5cff55}
#mb h3{margin:0;font-size:22px;color:#fff}
#mb .f{display:flex;align-items:center;gap:10px;height:48px;padding:0 16px;margin-bottom:10px;border-radius:24px;border:1px solid #ffffff44;background:#ffffff14}
#app#app #mb .f input{flex:1;min-width:0;width:auto!important;height:44px;margin:0!important;padding:0!important;border:0!important;background:transparent!important;box-shadow:none!important;color:#fff!important;font-size:16px!important}
#mb input::placeholder{color:#c9bdf5}
#mb button{font:inherit;font-weight:700;margin:0;box-shadow:none;cursor:pointer;text-transform:none;letter-spacing:0}
#mb .eye{background:none!important;border:0;padding:4px;color:#fff;width:auto}
#app#app #mb #ok,#app#app #mb .soc{display:flex;align-items:center;justify-content:center;gap:12px;width:100%!important;border-radius:26px;margin:0 0 10px!important}
#app#app #mb #ok{height:52px;border:0!important;color:#fff!important;font-size:18px;background:linear-gradient(90deg,#d312f5,#7a2bff 40%,#2a6bff 65%,#10e6f5)!important}
#mb .links{display:flex;justify-content:space-around;margin:4px 0 12px}
#app#app #mb .links>*{margin:0!important;color:#3fe9ff!important;font-weight:700;cursor:pointer;font-size:14px}
#mb .or{display:flex;align-items:center;gap:10px;margin-bottom:10px;color:#d9ceff}#mb .or:before,#mb .or:after{content:"";flex:1;height:1px;background:#ffffff33}
#app#app #mb .soc{height:44px;font-size:15px;border:1px solid #ffffff33!important}
#mb .city{display:block;width:80%;margin:6px auto 0;opacity:.8}`;
document.head.appendChild(css);
const svg=d=>`<svg width="20" height="20" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="${d}"/></svg>`;
const G=`<svg width="22" height="22" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M45 24c0-1.600-.1-2.700-.4-4H24v8h12c-.3 2-1.600 5-4.500 7l7 5.400C42.600 36.500 45 31 45 24Z"/><path fill="#34A853" d="M24 46c6 0 11-2 14.600-5.400l-7-5.400c-2 1.300-4.400 2.200-7.600 2.200-5.800 0-10.700-3.800-12.500-9.100l-7.100 5.500C8 41 15.400 46 24 46Z"/><path fill="#FBBC05" d="M11.500 28.300a13 13 0 0 1 0-8.600l-7.100-5.500a22 22 0 0 0 0 19.600Z"/><path fill="#EA4335" d="M24 10.600c4 0 6.800 1.700 8.400 3.200l6.200-6C34.900 4.300 30 2 24 2 15.400 2 8 7 4.400 14.200l7.100 5.500c1.800-5.300 6.700-9.100 12.500-9.100Z"/></svg>`;
const F=`<b style="background:#fff;color:#1c62ff;width:24px;height:24px;border-radius:50%;font-size:22px;line-height:28px;overflow:hidden">f</b>`;
function apply(){
  const a=document.querySelector("#app .auth");
  if(!a||a.classList.contains("mb")||a.classList.contains("pc")||!mq.matches||!a.querySelector("#findaccount"))return;
  const $=s=>a.querySelector(s),em=$("#em"),pw=$("#pw"),ok=$("#ok"),fp=$("#findaccount"),sw=$("#sw");
  const social=[["google",G,"Google","background:#fff!important;color:#17142b!important"],["facebook",F,"Facebook","background:#1c62ff!important;color:#fff!important"]].map(x=>[$("#"+x[0]+"-login"),...x.slice(1)]).filter(x=>x[0]);
  const m=document.createElement("div");m.id="mb";
  m.innerHTML=`<div class="hd"><img src="icon.svg" alt=""><div><b>AAMORA <em>Social</em></b>Connect • Share • Discover</div></div>
<img class="art" src="login-art.webp" alt=""><h2>আমরা সবাই, <span>একসাথে</span></h2><p>ঘনিষ্ঠ হোন, শেয়ার করুন, নতুন কিছু আবিষ্কার করুন…</p>
<div class="card"><h3>Welcome Back!</h3><p>Login to continue to Aamora Social</p>
<div class="f">${svg("M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0 2c-5 0-9 2.500-9 5.500V22h18v-2.500c0-3-4-5.500-9-5.500Z")}</div>
<div class="f">${svg("M7 9V7a5 5 0 0 1 10 0v2h2v13H5V9Zm2.500 0h5V7a2.500 2.500 0 0 0-5 0Z")}<button type="button" class="eye" aria-label="Show password">${svg("M12 5C6 5 2 12 2 12s4 7 10 7 10-7 10-7-4-7-10-7Zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8Z")}</button></div>
<div class="links"></div>${social.length?'<div class="or">or continue with</div>':""}<div class="socs"></div>🛡️ Your privacy is our priority</div>
<img class="city" src="login-city.webp" alt="">`;
  const f=m.querySelectorAll(".f"),links=m.querySelector(".links"),eye=m.querySelector(".eye");
  f[0].append(em);f[1].insertBefore(pw,eye);links.before(ok);
  em.placeholder="Username, email or phone";pw.placeholder="Password (6+ characters)";ok.textContent="Log In";fp.textContent="🔒 Forgot Password?";sw.textContent="👤 Create Account";
  links.append(fp,sw);
  social.forEach(([orig,icon,name,style])=>{const b=document.createElement("button");b.type="button";b.className="soc";b.style.cssText=style;b.innerHTML=icon+"Continue with "+name;b.onclick=()=>orig.onclick();m.querySelector(".socs").append(b)});
  eye.onclick=()=>{pw.type=pw.type==="password"?"text":"password"};
  pw.onkeydown=em.onkeydown=e=>{if(e.key==="Enter")ok.click()};
  a.replaceChildren(m);a.classList.add("mb");
}
new MutationObserver(apply).observe(document.getElementById("app"),{childList:true,subtree:true});
mq.addEventListener("change",apply);apply();
})();
