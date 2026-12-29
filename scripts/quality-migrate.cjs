// Railway pre-deploy gate. Credentials stay inside Railway; logs contain no data.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const sql=['20261204_quality_center.sql','20261205_quality_intake.sql'].map(file=>fs.readFileSync(path.join(__dirname,'../migrations',file),'utf8').replace(/^begin;\s*$/mi,'').replace(/^commit;\s*$/mi,'')).join('\n');
const certificateSql=fs.readFileSync(path.join(__dirname,'../database/014_certificate_studio.sql'),'utf8');
const identitySql=fs.readFileSync(path.join(__dirname,'../migrations/20261214_lms_identity_rbac.sql'),'utf8');
const scormSql=fs.readFileSync(path.join(__dirname,'../migrations/021_scorm_12.sql'),'utf8');
const htmlTrackingSql=fs.readFileSync(path.join(__dirname,'../migrations/022_html_tracking.sql'),'utf8');
const immersiveSql=fs.readFileSync(path.join(__dirname,'../migrations/023_immersive_evaluations.sql'),'utf8');
const feedbackVersionsSql=fs.readFileSync(path.join(__dirname,'../migrations/024_feedback_versions.sql'),'utf8');
const roomExperienceSql=fs.readFileSync(path.join(__dirname,'../migrations/026_room_experience.sql'),'utf8');
const tables=['campaigns','supervisors','advisors','members','templates','settings','types','alerts','events','evidence','access_log'];
function clientConfig(value){
 const url=new URL(value);
 // Connection-string SSL options otherwise replace pg's explicit CA configuration.
 for(const key of ['ssl','sslmode','sslcert','sslkey','sslrootcert','sslnegotiation','uselibpqcompat'])url.searchParams.delete(key);
 const ca=fs.readFileSync(path.join(__dirname,'certs/supabase-prod-ca-2021.crt'),'utf8');
 return {connectionString:url.toString(),ssl:{rejectUnauthorized:true,ca:[...require('node:tls').rootCertificates,ca]},connectionTimeoutMillis:15000,query_timeout:100000};
}
function sameProject(connection,api){
 const db=new URL(connection),rest=new URL(api);
 const ref=rest.hostname.match(/^([a-z0-9-]+)\.supabase\.co$/)?.[1];
 const direct=db.hostname.match(/^db\.([a-z0-9-]+)\.supabase\.co$/)?.[1];
 const pooled=db.hostname.endsWith('.pooler.supabase.com')?decodeURIComponent(db.username).split('.').at(-1):null;
 if(!ref||rest.protocol!=='https:'||!['postgres:','postgresql:'].includes(db.protocol)||(direct||pooled)!==ref)throw Object.assign(Error('Database and REST targets differ'),{code:'QUALITY_TARGET'});
}
function verifyClientTls(client){
 // pg_stat_ssl describes the pooler's upstream link, not this client's TLS socket.
 const stream=client.connection?.stream;
 if(!stream?.encrypted||!stream.authorized)throw Object.assign(Error('Verified encrypted connection required'),{code:'QUALITY_TLS'});
}
async function inspect(client,schema){
 for(const name of tables){
  const table=schema+'.quality_'+name;
  const r=await client.query("select relrowsecurity as rls from pg_class where oid=$1::regclass",[table]);
  if(!r.rows[0]?.rls)throw Object.assign(Error('RLS required'),{code:'QUALITY_RLS'});
  const rights=await client.query("select has_table_privilege('anon',$1,'SELECT') as anon,has_table_privilege('authenticated',$1,'SELECT') as authenticated,has_table_privilege('service_role',$1,'SELECT,INSERT') as service",[table]);
  if(rights.rows[0].anon||rights.rows[0].authenticated||!rights.rows[0].service)throw Object.assign(Error('Private grants required'),{code:'QUALITY_GRANTS'});
 }
 const r=await client.query("select has_function_privilege('anon',$1,'EXECUTE') as exposed,has_function_privilege('service_role',$1,'EXECUTE') as service",[schema+'.quality_create_alert(jsonb,jsonb)']);
 if(r.rows[0].exposed||!r.rows[0].service)throw Object.assign(Error('Private RPC required'),{code:'QUALITY_RPC'});
}
async function validate(client){
 const schema='quality_validate_'+crypto.randomBytes(8).toString('hex');
 await client.query('begin');
 try{
  await client.query("set local statement_timeout='90s'");
  await client.query('create schema '+schema);
  await client.query('set local search_path='+schema);
  // Structure only: no sample users, leads or alerts are inserted.
  await client.query('create table '+schema+'.roles(id bigserial primary key,nombre text unique,descripcion text);create table '+schema+'.usuarios(id bigserial primary key)');
  await client.query(sql.replace(/public\./g,schema+'.').replace(/set search_path=public/g,'set search_path='+schema));
  await inspect(client,schema);
 }finally{await client.query('rollback');}
}
async function migrate(client){
 await client.query('begin');
 try{
  await client.query("set local lock_timeout='15s';set local statement_timeout='90s'");
  await client.query("select pg_advisory_xact_lock(20261204,1)");
  await client.query(sql);
  await client.query(certificateSql);
  await client.query(identitySql);
  await client.query(scormSql);
  await client.query(htmlTrackingSql);
  await client.query(immersiveSql);
  await client.query(feedbackVersionsSql);
  // The room schema is deployed separately. Upgrade it before the new service
  // starts, while leaving installations without that module untouched.
  const roomBase=await client.query("select to_regclass('public.room_spaces') as name");
  if(roomBase.rows[0]?.name){
    await client.query(roomExperienceSql);
    const roomColumns=await client.query("select column_name from information_schema.columns where table_schema='public' and table_name='room_spaces' and column_name in ('equipment','areas','photo_type','photo_bytes')");
    if(roomColumns.rows.length!==4)throw Object.assign(Error('Room experience schema incomplete'),{code:'ROOMS_SCHEMA'});
  }
  await inspect(client,'public');
  const certificate=await client.query("select relrowsecurity as rls from pg_class where oid='public.certificado_firmantes'::regclass");
  const bucket=await client.query("select public from storage.buckets where id='certificados-privados'");
  if(!certificate.rows[0]?.rls||bucket.rows[0]?.public!==false)throw Object.assign(Error('Private certificate storage required'),{code:'CERTIFICATE_STORAGE'});
  for(const table of ['scorm_packages','scorm_attempts','scorm_sessions']){
    const state=await client.query('select relrowsecurity as rls from pg_class where oid=$1::regclass',['public.'+table]);
    const rights=await client.query("select has_table_privilege('anon',$1,'SELECT') as anon,has_table_privilege('authenticated',$1,'SELECT') as authenticated,has_table_privilege('service_role',$1,'SELECT,INSERT') as service",['public.'+table]);
    if(!state.rows[0]?.rls||rights.rows[0]?.anon||rights.rows[0]?.authenticated||!rights.rows[0]?.service)throw Object.assign(Error('Private SCORM tables required'),{code:'SCORM_GRANTS'});
  }
  const scormBucket=await client.query("select public from storage.buckets where id='lms-scorm'");
  if(scormBucket.rows[0]?.public!==false)throw Object.assign(Error('Private SCORM storage required'),{code:'SCORM_STORAGE'});
  const htmlRights=await client.query("select has_table_privilege('anon','public.html_step_tracking','SELECT') as anon,has_table_privilege('service_role','public.html_step_tracking','SELECT,INSERT,UPDATE') as service");
  const htmlFunction=await client.query("select has_function_privilege('anon','public.html_tracking_sync(bigint,bigint,uuid,text)','EXECUTE') as anon,has_function_privilege('service_role','public.html_tracking_sync(bigint,bigint,uuid,text)','EXECUTE') as service");
  if(htmlRights.rows[0]?.anon||!htmlRights.rows[0]?.service||htmlFunction.rows[0]?.anon||!htmlFunction.rows[0]?.service)throw Object.assign(Error('Private HTML tracking required'),{code:'HTML_TRACKING_GRANTS'});
  const immersiveRights=await client.query("select has_table_privilege('anon','public.evaluacion_feedback_ia','SELECT') as anon,has_table_privilege('authenticated','public.evaluacion_feedback_ia','SELECT') as authenticated,has_table_privilege('service_role','public.evaluacion_feedback_ia','SELECT,INSERT,UPDATE') as service");
  const immersiveFunction=await client.query("select has_function_privilege('anon','public.evaluacion_immersive_confirm(bigint,bigint,bigint,bigint,bigint,bigint[],text)','EXECUTE') as anon,has_function_privilege('service_role','public.evaluacion_immersive_confirm(bigint,bigint,bigint,bigint,bigint,bigint[],text)','EXECUTE') as service");
  if(immersiveRights.rows[0]?.anon||immersiveRights.rows[0]?.authenticated||!immersiveRights.rows[0]?.service||immersiveFunction.rows[0]?.anon||!immersiveFunction.rows[0]?.service)throw Object.assign(Error('Private immersive evaluations required'),{code:'IMMERSIVE_GRANTS'});
  await client.query("notify pgrst, 'reload schema'");
  await client.query('commit');
 }catch(error){await client.query('rollback');throw error;}
}
async function restCheck(){
 const db=require('../src/config/supabase');
 if(db.isLocalDatabase)throw Object.assign(Error('Supabase mode required'),{code:'QUALITY_MODE'});
 for(let attempt=0;attempt<15;attempt++){
  const outcomes=await Promise.all(tables.map(t=>db.from('quality_'+t).select(t==='alerts'?'intake_metrics':'*',{head:true,count:'exact'}).limit(0)));
  outcomes.push(await db.from('certificado_firmantes').select('id',{head:true,count:'exact'}).limit(0));
  outcomes.push(await db.from('cursos').select('certificacion_habilitada',{head:true,count:'exact'}).limit(0));
  outcomes.push(await db.from('perfiles_laborales').select('id',{head:true,count:'exact'}).limit(0));
  outcomes.push(await db.from('lms_campanas').select('id',{head:true,count:'exact'}).limit(0));
  outcomes.push(await db.from('usuario_roles').select('usuario_id',{head:true,count:'exact'}).limit(0));
  outcomes.push(await db.from('lms_rol_permisos').select('rol_id',{head:true,count:'exact'}).limit(0));
  outcomes.push(await db.from('scorm_packages').select('id',{head:true,count:'exact'}).limit(0));
  outcomes.push(await db.from('scorm_attempts').select('id',{head:true,count:'exact'}).limit(0));
  outcomes.push(await db.from('scorm_sessions').select('id',{head:true,count:'exact'}).limit(0));
  outcomes.push(await db.from('html_step_tracking').select('leccion_id',{head:true,count:'exact'}).limit(0));
  outcomes.push(await db.from('evaluacion_feedback_ia').select('id',{head:true,count:'exact'}).limit(0));
  if(outcomes.every(r=>!r.error))return;
  await new Promise(resolve=>setTimeout(resolve,2000));
 }
 throw Object.assign(Error('REST schema not ready'),{code:'QUALITY_REST'});
}
async function main(){
 let stage='connection',client;
 try{
  const value=process.env.SUPABASE_DB_URL?.trim().replace(/^(['"])(.*)\1$/,'$2');
  if(!value)throw Object.assign(Error('Direct database URL required'),{code:'QUALITY_DB_URL'});
  sameProject(value,process.env.SUPABASE_URL?.trim().replace(/^(['"])(.*)\1$/,'$2'));
  const {Client}=require('pg');client=new Client(clientConfig(value));await client.connect();
  verifyClientTls(client);
  stage='transactional-validation';await validate(client);console.log('Quality: SQL and private permissions validated; validation schema rolled back.');
  stage='migration';await migrate(client);console.log('Quality: additive migration committed. No sample incidents inserted.');
  stage='rest-validation';await restCheck();console.log('Quality: Supabase REST access verified. Ready for deployment.');
 }catch(error){console.error('Quality deployment stopped: '+stage+' ['+(error.code||'VALIDATION_FAILED')+']');process.exitCode=1;}
 finally{if(client)await client.end().catch(()=>{});}
}
// Supabase's HTTP client can leave idle sockets open after the checks complete.
// The migration gate is a one-shot command; return its result to Railway now.
if(require.main===module)main().then(()=>process.exit(process.exitCode??0));
module.exports={validate,migrate,inspect,sameProject,clientConfig,verifyClientTls};
