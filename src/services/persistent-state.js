// Small operational documents, with optimistic concurrency across backend instances.
// Mutators must be synchronous and side-effect free: a conflict reruns them.
const fs=require('fs'),path=require('path');
const AppError=require('../utils/AppError');
function createStore(db,name,file,initial){
 function localRead(){return fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):initial();}
 async function snapshot(){const {data,error}=await db.from('lms_state').select('payload,revision').eq('name',name).maybeSingle();if(error)throw new AppError('No se pudo leer el almacenamiento persistente',503);return data||{payload:initial(),revision:0};}
 function read(){return db.isLocalDatabase?localRead():snapshot().then(s=>s.payload);}
 function change(fn){
  if(db.isLocalDatabase){const state=localRead(),result=fn(state);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file+'.tmp',JSON.stringify(state,null,2));fs.renameSync(file+'.tmp',file);return result;}
  return (async()=>{for(let attempt=0;attempt<12;attempt++){const s=await snapshot(),result=fn(s.payload);if(result?.then)throw new Error('State mutators must be synchronous');const {data,error}=await db.rpc('lms_state_compare_swap',{p_name:name,p_revision:s.revision,p_payload:s.payload});if(error)throw new AppError('No se pudo guardar el almacenamiento persistente',503);if(data===true)return result;await new Promise(r=>setTimeout(r,10+Math.random()*40));}throw new AppError('Hay cambios concurrentes. Vuelve a intentarlo.',409);})();
 }
 return {read,change};
}
module.exports={createStore};
