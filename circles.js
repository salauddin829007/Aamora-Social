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
const home=()=>page("Explore",btn("c","Interest Circles")+btn("h","Challenges")+btn("r","Ranking")+btn("g","Gifts"),()=>go("home"),{c:safe(circles),h:safe(challenges),r:safe(ranking),g:safe(gifts)});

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
window.aamoraExplore=home;
})();
