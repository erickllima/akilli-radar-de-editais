const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const base=require('node:path').resolve(__dirname,'..');
const app=readFileSync(base+'/app.js','utf8');
const html=readFileSync(base+'/index.html','utf8');
const fn=s=>app.slice(app.indexOf('function '+s), app.indexOf('\n',app.indexOf('function '+s)));
const classifier=app.slice(app.indexOf('function category'),app.indexOf('function deadlineMode'));
const code=fn('normalizeGeo')+'\n'+classifier+'\n({category,matchesResourceFilter,resourceInfo})';
const {category,matchesResourceFilter,resourceInfo}=vm.runInNewContext(code);
for(const [label,wanted] of [
 ['Programa de pré-incubação','programa'],
 ['Aceleração e acesso a mercado','programa'],
 ['Mentoria, diagnóstico e consultoria','programa'],
 ['Apoio técnico à estruturação de PPP','programa'],
 ['Programa de incubação sem repasse','programa'],
 ['Programa com cofinanciamento de PD&I','fomento'],
 ['Fomento à pesquisa','fomento'],
 ['Bolsa de Pós_graduação','fomento'],
 ['Subvenção econômica','fomento'],
 ['Auxílio à pesquisa','fomento'],
 ['Financiamento de inovação','financiamento'],
 ['Premiação e aceleração','premiacao'],
 ['Contratação pública','contratacao'],
 ['Captação de desafios, não subvenção direta','outro'],
 [null,'outro'],
]){
 test(String(label),()=>{
  const row={resource_type:label};
  assert.equal(category(row),wanted);
  assert.equal(matchesResourceFilter('support',row),wanted==='programa');
  assert.equal(matchesResourceFilter('funding',row),['fomento','financiamento'].includes(wanted));
  assert.equal(matchesResourceFilter('public',row),wanted==='contratacao');
  assert.equal(matchesResourceFilter('all',row),true);
  assert.equal(resourceInfo(row).length,2);
 });
}
test('dashboard binds support filter and displays practical benefit and cost',()=>{
 assert.match(html,/data-filter="support"[^>]*aria-pressed="false"[\s\S]{0,400}Programas de apoio/);
 assert.match(html,/Fomento financeiro<\/button>/);
 assert.match(html,/app.js\?v=20261222-limite-projetos/);
 assert.match(app,/matchesResourceFilter\(activeFilter,x\)/);
 assert.match(app,/support\?\['Benefício',x.resource_type\]/);
 assert.match(app,/support\?'Custo ou contrapartida'/);
 assert.match(app,/support\?'Ver chamada oficial'/);
});
