// AAMORA Social service worker: opens instantly and keeps working on a weak connection.
// Change VERSION whenever you upload a new index.html so phones pick up the update.
const VERSION="v265";
const SHELL="aamora-shell-"+VERSION, MEDIA="aamora-media";
const FILES=["./","index.html","supabase.js","manifest.webmanifest","icon.svg","icon-192.png","icon-512.png","icon-maskable-512.png","favicon.ico","favicon-32.png","apple-touch-icon.png","creator.jpg","live.js","live-hub.js","circles.js","login-pc.js","login-mobile.js","post-assist.js","login-art.webp","login-city.webp","face-verify.js","privacy.html","terms.html","i18n-ar.js","i18n-bn.js","i18n-de.js","i18n-en.js","i18n-es.js","i18n-fr.js","i18n-hi.js","i18n-id.js","i18n-ja.js","i18n-pt.js","i18n-ru.js","i18n-tr.js","i18n-ur.js","i18n-zh.js"];

self.addEventListener("install",e=>{
  e.waitUntil(caches.open(SHELL).then(c=>Promise.all(FILES.map(f=>c.add(new Request(f,{cache:"reload"})).catch(()=>{})))));
});
self.addEventListener("message",e=>{if(e.data==="AAMORA_SKIP_WAITING")self.skipWaiting()});
self.addEventListener("activate",e=>{
  e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==SHELL&&k!==MEDIA).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});

async function trim(name,max){const c=await caches.open(name),ks=await c.keys();if(ks.length>max)await Promise.all(ks.slice(0,ks.length-max).map(k=>c.delete(k)))}

self.addEventListener("fetch",e=>{
  const r=e.request;
  if(r.method!=="GET")return;
  const u=new URL(r.url);

  // photos from Supabase storage: cache after first view (videos are streamed, not cached)
  if(u.pathname.includes("/storage/v1/object/public/")){
    if(r.headers.has("range")||/\.(mp4|mov|webm|m4v)$/i.test(u.pathname))return;
    e.respondWith(caches.open(MEDIA).then(async c=>{
      const hit=await c.match(r);if(hit)return hit;
      const res=await fetch(r);if(res.ok){c.put(r,res.clone());trim(MEDIA,80)}return res}));
    return;
  }
  // database, login and realtime calls: always live
  if(u.origin!==location.origin)return;

  // the app page itself: always try the newest copy first (4 seconds), use the saved copy only when offline
  if(r.mode==="navigate"||u.pathname.endsWith("/")||u.pathname.endsWith("index.html")){
    // wait 1.5 seconds for the newest copy, then open the saved one; a late reply still updates the saved copy
    const net=fetch(r.url,{cache:"no-cache"}).then(async res=>{if(res.ok)await (await caches.open(SHELL)).put(r,res.clone());return res});
    e.waitUntil(net.catch(()=>{}));
    e.respondWith((async()=>{const c=await caches.open(SHELL);
      const res=await Promise.race([net,new Promise(ok=>setTimeout(ok,1500))]).catch(()=>null);
      if(res&&res.ok)return res;
      return (await c.match(r,{ignoreSearch:true}))||res||net.catch(()=>Response.error())})());
    return}
  // app files: show the saved copy at once, refresh it in the background
  e.respondWith(caches.open(SHELL).then(async c=>{
    const hit=await c.match(r,{ignoreSearch:true});
    const net=fetch(r.url,{cache:"no-cache"}).then(res=>{if(res.ok)c.put(r,res.clone());return res}).catch(()=>hit);
    return hit||net}));
});
