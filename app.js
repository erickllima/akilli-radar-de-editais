import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.4';
const db=createClient('https://rsikhxobeadkersjrzlg.supabase.co','sb_publishable_8v67ZLA2SZAFkus8eastTQ_wHsvZf4b');
const AUTH_REDIRECT=location.origin==='https://akillibrasil.com'?'https://akillibrasil.com/radardeeditais/':'https://akilli-radar-de-editais.vercel.app/';
import {areas} from './interests.js';
const plans=[['essencial','Radar Essencial','Receba editais para um projeto, com prazos e links oficiais.','Editais personalizados'],['estrategico','Radar Estratégico','Receba oportunidades para mais de um projeto, com score e análise de elegibilidade por projeto.','Mais inteligência'],['submissao','Submissão e acompanhamento','Para proposta pronta: envio e acompanhamento até o resultado.','Sob demanda'],['redacao','Redação de proposta','Para projeto definido e documentado: redação aderente ao edital.','Sob demanda'],['redacao_completa','Redação, submissão e acompanhamento','Para projeto pronto: elaboração da candidatura e condução do processo.','Sob demanda'],['integral','Desenvolvimento, submissão e acompanhamento','Da ideia conceitual ao projeto, proposta, submissão e resultado.','Sob demanda']];
const $=id=>document.getElementById(id);let user,profile,subscription,projectCapacity=null,items=[],saved=new Set(),savedOnly=false,pending=null,recovery=false,pendingCheckoutPlan=null;let scores=new Map(),activeFilter='all',scoreFailed=false;const expanded=new Set();const radarIcons={"radar":"<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><circle cx=\"12\" cy=\"12\" r=\"5\"/><path d=\"M12 12l6-6\"/></svg>","target":"<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><circle cx=\"12\" cy=\"12\" r=\"5\"/><circle cx=\"12\" cy=\"12\" r=\"1\"/></svg>","clock":"<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/></svg>","bookmark":"<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M6 4h12v16l-6-4-6 4z\"/></svg>","building":"<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m3 9 9-6 9 6M5 10v8m5-8v8m4-8v8m5-8v8M3 21h18\"/></svg>","coin":"<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 6v12m3-9h-4a2 2 0 0 0 0 4h2a2 2 0 0 1 0 4H9\"/></svg>","rocket":"<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m12 15-3-3 3-5c3-4 8-4 8-4s0 5-4 8l-5 3m-2-2-4 1-2 4 6-1m3-1-1 6 4-2 1-4\"/></svg>","chevron":"<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m6 9 6 6 6-6\"/></svg>","settings":"<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2\"/></svg>","card":"<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2\"/><path d=\"M3 10h18M7 15h3\"/></svg>","exit":"<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M10 4H4v16h6m4-12 4 4-4 4m-5-4h9\"/></svg>","search":"<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"10\" cy=\"10\" r=\"6\"/><path d=\"m15 15 5 5\"/></svg>","award":"<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"9\" r=\"6\"/><path d=\"m8 14-2 7 6-3 6 3-2-7\"/></svg>","info":"<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 11v5m0-8v.1\"/></svg>"};const activeAccess=()=>subscription?.status==='active'&&(!subscription.access_until||new Date(subscription.access_until)>new Date());const strategic=()=>projectCapacity?.admin===true||(subscription?.plan==='estrategico'&&activeAccess());try{pending=JSON.parse(sessionStorage.getItem('radar-plan')||'null')}catch{}
function node(tag,text,cls){const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e}
function notice(t){$('notice').textContent=t}
function fail(e){notice(e?.message||String(e))}
function period(){return $('billing').hidden?document.querySelector('input[name=period]:checked')?.value||'monthly':$('billingPeriod').value}
async function loadInvoices(){const r=await db.from('billing_invoices').select('id,plan,period,amount_cents,status,checkout_url,due_at').order('due_at',{ascending:false});if(r.error)throw r.error;const t=$('invoices');t.replaceChildren();if(!r.data.length){t.append(node('p','Nenhuma cobrança emitida.'));return}const labels={pending:'Pendente',issued:'Emitida',paid:'Paga',cancelled:'Cancelada',overdue:'Vencida',waived:'Isenta por voucher'};for(const inv of r.data){const c=node('article',null,'opportunity');const due=inv.due_at?' · vencimento '+new Date(inv.due_at).toLocaleDateString('pt-BR'):' ';c.append(node('h3',plans.find(p=>p[0]===inv.plan)?.[1]||inv.plan),node('p',(inv.amount_cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})+' · '+(labels[inv.status]||inv.status)+due));if(['issued','overdue'].includes(inv.status)){const a=link('Pagar via Akilli Pay',inv.checkout_url);if(a)c.append(a)}t.append(c)}}
const planFeatures={
essencial:['1 projeto por conta','Editais personalizados por interesses cadastrados','Consulta de editais e prazos','Links oficiais e oportunidades salvas no SaaS'],
estrategico:['Vários projetos na mesma conta','Editais e salvos por projeto','Score de aderência estratégica','Leitura preliminar de elegibilidade e priorização'],
submissao:['Conferência e submissão da proposta pronta','Acompanhamento até o resultado'],
redacao:['Leitura do edital e análise do projeto documentado','Redação e entrega da proposta para submissão pelo cliente'],
redacao_completa:['Redação aderente ao edital e submissão','Acompanhamento da candidatura até o resultado'],
integral:['Desenvolvimento do projeto a partir da ideia','Redação, submissão e acompanhamento até o resultado']};

