const fs=require('node:fs');
const path=require('node:path');
const tls=require('node:tls');
const {Pool}=require('pg');
let pool;
function connection(){
  if(String(process.env.DATA_MODE||'offline').toLowerCase()!=='supabase')return null;
  if(pool)return pool;
  const raw=process.env.SUPABASE_DB_URL?.trim().replace(/^(['"])(.*)\1$/,'$2');
  if(!raw)throw Error('Room reservations require SUPABASE_DB_URL');
  const url=new URL(raw);
  for(const key of ['ssl','sslmode','sslcert','sslkey','sslrootcert','sslnegotiation','uselibpqcompat'])url.searchParams.delete(key);
  const ca=fs.readFileSync(path.join(__dirname,'../../scripts/certs/supabase-prod-ca-2021.crt'),'utf8');
  pool=new Pool({connectionString:url.toString(),ssl:{rejectUnauthorized:true,ca:[...tls.rootCertificates,ca]},max:5,connectionTimeoutMillis:10000,query_timeout:20000});
  return pool;
}
async function query(sql,params=[]){return connection().query(sql,params);}
async function transaction(work){const client=await connection().connect();try{await client.query('begin');const result=await work(client);await client.query('commit');return result;}catch(error){await client.query('rollback').catch(()=>{});throw error;}finally{client.release();}}
module.exports={connection,query,transaction};
