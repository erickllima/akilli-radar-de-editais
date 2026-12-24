const {readFileSync}=require('node:fs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runInNewContext}=require('node:vm');
const path=require('node:path');
const dir=path.resolve(__dirname,'..');
const app=readFileSync(path.join(dir,'app.js'),'utf8');
const html=readFileSync(path.join(dir,'index.html'),'utf8');
const sql=readFileSync(path.join(dir,'supabase/migrations/20261222090000_radar_project_limits.sql'),'utf8');
const src=app.slice(app.indexOf('function projectQuota'),app.indexOf('function projectBar'));
const quota=runInNewContext(src+'\nprojectQuota');
test('Essencial counts the primary as the single project',()=>{
 assert.equal(quota({count:1,limit:1},1).add,false);
 assert.equal(quota({count:1,limit:1},1).label,'1 de 1 projeto');
});
test('Estratégico counts the primary and only allows four extra projects',()=>{
 assert.equal(quota({count:4,limit:5},4).add,true);
 assert.equal(quota({count:5,limit:5},5).add,false);
 assert.match(quota({count:5,limit:5},5).block,/5 projetos/);
 assert.equal(quota({count:7,limit:5},7).label,'7 de 5 projetos');
 assert.equal(quota({count:7,limit:5},7).add,false);
});
test('Admin is unlimited and other users fail closed without a server limit',()=>{
 assert.equal(quota({admin:true,count:20,limit:null},20).add,true);
 assert.match(quota({admin:true,count:20,limit:null},20).label,/Sem limite/);
 assert.equal(quota(null,3).add,false);
 assert.equal(quota({admin:false,count:1,limit:null},20).add,false);
});
test('Controls wired in the live entry point and guarded separately from editing',()=>{
 assert.match(html,/id="projectCount"/);
 assert.match(app,/rpc\('radar_project_capacity'\)/);
 assert.match(app,/\$\('addProject'\)\.disabled=!quota\.add/);
 assert.match(app,/if\(creating&&!quota\.add\)/);
 assert.match(app,/radar_project_limit_/);
});
test('SQL uses verified server roles, writable per-account lock and INSERT-only cap logic',()=>{
 assert.match(sql,/public\.admin_users/);
 assert.match(sql,/before insert or update of user_id/i);
 assert.match(sql,/on conflict\(user_id\) do update set revision=g\.revision\+1/);
 assert.match(sql,/v_count>=v_extras/);
 assert.match(sql,/tg_op='UPDATE' and new.user_id=old.user_id then return new/);
 assert.match(sql,/user_id=\(select auth.uid\(\)\)/);
 assert.doesNotMatch(sql,/delete\s+from\s+public\.radar_projects/i);
});
