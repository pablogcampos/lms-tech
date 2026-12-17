// PostgreSQL adapter used only by tests; production uses Supabase.
const quote=s=>'"'+s.replace(/"/g,'""')+'"';
function adapter(pg){
 function from(table){
  let operation='select',columns='*',filters=[],values=[],orders=[],limit=null,offset=0,one=false,maybe=false,body,upsert=false;
  const param=v=>{values.push(v);return '$'+values.length;};
  const q={
   select(c='*'){columns=c;return q;},eq(k,v){filters.push(quote(k)+' = '+param(v));return q;},
   in(k,items){filters.push(quote(k)+' in ('+items.map(param).join(',')+')');return q;},
   gte(k,v){filters.push(quote(k)+' >= '+param(v));return q;},lte(k,v){filters.push(quote(k)+' <= '+param(v));return q;},
   ilike(k,v){filters.push(quote(k)+' ilike '+param(v));return q;},
   order(k,o={}){orders.push(quote(k)+(o.ascending===false?' desc':' asc'));return q;},
   limit(n){limit=n;return q;},range(a,b){offset=a;limit=b-a+1;return q;},
   single(){one=true;return q;},maybeSingle(){one=true;maybe=true;return q;},
   insert(v){operation='insert';body=v;return q;},update(v){operation='update';body=v;return q;},upsert(v){upsert=true;operation='insert';body=v;return q;},
   async then(resolve,reject){
    try{
     const where=filters.length?' where '+filters.join(' and '):'';
     const select=columns==='*'?'*':columns.split(',').map(k=>k==='rol:roles!usuarios_rol_id_fkey(nombre)'?"(select json_build_object('nombre',nombre) from roles where roles.id=usuarios.rol_id) as rol":quote(k)).join(',');
     let sql,count;
     if(operation==='select'){
      count=Number((await pg.query('select count(*) as n from '+quote(table)+where,values)).rows[0].n);
      sql='select '+select+' from '+quote(table)+where+(orders.length?' order by '+orders.join(','):'')+(limit!==null?' limit '+limit:'')+(offset?' offset '+offset:'');
     }else if(operation==='insert'){
      const items=Array.isArray(body)?body:[body],keys=Object.keys(items[0]);sql='insert into '+quote(table)+' ('+keys.map(quote).join(',')+') values '+items.map(item=>'('+keys.map(k=>param(item[k])).join(',')+')').join(',');
      if(upsert){const key=['quality_members','quality_v2_access'].includes(table)?'user_id':'id';sql+=' on conflict ('+key+') do update set '+keys.filter(k=>k!==key).map(k=>quote(k)+'=excluded.'+quote(k)).join(',');}
      sql+=' returning *';
     }else sql='update '+quote(table)+' set '+Object.entries(body).map(([k,v])=>quote(k)+'='+param(v)).join(',')+where+' returning *';
     const rows=(await pg.query(sql,values)).rows.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,v instanceof Uint8Array?'\\x'+Buffer.from(v).toString('hex'):v instanceof Date?v.toISOString():['elapsed_seconds','excess_seconds'].includes(k)?Number(v):v])));
     if(one&&!rows.length&&!maybe)return resolve({data:null,error:{code:'PGRST116'}});
     resolve({data:one?rows[0]||null:rows,error:null,count});
    }catch(e){resolve({data:null,error:{code:e.code,message:e.message}});}
   }
  };return q;
 }
 return {from,rpc:async(name,args)=>{try{const keys=Object.keys(args);const r=await pg.query('select '+quote(name)+'('+keys.map((k,i)=>quote(k)+' => $'+(i+1)).join(',')+') as value',keys.map(k=>typeof args[k]==='object'?JSON.stringify(args[k]):args[k]));return {data:r.rows[0].value,error:null};}catch(e){return {error:{code:e.code,message:e.message}};}}};
}
module.exports={adapter};
