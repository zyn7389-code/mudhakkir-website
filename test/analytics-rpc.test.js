const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFile, execFileSync } = require('node:child_process');
const { promisify } = require('node:util');
const container = process.env.TEST_POSTGRES_CONTAINER;
const args = ['exec','-i',container || '', 'psql','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-At'];
const sql = text => execFileSync('docker',args,{input:text,encoding:'utf8'}).trim();

test('Postgres applies compact events atomically without exporting the visitor registry', {skip:!container}, async () => {
  // This service is an isolated disposable CI database with no production credentials.
  const setup = `create role anon; create role authenticated; create role service_role;`;
  sql(setup + fs.readFileSync(path.join(__dirname,'../supabase/migrations/202612120001_mudhakkir_state.sql'),'utf8') +
    fs.readFileSync(path.join(__dirname,'../supabase/migrations/202612140002_compact_analytics.sql'),'utf8'));
  const key='preview:analytics:period:2026-12-14';
  const call = event => `select public.mudhakkir_track_event('${key}','${JSON.stringify(event)}'::jsonb);`;
  const first=JSON.parse(sql(call({type:'pageview',visitorId:'same-reader'})));
  assert.deepEqual(first,{totalVisitors:1,pageViews:1});
  assert.deepEqual(JSON.parse(sql(call({type:'pageview',visitorId:'same-reader'}))),{totalVisitors:1,pageViews:2});
  await Promise.all(Array.from({length:8},(_,i)=>promisify(execFile)('docker',args.concat(['-c',call({type:'pageview',visitorId:'parallel-'+i})]))));
  assert.deepEqual(JSON.parse(sql(call({type:'pageview',visitorId:'same-reader'}))),{totalVisitors:9,pageViews:11});
  sql(call({type:'read_item',itemId:'material-1',itemTitle:'Verified material'}) +
    call({type:'download_pdf',itemId:'material-1',itemTitle:'Verified material'}) +
    call({type:'heartbeat',durationSeconds:20}) + call({type:'session_end',durationSeconds:7,sessionTotalSeconds:27}));
  const state=JSON.parse(sql(`select value from public.mudhakkir_state where key='${key}';`));
  assert.equal(state.totalReadingSeconds,27);
  assert.equal(state.materialsReadCount['material-1'].views,1);
  assert.equal(state.itemDownloads['material-1'],1);
  assert.equal(state.totalDownloads,1);
  assert.equal(Object.keys(state.knownVisitors).length,9);
  assert.equal(Object.values(state.dailyVisits).reduce((a,b)=>a+b,0),9);
  assert.equal(state.recentSessions[0].durationSeconds,27);
  assert.equal(state.openingBalance,undefined,'owner-provided balances must never be folded into raw events');
  sql(`update public.mudhakkir_state set value=value || '{"registeredUsers":7,"privateSentinel":"retain"}' where key='${key}';`);
  sql(`do $$ begin for i in 1..55 loop perform public.mudhakkir_track_event('${key}','{"type":"read_item","itemId":"material-1"}'); end loop; end $$;`);
  const final=JSON.parse(sql(`select value from public.mudhakkir_state where key='${key}';`));
  assert.equal(final.materialsReadCount['material-1'].views,56);
  assert.equal(final.recentSessions.length,50);
  assert.equal(final.registeredUsers,7);
  assert.equal(final.privateSentinel,'retain');
  assert.equal(sql(`select has_function_privilege('anon','public.mudhakkir_track_event(text,jsonb)','execute'), has_function_privilege('authenticated','public.mudhakkir_track_event(text,jsonb)','execute'), has_function_privilege('service_role','public.mudhakkir_track_event(text,jsonb)','execute');`),'f|f|t');
  assert.throws(()=>sql(call({type:'heartbeat',durationSeconds:601})),/Invalid analytics event/);
  assert.ok(Buffer.byteLength(sql(call({type:'pageview',visitorId:'same-reader'})))<128);
});
