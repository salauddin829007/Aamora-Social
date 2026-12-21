import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
async function hashCode(code:string){const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code));return Array.from(new Uint8Array(d),b=>b.toString(16).padStart(2,"0")).join("")}
function makeCode(){const b=crypto.getRandomValues(new Uint8Array(8));return Array.from(b,x=>alphabet[x%alphabet.length]).join("")}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"Method not allowed"},405);
 try{
  const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(!url||!key)return json({error:"Server is not configured"},500);
  const jwt=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");if(!jwt)return json({error:"Sign in required"},401);
  const admin=createClient(url,key,{auth:{persistSession:false}}),{data:auth,error:ae}=await admin.auth.getUser(jwt);if(ae||!auth.user)return json({error:"Invalid session"},401);
  const uid=auth.user.id,body=await req.json().catch(()=>({})),action=String(body.action||"");
  if(action==="create"){
   const code=makeCode(),{data:room,error}=await admin.from("aamora_meeting_rooms").insert({host_id:uid,invite_code_hash:await hashCode(code),max_participants:4}).select("id,expires_at").single();if(error)throw error;
   const now=new Date().toISOString(),{error:me}=await admin.from("aamora_meeting_room_members").insert({room_id:room.id,user_id:uid,role:"host",status:"approved",requested_at:now,decided_at:now,joined_at:now});if(me){await admin.from("aamora_meeting_rooms").delete().eq("id",room.id);throw me}
   return json({ok:true,room_id:room.id,code,expires_at:room.expires_at,max_participants:4});
  }
  if(action==="request_join"){const code=String(body.code||"").toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g,"");if(!/^[A-HJ-NP-Z2-9]{8}$/.test(code))return json({error:"Invalid room code"},400);const {data,error}=await admin.rpc("aamora_meeting_request_join",{p_code_hash:await hashCode(code),p_user_id:uid});if(error)throw error;return json(data,data?.ok?200:404)}
  if(action==="decide"){const rid=String(body.room_id||""),gid=String(body.guest_id||"");if(!/^[0-9a-f-]{36}$/i.test(rid)||!/^[0-9a-f-]{36}$/i.test(gid))return json({error:"Invalid identifiers"},400);const {data,error}=await admin.rpc("aamora_meeting_decide_join",{p_room_id:rid,p_guest_id:gid,p_host_id:uid,p_approve:body.approve===true});if(error)throw error;return json(data,data?.ok?200:403)}
  if(action==="pending"){const rid=String(body.room_id||"");if(!/^[0-9a-f-]{36}$/i.test(rid))return json({error:"Invalid room"},400);const {data:room,error:re}=await admin.from("aamora_meeting_rooms").select("id,status,expires_at").eq("id",rid).eq("host_id",uid).maybeSingle();if(re)throw re;if(!room||room.status!=="active"||new Date(room.expires_at).getTime()<=Date.now())return json({error:"Room not found or expired"},404);const {data:ms,error}=await admin.from("aamora_meeting_room_members").select("user_id,requested_at").eq("room_id",rid).eq("status","pending").order("requested_at");if(error)throw error;const ids=(ms||[]).map((m:any)=>m.user_id);let ps:any[]=[];if(ids.length){const {data:p,error:pe}=await admin.from("profiles").select("id,username,full_name,avatar_url").in("id",ids);if(pe)throw pe;ps=p||[]}return json({ok:true,requests:(ms||[]).map((m:any)=>({...m,profile:ps.find((p:any)=>p.id===m.user_id)||null}))})}
  if(action==="status"){const rid=String(body.room_id||"");if(!/^[0-9a-f-]{36}$/i.test(rid))return json({error:"Invalid room"},400);const {data,error}=await admin.from("aamora_meeting_room_members").select("status,role,room_id").eq("room_id",rid).eq("user_id",uid).maybeSingle();if(error)throw error;if(!data)return json({error:"Not admitted to this room"},403);const {data:room,error:re}=await admin.from("aamora_meeting_rooms").select("status,expires_at").eq("id",rid).maybeSingle();if(re)throw re;if(!room||room.status!=="active"||new Date(room.expires_at).getTime()<=Date.now())return json({ok:true,status:"expired",role:data.role,room_id:rid});return json({ok:true,...data})}
  if(action==="leave"){const rid=String(body.room_id||"");if(!/^[0-9a-f-]{36}$/i.test(rid))return json({error:"Invalid room"},400);const {data,error}=await admin.rpc("aamora_meeting_leave",{p_room_id:rid,p_user_id:uid});if(error)throw error;return json(data)}
  return json({error:"Unknown action"},400);
 }catch(e){console.error("meeting-admission",e);return json({error:"Meeting admission request failed"},500)}
});
