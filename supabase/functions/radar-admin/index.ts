import {createClient} from "npm:@supabase/supabase-js@2.49.4";
import {getStatus} from "../_shared/akilli-pay.ts";

const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
const allowedPlans=new Set(["essencial","estrategico"]);
const allowedSubStatus=new Set(["trial","active","expired","cancelled","pending"]);
const allowedOppStatus=new Set(["open","closed","suspended","review","revoked"]);
const https=(value:any)=>{try{const u=new URL(String(value));return u.protocol==="https:"?u.href:null}catch{return null}};
const clean=(v:any,max=4000)=>String(v??"").trim().slice(0,max);
async function currentAdmin(req:Request){
 const token=req.headers.get("Authorization")?.replace(/^Bearer /i,"");
 if(!token)return null;
 const {data:{user},error}=await db.auth.getUser(token);if(error||!user)return null;
 const a=await db.from("admin_users").select("role,active").eq("user_id",user.id).maybeSingle();
 if(a.error||!a.data?.active)return null;
 return {user,role:a.data.role};
}
async function count(table:string,filter?:(q:any)=>any){
 let q=db.from(table).select("*",{count:"exact",head:true});if(filter)q=filter(q);const r=await q;if(r.error)throw r.error;return r.count||0;
}
async function listSubscriptions(){
 const {data:{users},error}=await db.auth.admin.listUsers({page:1,perPage:1000});if(error)throw error;
 const [profiles,subs,checkouts,invoices]=await Promise.all([
   db.from("profiles").select("user_id,full_name,organization"),
   db.from("subscriptions").select("*"),
   db.from("akilli_pay_checkouts").select("user_id,plan,provider_id,state,access_granted,payment_status,voucher_code,discount_cents,final_amount_cents,last_success_at,last_error"),
   db.from("billing_invoices").select("user_id,amount_cents,status,due_at,paid_at,provider_id").order("created_at",{ascending:false})
 ]);
 for(const x of [profiles,subs,checkouts,invoices])if(x.error)throw x.error;
 const by=(rows:any[],key="user_id")=>new Map(rows.map(x=>[x[key],x]));
 const p=by(profiles.data||[]),s=by(subs.data||[]),c=by(checkouts.data||[]);
 const latest=new Map<string,any>();for(const inv of invoices.data||[])if(!latest.has(inv.user_id))latest.set(inv.user_id,inv);
 return users.map(u=>({id:u.id,email:u.email,created_at:u.created_at,last_sign_in_at:u.last_sign_in_at,confirmed_at:u.email_confirmed_at,
   profile:p.get(u.id)||null,subscription:s.get(u.id)||null,checkout:c.get(u.id)||null,latest_invoice:latest.get(u.id)||null}));
}
async function syncProvider(userId:string){
 const q=await db.from("akilli_pay_checkouts").select("*").eq("user_id",userId).maybeSingle();if(q.error)throw q.error;
 const row=q.data;if(!row?.provider_id)throw new Error("provider_not_linked");
 const s=await getStatus(Number(row.provider_id),String(row.external_reference));
 const provider="akilli-pay:"+row.provider_id;
 if(s.access_granted===true){
   const u=await db.from("subscriptions").upsert({user_id:userId,plan:row.plan,status:"active",period:"monthly",provider_id:provider,access_until:null},{onConflict:"user_id"});if(u.error)throw u.error;
 }else{
   const current=await db.from("subscriptions").select("provider_id").eq("user_id",userId).maybeSingle();if(current.error)throw current.error;
   if(current.data?.provider_id===provider){
     const status=s.state==="cancelled"?"cancelled":(["open","awaiting_payment","proof_under_review"].includes(String(s.state))?"pending":"expired");
     const u=await db.from("subscriptions").update({status,access_until:new Date().toISOString()}).eq("user_id",userId);if(u.error)throw u.error;
   }
 }
 const li=s.latest_invoice;
 if(li?.id&&li.amount_cents!=null){
   const inv=await db.from("billing_invoices").upsert({
     user_id:userId,plan:row.plan,period:"monthly",amount_cents:Number(li.amount_cents),status:String(li.status)==="paid"?"paid":"pending",
     provider_id:"akilli-pay-invoice:"+li.id,due_at:li.due_date?new Date(String(li.due_date)+"T12:00:00Z").toISOString():new Date().toISOString(),
     paid_at:String(li.status)==="paid"?new Date().toISOString():null,original_amount_cents:Number(row.original_amount_cents??li.original_amount_cents??li.amount_cents),
     discount_cents:Number(row.discount_cents??0),voucher_state:row.voucher_id?"radar_voucher":(s.voucher_state??"normal"),
     payment_status:s.payment_status??null,provider_checked_at:new Date().toISOString()
   },{onConflict:"provider_id"});if(inv.error)throw inv.error;
 }
 if(row.voucher_id){
   const vr=await db.from("voucher_redemptions").update({status:s.access_granted===true?"redeemed":(["cancelled","expired","revoked"].includes(String(s.state))?"released":"reserved"),updated_at:new Date().toISOString()}).eq("checkout_reference",row.external_reference);if(vr.error)throw vr.error;
 }
 const up=await db.from("akilli_pay_checkouts").update({state:s.state,access_granted:s.access_granted,access_mode:s.access_mode??null,payment_confirmed:s.payment_confirmed??false,payment_status:s.payment_status??null,latest_invoice_id:li?.id??null,checked_at:new Date().toISOString(),last_success_at:new Date().toISOString(),last_error:null}).eq("user_id",userId);if(up.error)throw up.error;
 return {state:s.state,access_granted:s.access_granted,payment_status:s.payment_status??null};
}
function opportunityPayload(x:any){
 const precision=x.deadline_precision??"timestamp";
 if(!["timestamp","date","rolling","not_indicated"].includes(precision))throw new Error("invalid_deadline");
 const undated=precision==="rolling"||precision==="not_indicated";
 const deadline=x.deadline?new Date(x.deadline):null;
 if(undated?(x.deadline!=null||x.undated_open_verified!==true):(!deadline||!Number.isFinite(deadline.getTime())||deadline.getTime()<=Date.now()))
   throw new Error(undated?"undated_open_verification_required":"invalid_deadline");
 const official=https(x.official_url);if(!official)throw new Error("invalid_official_url");
 const application=x.application_url?https(x.application_url):null;if(x.application_url&&!application)throw new Error("invalid_application_url");
 const evidence=x.evidence_url?https(x.evidence_url):official;if(!evidence)throw new Error("invalid_official_url");
 const interests=Array.isArray(x.interests)?x.interests.map((v:any)=>clean(v,80)).filter(Boolean):[];
 if(!interests.length)throw new Error("interests_required");
 const opens=x.opens_at?new Date(x.opens_at):null;if(opens&&!Number.isFinite(opens.getTime()))throw new Error("invalid_opens_at");
 const status=opens&&opens.getTime()>Date.now()?"scheduled":"open";
 if(undated&&status!=="open")throw new Error("undated_open_verification_required");
 return {
   title:clean(x.title,500),institution:clean(x.institution,300),theme:clean(x.theme,300),interests,
   amount:x.amount==null||x.amount===""?null:Number(x.amount),amount_scope:clean(x.amount_scope,1000)||null,
   resource_type:clean(x.resource_type,120),counterpart:clean(x.counterpart,1000)||null,official_url:official,application_url:application,
   summary:clean(x.summary,5000)||null,eligibility:clean(x.eligibility,5000)||null,ict_requirement:clean(x.ict_requirement,2000)||null,
   geography:clean(x.geography,2000)||null,opens_at:opens?opens.toISOString():null,deadline:deadline?.toISOString()??null,status,
   verified_at:new Date().toISOString(),source_key:clean(x.source_key,500)||("manual:"+crypto.randomUUID()),evidence_url:evidence,
   deadline_precision:precision,
   proponent_types:Array.isArray(x.proponent_types)?x.proponent_types:null,partner_types:Array.isArray(x.partner_types)?x.partner_types:null,
   eligible_states:Array.isArray(x.eligible_states)?x.eligible_states:null,national_scope:typeof x.national_scope==="boolean"?x.national_scope:null,
   requires_cnpj:typeof x.requires_cnpj==="boolean"?x.requires_cnpj:null,requires_ict:typeof x.requires_ict==="boolean"?x.requires_ict:null,
   requires_counterpart:typeof x.requires_counterpart==="boolean"?x.requires_counterpart:null,eligible_stages:Array.isArray(x.eligible_stages)?x.eligible_stages:null,
   extra_requirements:clean(x.extra_requirements,5000)||null,territorial_scope:["national","state","municipal","regional","international","unknown"].includes(x.territorial_scope)?x.territorial_scope:"unknown",
   eligible_municipalities:Array.isArray(x.eligible_municipalities)?x.eligible_municipalities:null
 };
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 if(req.method!=="POST")return reply({error:"method_not_allowed"},405);
 const admin=await currentAdmin(req);if(!admin)return reply({error:"forbidden"},403);
 let body:any={};try{body=await req.json()}catch{return reply({error:"invalid_json"},400)}
 try{
   if(body.action==="me")return reply({admin:true,role:admin.role,email:admin.user.email});
   if(body.action==="dashboard"){
     const [users,active,trials,open,rejected,queued,vouchers]=await Promise.all([
       db.auth.admin.listUsers({page:1,perPage:1}).then(r=>{if(r.error)throw r.error;return r.data.total||r.data.users.length}),
       count("subscriptions",q=>q.eq("status","active")),count("subscriptions",q=>q.eq("status","trial")),
       count("opportunities",q=>q.eq("status","open")),count("radar_ingestion_queue",q=>q.eq("status","rejected").is("excluded_at",null)),
       count("radar_ingestion_queue",q=>q.is("excluded_at",null)),count("discount_vouchers",q=>q.eq("active",true))
     ]);
     return reply({users,active,trials,open,rejected,queued,vouchers});
   }
   if(body.action==="list-subscriptions")return reply({items:await listSubscriptions()});
   if(body.action==="sync-subscription")return reply({ok:true,result:await syncProvider(clean(body.user_id,60))});
   if(body.action==="extend-trial"){
     const uid=clean(body.user_id,60),days=Math.max(1,Math.min(90,Number(body.days)||7));
     const q=await db.from("subscriptions").select("*").eq("user_id",uid).maybeSingle();if(q.error)throw q.error;
     if(q.data?.provider_id)throw new Error("provider_managed");
     const base=q.data?.access_until&&Date.parse(q.data.access_until)>Date.now()?new Date(q.data.access_until):new Date();
     base.setUTCDate(base.getUTCDate()+days);
     const u=await db.from("subscriptions").upsert({user_id:uid,plan:q.data?.plan||"essencial",status:"trial",period:q.data?.period??null,access_until:base.toISOString(),provider_id:null},{onConflict:"user_id"});if(u.error)throw u.error;
     return reply({ok:true,access_until:base.toISOString()});
   }
   if(body.action==="set-local-subscription"){
     const uid=clean(body.user_id,60),plan=clean(body.plan,30),status=clean(body.status,30);
     if(!allowedPlans.has(plan)||!allowedSubStatus.has(status))throw new Error("invalid_subscription");
     const q=await db.from("subscriptions").select("*").eq("user_id",uid).maybeSingle();if(q.error)throw q.error;
     if(q.data?.provider_id)throw new Error("provider_managed");
     let access:any=body.access_until||null;
     if(["trial","active"].includes(status)&&!access)throw new Error("access_until_required");
     if(access){const d=new Date(access);if(!Number.isFinite(d.getTime()))throw new Error("invalid_access_until");access=d.toISOString()}
     const u=await db.from("subscriptions").upsert({user_id:uid,plan,status,period:"monthly",access_until:access,provider_id:null},{onConflict:"user_id"});if(u.error)throw u.error;
     return reply({ok:true});
   }
   if(body.action==="list-catalog"){
     const [queue,opps]=await Promise.all([
       db.from("radar_ingestion_queue").select("*").order("last_seen_at",{ascending:false}).limit(500),
       db.from("opportunities").select("*").order("created_at",{ascending:false}).limit(500)
     ]);if(queue.error)throw queue.error;if(opps.error)throw opps.error;
     return reply({queue:queue.data||[],opportunities:opps.data||[]});
   }
   if(body.action==="exclude-opportunity"){
     if(body.confirm!==true)throw new Error("confirmation_required");
     const url=body.url==null?null:clean(body.url,4000), id=body.id==null?null:clean(body.id,60);
     if((url==null)===(id==null)||(url!=null&&!https(url))||(id!=null&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))throw new Error("invalid_exclusion_target");
     const r=await db.rpc("radar_admin_exclude",{p_url:url,p_id:id,p_actor:admin.user.id});
     if(r.error)throw new Error(r.error.message);return reply(r.data);
   }
   if(body.action==="publish-candidate"){
     const url=https(body.url);if(!url)throw new Error("invalid_queue_url");
     const candidate=await db.from("radar_ingestion_queue").select("excluded_at").eq("url",url).maybeSingle();if(candidate.error)throw candidate.error;
     if(!candidate.data)throw new Error("candidate_not_found");
     if(candidate.data.excluded_at)throw new Error("opportunity_excluded_by_admin");
     const data=opportunityPayload(body.opportunity||{});
     if(!data.title||!data.institution||!data.theme||!data.resource_type)throw new Error("required_fields_missing");
     const saved=await db.from("opportunities").upsert(data,{onConflict:"source_key"}).select("id").single();if(saved.error)throw saved.error;
     const q=await db.from("radar_ingestion_queue").update({
       payload:data,evidence:[data.evidence_url],status:"published",reason:"Publicado manualmente pelo administrador",
       validated_at:new Date().toISOString(),approved_at:new Date().toISOString(),published_at:new Date().toISOString(),
       opportunity_id:saved.data.id,admin_notes:clean(body.notes,3000)||null,admin_action_by:admin.user.id,admin_action_at:new Date().toISOString()
     }).eq("url",url);if(q.error)throw q.error;
     return reply({ok:true,opportunity_id:saved.data.id});
   }
   if(body.action==="set-opportunity-status"){
     const status=clean(body.status,30);if(!allowedOppStatus.has(status))throw new Error("invalid_status");
     const id=clean(body.id,60);
     const existing=await db.from("opportunities").select("excluded_at").eq("id",id).maybeSingle();if(existing.error)throw existing.error;
     if(!existing.data)throw new Error("opportunity_not_found");if(existing.data.excluded_at)throw new Error("opportunity_excluded_by_admin");
     if(status==="open"){const row=await db.from("opportunities").select("deadline,deadline_precision,status").eq("id",id).maybeSingle();if(row.error)throw row.error;if(row.data?.deadline==null&&row.data?.status!=="open")throw new Error("undated_open_verification_required");}
     const u=await db.from("opportunities").update({status}).eq("id",id);if(u.error)throw u.error;return reply({ok:true});
   }
   if(body.action==="list-vouchers"){
     const [v,r]=await Promise.all([db.from("discount_vouchers").select("*").order("created_at",{ascending:false}),db.from("voucher_redemptions").select("*").order("created_at",{ascending:false})]);
     if(v.error)throw v.error;if(r.error)throw r.error;return reply({vouchers:v.data||[],redemptions:r.data||[]});
   }
   if(body.action==="create-voucher"){
     const code=clean(body.code,32).toUpperCase(),type=clean(body.discount_type,20),value=Number(body.discount_value);
     const plans=Array.isArray(body.applicable_plans)?body.applicable_plans.filter((x:any)=>allowedPlans.has(x)):[];
     if(!/^[A-Z0-9_-]{3,32}$/.test(code)||!["percent","fixed"].includes(type)||!Number.isFinite(value)||value<=0||!plans.length)throw new Error("invalid_voucher");
     if(type==="percent"&&value>99)throw new Error("invalid_voucher");
     const starts=body.starts_at?new Date(body.starts_at):new Date(),expires=body.expires_at?new Date(body.expires_at):null;
     if(!Number.isFinite(starts.getTime())||(expires&&!Number.isFinite(expires.getTime())))throw new Error("invalid_dates");
     const ins=await db.from("discount_vouchers").insert({code,description:clean(body.description,1000)||null,discount_type:type,discount_value:value,
       applicable_plans:plans,max_redemptions:body.max_redemptions?Number(body.max_redemptions):null,starts_at:starts.toISOString(),
       expires_at:expires?expires.toISOString():null,active:body.active!==false,created_by:admin.user.id}).select("*").single();
     if(ins.error)throw ins.error;return reply({ok:true,voucher:ins.data});
   }
   if(body.action==="update-voucher"){
     const id=clean(body.id,60);const patch:any={updated_at:new Date().toISOString()};
     for(const k of ["description","active","max_redemptions"]){if(k in body)patch[k]=body[k]}
     if("expires_at" in body){patch.expires_at=body.expires_at?new Date(body.expires_at).toISOString():null}
     if("starts_at" in body){patch.starts_at=new Date(body.starts_at).toISOString()}
     const u=await db.from("discount_vouchers").update(patch).eq("id",id).select("*").single();if(u.error)throw u.error;return reply({ok:true,voucher:u.data});
   }
   return reply({error:"invalid_action"},400);
 }catch(e){
   const message=e instanceof Error?e.message:"admin_error";
   const bad=["provider_not_linked","provider_managed","invalid_subscription","access_until_required","invalid_access_until","invalid_queue_url","invalid_deadline","undated_open_verification_required","invalid_official_url","invalid_application_url","interests_required","invalid_opens_at","required_fields_missing","invalid_status","invalid_voucher","invalid_dates"];
   if(bad.includes(message))return reply({error:message},422);
   console.error("radar-admin",message);return reply({error:"admin_error"},500);
 }
});