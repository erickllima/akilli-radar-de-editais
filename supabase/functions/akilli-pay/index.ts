import {createClient} from "npm:@supabase/supabase-js@2.49.4";
import {createCheckout,getStatus,getPlanPricing,type Plan} from "../_shared/akilli-pay.ts";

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
 const dueAt=li.due_date?new Date(String(li.due_date)+"T12:00:00Z").toISOString():new Date().toISOString();
 const payload={
   user_id:row.user_id,plan:row.plan,period:"monthly",
   amount_cents:Number(li.amount_cents),status:invoiceStatus(s),
   provider_id:providerId,checkout_url:null,due_at:dueAt,paid_at:String(li.status)==="paid"?new Date().toISOString():null,
   original_amount_cents:Number(row.original_amount_cents??li.original_amount_cents??li.amount_cents),
   discount_cents:Number(row.discount_cents??li.discount_cents??0),
   voucher_state:row.voucher_id?"radar_voucher":(s.voucher_state??"normal"),
   payment_status:s.payment_status??null,provider_checked_at:new Date().toISOString()
 };
 const r=await db.from("billing_invoices").upsert(payload,{onConflict:"provider_id"});
 if(r.error) throw r.error;
}
async function syncRedemption(row:any,s:any){
 if(!row.voucher_id)return;
 const status=s.access_granted===true?"redeemed":(["cancelled","expired","revoked"].includes(String(s.state))?"released":"reserved");
 const r=await db.from("voucher_redemptions").update({status,provider_id:row.provider_id,updated_at:new Date().toISOString()}).eq("checkout_reference",row.external_reference);
 if(r.error)throw r.error;
}
async function syncRow(row:any){
 try{
   const s=await getStatus(Number(row.provider_id),String(row.external_reference));
   await snapshotInvoice(row,s);
   await syncRedemption(row,s);
   const current=await db.from("subscriptions").select("*").eq("user_id",row.user_id).maybeSingle();
   if(current.error) throw current.error;
   const provider="akilli-pay:"+row.provider_id;
   if(s.access_granted===true){
     const r=await db.from("subscriptions").upsert({user_id:row.user_id,plan:row.plan,status:"active",period:"monthly",provider_id:provider,access_until:null},{onConflict:"user_id"});
     if(r.error) throw r.error;
   }else if(current.data?.provider_id===provider){
     const status=s.state==="cancelled"?"cancelled":(["open","awaiting_payment","proof_under_review"].includes(String(s.state))?"pending":"expired");
     const r=await db.from("subscriptions").update({status,access_until:new Date().toISOString()}).eq("user_id",row.user_id).eq("provider_id",provider);
     if(r.error) throw r.error;
   }
   const now=new Date().toISOString();
   const u=await db.from("akilli_pay_checkouts").update({
     state:s.state,access_granted:s.access_granted,access_mode:s.access_mode??null,payment_confirmed:s.payment_confirmed??false,
     payment_status:s.payment_status??null,voucher_state:row.voucher_id?"radar_voucher":(s.voucher_state??"normal"),
     voucher_expires_on:s.voucher_expires_on??null,voucher_discount_cents:Number(row.discount_cents??s.voucher_discount_cents??0),
     latest_invoice_id:s.latest_invoice?.id??null,checked_at:now,last_success_at:now,last_error:null
   }).eq("user_id",row.user_id).eq("provider_id",row.provider_id);
   if(u.error) throw u.error;
   return {ok:true,state:s.state,access_granted:s.access_granted,voucher_state:row.voucher_id?"radar_voucher":(s.voucher_state??"normal"),payment_status:s.payment_status??null};
 }catch(e){
   const message=e instanceof Error?e.message:"sync_failed";
   await db.from("akilli_pay_checkouts").update({checked_at:new Date().toISOString(),last_error:message.slice(0,300)}).eq("user_id",row.user_id);
   throw e;
 }
}
const campaignEndAt=Date.parse("2027-01-01T03:00:00Z");
const campaignIntro={essencial:9900,estrategico:14900};
function campaignReference(plan:Plan,uid:string){return "radar-promo26-"+plan+"-"+uid+"-"+crypto.randomUUID()}
const campaignRef=(ref:string)=>ref.startsWith("radar-promo26-");
async function voucherPrice(uid:string,plan:Plan,raw?:string|null){
 const base=getPlanPricing(plan).amount_cents;
 const code=String(raw||"").trim().toUpperCase();
 if(!code)return {voucher:null,code:null,original:base,discount:0,final:base};
 const q=await db.from("discount_vouchers").select("*").eq("code",code).eq("active",true).maybeSingle();
 if(q.error)throw q.error;
 const v=q.data;
 if(!v)throw new Error("voucher_invalid");
 const now=Date.now();
 if(Date.parse(v.starts_at)>now || (v.expires_at&&Date.parse(v.expires_at)<=now))throw new Error("voucher_expired");
 if(!Array.isArray(v.applicable_plans)||!v.applicable_plans.includes(plan))throw new Error("voucher_not_applicable");
 const prior=await db.from("voucher_redemptions").select("id,status").eq("voucher_id",v.id).eq("user_id",uid).maybeSingle();
 if(prior.error)throw prior.error;
 if(prior.data && prior.data.status!=="released")throw new Error("voucher_already_used");
 if(v.max_redemptions){
   const used=await db.from("voucher_redemptions").select("id",{count:"exact",head:true}).eq("voucher_id",v.id).in("status",["reserved","redeemed"]);
   if(used.error)throw used.error;
   if((used.count||0)>=v.max_redemptions)throw new Error("voucher_limit_reached");
 }
 const value=Number(v.discount_value);
 const discount=v.discount_type==="percent"?Math.round(base*value/100):Math.round(value*100);
 const final=base-discount;
 if(!Number.isFinite(final)||final<100)throw new Error("voucher_discount_too_high");
 return {voucher:v,code,original:base,discount,final};
}
function money(cents:number){return (cents/100).toFixed(2)}
async function releaseOldVoucher(row:any){
 if(!row?.voucher_id)return;
 await db.from("voucher_redemptions").update({status:"released",updated_at:new Date().toISOString()}).eq("checkout_reference",row.external_reference).eq("status","reserved");
}
async function cronAuthorized(req:Request){
 const supplied=req.headers.get("x-radar-cron-secret")||"";
 return supplied.length>40 && await digest(supplied)===CRON_SECRET_SHA256;
}
async function userFrom(req:Request){
 const token=req.headers.get("Authorization")?.replace(/^Bearer /i,"");
 if(!token)return null;
 const {data:{user},error}=await db.auth.getUser(token);
 return error?null:user;
}

Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 if(req.method!=="POST")return reply({error:"method_not_allowed"},405);
 let body:any={};try{body=await req.json()}catch{return reply({error:"invalid_json"},400)}
 try{
   if(body.action==="sync-batch"){
     if(!await cronAuthorized(req))return reply({error:"unauthorized"},401);
     const cutoff=Date.now()-6*60*60*1000;
     const q=await db.from("akilli_pay_checkouts").select("*").not("provider_id","is",null).order("checked_at",{ascending:true,nullsFirst:true}).limit(25);
     if(q.error)throw q.error;
     const due=(q.data||[]).filter((x:any)=>!x.checked_at||Date.parse(x.checked_at)<cutoff);
     let synced=0,failed=0;
     for(let i=0;i<due.length;i++){try{await syncRow(due[i]);synced++}catch{failed++}if(i<due.length-1)await sleep(2100)}
     return reply({ok:true,selected:due.length,synced,failed});
   }
   const user=await userFrom(req);if(!user)return reply({error:"unauthorized"},401);
   const uid=user.id;
   const read=async()=>{const r=await db.from("akilli_pay_checkouts").select("*").eq("user_id",uid).maybeSingle();if(r.error)throw r.error;return r.data};
   let row=await read();

   if(body.action==="checkout"){
     if(!["essencial","estrategico"].includes(body.plan)||body.period!=="monthly")return reply({error:"invalid_plan"},400);
     const plan=body.plan as Plan;
     const existing=await db.from("subscriptions").select("*").eq("user_id",uid).maybeSingle();if(existing.error)throw existing.error;
     if(activeSubscription(existing.data))return reply({error:"active_subscription"},409);

     const campaignRequested=Date.now()<campaignEndAt&&!String(body.voucher_code||"").trim();
     if(row?.provider_id){
       if(row.state==="open" && !(campaignRef(String(row.external_reference))&&Date.now()>=campaignEndAt)){
         const wanted=String(body.voucher_code||"").trim().toUpperCase()||null;
         if(campaignRequested&&!campaignRef(String(row.external_reference)))return reply({error:"previous_checkout_open"},409);
         if(row.plan===plan && (row.voucher_code||null)===wanted)return reply({checkout_url:row.checkout_url,discount_cents:row.discount_cents||0,final_amount_cents:row.final_amount_cents});
         return reply({error:"checkout_already_open"},409);
       }
       const state=await syncRow(row);
       if(state.access_granted)return reply({active:true,state:state.state});
       await releaseOldVoucher(row);
       const reset=await db.from("akilli_pay_checkouts").update({
         plan,external_reference:"radar-"+uid+"-"+crypto.randomUUID(),provider_id:null,checkout_url:null,state:"creating",checked_at:null,
         access_granted:null,access_mode:null,payment_confirmed:null,payment_status:null,voucher_state:null,voucher_expires_on:null,
         voucher_discount_cents:0,latest_invoice_id:null,last_error:null,last_success_at:null,voucher_id:null,voucher_code:null,
         original_amount_cents:null,discount_cents:0,final_amount_cents:null
       }).eq("user_id",uid);
       if(reset.error)throw reset.error;row=await read();
     }
     if(!row){
       const r=await db.from("akilli_pay_checkouts").insert({user_id:uid,plan,external_reference:"radar-"+uid+"-"+crypto.randomUUID()});
       if(r.error)throw r.error;row=await read();
     }
     const price=await voucherPrice(uid,plan,body.voucher_code);
     const campaign=campaignRequested&&!price.voucher;
     const priorRef=String(row.external_reference);
     const reference=campaign ?
       (priorRef.startsWith("radar-promo26-"+plan+"-")?priorRef:campaignReference(plan,uid)) :
       (campaignRef(priorRef)?"radar-"+uid+"-"+crypto.randomUUID():priorRef);
     const final=campaign?campaignIntro[plan]:price.final;
     const discount=price.original-final;
     const prep=await db.from("akilli_pay_checkouts").update({
       plan,external_reference:reference,voucher_id:price.voucher?.id??null,voucher_code:price.code,original_amount_cents:price.original,
       discount_cents:discount,final_amount_cents:final,voucher_discount_cents:price.discount
     }).eq("user_id",uid);
     if(prep.error)throw prep.error;row=await read();
     const c=await createCheckout(plan,reference,money(campaign?price.original:final),campaign?final:undefined);
     const save=await db.from("akilli_pay_checkouts").update({provider_id:c.id,checkout_url:c.checkout_url,state:c.state,checked_at:null,last_error:null}).eq("user_id",uid);
     if(save.error)throw save.error;
     if(price.voucher){
       const vr=await db.from("voucher_redemptions").upsert({
         voucher_id:price.voucher.id,user_id:uid,checkout_reference:row.external_reference,provider_id:c.id,plan,
         original_amount_cents:price.original,discount_cents:price.discount,final_amount_cents:price.final,status:"reserved",updated_at:new Date().toISOString()
       },{onConflict:"voucher_id,user_id"});
       if(vr.error)throw vr.error;
     }
     return reply({checkout_url:c.checkout_url,discount_cents:discount,final_amount_cents:final,voucher_code:price.code});
   }

   if(body.action==="sync"){
     if(!row?.provider_id)return reply({linked:false});
     if(row.checked_at&&Date.now()-Date.parse(row.checked_at)<5*60*1000)return reply({linked:true,cached:true,state:row.state,access_granted:row.access_granted});
     return reply({linked:true,...await syncRow(row)});
   }
   return reply({error:"invalid_action"},400);
 }catch(e){
   const message=e instanceof Error?e.message:"billing_unavailable";
   const known=["voucher_invalid","voucher_expired","voucher_not_applicable","voucher_already_used","voucher_limit_reached","voucher_discount_too_high","checkout_already_open"];
   if(known.includes(message))return reply({error:message},422);
   console.error("akilli-pay",message);return reply({error:"billing_unavailable"},503);
 }
});