const promoEndsAt=Date.parse('2027-01-01T03:00:00Z'); // 01/01 à 0h em Recife
const campaignPrices={essencial:{regular:200,offer:99},estrategico:{regular:249,offer:149}};
function displayPlanPrice(plan, now=Date.now()){
 const {regular,offer}=campaignPrices[plan];
 return now<promoEndsAt ? {amount:offer,regular,active:true} : {amount:regular,regular,active:false};
}
function drawPlans(target){for(const [index,[id,title,desc,tag]] of plans.entries()){
const c=node('article',null,'plan'+(id==='estrategico'?' featured':'')+(index>1?' service-card':''));
const top=node('div',null,'plan-top');top.append(node('small',tag,'plan-tag'),node('span',String(index+1).padStart(2,'0'),'plan-index'));c.append(top,node('h3',title),node('p',desc,'plan-description'));
if(index<2){
const price=node('div',null,'plan-price');
const offer=displayPlanPrice(id);
price.append(node('strong','R$ '+offer.amount),node('span',offer.active ? 'por mês nas 3 primeiras mensalidades' : 'por mês'));
if(offer.active)price.append(node('small','Da 4ª mensalidade em diante: R$ '+offer.regular+'/mês.','plan-description'));
c.append(price);
}
const features=node('ul',null,'plan-features');for(const text of planFeatures[id])features.append(node('li',text));c.append(features);
if(index>1){
const b=node('a','Solicitar contratação','secondary service-cta');
const message='Olá! Gostaria de solicitar uma proposta comercial da Akilli Advisory para o serviço: '+title+'.';
b.href='https://wa.me/5581998988498?text='+encodeURIComponent(message);
b.target='_blank';
b.rel='noopener noreferrer';
b.setAttribute('aria-label','Solicitar contratação por WhatsApp: '+title);
c.append(b);
}else{
const a=node('a',id==='essencial'?'Assinar Essencial':'Assinar Estratégico',(id==='estrategico'?'secondary primary':'secondary')+' plan-subscribe');
a.href='#';
a.onclick=e=>{e.preventDefault();requestPlan(id,'monthly').catch(fail)};
a.setAttribute('aria-label','Assinar '+title+' pelo Akilli Pay');
c.append(a);
}
const container=target==='plans'&&index>1?'servicePlans':target;$(container).append(c);
}}
if(Date.now()<promoEndsAt)$('periodNote').textContent='Oferta para novas assinaturas até 31/12/2026, às 23h59 (horário de Recife).';
drawPlans('plans');drawPlans('billingPlans');
for(const area of areas){const l=node('label');const c=node('input');c.type='checkbox';c.name='interests';c.value=area;l.append(c,document.createTextNode(area));$('interests').append(l)}
function view(id){if(id==='dashboard'&&!profile)id='profile';if(id!=='profile'&&creating)fillProfile();projectBar(id);for(const x of ['profile','dashboard','billing','feedback'])$(x).hidden=x!==id;for(const n of ['showRadar','showProfile','showSaved','showBilling','showFeedback'])$(n).removeAttribute('aria-current');$((id==='dashboard'?(savedOnly?'showSaved':'showRadar'):id==='profile'?'showProfile':id==='feedback'?'showFeedback':'showBilling')).setAttribute('aria-current','page')}
async function load(){const {data:{session}}=await db.auth.getSession();user=session?.user; $('landing').hidden=!!user;$('app').hidden=!user;$('login').hidden=!!user;document.body.classList.toggle('signed-in',!!user);projectCapacity=null;if(!user||recovery)return;db.functions.invoke('radar-admin',{body:{action:'me'}}).then(r=>{$('adminLink').hidden=!!r.error||!r.data?.admin}).catch(()=>{$('adminLink').hidden=true});const p=await db.from('profiles').select('*').eq('user_id',user.id).maybeSingle();if(p.error)throw p.error;profile=p.data;await db.functions.invoke('akilli-pay',{body:{action:'sync'}}).catch(()=>{});const s=await db.from('subscriptions').select('*').eq('user_id',user.id).maybeSingle();if(s.error)throw s.error;subscription=s.data;await refreshProjectCapacity();await getProjects(p.data);$('org').textContent=profile?.organization||'Nova organização';$('billingStatus').textContent=subscription?'Plano '+(plans.find(p=>p[0]===subscription.plan)?.[1]||subscription.plan)+' · '+({active:'Ativo',trial:'Em teste',expired:'Expirado',cancelled:'Cancelado',pending:'Pendente'}[subscription.status]||subscription.status)+(subscription.access_until?' · acesso até '+new Date(subscription.access_until).toLocaleDateString('pt-BR'):' · acesso ativo'):'Sem assinatura';$('access').textContent=$('billingStatus').textContent;$('upgrade').hidden=strategic();$('showProfile').querySelector('span').textContent=strategic()?'Meus projetos':'Configurar interesses';$('strategicMetric').hidden=!strategic();$('highFilter').hidden=!strategic();$('scoreSort').hidden=!strategic();$('scoreSort').disabled=!strategic();$('radarSort').value=strategic()?'score':'deadline';if(!profile){view('profile');return}resetRadar();view('dashboard');$('geoCity').disabled=!$('geoUF').value;$('geoIncludeNational').disabled=!$('geoUF').value;$('geoIncludeUnknown').disabled=!$('geoUF').value;$('geoHint').textContent='Nenhum recorte territorial obrigatório; selecione uma UF se desejar.';await refresh();if(pending){const choice=pending;pending=null;sessionStorage.removeItem('radar-plan');await requestPlan(choice.plan,choice.period)}}
async function readAll(makeQuery){const rows=[];const size=500;for(let start=0;;start+=size){const r=await makeQuery().range(start,start+size-1);if(r.error)throw r.error;rows.push(...r.data);if(r.data.length<size)return rows;}}
let projects=[],projectId='',creating=false,refreshVersion=0;
const selectionKey=()=> 'radar-project:'+user.id;
function remember(id){
 projectId=id;
 try{localStorage.setItem(selectionKey(),id)}catch{}
}
function fillProfile(){
 creating=false;
 $('profileForm').reset();
 $('projectError').textContent='';
 $('profileTitle').textContent=profile?'Editar projeto':'Configure seu primeiro projeto';
 $('cancelProject').hidden=!profile;
 if(!profile)return;
 for(const [k,v] of Object.entries(profile)){const f=$('profileForm').elements.namedItem(k);if(f&&!['interests','resource_preferences'].includes(k))f.value=v??''}document.querySelectorAll('[name=interests]').forEach(c=>c.checked=profile.interests.includes(c.value));document.querySelectorAll('[name=resource_preferences]').forEach(c=>c.checked=(profile.resource_preferences||[]).includes(c.value));$('preferredFilter').hidden=!(profile.resource_preferences||[]).length;const complete=['has_cnpj','has_ict_partner','accepts_counterpart','project_stage'].filter(k=>profile[k]!==null&&profile[k]!==undefined&&profile[k]!=='').length;$('profileNudge').hidden=!strategic()||complete===4;$('profileProgress').textContent=complete+' de 4 informações de capacidade preenchidas. Dados ausentes limitam a análise.';
}
async function refreshProjectCapacity(){
 try{const r=await db.rpc('radar_project_capacity');if(r.error)throw r.error;projectCapacity=r.data;}
 catch{projectCapacity=null;notice('Não foi possível confirmar o limite de projetos. Recarregue a página para adicionar projetos.')}
}
function projectQuota(capacity,loaded){
 if(!capacity)return {add:false,label:'Limite indisponível',block:'Recarregue a página para confirmar o limite de projetos.'};
 const count=Math.max(capacity.count||0,loaded);
 if(capacity.admin===true&&capacity.limit===null)return {add:true,label:count+' '+(count===1?'projeto':'projetos')+' · Sem limite',block:''};
 const limit=capacity.limit;
 return {add:count<limit,label:count+' de '+limit+' '+(limit===1?'projeto':'projetos'),block:count>=limit?(limit===1?'O Essencial inclui apenas o projeto principal.':'Limite de 5 projetos atingido, incluindo o principal. Você pode editar seus projetos existentes.'):'',};
}
function projectBar(id){
 const allowed=strategic(), show=id==='profile'||id==='dashboard';
 $('projectBar').hidden=!show;
 const quota=projectQuota(projectCapacity,projects.length);
 $('projectCount').textContent=quota.label;
 $('projectTools').hidden=!allowed||!projects.length||creating;
 $('addProject').disabled=!quota.add;
 $('addProject').title=quota.block||'Adicionar projeto';
 $('projectOffer').hidden=allowed||id!=='profile';
 $('projectOffer').querySelector('strong').textContent=subscription?.plan==='essencial'?'Radar Essencial · 1 projeto':'Um projeto por conta no Essencial';
 $('projectState').textContent=creating?'Defina os interesses do novo projeto. O projeto atual será mantido.':allowed?(quota.block||(projects.length?'Os editais, as notas de aderência e os salvos são do projeto selecionado.':'Salve o primeiro projeto para adicionar outros.')):'';
 $('editProject').hidden=id==='profile';
}
async function getProjects(primary){
 projects=primary?[primary]:[];
 let selected='';
 if(strategic()&&primary){
  try{selected=localStorage.getItem(selectionKey())||''}catch{}
  try{projects.push(...await readAll(()=>db.from('radar_projects').select('*').eq('user_id',user.id).order('created_at').order('id')))}
  catch{notice('Não foi possível carregar os projetos adicionais. Recarregue a página.')}
 }
 const picker=$('projectPicker');
 picker.replaceChildren(...projects.map(p=>new Option(p.organization+(p.id?'':' · Principal'),p.id||'')));
 profile=projects.find(p=>p.id===selected)||primary;
 projectId=profile?.id||'';
 picker.value=projectId;
 fillProfile();
}
function resetRadar(){
 ++refreshVersion;
 expanded.clear();items=[];saved=new Set();scores=new Map();scoreFailed=false;
 $('search').value='';$('deadlineFilter').value='all';$('results').replaceChildren();$('radarSort').value=strategic()?'score':'deadline';
 $('geoClear').click();setRadarFilter('all');
}
function editCurrent(){fillProfile();view('profile')}
$('editProject').onclick=editCurrent;
$('compareProjects').onclick=()=>$('showBilling').click();
$('cancelProject').onclick=()=>{fillProfile();view('dashboard')};
$('addProject').onclick=()=>{
 const quota=projectQuota(projectCapacity,projects.length);
 if(!strategic()||!profile||!quota.add){if(quota.block)notice(quota.block);return;}
 creating=true;
 $('profileForm').reset();
 $('profileForm').elements.full_name.value=profile.full_name;
 $('profileTitle').textContent='Novo projeto';
 $('cancelProject').hidden=false;
 $('projectError').textContent='';
 view('profile');
 $('profileForm').elements.organization.focus();
};
$('projectPicker').onchange=async e=>{
 const next=projects.find(p=>(p.id||'')===e.target.value);
 if(!next||!strategic()){await load().catch(fail);return}
 remember(next.id||'');profile=next;
 $('org').textContent=profile.organization;
 fillProfile();resetRadar();view('dashboard');
 try{await refresh()}catch(err){$('results').textContent='Não foi possível carregar os editais. Recarregue a página.';fail(err)}
};
async function refresh(){
 const request=++refreshVersion,id=projectId;
 if(!profile)return;
 const tags=profile.interests;
 
 const query=()=>db.from('opportunities').select('*').filter('interests','ov','{'+tags.map(t=>JSON.stringify(t)).join(',')+'}').order('deadline').order('id');
 const bookmarks=()=>id?db.from('radar_project_saved').select('opportunity_id').eq('project_id',id):db.from('saved_opportunities').select('opportunity_id').eq('user_id',user.id);
 let failed=false;
 const [catalog,records,results]=await Promise.all([
  readAll(query),readAll(()=>bookmarks().order('opportunity_id')),
  strategic()?readAll(()=>db.rpc('radar_project_scores',{p_project_id:id||null}).order('score',{ascending:false}).order('opportunity_id')).catch(()=>{failed=true;return []}):[]
 ]);
 if(request!==refreshVersion||id!==projectId)return;
 items=catalog.filter(x=>x.interests.some(t=>tags.includes(t)));
 saved=new Set(records.map(x=>x.opportunity_id));
 scores=new Map(results.map(x=>[x.opportunity_id,x]));scoreFailed=failed;render();
}

