import {areas} from './interests.js';
import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.4';
const db=createClient('https://rsikhxobeadkersjrzlg.supabase.co','sb_publishable_8v67ZLA2SZAFkus8eastTQ_wHsvZf4b');
const $=id=>document.getElementById(id);const MASTER_EMAIL='akillibrasil@gmail.com';let subscriptions=[],queue=[],opportunities=[],vouchers=[],redemptions=[],catalogMode='queue',dashboardData=null,subscriptionsLoaded=false;
function toast(t){$('toast').textContent=t;setTimeout(()=>{if($('toast').textContent===t)$('toast').textContent=''},3500)}
function esc(s){return String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]))}
function dt(v){return v?new Date(v).toLocaleString('pt-BR',{timeZone:'America/Recife'}):'—'}
function localInput(v){if(!v)return'';const d=new Date(v);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}
const noDeadline=p=>p==='rolling'||p==='not_indicated';
function adminDeadline(x){return x.deadline_precision==='rolling'?'Fluxo contínuo':x.deadline_precision==='not_indicated'?'Data não indicada':x.deadline_precision==='date'&&x.deadline?new Date(x.deadline).toLocaleDateString('pt-BR',{timeZone:'America/Recife'})+' · horário não confirmado':dt(x.deadline)}
function setDeadlineForm(f,value){const input=f.elements.deadline, absent=noDeadline(value), next=value==='date'?'date':'datetime-local';input.type=next;input.disabled=absent;input.required=!absent;$('candidateDeadlineLabel').hidden=absent;$('candidateDeadlineEvidence').hidden=!absent;f.elements.undated_open_verified.required=absent;f.elements.undated_open_verified.checked=false;}
function money(c){return Number(c||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
function authMessage(error){const m=String(error?.message||error||'');if(/invalid login credentials/i.test(m))return 'E-mail ou senha inválidos. Se este for o primeiro acesso da conta Master, use “Ativar conta Master” abaixo.';if(/email not confirmed/i.test(m))return 'Confirme o e-mail enviado pelo Radar antes de entrar.';if(/rate limit/i.test(m))return 'Muitas tentativas. Aguarde um pouco e tente novamente.';return m||'Não foi possível autenticar.'}
function updateMasterActivation(){const email=String($('loginForm').elements.email.value||'').trim().toLowerCase();$('masterActivation').hidden=email!==MASTER_EMAIL}
async function api(action,data={}){const r=await db.functions.invoke('radar-admin',{body:{action,...data}});if(r.error)throw Error(r.data?.error||r.error.message);if(r.data?.error)throw Error(r.data.error);return r.data}
async function bootstrap(){const {data:{session}}=await db.auth.getSession();if(!session){$('loginBox').hidden=false;$('adminApp').hidden=true;return}try{const me=await api('me');$('loginBox').hidden=true;$('adminApp').hidden=false;$('adminIdentity').textContent=(me.email||'Administrador')+' · '+me.role;await Promise.all([loadDashboard(),loadSubscriptions(),loadCatalog(),loadVouchers()])}catch(e){$('loginBox').hidden=false;$('adminApp').hidden=true;$('loginMsg').textContent=e.message==='forbidden'?'Esta conta não possui acesso administrativo.':e.message}}
// Status efetivo é calculado com a data atual, sem alterar a autorização ou a cobrança.
const accessLabels={active:'Ativa',trial:'Em teste',expired:'Vencida',pending:'Pendente',cancelled:'Cancelada',review:'Revisar',none:'Sem assinatura'};
function effectiveAccess(x,now=Date.now()){
 const s=x.subscription||{},c=x.checkout||{};
 if(s.status==='cancelled')return 'cancelled';
 if(s.status==='expired')return 'expired';
 if(s.status==='pending')return 'pending';
 if(s.status==='active'||s.status==='trial'){
   if(s.access_until){const ms=Date.parse(s.access_until);if(!Number.isFinite(ms))return 'review';return ms<=now?'expired':s.status}
   if(s.status==='trial')return 'review';
   return 'active'; // Acesso sem data local pode ser gerido pelo provedor.
 }
 return c.state&&['open','awaiting_payment','proof_under_review'].includes(c.state)?'pending':'none';
}
function payInfo(x){
 const c=x.checkout||{},inv=x.latest_invoice||{};
 if(c.state==='proof_under_review')return {key:'pending',text:'Comprovante em análise'};
 const v=c.payment_status||inv.status||'';
 const map={paid:['paid','Pago'],confirmed:['paid','Pago'],waived:['paid','Isento'],pending:['pending','Pendente'],issued:['pending','Cobrança emitida'],awaiting_payment:['pending','Aguardando pagamento'],overdue:['expired','Em atraso'],cancelled:['cancelled','Cancelado'],not_issued:['none','Não emitido'],failed:['expired','Falhou'],refunded:['cancelled','Estornado']};
 const entry=map[v]||['none',v||'Sem registro'];
 return {key:entry[0],text:entry[1]};
}
function accessExpiryText(x){
 const s=x.subscription||{};
 if(s.access_until)return dt(s.access_until);
 if(s.status==='active'&&s.provider_id)return 'Gerenciado pelo Akilli Pay';
 if(s.status==='active'||s.status==='trial')return 'Sem data definida';
 return '—';
}
function recifeInput(v){
 if(!v)return '';
 const d=new Date(v);if(!Number.isFinite(d.getTime()))return '';
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Recife',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(d).map(p=>[p.type,p.value]));
 return parts.year+'-'+parts.month+'-'+parts.day+'T'+parts.hour+':'+parts.minute+':'+parts.second;
}
function recifeISO(v){if(!v)return null;const d=new Date(v+'-03:00');if(!Number.isFinite(d.getTime()))throw Error('Data de vencimento inválida.');return d.toISOString()}
function renderMetrics(){
 if(!dashboardData)return;
 const d=dashboardData,counts={active:0,trial:0,expired:0};if(subscriptionsLoaded){const now=Date.now();subscriptions.forEach(x=>{const k=effectiveAccess(x,now);if(k in counts)counts[k]++})}
 const labels=[['Usuários',d.users],['Ativas',subscriptionsLoaded?counts.active:'…'],['Em teste',subscriptionsLoaded?counts.trial:'…'],['Vencidas',subscriptionsLoaded?counts.expired:'…'],['Editais abertos',d.open],['Fila coletada',d.queued],['Vouchers ativos',d.vouchers]];
 $('metrics').innerHTML=labels.map(x=>'<div class="metric"><span>'+esc(x[0])+'</span><strong>'+esc(x[1])+'</strong></div>').join('');
}
async function loadDashboard(){dashboardData=await api('dashboard');renderMetrics()}
async function loadSubscriptions(){subscriptions=(await api('list-subscriptions')).items;subscriptionsLoaded=true;renderSubscriptions()}
function renderSubscriptions(){
 const term=$('subscriptionSearch').value.toLowerCase(),filter=$('subscriptionStatus').value,now=Date.now();
 const counts={active:0,trial:0,expired:0,pending:0,cancelled:0,review:0,none:0};
 const entries=subscriptions.map(x=>({x,status:effectiveAccess(x,now)}));entries.forEach(e=>counts[e.status]++);
 $('subscriptionSummary').textContent=counts.active+' ativas · '+counts.trial+' em teste · '+counts.expired+' vencidas · '+counts.pending+' pendentes · '+counts.cancelled+' canceladas · '+counts.review+' para revisar · '+counts.none+' sem assinatura';
 const rows=entries.filter(({x,status})=>(!filter||status===filter)&&[x.email,x.profile?.full_name,x.profile?.organization].join(' ').toLowerCase().includes(term));
 $('subscriptionRows').innerHTML=rows.map(({x,status})=>{
 const s=x.subscription||{},c=x.checkout||{},inv=x.latest_invoice||{},pay=payInfo(x),provider=!!s.provider_id;
 const localActions='<button data-edit="'+esc(x.id)+'">Editar</button>'+(['trial','expired'].includes(status)?'<button data-extend="'+esc(x.id)+'">+7 dias de teste</button>':'');
 const syncAction=c.provider_id?'<button data-sync="'+esc(x.id)+'">Sincronizar Pay</button>':'';
 const note=provider&&!s.access_until?' <small>Sem vencimento local; verificação pelo Pay.</small>':(s.status==='active'&&!s.access_until?'<small>Revisar prazo local.</small>':'');
 return '<tr><td><b>'+esc(x.email)+'</b><small>'+esc(x.profile?.full_name||'Sem perfil')+(x.profile?.organization?' · '+esc(x.profile.organization):'')+'</small></td><td>'+esc(s.plan||'—')+'<small>'+esc(provider?'Akilli Pay':'Local')+'</small></td><td><span class="tag '+esc(status)+'">'+esc(accessLabels[status])+'</span>'+(s.status==='trial'&&status==='expired'?'<small>Teste encerrado</small>':'')+'</td><td><span class="tag '+esc(pay.key)+'">'+esc(pay.text)+'</span>'+(inv.due_at?'<small>Venc. última cobrança: '+esc(new Date(inv.due_at).toLocaleDateString('pt-BR',{timeZone:'America/Recife'}))+'</small>':'')+(c.last_success_at?'<small>Pay conferido: '+esc(dt(c.last_success_at))+'</small>':'')+(c.voucher_code?'<small>Voucher '+esc(c.voucher_code)+'</small>':'')+'</td><td>'+esc(accessExpiryText(x))+note+'</td><td><div class="actions">'+(provider?syncAction:localActions+syncAction)+'</div></td></tr>'
 }).join('')||'<tr><td colspan="6">Nenhum usuário encontrado.</td></tr>';
 renderMetrics();
}
async function loadCatalog(){const d=await api('list-catalog');queue=d.queue;opportunities=d.opportunities;renderCatalog()}
function qTitle(x){return x.payload?.title||x.candidate?.title||x.candidate?.name||x.url}
function renderCatalog(){const term=$('catalogSearch').value.toLowerCase(),status=$('catalogStatus').value;const data=catalogMode==='queue'?queue:opportunities;const filtered=data.filter(x=>{if(Boolean(x.excluded_at)!==(status==='excluded'))return false;const blob=catalogMode==='queue'?[qTitle(x),x.url,x.reason,x.status].join(' '):[x.title,x.institution,x.official_url,x.status].join(' ');return blob.toLowerCase().includes(term)&&(!status||status==='excluded'||x.status===status)});$('catalogSummary').textContent=queue.filter(x=>!x.excluded_at).length+' itens coletados · '+queue.filter(x=>x.status==='rejected'&&!x.excluded_at).length+' rejeitados · '+opportunities.filter(x=>!x.excluded_at).length+' oportunidades registradas · '+queue.filter(x=>x.excluded_at).length+' excluídos';$('catalogList').innerHTML=filtered.map(x=>catalogMode==='queue'?renderQueueCard(x):renderOpportunityCard(x)).join('')||'<div class="card">Nenhum item neste filtro.</div>'}
function renderQueueCard(x){const title=qTitle(x),label=x.excluded_at?'Excluído':x.status;return '<article class="card"><div class="card-head"><div><span class="tag '+esc(x.excluded_at?'excluded':x.status)+'">'+esc(label)+'</span><h3>'+esc(title)+'</h3><p>'+esc(x.reason||'Sem motivo registrado')+'</p></div><div class="actions">'+(x.excluded_at?'<span class="muted">Excluído em '+esc(dt(x.excluded_at))+'</span>':'<button data-review="'+esc(x.url)+'">Revisar/publicar</button><button class="danger" data-exclude-url="'+esc(x.url)+'">Excluir</button>')+'</div></div><div class="card-meta"><span>Visto: '+esc(dt(x.last_seen_at))+'</span>'+(x.opportunity_id&&!x.excluded_at?'<span>Publicado</span>':'')+'</div><a href="'+esc(x.url)+'" target="_blank" rel="noopener">Abrir fonte</a></article>'}
function renderOpportunityCard(x){const label=x.excluded_at?'Excluído':x.status;return '<article class="card"><div class="card-head"><div><span class="tag '+esc(x.excluded_at?'excluded':x.status)+'">'+esc(label)+'</span><h3>'+esc(x.title)+'</h3><p>'+esc(x.institution)+' · prazo '+esc(adminDeadline(x))+'</p></div><div class="actions">'+(x.excluded_at?'<span class="muted">Excluído em '+esc(dt(x.excluded_at))+'</span>':(x.status==='open'?'<button class="danger" data-opp-status="'+esc(x.id)+'" data-status="closed">Fechar</button>':'<button data-opp-status="'+esc(x.id)+'" data-status="open">Abrir</button>')+'<button class="danger" data-exclude-id="'+esc(x.id)+'">Excluir</button>')+'</div></div><div class="card-meta"><span>'+esc(x.resource_type)+'</span><span>'+esc(x.theme)+'</span></div><a href="'+esc(x.official_url)+'" target="_blank" rel="noopener">Fonte oficial</a></article>'}
async function loadVouchers(){const d=await api('list-vouchers');vouchers=d.vouchers;redemptions=d.redemptions;renderVouchers()}
function renderVouchers(){$('voucherList').innerHTML=vouchers.map(v=>{const uses=redemptions.filter(r=>r.voucher_id===v.id),redeemed=uses.filter(r=>r.status==='redeemed').length,reserved=uses.filter(r=>r.status==='reserved').length;const value=v.discount_type==='percent'?v.discount_value+'%':money(Number(v.discount_value)*100);return '<article class="card"><div class="card-head"><div><span class="tag '+(v.active?'active':'closed')+'">'+(v.active?'ativo':'inativo')+'</span><h3>'+esc(v.code)+' · '+esc(value)+'</h3><p>'+esc(v.description||'Sem descrição')+'</p></div><div class="actions"><button data-voucher-toggle="'+v.id+'" data-active="'+(!v.active)+'">'+(v.active?'Desativar':'Ativar')+'</button></div></div><div class="card-meta"><span>Planos: '+esc((v.applicable_plans||[]).join(', '))+'</span><span>Usos: '+redeemed+(reserved?' · '+reserved+' reservado(s)':'')+(v.max_redemptions?' / '+v.max_redemptions:'')+'</span><span>Expira: '+esc(v.expires_at?dt(v.expires_at):'sem expiração')+'</span></div></article>'}).join('')||'<div class="card">Nenhum voucher criado.</div>'}
function candidateData(x){return {...(x.candidate||{}),...(x.payload||{})}}
function renderInterests(values){
 const selected=new Set(Array.isArray(values)?values:[]);
 const container=$('candidateInterests');
 container.replaceChildren();
 const unknown=[...selected].filter(value=>!areas.includes(value));
 const warning=$('interestWarning');
 warning.textContent=unknown.length?'Revise os interesses antigos sem correspondência: '+unknown.join(' · '):'';
 for(const area of areas){
  const label=document.createElement('label');
  label.className='check';
  const input=document.createElement('input');
  input.type='checkbox';
  input.name='interests';
  input.value=area;
  input.checked=selected.has(area);
  label.append(input,' '+area);
  container.append(label);
 }
}
$('candidateForm').querySelectorAll('button[value="cancel"]').forEach(button=>{
 button.type='button';
 button.onclick=()=>$('candidateDialog').close();
});
function openCandidate(url){const x=queue.find(i=>i.url===url);if(!x||x.excluded_at)return;const d=candidateData(x),f=$('candidateForm');f.reset();f.elements.url.value=x.url;for(const k of ['title','institution','theme','resource_type','official_url','application_url','amount','amount_scope','summary','eligibility','geography','territorial_scope','source_key','evidence_url'])if(f.elements[k])f.elements[k].value=d[k]??(k==='official_url'?x.url:'');renderInterests(d.interests);f.elements.eligible_states.value=(d.eligible_states||[]).join(', ');f.elements.eligible_municipalities.value=(d.eligible_municipalities||[]).join(', ');f.elements.deadline_precision.value=['timestamp','date','rolling','not_indicated'].includes(d.deadline_precision)?d.deadline_precision:(d.deadline?'timestamp':'not_indicated');setDeadlineForm(f,f.elements.deadline_precision.value);f.elements.deadline.value=f.elements.deadline_precision.value==='date'&&d.deadline?new Intl.DateTimeFormat('en-CA',{timeZone:'America/Recife',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(d.deadline)):localInput(d.deadline);f.elements.opens_at.value=localInput(d.opens_at);$('candidateDialog').showModal()}
$('loginForm').elements.email.addEventListener('input',updateMasterActivation);updateMasterActivation();
$('loginForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target),b=$('loginButton');$('loginMsg').textContent='';b.disabled=true;b.textContent='Entrando…';try{const r=await db.auth.signInWithPassword({email:String(f.get('email')||'').trim(),password:String(f.get('password')||'')});if(r.error){$('loginMsg').textContent=authMessage(r.error);updateMasterActivation();return}await bootstrap()}catch(err){$('loginMsg').textContent=authMessage(err)}finally{b.disabled=false;b.textContent='Entrar'}};
$('activateMaster').onclick=async()=>{const f=new FormData($('loginForm')),email=String(f.get('email')||'').trim().toLowerCase(),password=String(f.get('password')||''),b=$('activateMaster');$('loginMsg').textContent='';if(email!==MASTER_EMAIL){$('loginMsg').textContent='A ativação Master é exclusiva para '+MASTER_EMAIL+'.';return}if(!password){$('loginMsg').textContent='Informe a senha que deseja usar antes de ativar a conta.';return}b.disabled=true;b.textContent='Ativando…';try{const r=await db.auth.signUp({email,password,options:{emailRedirectTo:'https://akillibrasil.com/radardeeditais/'}});if(r.error){$('loginMsg').textContent=authMessage(r.error);return}if(r.data?.session){$('loginMsg').textContent='Conta criada. Aguarde a promoção Master e tente entrar novamente.'}else{$('loginMsg').textContent='Conta Master criada. Confirme o e-mail enviado para '+MASTER_EMAIL+' e depois volte a este painel para entrar.'}}catch(err){$('loginMsg').textContent=authMessage(err)}finally{b.disabled=false;b.textContent='Ativar conta Master'}};
$('logout').onclick=async()=>{await db.auth.signOut();location.reload()};
document.querySelectorAll('.tabs button').forEach(b=>b.onclick=()=>{document.querySelectorAll('.tabs button').forEach(x=>x.setAttribute('aria-pressed','false'));b.setAttribute('aria-pressed','true');for(const id of ['subscriptions','catalog','vouchers','feedbacks'])$(id).hidden=id!==b.dataset.tab;if(b.dataset.tab==='feedbacks')loadFeedback()});
document.querySelectorAll('.subtabs button').forEach(b=>b.onclick=()=>{document.querySelectorAll('.subtabs button').forEach(x=>x.setAttribute('aria-pressed','false'));b.setAttribute('aria-pressed','true');catalogMode=b.dataset.catalog;renderCatalog()});
$('subscriptionSearch').oninput=renderSubscriptions;$('subscriptionStatus').onchange=renderSubscriptions;$('catalogSearch').oninput=renderCatalog;$('catalogStatus').onchange=renderCatalog;
$('refreshSubscriptions').onclick=()=>loadSubscriptions().catch(e=>toast(e.message));$('refreshCatalog').onclick=()=>loadCatalog().catch(e=>toast(e.message));$('refreshVouchers').onclick=()=>loadVouchers().catch(e=>toast(e.message));
$('subscriptionRows').onclick=async e=>{const sync=e.target.dataset.sync,extend=e.target.dataset.extend,edit=e.target.dataset.edit;try{if(sync){e.target.disabled=true;await api('sync-subscription',{user_id:sync});await Promise.all([loadSubscriptions(),loadDashboard()]);toast('Assinatura sincronizada.')}if(extend){await api('extend-trial',{user_id:extend,days:7});await loadSubscriptions();toast('Teste estendido por 7 dias.')}if(edit){const x=subscriptions.find(i=>i.id===edit),s=x.subscription||{};const f=$('subscriptionForm');f.elements.user_id.value=edit;f.elements.plan.value=s.plan||'essencial';f.elements.status.value=s.status||'trial';f.elements.access_until.value=recifeInput(s.access_until);$('subscriptionDialogUser').textContent=x.email;$('subscriptionDialog').showModal()}}catch(err){toast(err.message)}finally{if(sync)e.target.disabled=false}};
$('closeSubscription').onclick=$('cancelSubscription').onclick=()=>$('subscriptionDialog').close();
$('subscriptionForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);try{await api('set-local-subscription',{user_id:f.get('user_id'),plan:f.get('plan'),status:f.get('status'),access_until:recifeISO(f.get('access_until'))});$('subscriptionDialog').close();await loadSubscriptions();toast('Assinatura atualizada.')}catch(err){toast(err.message)}};
$('catalogList').onclick=async e=>{const b=e.target.closest('button');if(!b)return;const {excludeUrl,excludeId}=b.dataset;if(excludeUrl||excludeId){const row=excludeUrl?queue.find(x=>x.url===excludeUrl):opportunities.find(x=>x.id===excludeId);if(!row||row.excluded_at||b.disabled)return;const title=excludeUrl?qTitle(row):row.title;const published=Boolean(excludeId||row.opportunity_id);if(!window.confirm('Excluir “'+title+'”? '+(published?'A oportunidade será retirada do catálogo dos assinantes. ':'')+'O registro ficará no histórico de excluídos e não será republicado pela coleta.'))return;b.disabled=true;try{await api('exclude-opportunity',{url:excludeUrl||null,id:excludeId||null,confirm:true});await Promise.all([loadCatalog(),loadDashboard()]);toast('Oportunidade excluída.')}catch(err){toast(err.message)}finally{b.disabled=false}return;}if(e.target.dataset.review)openCandidate(e.target.dataset.review);if(e.target.dataset.oppStatus){try{await api('set-opportunity-status',{id:e.target.dataset.oppStatus,status:e.target.dataset.status});await Promise.all([loadCatalog(),loadDashboard()]);toast('Status atualizado.')}catch(err){toast(err.message)}}};
$('candidateForm').elements.deadline_precision.onchange=e=>setDeadlineForm($('candidateForm'),e.target.value);
$('candidateForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target),arr=n=>String(f.get(n)||'').split(',').map(x=>x.trim()).filter(Boolean);const interests=f.getAll('interests').filter(value=>areas.includes(value));
if(!interests.length){
 $('candidateInterests').querySelector('input').focus();
 toast('Selecione pelo menos um interesse.');
 return;
}
const mode=f.get('deadline_precision'),rawDeadline=f.get('deadline');const previous=queue.find(x=>x.url===f.get('url'));const inherited=previous?candidateData(previous):{};
const opportunity={...inherited,title:f.get('title'),institution:f.get('institution'),theme:f.get('theme'),resource_type:f.get('resource_type'),interests,deadline:noDeadline(mode)?null:mode==='date'?new Date(rawDeadline+'T23:59:00-03:00').toISOString():new Date(rawDeadline).toISOString(),deadline_precision:mode,undated_open_verified:f.get('undated_open_verified')==='on',opens_at:f.get('opens_at')?new Date(f.get('opens_at')).toISOString():null,official_url:f.get('official_url'),application_url:f.get('application_url')||null,amount:f.get('amount')||null,amount_scope:f.get('amount_scope')||null,summary:f.get('summary')||null,eligibility:f.get('eligibility')||null,geography:f.get('geography')||null,territorial_scope:f.get('territorial_scope'),eligible_states:arr('eligible_states'),eligible_municipalities:arr('eligible_municipalities'),source_key:f.get('source_key')||null,evidence_url:f.get('evidence_url')||f.get('official_url')};try{await api('publish-candidate',{url:f.get('url'),opportunity,notes:f.get('notes')||null});$('candidateDialog').close();await Promise.all([loadCatalog(),loadDashboard()]);toast('Candidato publicado no Radar.')}catch(err){toast(err.message)}};
$('voucherForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);try{await api('create-voucher',{code:f.get('code'),description:f.get('description'),discount_type:f.get('discount_type'),discount_value:Number(f.get('discount_value')),applicable_plans:f.getAll('plans'),max_redemptions:f.get('max_redemptions')?Number(f.get('max_redemptions')):null,starts_at:f.get('starts_at')?new Date(f.get('starts_at')).toISOString():null,expires_at:f.get('expires_at')?new Date(f.get('expires_at')).toISOString():null,active:f.has('active')});e.target.reset();e.target.elements.active.checked=true;e.target.querySelectorAll('[name=plans]').forEach(x=>x.checked=true);await Promise.all([loadVouchers(),loadDashboard()]);toast('Voucher criado.')}catch(err){toast(err.message)}};
$('voucherList').onclick=async e=>{if(e.target.dataset.voucherToggle){try{await api('update-voucher',{id:e.target.dataset.voucherToggle,active:e.target.dataset.active==='true'});await Promise.all([loadVouchers(),loadDashboard()]);toast('Voucher atualizado.')}catch(err){toast(err.message)}}};
const feedbackChoices={
 "usage_frequency": {
  "once": "Uma vez",
  "few": "Algumas vezes",
  "weekly": "Semanalmente",
  "daily": "Diariamente"
 },
 "outcome": {
  "none": "Usei, mas não encontrei algo útil",
  "found": "Encontrei oportunidade relevante",
  "saved": "Salvei ou compartilhei uma oportunidade",
  "started": "Comecei a preparar uma proposta",
  "submitted": "Submeti uma proposta",
  "not_tested": "Ainda não testei o catálogo"
 },
 "retention": {
  "daily": "Diariamente",
  "weekly": "Semanalmente",
  "monthly": "Mensalmente",
  "unlikely": "Provavelmente não voltaria",
  "unknown": "Ainda não sei"
 },
 "purchase_intent": {
  "yes": "Sim",
  "maybe": "Talvez",
  "no": "Não",
  "unknown": "Ainda não sei"
 },
 "time_saved": {
  "none": "Nenhum",
  "under30": "Menos de 30 min",
  "30to60": "30 a 60 min",
  "1to3": "1 a 3 horas",
  "over3": "Mais de 3 horas",
  "unknown": "Não sei estimar"
 },
 "preferred_plan": {
  "essencial": "Radar Essencial",
  "estrategico": "Radar Estratégico",
  "services": "Serviços especializados",
  "none": "Nenhuma",
  "unknown": "Ainda não sei"
 },
 "monthly_budget": {
  "zero": "Não pagaria",
  "under50": "Até R$ 49",
  "50to99": "R$ 50 a R$ 99",
  "100to249": "R$ 100 a R$ 249",
  "250plus": "R$ 250 ou mais",
  "unknown": "Ainda não sei"
 }
};
const ratingLabels={onboarding:'Cadastro e interesses',usability:'Facilidade de uso',relevance:'Aderência dos editais',data_quality:'Clareza e confiabilidade',catalog_volume:'Quantidade e diversidade',strategic_value:'Score e análise estratégica',trust:'Confiança nas decisões'};
const usageLabels={usage_frequency:'Uso durante o beta',outcome:'Resultado alcançado',time_saved:'Tempo economizado',retention:'Frequência de retorno',purchase_intent:'Consideraria pagar?',preferred_plan:'Plano de interesse',monthly_budget:'Orçamento mensal'};
const commentLabels={strengths:'Pontos fortes',friction:'Dificuldades',missing_opportunities:'Oportunidades que faltaram',score_example:'Problemas com o score ou a análise',next_feature:'Próxima melhoria',bug_details:'Erros relatados'};
function feedbackCard({full_name,organization,response:r}){
 const card=document.createElement('details');
 card.name='radar-feedback';
 const name=full_name?.trim()||'Usuário '+r.user_id.slice(0,8);
 function group(title,labels,ratings=false){
  const items=Object.entries(labels).map(([key,label])=>{
   const v=r[key];
   const answer=v==null||v===''?(ratings?'Não avaliado':'Não informado'):ratings?v+'/5':feedbackChoices[key]?.[v]??v;
   return '<div><dt>'+esc(label)+'</dt><dd>'+esc(answer)+'</dd></div>';
  });
  return '<h3>'+title+'</h3><dl>'+items.join('')+'</dl>';
 }
 card.innerHTML='<summary><span><strong>'+esc(name)+'</strong><small>'+esc([organization,dt(r.updated_at)].filter(Boolean).join(' · '))+'</small></span>'+
 '<span class="fb-score">Satisfação '+esc(r.overall??'—')+'/5</span><span class="fb-score">Recomendação '+esc(r.nps??'—')+'/10</span></summary>'+
 '<div class="fb-body">'+group('Experiência com o Radar',ratingLabels,true)+group('Uso e intenção de compra',usageLabels)+
 '<div class="fb-comments">'+group('Comentários e sugestões',commentLabels)+'</div>'+
 '<p>Contato sobre esta avaliação <strong>'+(r.contact_allowed?'autorizado':'não autorizado')+'</strong></p></div>';
 return card;
}
async function loadFeedback(){
 const button=$('refreshFeedback'),state=$('feedbackState'),list=$('feedbackList');
 if(button.disabled)return;
 button.disabled=true;
 list.replaceChildren();
 state.textContent='Carregando avaliações…';
 try{
  const rows=[];
  for(;;){
   const {data,error}=await db.rpc('radar_admin_feedback').range(rows.length,rows.length+99);
   if(error)throw error;
   rows.push(...data);
   if(data.length<100)break;
  }
  list.replaceChildren(...rows.map(feedbackCard));
  state.textContent=rows.length===0?'Nenhuma avaliação recebida até agora.':rows.length===1?'1 avaliação recebida.':rows.length+' avaliações, da mais recente à mais antiga.';
 }catch{
  state.textContent='Não foi possível carregar as avaliações. Clique em Atualizar para tentar novamente.';
 }finally{button.disabled=false}
}
$('refreshFeedback').onclick=loadFeedback;
bootstrap();
