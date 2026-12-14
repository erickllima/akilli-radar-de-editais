import {createClient} from "npm:@supabase/supabase-js@2.49.4";
import {createCheckout,getStatus} from "../_shared/akilli-pay.ts";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:object,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 if(req.method!=="POST")return reply({error:"method"},405);
 try{
 const token=req.headers.get("Authorization")?.replace(/^Bearer /i,"");
 if(!token)return reply({error:"unauthorized"},401);
 const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
 const {data:{user},error}=await db.auth.getUser(token);
 if(error||!user)return reply({error:"unauthorized"},401);
 const body=await req.json();
 const uid=user.id;
 const read=async()=>{const r=await db.from("akilli_pay_checkouts").select("*").eq("user_id",uid).maybeSingle();if(r.error)throw r.error;return r.data;};
 let row=await read();
 if(body.action==="checkout"){
 if(!["essencial","estrategico"].includes(body.plan)||body.period!=="monthly")return reply({error:"invalid_plan"},400);
 const existing=await db.from("subscriptions").select("*").eq("user_id",uid).maybeSingle();
 if(existing.error)throw existing.error;
 if(existing.data?.status==="active"&&new Date(existing.data.access_until)>new Date())return reply({error:"active_subscription"},409);
 if(!row){const r=await db.from("akilli_pay_checkouts").upsert({user_id:uid,plan:body.plan},{onConflict:"user_id",ignoreDuplicates:true});if(r.error)throw r.error;row=await read();}
 if(row.plan!==body.plan)return reply({error:"existing_checkout_other_plan"},409);
 if(!row.provider_id){const c=await createCheckout(row.plan,row.external_reference);const r=await db.from("akilli_pay_checkouts").update({provider_id:c.id,checkout_url:c.checkout_url,state:c.state}).eq("user_id",uid).eq("external_reference",row.external_reference);if(r.error)throw r.error;row=await read();}
 if(row.state!=="open")return reply({error:"checkout_not_open"},409);
 return reply({checkout_url:row.checkout_url});
 }
 if(body.action!=="sync")return reply({error:"invalid_action"},400);
 if(!row?.provider_id)return reply({linked:false});
 if(row.checked_at&&Date.now()-Date.parse(row.checked_at)<300000)return reply({linked:true,cached:true});
 const s=await getStatus(row.provider_id,row.external_reference);
 const current=await db.from("subscriptions").select("*").eq("user_id",uid).maybeSingle();if(current.error)throw current.error;
 const provider="akilli-pay:"+row.provider_id;
 if(s.access_granted===true && s.access_mode!=="provisional"){
 const until=new Date(Date.now()+6*3600000).toISOString();
 const r=await db.from("subscriptions").upsert({user_id:uid,plan:row.plan,status:"active",period:"monthly",provider_id:provider,access_until:until},{onConflict:"user_id"});if(r.error)throw r.error;
 }else if(current.data?.provider_id===provider){
 const r=await db.from("subscriptions").update({status:"expired",access_until:new Date().toISOString()}).eq("user_id",uid).eq("provider_id",provider);if(r.error)throw r.error;
 }
 const r=await db.from("akilli_pay_checkouts").update({state:s.state,checked_at:new Date().toISOString()}).eq("user_id",uid).eq("provider_id",row.provider_id);if(r.error)throw r.error;
 return reply({linked:true,access_granted:s.access_granted,state:s.state});
 }catch{return reply({error:"billing_unavailable"},503);}
});