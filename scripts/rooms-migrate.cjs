// Explicit-only migration. Never called by the LMS build or Railway pre-deploy.
const fs=require('node:fs');
const path=require('node:path');
const tls=require('node:tls');
const {Client}=require('pg');
async function main(){
  if(!process.argv.includes('--apply')||process.env.ROOMS_MIGRATION_APPROVED!=='1')throw Error('La migración requiere autorización explícita: --apply y ROOMS_MIGRATION_APPROVED=1.');
  const raw=process.env.SUPABASE_DB_URL?.trim().replace(/^(['"])(.*)\1$/,'$2'),api=process.env.SUPABASE_URL?.trim();
  if(!raw||!api)throw Error('Configura SUPABASE_DB_URL y SUPABASE_URL.');
  const url=new URL(raw),endpoint=new URL(api),ref=endpoint.hostname.match(/^([a-z0-9-]+)\.supabase\.co$/)?.[1];
  const direct=url.hostname.match(/^db\.([a-z0-9-]+)\.supabase\.co$/)?.[1],pooled=url.hostname.endsWith('.pooler.supabase.com')?decodeURIComponent(url.username).split('.').at(-1):null;
  if(!ref||endpoint.protocol!=='https:'||(direct||pooled)!==ref)throw Error('La conexión PostgreSQL no corresponde al proyecto Supabase esperado.');
  for(const key of ['ssl','sslmode','sslcert','sslkey','sslrootcert','sslnegotiation','uselibpqcompat'])url.searchParams.delete(key);
  const ca=fs.readFileSync(path.join(__dirname,'certs/supabase-prod-ca-2021.crt'),'utf8');
  const client=new Client({connectionString:url.toString(),ssl:{rejectUnauthorized:true,ca:[...tls.rootCertificates,ca]},connectionTimeoutMillis:15000,query_timeout:90000});
  try{
    await client.connect();if(!client.connection?.stream?.encrypted||!client.connection.stream.authorized)throw Error('La conexión TLS no pudo verificarse.');
    await client.query('begin');
    await client.query("set local lock_timeout='15s';set local statement_timeout='90s'");
    await client.query(fs.readFileSync(path.join(__dirname,'../migrations/025_room_reservations.sql'),'utf8'));
    await client.query(fs.readFileSync(path.join(__dirname,'../migrations/026_room_experience.sql'),'utf8'));
    const result=await client.query("select count(*)::integer as total from public.room_spaces where id in ('capacitacion','directorio')");
    if(result.rows[0].total!==2)throw Error('No se pudieron verificar los dos ambientes.');
    const columns=await client.query("select column_name from information_schema.columns where table_schema='public' and table_name='room_spaces' and column_name in ('equipment','areas','photo_type','photo_bytes')");
    if(columns.rows.length!==4)throw Error('La configuración visual de ambientes no quedó completa.');
    await client.query("notify pgrst, 'reload schema'");
    await client.query('commit');
    console.log('Reserva de Ambientes: migración aditiva verificada y aplicada.');
  }catch(error){await client.query('rollback').catch(()=>{});throw error;}finally{await client.end().catch(()=>{});}
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
