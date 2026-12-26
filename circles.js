/* Interest Circles, Challenges, Ranking, Gifts */
(function(){
"use strict";
const q=s=>document.querySelector(s), view=()=>q("#view");
const ok=r=>{if(r.error)throw r.error;return r.data};
const safe=fn=>async(...a)=>{try{await fn(...a)}catch(e){toast(e.code==="23505"?"Already done":e.message||"Something went wrong")}};
const btn=(a,t,id="")=>`<button type="button" class="go" data-x="${a}" data-id="${id}" style="width:auto;padding:8px 14px;margin:4px 4px 4px 0">${t}</button>`;
const card=h=>`<div style="border:1px solid var(--line);border-radius:14px;padding:12px;margin:10px 0">${h}</div>`;
const who=p=>"@"+esc(p&&p.username||"user");
function page(title,html,back,actions){
  window.__inner=true;
  view().innerHTML=featureHead(title)+`<div id="cx" style="padding:14px">${html}</div>`;
  q("#backsettings").onclick=back;
  q("#cx").onclick=safe(async e=>{const b=e.target.closest("[data-x]");if(!b||b.disabled)return;b.disabled=true;try{await actions[b.dataset.x](b.dataset.id)}finally{b.disabled=false}});
}
const home=()=>page("Explore",btn("c","Interest Circles")+btn("h","Challenges")+btn("r","Ranking")+btn("g","Gifts")+btn("cp","Co-Post")+btn("m","Social Map")+btn("s","Together Studio")+btn("t","Translate"),()=>go("home"),{c:safe(circles),h:safe(challenges),r:safe(ranking),g:safe(gifts),cp:safe(copost),m:safe(socialMap),s:safe(studios),t:translator});

async function circles(){
  const list=ok(await sb.from("circles").select("*").order("id",{ascending:false}).limit(100));
  const mine=ok(await sb.from("circle_members").select("circle_id").eq("user_id",me.id)).map(x=>x.circle_id);
  page("Interest Circles",`<input id="cn" maxlength="60" placeholder="Circle name"><input id="ci" maxlength="30" placeholder="Interest (music, cricket...)">${btn("new","Create")}`+
    list.map(c=>card(`<b>${esc(c.name)}</b> · ${esc(c.interest)}<br>`+(mine.includes(c.id)?btn("open","Open",c.id)+btn("leave","Leave",c.id):btn("join","Join",c.id)))).join(""),home,{
    new:async()=>{const c=ok(await sb.from("circles").insert({name:q("#cn").value.trim(),interest:q("#ci").value.trim()}).select("id").single());ok(await sb.from("circle_members").insert({circle_id:c.id}));await circles()},
    join:async id=>{ok(await sb.from("circle_members").insert({circle_id:+id}));await circles()},
    leave:async id=>{ok(await sb.from("circle_members").delete().eq("circle_id",id).eq("user_id",me.id));await circles()},
    open:id=>circle(+id)});
}
async function circle(id){
  const posts=ok(await sb.from("circle_posts").select("*,profiles(username)").eq("circle_id",id).order("id",{ascending:false}).limit(50));
  page("Circle",`<textarea id="cb" maxlength="1000" placeholder="Write something"></textarea>${btn("post","Post")}`+
    posts.map(p=>card(`<b>${who(p.profiles)}</b><p>${esc(p.body)}</p>`+(p.user_id===me.id?btn("del","Delete",p.id):""))).join(""),safe(circles),{
    post:async()=>{ok(await sb.from("circle_posts").insert({circle_id:id,body:q("#cb").value.trim()}));await circle(id)},
    del:async p=>{ok(await sb.from("circle_posts").delete().eq("id",p));await circle(id)}});
}
async function challenges(){
  const list=ok(await sb.from("challenges").select("*").order("id",{ascending:false}).limit(50));
  page("Challenges",`<input id="ht" maxlength="100" placeholder="Challenge title"><input id="hd" type="number" min="1" max="30" value="7" aria-label="Days">${btn("new","Create (days above)")}`+
    list.map(c=>card(`<b>${esc(c.title)}</b><br>${new Date(c.ends_at)>new Date()?"Ends "+new Date(c.ends_at).toLocaleDateString():"Ended"}<br>${btn("open","Open",c.id)}`)).join(""),home,{
    new:async()=>{const d=Math.min(30,Math.max(1,+q("#hd").value||7));ok(await sb.from("challenges").insert({title:q("#ht").value.trim(),ends_at:new Date(Date.now()+d*864e5).toISOString()}));await challenges()},
    open:id=>challenge(list.find(c=>c.id===+id))});
}
async function challenge(c){
  const es=ok(await sb.from("challenge_entries").select("*,profiles!challenge_entries_user_id_fkey(username),challenge_votes(user_id)").eq("challenge_id",c.id)).sort((a,b)=>b.challenge_votes.length-a.challenge_votes.length);
  const open=new Date(c.ends_at)>new Date();
  page(esc(c.title),(open&&!es.some(e=>e.user_id===me.id)?`<textarea id="eb" maxlength="500" placeholder="Your entry"></textarea>${btn("join","Submit")}`:"")+
    es.map(e=>card(`<b>${who(e.profiles)}</b> · ${e.challenge_votes.length} vote<p>${esc(e.body)}</p>`+(open&&e.user_id!==me.id&&!e.challenge_votes.some(v=>v.user_id===me.id)?btn("vote","Vote",e.id):""))).join(""),safe(challenges),{
    join:async()=>{ok(await sb.from("challenge_entries").insert({challenge_id:c.id,body:q("#eb").value.trim()}));await challenge(c)},
    vote:async id=>{ok(await sb.from("challenge_votes").insert({entry_id:+id}));await challenge(c)}});
}
async function ranking(){
  const r=ok(await sb.rpc("aamora_ranking"));
  page("Ranking",r.length?r.map((x,i)=>card(`<b>${i+1}. @${esc(x.username)}</b> · ${x.points} points`)).join(""):"No points yet",home,{});
}
async function gifts(){
  const w=ok(await sb.from("wallets").select("coins").eq("user_id",me.id).maybeSingle());
  const got=ok(await sb.from("gifts").select("gift,sender:profiles!gifts_sender_id_fkey(username)").eq("receiver_id",me.id).order("id",{ascending:false}).limit(30));
  const send=code=>async()=>{ok(await sb.rpc("send_gift",{to_username:q("#gu").value.trim().replace(/^@/,""),gift_code:code}));toast("Gift sent");await gifts()};
  page("Gifts",`<p>Coins: <b>${w?w.coins:0}</b> (free, no cash value)</p>${btn("claim","Get 50 daily coins")}<input id="gu" placeholder="Send to username">${btn("rose","🌹 10")}${btn("star","⭐ 50")}${btn("crown","👑 200")}<h3>Received</h3>`+
    got.map(g=>card(`${esc(g.gift)} from ${who(g.sender)}`)).join(""),home,{claim:async()=>{ok(await sb.rpc("claim_coins"));await gifts()},rose:send("rose"),star:send("star"),crown:send("crown")});
}
/* Co-Post, Social Map, Together Studio, Translate */
const LANGS=["Bengali","English","Hindi","Urdu","Arabic","Spanish","French","German","Portuguese","Russian","Turkish","Indonesian","Japanese","Chinese"];
const lang=()=>{try{return localStorage.getItem("aamora-tr-lang")||"Bengali"}catch(_){return "Bengali"}};
const picker=()=>`<select id="tl" aria-label="Language">${LANGS.map(l=>`<option${l===lang()?" selected":""}>${l}</option>`).join("")}</select>`;
async function translate(text,target){
  const r=await sb.functions.invoke("aamora-translate",{body:{text,target}});
  if(r.error){let m;try{m=(await r.error.context.json()).error}catch(_){}throw new Error(m||"Translation failed")}
  return r.data.translation;
}
function translator(){
  page("Universal Translate",`<textarea id="tt" maxlength="2000" placeholder="Text to translate"></textarea>${picker()}${btn("t","Translate")}<p id="to" style="white-space:pre-wrap"></p>`,home,{
    t:async()=>{const l=q("#tl").value;try{localStorage.setItem("aamora-tr-lang",l)}catch(_){}q("#to").textContent=await translate(q("#tt").value.trim(),l)}});
}
async function copost(){
  const mine=ok(await sb.from("posts").select("id,caption").eq("user_id",me.id).order("id",{ascending:false}).limit(20));
  const inv=ok(await sb.from("co_posts").select("post_id,accepted,posts(caption,profiles!posts_user_id_fkey(username))").eq("user_id",me.id));
  const label=p=>esc((p.caption||"Post #"+p.id).slice(0,40));
  page("Co-Post",(mine.length?`<select id="cp">${mine.map(p=>`<option value="${p.id}">${label(p)}</option>`).join("")}</select><input id="cu" placeholder="Friend's username">${btn("inv","Invite")}`:"<p>Create a post first.</p>")+"<h3>Invites for you</h3>"+
    inv.map(i=>card(`${who(i.posts&&i.posts.profiles)}: ${esc(i.posts&&i.posts.caption||"Post")}<br>`+(i.accepted?"Accepted ":btn("yes","Accept",i.post_id))+btn("no","Remove",i.post_id))).join(""),home,{
    inv:async()=>{ok(await sb.rpc("invite_copost",{p:+q("#cp").value,to_username:q("#cu").value.trim().replace(/^@/,"")}));toast("Invite sent")},
    yes:async id=>{ok(await sb.from("co_posts").update({accepted:true}).eq("post_id",id).eq("user_id",me.id));await copost()},
    no:async id=>{ok(await sb.from("co_posts").delete().eq("post_id",id).eq("user_id",me.id));await copost()}});
}
const loadLeaflet=()=>window.L?Promise.resolve():new Promise((yes,no)=>{
  const c=document.createElement("link");c.rel="stylesheet";c.href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css";document.head.appendChild(c);
  const j=document.createElement("script");j.src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js";j.onload=yes;j.onerror=()=>{j.remove();no(new Error("Map could not load"))};document.head.appendChild(j)});
async function socialMap(){
  const pins=ok(await sb.from("map_pins").select("*,profiles(username)").gt("expires_at",new Date().toISOString()));
  page("Social Map",`<p>Only people you follow who also follow you can see you. About 1 km accuracy, hidden after 24 hours.</p>${btn("on","Share my area")}${btn("off","Stop sharing")}<div id="mp" style="height:55vh;border-radius:14px"></div>`+pins.map(p=>card(who(p.profiles))).join(""),home,{
    on:()=>new Promise((yes,no)=>navigator.geolocation.getCurrentPosition(async g=>{try{ok(await sb.rpc("share_location",{la:g.coords.latitude,ln:g.coords.longitude}));await socialMap();yes()}catch(e){no(e)}},()=>no(new Error("Location permission needed")),{timeout:15000})),
    off:async()=>{ok(await sb.from("map_pins").delete().eq("user_id",me.id));await socialMap()}});
  const box=q("#mp");await loadLeaflet();if(!box.isConnected)return;
  const map=L.map(box).setView(pins[0]?[pins[0].lat,pins[0].lng]:[23.7,90.4],pins[0]?10:5);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:"© OpenStreetMap contributors",maxZoom:15}).addTo(map);
  pins.forEach(p=>L.circle([p.lat,p.lng],{radius:700}).addTo(map).bindPopup(who(p.profiles)));
}
async function studios(){
  const list=ok(await sb.from("studios").select("*").order("id",{ascending:false}));
  page("Together Studio",`<p>Write one post together with friends.</p><input id="sn" maxlength="80" placeholder="Project title">${btn("new","Create")}`+list.map(s=>card(`<b>${esc(s.title)}</b><br>${btn("open","Open",s.id)}`)).join(""),home,{
    new:async()=>{ok(await sb.from("studios").insert({title:q("#sn").value.trim()}));await studios()},
    open:id=>studio(list.find(s=>s.id===+id))});
}
async function studio(s){
  const load=async()=>ok(await sb.from("studio_lines").select("*,profiles(username)").eq("studio_id",s.id).order("id"));
  let lines=await load();
  const html=()=>lines.map(l=>card(`<b>${who(l.profiles)}</b><p>${esc(l.body)}</p>`)).join("");
  const own=s.owner_id===me.id;
  page(esc(s.title),(own?`<input id="su" placeholder="Friend's username">${btn("inv","Invite")}`:"")+`<div id="sl">${html()}</div><textarea id="sb" maxlength="500" placeholder="Add your part"></textarea>${btn("add","Add")}${btn("ref","Refresh")}`+(own?btn("pub","Publish as post"):""),safe(studios),{
    inv:async()=>{ok(await sb.rpc("invite_studio",{s:s.id,to_username:q("#su").value.trim().replace(/^@/,"")}));toast("Added")},
    add:async()=>{ok(await sb.from("studio_lines").insert({studio_id:s.id,body:q("#sb").value.trim()}));q("#sb").value="";lines=await load();q("#sl").innerHTML=html()},
    ref:async()=>{lines=await load();q("#sl").innerHTML=html()},
    pub:async()=>{lines=await load();if(!lines.length)throw new Error("Nothing to publish");
      const post=ok(await sb.from("posts").insert({caption:s.title+"\n\n"+lines.map(l=>l.body).join("\n")}).select("id").single());
      const names=[...new Set(lines.filter(l=>l.user_id!==me.id&&l.profiles).map(l=>l.profiles.username))];
      for(const n of names){const r=await sb.rpc("invite_copost",{p:post.id,to_username:n});if(r.error)console.warn(r.error.message)}
      toast("Published");go("home")}});
}
/* Translate button and co-author names on feed posts */
let timer=0;
async function decorate(){
  if(!me)return;
  const posts=[...document.querySelectorAll("article.post[data-post]:not([data-kit])")];
  if(!posts.length)return;
  posts.forEach(a=>{a.dataset.kit="1";const t=a.querySelector(".cap,.tbg p");if(!t)return;
    const b=document.createElement("button");b.type="button";b.textContent="🌐 Translate";b.style.cssText="background:none;border:0;color:var(--mute);padding:4px 14px;font-size:12px";
    let out;b.onclick=safe(async e=>{e.stopPropagation();if(out){out.remove();out=null;return}b.disabled=true;try{const x=await translate(t.textContent,lang());out=document.createElement("p");out.className="cap";out.textContent=x;b.after(out)}finally{b.disabled=false}});
    (t.closest(".tbg")||t).after(b)});
  const r=await sb.from("co_posts").select("post_id,profiles(username)").eq("accepted",true).in("post_id",posts.map(a=>+a.dataset.post).filter(Boolean));
  (r.data||[]).forEach(c=>posts.filter(a=>+a.dataset.post===c.post_id).forEach(a=>{const w=a.querySelector(".who b");if(w&&c.profiles)w.append(" & "+c.profiles.username)}));
}
new MutationObserver(()=>{clearTimeout(timer);timer=setTimeout(()=>decorate().catch(e=>console.warn(e)),400)}).observe(document.body,{childList:true,subtree:true});
window.aamoraExplore=home;
})();