function link(label,url){if(!url)return null;try{const u=new URL(url);if(u.protocol!=='https:'&&u.protocol!=='http:')return null;const a=node('a',label);a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';return a}catch{return null}}
function icon(name){const el=node('span',null,'radar-icon');el.innerHTML=radarIcons[name]||radarIcons.info;return el}
// The resource label describes the actual benefit, not the organizer or theme.
function category(x){
 const t=normalizeGeo(x.resource_type);
 if(/contratacao publica/.test(t))return 'contratacao';
 if(/premiacao/.test(t))return 'premiacao';
 if(/nao (?:ha |e |inclui )?(?:subvencao|repasse|aporte)|sem (?:subvencao|repasse|aporte)/.test(t))return /programa|incubacao|aceleracao|mentoria|capacitacao/.test(t)?'programa':'outro';
 if(/subvencao|\bbolsas?\b|cofinanciamento|\bfomento\b|auxilio a pesquisa/.test(t))return 'fomento';
 if(/financiamento|credito (?:assistido|reembolsavel)/.test(t))return 'financiamento';
 if(/\bprograma\b|incubacao|aceleracao|mentoria|capacitacao|apoio tecnico|acesso a mercado|validacao assistida|piloto sem repasse/.test(t))return 'programa';
 return 'outro';
}
function resourceInfo(x){return ({contratacao:['building','blue'],premiacao:['award','purple'],fomento:['coin','green'],financiamento:['coin','green'],programa:['rocket','orange'],outro:['info','orange']})[category(x)]}
function matchesResourceFilter(filter,x){
 const type=category(x);
 if(filter==='support')return type==='programa';
 if(filter==='funding')return type==='fomento'||type==='financiamento';
 if(filter==='public')return type==='contratacao';
 return true;
}
function deadlineMode(x){return x.deadline_precision==='rolling'?'rolling':x.deadline_precision==='not_indicated'?'not_indicated':'fixed'}
function deadlineLabel(x){return deadlineMode(x)==='rolling'?'Fluxo contínuo':'Data não indicada'}
function deadlineTime(x){return x.deadline?Date.parse(x.deadline):NaN}
function deadlineOpen(x,now=Date.now()){return deadlineMode(x)!=='fixed'?x.deadline===null:deadlineTime(x)>now}
function deadlineUrgent(x,now=Date.now()){const d=deadlineTime(x)-now;return deadlineMode(x)==='fixed'&&d>0&&d<=7*86400000}
function compareDeadlines(a,b){const aTime=deadlineTime(a),bTime=deadlineTime(b);if(Number.isFinite(aTime)&&Number.isFinite(bTime))return aTime-bTime;if(Number.isFinite(aTime))return -1;if(Number.isFinite(bTime))return 1;return Number(deadlineMode(a)!=='rolling')-Number(deadlineMode(b)!=='rolling')}
function dateText(x){return Number.isFinite(deadlineTime(x))?new Date(x.deadline).toLocaleDateString('pt-BR',{timeZone:'America/Recife'}):deadlineLabel(x)}
function deadlineText(x){if(!Number.isFinite(deadlineTime(x)))return deadlineLabel(x);return x.deadline_precision==='date'?dateText(x)+' · horário não confirmado':new Date(x.deadline).toLocaleString('pt-BR',{timeZone:'America/Recife',dateStyle:'short',timeStyle:'short'})}
function amountText(x){return x.amount!=null?Number(x.amount).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):x.amount_scope?'Ver condições':'Não informado'}
function chip(label,tone='neutral',ic){const c=node('span',null,'radar-chip '+tone);if(ic)c.append(icon(ic));c.append(document.createTextNode(label));return c}
function tone(s){return s.score>=80?'green':s.score>=60?'blue':s.score>=40?'amber':'muted'}
function field(target,label,value){const d=node('div',null,'detail-field');d.append(node('strong',label),node('p',value||'Não confirmado'));target.append(d)}

const RADAR_PAGE_SIZE=20;let radarPage=1;
const scopeNames={national:'Nacional',state:'Estadual',municipal:'Municipal',regional:'Regional / interestadual',international:'Internacional',unknown:'Abrangência a confirmar'};
function normalizeGeo(v){return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase()}
function geoScopeOf(x){return x.national_scope===true?'national':x.territorial_scope||((x.eligible_municipalities||[]).length?'municipal':(x.eligible_states||[]).length===1?'state':(x.eligible_states||[]).length>1?'regional':'unknown')}
function geoLabel(x){return scopeNames[geoScopeOf(x)]||scopeNames.unknown}
function geoMatches(x,f){
 const scope=geoScopeOf(x);if(f.scope!=='all'&&scope!==f.scope)return false;
 if(!f.uf)return true;
 if(scope==='national')return f.includeNational||f.scope==='national';
 const states=(x.eligible_states||[]).map(v=>String(v).trim().toUpperCase());
 const municipalities=(x.eligible_municipalities||[]).map(v=>{const parts=String(v).split('/');return {city:normalizeGeo(parts.slice(0,-1).join('/')),uf:(parts.at(-1)||'').trim().toUpperCase()}});
 if(municipalities.length){const eligible=municipalities.filter(m=>m.uf===f.uf);if(!eligible.length)return false;return !f.city||eligible.some(m=>m.city===normalizeGeo(f.city));}
 if(states.length)return states.includes(f.uf);
 return f.includeUnknown;
}
function geoCurrent(){return {scope:$('geoScope').value,uf:$('geoUF').value,city:$('geoCity').value.trim(),includeNational:$('geoIncludeNational').checked,includeUnknown:$('geoIncludeUnknown').checked}}
function updateGeo(){const f=geoCurrent();$('geoCity').disabled=!f.uf;$('geoIncludeNational').disabled=!f.uf;$('geoIncludeUnknown').disabled=!f.uf;$('geoHint').textContent=f.uf?'Mostrando territórios confirmados para '+(f.city?f.city+'/'+f.uf:f.uf)+(f.includeNational?' e chamadas nacionais':'')+(f.includeUnknown?', incluindo abrangência a confirmar.':'.'):'Nenhum recorte de UF aplicado; chamadas com abrangência não confirmada continuam visíveis.';radarPage=1;render()}
for(const id of ['geoScope','geoUF','geoIncludeNational','geoIncludeUnknown'])$(id).addEventListener('change',()=>{if(id==='geoUF')$('geoCity').value='';updateGeo()});$('geoCity').addEventListener('input',updateGeo);$('geoClear').onclick=()=>{$('geoScope').value='all';$('geoUF').value='';$('geoCity').value='';$('geoIncludeNational').checked=true;$('geoIncludeUnknown').checked=false;updateGeo()};$('geoMyLocation').onclick=()=>{$('geoScope').value='all';$('geoUF').value=String(profile?.uf||'').trim().toUpperCase();$('geoCity').value=$('geoUF').value?String(profile?.city||'').trim():'';updateGeo();if(!$('geoUF').value)$('geoHint').textContent='Informe a UF em Configurar interesses para usar este atalho.'};
$('radarPrev').onclick=()=>{radarPage=Math.max(1,radarPage-1);render();$('resultCount').scrollIntoView({block:'nearest'})};$('radarNext').onclick=()=>{radarPage++;render();$('resultCount').scrollIntoView({block:'nearest'})};

function render(){
 const target=$('results');target.replaceChildren();const now=Date.now();const base=items.filter(x=>deadlineOpen(x,now));const high=x=>scores.has(x.id)&&scores.get(x.id).score>=80;const urgent=x=>deadlineUrgent(x,now);
 $('metricTotal').textContent=base.length;$('metricUrgent').textContent=base.filter(urgent).length;$('metricSaved').textContent=base.filter(x=>saved.has(x.id)).length;$('metricHigh').textContent=scoreFailed?'—':base.filter(high).length;
 $('radarTitle').textContent=savedOnly?'Suas oportunidades salvas':'Seu radar de oportunidades';$('scoreNotice').hidden=!strategic();$('scoreNotice').textContent=scoreFailed?'Análise estratégica temporariamente indisponível. Os editais continuam disponíveis.':'Score indicativo de 0 a 100, baseado nos dados disponíveis. Não representa probabilidade de aprovação.';
 const term=$('search').value.toLowerCase().trim();const geo=geoCurrent();const prazo=$('deadlineFilter').value;const list=base.filter(x=>(prazo==='all'||deadlineMode(x)===prazo)&&geoMatches(x,geo)&&(!savedOnly||saved.has(x.id))&&[x.title,x.theme,x.institution,x.resource_type,...x.interests].join(' ').toLowerCase().includes(term)&&matchesResourceFilter(activeFilter,x)&&({high:strategic()&&high(x),urgent:urgent(x),preferred:(profile?.resource_preferences||[]).includes(category(x))}[activeFilter]??true));
 list.sort((a,b)=>{if(strategic()&&$('radarSort').value==='score'){const d=(scores.get(b.id)?.score??-1)-(scores.get(a.id)?.score??-1);if(d)return d}return compareDeadlines(a,b)});
 const pages=Math.max(1,Math.ceil(list.length/RADAR_PAGE_SIZE));radarPage=Math.max(1,Math.min(radarPage,pages));$('radarPages').hidden=pages<=1;$('radarPrev').disabled=radarPage===1;$('radarNext').disabled=radarPage===pages;$('radarPageInfo').textContent='Página '+radarPage+' de '+pages;$('resultCount').textContent=(list.length===1?'1 oportunidade encontrada':list.length+' oportunidades encontradas')+(pages>1?' · página '+radarPage+' de '+pages:'');if(!list.length){const empty=node('div',null,'radar-empty');empty.append(icon('radar'),node('h3','Nenhuma oportunidade neste filtro'),node('p','Experimente outra busca ou ajuste seus interesses.'));target.append(empty);return}
 for(const x of list.slice((radarPage-1)*RADAR_PAGE_SIZE,radarPage*RADAR_PAGE_SIZE)){const s=strategic()?scores.get(x.id):null;const [ic,color]=resourceInfo(x);const support=category(x)==='programa';const matched=x.interests.filter(a=>profile.interests.includes(a));const card=node('details',null,'radar-card '+color);card.open=expanded.has(x.id);card.addEventListener('toggle',()=>{if(card.open)expanded.add(x.id);else expanded.delete(x.id)});
 const header=node('summary',null,'radar-card-head');const mark=node('span',null,'card-type '+color);mark.append(icon(ic));const main=node('div',null,'radar-card-main');main.append(node('span',x.institution,'radar-institution'),node('h3',x.title));const tags=node('div',null,'radar-chips');tags.append(chip(support?'Programa de apoio':x.resource_type,color),chip(geoLabel(x),'neutral'));if(urgent(x))tags.append(chip('Prazo curto','amber','clock'));else if(deadlineMode(x)!=='fixed')tags.append(chip(deadlineLabel(x),deadlineMode(x)==='rolling'?'blue':'neutral','clock'));if(saved.has(x.id))tags.append(chip('Salvo','blue','bookmark'));main.append(tags);
 const meta=node('div',null,'radar-card-meta');for(const [label,value,sub] of [['Prazo',dateText(x)],support?['Benefício',x.resource_type]:['Valor divulgado',amountText(x),x.amount!=null?x.amount_scope:null]]){const e=node('div');e.append(node('span',label),node('strong',value));if(sub)e.append(node('small',sub));meta.append(e)}
 const tail=node('div',null,'radar-tail');if(s){const n=node('div',null,'score-display '+tone(s));n.append(node('strong',String(s.score)),node('span','/100'),node('small',s.band));n.setAttribute('aria-label','Score '+s.score+' de 100, '+s.band);tail.append(n)}const ex=node('span',null,'expand-label');ex.append(node('span','Detalhes'),icon('chevron'));tail.append(ex);header.append(mark,main,meta,tail);card.append(header);
 const body=node('div',null,'radar-card-body');const related=node('div',null,'related-block');related.append(node('strong','Seus interesses relacionados'));const rt=node('div',null,'radar-chips');for(const m of matched)rt.append(chip(m));related.append(rt);body.append(related);
 if(s){const advice=node('section',null,'strategic-advice '+tone(s));const label=node('div',null,'advice-title');label.append(icon('target'),node('strong','Leitura estratégica · '+s.decision));advice.append(label,node('p','Cobertura dos critérios avaliáveis: '+s.coverage+'%.'));const progress=node('progress');progress.max=100;progress.value=s.coverage;progress.setAttribute('aria-label','Cobertura dos critérios');advice.append(progress);const reasons=node('ul');for(const r of s.reasons||[])reasons.append(node('li',r));advice.append(reasons,node('p',s.decision==='Incompatibilidade identificada'?'Não priorize candidatura direta sem confirmar ou resolver a incompatibilidade.':s.decision==='Depende de parceria ou adequação'?'Mapeie parceiros e ajustes necessários antes de preparar uma proposta.':s.decision==='Requisitos a confirmar'?'Valide os requisitos pendentes no regulamento antes de investir na candidatura.':'Avalie os requisitos completos e prepare a candidatura.','recommendation'));body.append(advice)}
 const grid=node('div',null,'radar-detail-grid');for(const [l,v] of [[support?'O que o programa oferece':'Resumo',x.summary],['Tema',x.theme],['Elegibilidade / público-alvo',x.eligibility],[support?'Custo ou contrapartida':'Contrapartida',x.counterpart],['Vínculo com ICT',x.ict_requirement],['Abrangência informada',x.geography],['Abrangência elegível',geoLabel(x)],['UFs elegíveis',x.national_scope===true?'Todas as UFs':(x.eligible_states||[]).join(', ')||null],['Municípios elegíveis',(x.eligible_municipalities||[]).join(', ')||null],['Prazo de inscrição',deadlineText(x)],[support?'Condições do apoio':'Valor e escopo',x.amount!=null?amountText(x)+' · '+(x.amount_scope||'Escopo não informado'):x.amount_scope]])field(grid,l,v);body.append(grid);
 const actions=node('div',null,'radar-card-actions');const save=node('button',null,'secondary');save.type='button';save.append(icon('bookmark'),document.createTextNode(saved.has(x.id)?'Remover dos salvos':'Salvar oportunidade'));save.onclick=async()=>{save.disabled=true;try{const table=projectId?'radar_project_saved':'saved_opportunities';const keys=projectId?{project_id:projectId,opportunity_id:x.id}:{user_id:user.id,opportunity_id:x.id};const r=saved.has(x.id)?await db.from(table).delete().match(keys):await db.from(table).insert(keys);if(r.error)throw r.error;await refresh()}catch(e){fail(e);save.disabled=false}};actions.append(save);
 for(const [l,u,cl] of [[support?'Ver chamada oficial':'Ver edital oficial',x.official_url,'secondary'],['Ir para inscrição',x.application_url,'primary']]){const a=link(l,u);if(a){a.className=cl+' radar-action-link';actions.append(a)}}body.append(actions);card.append(body);target.append(card);
 }
}
function setRadarFilter(value){radarPage=1;activeFilter=value;document.querySelectorAll('#radarFilters button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===value)));render()}
$('radarFilters').addEventListener('click',e=>{const b=e.target.closest('button[data-filter]');if(b)setRadarFilter(b.dataset.filter)});$('radarSort').onchange=$('deadlineFilter').onchange=()=>{radarPage=1;render()};$('completeProfile').onclick=editCurrent;

const feedbackVersion='beta-v1';let feedbackStep=0,feedbackBusy=false,feedbackOwner=null,feedbackRecord=null;
const feedbackRatings=['onboarding','usability','relevance','data_quality','catalog_volume','strategic_value','trust','overall','nps'];
const feedbackText=['strengths','friction','missing_opportunities','score_example','next_feature','bug_details'];
const feedbackChoices=['usage_frequency','outcome','time_saved','retention','purchase_intent','preferred_plan','monthly_budget'];
function feedbackError(t){$('feedbackError').textContent=t;$('feedbackError').hidden=!t}
function feedbackGo(i){feedbackStep=i;document.querySelectorAll('[data-feedback-step]').forEach(el=>el.hidden=Number(el.dataset.feedbackStep)!==i);document.querySelectorAll('[data-feedback-indicator]').forEach(el=>{const n=Number(el.dataset.feedbackIndicator);el.classList.toggle('active',n===i);el.classList.toggle('done',n<i);if(n===i)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current')});$('feedbackProgress').value=i+1;$('feedbackStepLabel').textContent='Etapa '+(i+1)+' de 3';$('feedbackStepPercent').textContent=Math.round((i+1)*100/3)+'%';$('feedbackPrev').hidden=i===0;$('feedbackNext').hidden=i===2;$('feedbackSubmit').hidden=i!==2;feedbackError('')}
function feedbackValidate(i){const section=document.querySelector('[data-feedback-step="'+i+'"]');for(const input of section.querySelectorAll('input[required],select[required]')){if(!input.checkValidity()){feedbackGo(i);feedbackError('Responda os campos obrigatórios desta etapa antes de continuar.');input.focus();return false}}return true}
function feedbackFill(record){const f=$('feedbackForm');f.reset();if(!record)return;for(const k of [...feedbackRatings,...feedbackText,...feedbackChoices]){const el=f.elements.namedItem(k);if(el)el.value=record[k]===null||record[k]===undefined?(feedbackRatings.includes(k)&&!['overall','nps'].includes(k)?'na':''):String(record[k])}f.elements.contact_allowed.checked=record.contact_allowed===true}
function feedbackReceipt(record){feedbackRecord=record;$('feedbackForm').hidden=true;$('feedbackReceipt').hidden=false;$('feedbackReceiptText').textContent='Recebida em '+new Date(record.updated_at).toLocaleString('pt-BR',{timeZone:'America/Recife'})+'. Você pode revisar sua avaliação durante o beta. Obrigado pela contribuição.';$('feedbackLoadStatus').textContent=''}
async function openFeedback(){if(!user)return;view('feedback');if(feedbackBusy)return;const owner=user.id;feedbackBusy=true;$('feedbackLoadStatus').textContent='Carregando avaliação…';$('feedbackForm').hidden=true;$('feedbackReceipt').hidden=true;try{const r=await db.from('beta_feedback').select('*').eq('user_id',owner).eq('survey_version',feedbackVersion).maybeSingle();if(r.error)throw r.error;if(user?.id!==owner)return;feedbackOwner=owner;feedbackRecord=r.data;feedbackFill(r.data);feedbackGo(0);if(r.data)feedbackReceipt(r.data);else{$('feedbackForm').hidden=false;$('feedbackLoadStatus').textContent=''}}catch(e){$('feedbackLoadStatus').textContent='Não foi possível carregar sua avaliação. Selecione Avaliação beta para tentar novamente.'}finally{feedbackBusy=false}}
$('showFeedback').onclick=openFeedback;$('feedbackInvite').onclick=openFeedback;
$('feedbackEdit').onclick=()=>{feedbackFill(feedbackRecord);feedbackGo(0);$('feedbackReceipt').hidden=true;$('feedbackForm').hidden=false};
$('feedbackPrev').onclick=()=>feedbackGo(Math.max(0,feedbackStep-1));$('feedbackNext').onclick=()=>{if(feedbackValidate(feedbackStep))feedbackGo(Math.min(2,feedbackStep+1))};
$('feedbackForm').onsubmit=async e=>{e.preventDefault();if(feedbackBusy||!user||feedbackOwner!==user.id)return;for(let i=0;i<3;i++)if(!feedbackValidate(i))return;const f=new FormData(e.target);const data={user_id:user.id,survey_version:feedbackVersion,contact_allowed:f.has('contact_allowed')};for(const k of feedbackRatings){const v=f.get(k);data[k]=v===null||v===''||v==='na'?null:Number(v)}for(const k of [...feedbackChoices,...feedbackText])data[k]=String(f.get(k)||'').trim()||null;const b=$('feedbackSubmit');feedbackBusy=true;b.disabled=true;b.textContent='Enviando…';try{const r=await db.from('beta_feedback').upsert(data,{onConflict:'user_id,survey_version'}).select('updated_at').single();if(r.error)throw r.error;feedbackReceipt({...data,updated_at:r.data.updated_at})}catch(err){feedbackError('Não foi possível salvar a avaliação. Suas respostas continuam no formulário; tente novamente.')}finally{feedbackBusy=false;b.disabled=false;b.textContent='Enviar avaliação'}};

async function requestPlan(plan,billingPeriod='monthly'){if(!user){pending={plan,period:'monthly'};sessionStorage.setItem('radar-plan',JSON.stringify(pending));$('auth').showModal();return}if(activeAccess()){notice('Você já possui uma assinatura ativa.');view('billing');return}pendingCheckoutPlan=plan;$('voucherCheckoutForm').reset();$('voucherMsg').textContent='';$('voucherDialog').showModal()} async function executeCheckout(voucherCode=''){if(!pendingCheckoutPlan)return;const plan=pendingCheckoutPlan;const r=await db.functions.invoke('akilli-pay',{body:{action:'checkout',plan,period:'monthly',voucher_code:voucherCode||null}});if(r.error){let code='';try{code=(await r.error.context.json()).error||''}catch{}const labels={voucher_invalid:'Voucher inválido.',voucher_expired:'Voucher expirado ou ainda não vigente.',voucher_not_applicable:'Este voucher não vale para este plano.',voucher_already_used:'Este voucher já foi utilizado por esta conta.',voucher_limit_reached:'O limite de usos deste voucher foi atingido.',voucher_discount_too_high:'O desconto configurado é incompatível com este plano.',checkout_already_open:'Já existe um checkout aberto para esta conta.',previous_checkout_open:'Você tem um pedido anterior em aberto. Fale com a Akilli para trocar pela nova oferta.',active_subscription:'Você já possui uma assinatura paga ativa.'};throw Error(labels[code]||'Não foi possível abrir o checkout.')}if(r.data?.active){$('voucherDialog').close();await load();return}if(!r.data?.checkout_url)throw Error('Checkout indisponível.');const offer=displayPlanPrice(plan);if(offer.active&&!voucherCode&&Number(r.data.final_amount_cents)!==offer.amount*100)throw Error('O preço promocional não foi confirmado. Nenhuma cobrança foi solicitada. Tente novamente em instantes.');const url=new URL(r.data.checkout_url);if(url.origin!=='https://pagamentos.akillibrasil.com'||url.pathname!=='/aderir.php')throw Error('Checkout inválido');pendingCheckoutPlan=null;location.assign(url.href)}
$('voucherCheckoutForm').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await executeCheckout($('voucherCode').value.trim())}catch(err){$('voucherMsg').textContent=err.message}finally{b.disabled=false}};$('voucherSkip').onclick=async()=>{const b=$('voucherSkip');b.disabled=true;try{await executeCheckout('')}catch(err){$('voucherMsg').textContent=err.message}finally{b.disabled=false}};$('voucherClose').onclick=()=>{$('voucherDialog').close();pendingCheckoutPlan=null};document.addEventListener('click',e=>{const b=e.target.closest('[data-plan]');if(b)requestPlan(b.dataset.plan).catch(fail)});$('login').onclick=()=>$('auth').showModal();$('close').onclick=()=>$('auth').close();$('logout').onclick=async()=>{await db.auth.signOut();location.reload()};$('showProfile').onclick=editCurrent;$('showRadar').onclick=()=>{savedOnly=false;view('dashboard');setRadarFilter('all')};$('showSaved').onclick=()=>{savedOnly=true;view('dashboard');setRadarFilter('all')};$('showBilling').onclick=async()=>{try{await load();view('billing');await loadInvoices()}catch(e){fail(e)}};$('search').oninput=()=>{radarPage=1;render()};
$('authForm').onsubmit=async e=>{e.preventDefault();try{const f=new FormData(e.target);const creds={email:f.get('email'),password:f.get('password')};const r=e.submitter.value==='signup'?await db.auth.signUp({...creds,options:{emailRedirectTo:AUTH_REDIRECT}}):await db.auth.signInWithPassword(creds);if(r.error)throw r.error;if(!r.data.session){$('authMsg').textContent='Confirme seu e-mail para acessar.';return}$('auth').close();await load()}catch(err){$('authMsg').textContent=err.message}};
$('profileForm').onsubmit=async e=>{e.preventDefault();try{const f=new FormData(e.target);const interests=f.getAll('interests');if(!interests.length)throw Error('Selecione pelo menos uma área.');const data=Object.fromEntries(f);data.interests=interests;data.resource_preferences=f.getAll('resource_preferences');for(const k of ['has_cnpj','has_ict_partner','accepts_counterpart'])data[k]=data[k]==='true'?true:data[k]==='false'?false:null;data.project_stage=data.project_stage||null;data.user_id=user.id;data.organization=data.organization.trim();
 if(!data.organization)throw Error('Informe o nome do projeto.');
 if((creating||projectId)&&!strategic())throw Error('Acesse o Estratégico para usar projetos adicionais.');
 const quota=projectQuota(projectCapacity,projects.length);if(creating&&!quota.add)throw Error(quota.block);
 if(projects.some(p=>(creating||p!==profile)&&p.organization.trim().toLowerCase()===data.organization.toLowerCase()))throw Error('Escolha um nome diferente para este projeto.');
 const btn=e.target.querySelector('button.primary');
 if(btn.disabled)return;
 btn.disabled=true;
 try{
  const r=creating?await db.from('radar_projects').insert(data).select('id').single():projectId?await db.from('radar_projects').update(data).eq('id',projectId).select('id').single():await db.from('profiles').upsert(data);
  if(r.error)throw r.error;
  remember(r.data?.id||'');savedOnly=false;await load()
 }finally{btn.disabled=false}
 }catch(err){const m=String(err?.message||'');if(m.startsWith('radar_project_limit_')){await refreshProjectCapacity();const q=projectQuota(projectCapacity,projects.length);$('projectError').textContent=q.block||'Seu plano atingiu o limite de projetos.';}else $('projectError').textContent=err.code==='23505'?'Este nome de projeto já existe.':m;}};$('resendConfirmation').onclick=async()=>{const form=$('authForm');const email=form.elements.email.value.trim();if(!email||!form.elements.email.checkValidity()){$('authMsg').textContent='Informe um e-mail válido.';return}const b=$('resendConfirmation');b.disabled=true;try{const r=await db.auth.resend({type:'signup',email,options:{emailRedirectTo:AUTH_REDIRECT}});if(r.error)throw r.error;$('authMsg').textContent='Se o cadastro estiver pendente, confira o novo e-mail de confirmação.'}catch(e){$('authMsg').textContent='Não foi possível reenviar agora. Tente novamente em instantes.'}finally{b.disabled=false}};$('resetPassword').onclick=async()=>{const email=$('authForm').elements.email.value;if(!email){$('authMsg').textContent='Informe seu e-mail.';return}const r=await db.auth.resetPasswordForEmail(email,{redirectTo:AUTH_REDIRECT});$('authMsg').textContent=r.error?r.error.message:'Se a conta existir, verifique seu e-mail.'};$('recoveryForm').onsubmit=async e=>{e.preventDefault();const password=new FormData(e.target).get('newPassword');const r=await db.auth.updateUser({password});if(r.error){$('recoveryMsg').textContent=r.error.message;return}recovery=false;$('recovery').close();await load()};db.auth.onAuthStateChange(event=>{if(event==='PASSWORD_RECOVERY'){recovery=true; $('recovery').showModal()}});const authParams=new URLSearchParams(location.hash.slice(1));const authQuery=new URLSearchParams(location.search);if(authParams.has('error')||authQuery.has('error')){history.replaceState(null,'',location.pathname);$('auth').showModal();$('authMsg').textContent='O link de autenticação não pôde ser usado. Entre na conta ou solicite um novo e-mail.'}load().catch(fail);