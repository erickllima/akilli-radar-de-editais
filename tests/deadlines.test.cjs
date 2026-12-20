const assert=require('node:assert/strict');
const {test}=require('node:test');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const base=require('node:path').resolve(__dirname,'..');
const app=readFileSync(base+'/app.js','utf8');
const admin=readFileSync(base+'/admin.js','utf8');
const html=readFileSync(base+'/index.html','utf8');
const adminHtml=readFileSync(base+'/admin.html','utf8');
const code=app.slice(app.indexOf('function deadlineMode'),app.indexOf('function amountText'));
const {deadlineOpen,deadlineUrgent,deadlineText,compareDeadlines}=vm.runInNewContext(code+'\n({deadlineOpen,deadlineUrgent,deadlineText,compareDeadlines})');
const at=Date.parse('2026-12-20T15:00:00Z');
const rolling={deadline:null,deadline_precision:'rolling'}, unknown={deadline:null,deadline_precision:'not_indicated'};
const near={deadline:'2026-12-22T23:00:00Z',deadline_precision:'timestamp'}, far={deadline:'2027-01-01T02:59:00Z',deadline_precision:'date'};
const expired={deadline:'2026-12-19T00:00:00Z',deadline_precision:'timestamp'};
test('undated requires an explicit mode and never becomes urgent',()=>{
 for(const row of [rolling,unknown]){assert.equal(deadlineOpen(row,at),true);assert.equal(deadlineUrgent(row,at),false);}
 assert.equal(deadlineOpen({deadline:null,deadline_precision:'timestamp'},at),false);
 assert.equal(deadlineOpen({...rolling,deadline:'2026-12-19T00:00:00Z'},at),false);
});
test('dates keep chronology, precision and expired status',()=>{
 assert.equal(deadlineOpen(expired,at),false);
 assert.equal(deadlineUrgent(expired,at),false);
 assert.equal(deadlineUrgent(near,at),true);
 assert.equal(deadlineUrgent(far,at),false);
 assert.match(deadlineText(far),/31\/12\/2026 · horário não confirmado/);
 assert.deepEqual([unknown,far,rolling,near].sort(compareDeadlines),[near,far,rolling,unknown]);
});
test('actual labels and user/admin entry points',()=>{
 assert.equal(deadlineText(rolling),'Fluxo contínuo');
 assert.equal(deadlineText(unknown),'Data não indicada');
 assert.match(html,/id="deadlineFilter"/);
 assert.match(adminHtml,/name="deadline_precision"/);
 assert.match(adminHtml,/name="undated_open_verified"/);
 assert.match(admin,/deadline:noDeadline\(mode\)\?null/);
 assert.match(app,/prazo==='all'\|\|deadlineMode\(x\)===prazo/);
});
