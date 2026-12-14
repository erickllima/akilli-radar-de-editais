import {createClient} from "npm:@supabase/supabase-js@2.49.4";
import {createCheckout,getStatus,getStatusById} from "../_shared/akilli-pay.ts";

const CRON_SECRET_SHA256="39f40b6d3459a13127712bdccb0560c54da2f30c085ac1b74df03add60cf2740";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info, x-radar-cron-secret","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:object,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});

async function digest(value:string){
 const bytes=new TextEncoder().encode(value);
 const hash=await crypto.subtle.digest("SHA-256",bytes);
 return [...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
function activeSubscription(s:any){
 return s?.status==="active" && (!s.access_until || Date.parse(s.access_until)>Date.now());
}
function invoiceStatus(s:any){
 const raw=String(s?.latest_invoice?.status||s?.invoice_status||"pending");
 if(Number(s?.latest_invoice?.amount_cents)===0 && s?.voucher_state==="voucher_active") return "waived";
 return ["pending","issued","paid","cancelled","overdue","waived"].includes(raw)?raw:"pending";
}
async function snapshotInvoice(row:any,s:any){
 const li=s?.latest_invoice;
 if(!li?.id || li.amount_cents==null) return;
 const providerId="akilli-pay-invoice:"+li.id;
 const dueAt=li.due_date?new Date(String(li.due_date)+"T12:00:00Z").toISOString():null;
 const payload={
   user_id:row.user_id,plan:row.plan,period:"monthly",
   amount_cents:Number(li.amount_cents),status:invoiceStatus(s),
   provider_id:providerId,checkout_url:null,due_at:dueAt,paid_at:null,
   original_amount_cents:Number(li.original_amount_cents??li.amount_cents),
   discount_cents:Number(li.discount_cents??0),voucher_state:s.voucher_state??"normal",
   payment_status:s.payment_status??null,provider_checked_at:new Date().toISOString()
 };
 const r=await db.from("billing_invoices").upsert(payload,{onConflict:"provider_id"});
 if(r.error) throw r.error;
}
async function syncRow(row:any){
 try{
   const s=await getStatus(Number(row.provider_id),String(row.external_reference));
   await snapshotInvoice(row,s);
   const current=await db.from("subscriptions").select("*").eq("user_id",row.user_id).maybeSingle();
   if(current.error) throw current.error;
   const provider="akilli-pay:"+row.provider_id;
   if(s.access_granted===true){
     const r=await db.from("subscriptions").upsert({
       user_id:row.user_id,plan:row.plan,status:"active",period:"monthly",
       provider_id:provider,access_until:null
     },{onConflict:"user_id"});
     if(r.error) throw r.error;
   }else if(current.data?.provider_id===provider){
     const status=s.state==="cancelled"?"cancelled":(["open","awaiting_payment","proof_under_review"].includes(String(s.state))?"pending":"expired");
     const r=await db.from("subscriptions").update({status,access_until:new Date().toISOString()}).eq("user_id",row.user_id).eq("provider_id",provider);
     if(r.error) throw r.error;
   }
   const now=new Date().toISOString();
   const u=await db.from("akilli_pay_checkouts").update({
     state:s.state,access_granted:s.access_granted,access_mode:s.access_mode??null,
     payment_confirmed:s.payment_confirmed??false,payment_status:s.payment_status??null,
     voucher_state:s.voucher_state??"normal",voucher_expires_on:s.voucher_expires_on??null,
     voucher_discount_cents:Number(s.voucher_discount_cents??0),
     latest_invoice_id:s.latest_invoice?.id??null,checked_at:now,last_success_at:now,last_error:null
   }).eq("user_id",row.user_id).eq("provider_id",row.provider_id);
   if(u.error) throw u.error;
   return {ok:true,state:s.state,access_granted:s.access_granted,voucher_state:s.voucher_state??"normal",payment_status:s.payment_status??null};
 }catch(e){
   const message=e instanceof Error?e.message:"sync_failed";
   await db.from("akilli_pay_checkouts").update({checked_at:new Date().toISOString(),last_error:message.slice(0,300)}).eq("user_id",row.user_id);
   throw e;
 }
}
async function cronAuthorized(req:Request){
 const supplied=req.headers.get("x-radar-cron-secret")||"";
 return supplied.length>40 && await digest(supplied)===CRON_SECRET_SHA256;
}
async function userFrom(req:Request){
 const token=req.headers.get("Authorization")?.replace(/^Bearer /i,"");
 if(!token) return null;
 const {data:{user},error}=await db.auth.getUser(token);
 return error?null:user;
}

Deno.serve(async req=>{
 if(req.method==="OPTIONS") return new Response(null,{headers:cors});
 if(req.method!=="POST") return reply({error:"method_not_allowed"},405);
 let body:any={};
 try{body=await req.json()}catch{return reply({error:"invalid_json"},400)}
 try{
   if(body.action==="inspect-provider"){
     if(!await cronAuthorized(req)) return reply({error:"unauthorized"},401);
     const s=await getStatusById(Number(body.provider_id));
     return reply({id:s.id,external_reference:s.external_reference,state:s.state,access_granted:s.access_granted,access_mode:s.access_mode??null,payment_confirmed:s.payment_confirmed??false,payment_status:s.payment_status??null,voucher_state:s.voucher_state??null,latest_invoice:s.latest_invoice??null});
   }
   if(body.action==="sync-batch"){
     if(!await cronAuthorized(req)) return reply({error:"unauthorized"},401);
     const cutoff=Date.now()-6*60*60*1000;
     const q=await db.from("akilli_pay_checkouts").select("*").not("provider_id","is",null).order("checked_at",{ascending:true,nullsFirst:true}).limit(25);
     if(q.error) throw q.error;
     const due=(q.data||[]).filter((x:any)=>!x.checked_at||Date.parse(x.checked_at)<cutoff);
     let synced=0,failed=0;
     for(let i=0;i<due.length;i++){
       try{await syncRow(due[i]);synced++}catch{failed++}
       if(i<due.length-1) await sleep(2100);
     }
     return reply({ok:true,selected:due.length,synced,failed});
   }

   const user=await userFrom(req);
   if(!user) return reply({error:"unauthorized"},401);
   const uid=user.id;
   const read=async()=>{
     const r=await db.from("akilli_pay_checkouts").select("*").eq("user_id",uid).maybeSingle();
     if(r.error) throw r.error;
     return r.data;
   };
   let row=await read();

   if(body.action==="checkout"){
     if(!["essencial","estrategico"].includes(body.plan)||body.period!=="monthly") return reply({error:"invalid_plan"},400);
     const existing=await db.from("subscriptions").select("*").eq("user_id",uid).maybeSingle();
     if(existing.error) throw existing.error;
     if(activeSubscription(existing.data)) return reply({error:"active_subscription"},409);
     if(!row){
       const r=await db.from("akilli_pay_checkouts").insert({user_id:uid,plan:body.plan});
       if(r.error) throw r.error;
       row=await read();
     }
     if(row.plan!==body.plan) return reply({error:"existing_checkout_other_plan"},409);
     if(!row.provider_id){
       const c=await createCheckout(row.plan,String(row.external_reference));
       const r=await db.from("akilli_pay_checkouts").update({provider_id:c.id,checkout_url:c.checkout_url,state:c.state,checked_at:null,last_error:null}).eq("user_id",uid).eq("external_reference",row.external_reference);
       if(r.error) throw r.error;
       row=await read();
     }
     if(row.state!=="open") {
       const result=await syncRow(row);
       if(result.access_granted) return reply({active:true,state:result.state});
       return reply({error:"checkout_not_open",state:result.state},409);
     }
     return reply({checkout_url:row.checkout_url});
   }

   if(body.action==="sync"){
     if(!row?.provider_id) return reply({linked:false});
     if(row.checked_at&&Date.now()-Date.parse(row.checked_at)<5*60*1000) return reply({linked:true,cached:true,state:row.state,access_granted:row.access_granted});
     const result=await syncRow(row);
     return reply({linked:true,...result});
   }
   return reply({error:"invalid_action"},400);
 }catch(e){
   console.error("akilli-pay",e instanceof Error?e.message:String(e));
   return reply({error:"billing_unavailable"},503);
 }
});