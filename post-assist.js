/* Translate and caption-style buttons under the post box (#cp). Uses the aamora-translate function. */
(function(){
"use strict";
const LANGS=[["English","English"],["Bengali","বাংলা"],["Hindi","हिन्दी"],["Urdu","اردو"],["Arabic","العربية"],["Spanish","Español"],["French","Français"],["German","Deutsch"],["Turkish","Türkçe"],["Indonesian","Indonesia"],["Japanese","日本語"],["Chinese","中文"]];
function btn(label,fn){const b=document.createElement("button");b.type="button";b.className="go alt";b.textContent=label;b.style.cssText="width:auto;margin:0;padding:9px 14px";b.onclick=()=>fn(b);return b}
async function ask(body){
  const {data,error}=await sb.functions.invoke("aamora-translate",{body});
  if(!error&&data)return data;
  let msg="";try{msg=(await error.context.json()).error}catch(_){}
  throw new Error(msg==="Daily translate limit reached"?"আজকের সীমা (৩০ বার) শেষ। কাল আবার চেষ্টা করুন।":"এখন করা যাচ্ছে না। একটু পরে চেষ্টা করুন।");
}
function add(){
  const t=document.getElementById("cp");if(!t||document.getElementById("post-assist"))return;
  const box=document.createElement("div");box.id="post-assist";box.style.cssText="margin:8px 0";
  const row=document.createElement("div");row.style.cssText="display:flex;gap:8px;flex-wrap:wrap";
  const sel=document.createElement("select");sel.setAttribute("aria-label","Language");sel.style.cssText="width:auto;margin:0;padding:9px";
  LANGS.forEach(([v,n])=>sel.add(new Option(n,v)));
  const out=document.createElement("div");
  const put=v=>{t.value=t.maxLength>0?v.slice(0,t.maxLength):v;t.dispatchEvent(new Event("input",{bubbles:true}));out.replaceChildren()};
  const choice=(text,actions)=>{const d=document.createElement("div");d.style.cssText="border:1px solid var(--line);border-radius:12px;padding:10px;margin-top:8px";
    const p=document.createElement("p");p.style.whiteSpace="pre-wrap";p.textContent=text;
    const a=document.createElement("div");a.style.cssText="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px";actions.forEach(x=>a.append(btn(x[0],x[1])));d.append(p,a);return d};
  const run=async(b,job)=>{const text=t.value.trim();if(!text)return toast("আগে কিছু লিখুন");b.disabled=true;out.textContent="…";
    try{await job(text)}catch(e){out.replaceChildren();toast(e.message)}b.disabled=false};
  row.append(sel,
    btn("🌐 অনুবাদ",b=>run(b,async text=>{const {translation}=await ask({text,target:sel.value});
      out.replaceChildren(choice(translation,[["বদলে দিন",()=>put(translation)],["নিচে যোগ করুন",()=>put(text+"\n\n"+translation)]]))})),
    btn("✨ স্টাইল সাজেশন",b=>run(b,async text=>{const {styles}=await ask({text,mode:"styles"});
      if(!styles||!styles.length)throw new Error("সাজেশন পাওয়া যায়নি");
      out.replaceChildren(...styles.map(s=>choice(s,[["এটা নিন",()=>put(s)]])))})));
  box.append(row,out);t.insertAdjacentElement("afterend",box);
}
new MutationObserver(add).observe(document.getElementById("app"),{childList:true,subtree:true});add();
})();
