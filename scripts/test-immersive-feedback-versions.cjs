const assert=require('node:assert/strict');

const question={id:101,orden:1,enunciado:'¿Cuál es la acción correcta?',tipo:'OpcionUnica',explicacion:'Confirma los datos antes de continuar.',recurso_url:null,opciones:[{id:1001,orden:1,texto:'Omitir la confirmación',es_correcta:false},{id:1002,orden:2,texto:'Confirmar los datos',es_correcta:true}]};
const evaluation={id:10,modalidad:'Inmersiva',curso_id:20,curso:{nombre:'Curso piloto'},preguntas:[question]};
let stored=null;
const matches=(row,filters)=>Object.entries(filters).every(([key,value])=>String(row[key])===String(value));
function query(table,action='select',payload=null){
  const filters={};
  const chain={
    select(){return chain;},eq(key,value){filters[key]=value;return chain;},order(){return chain;},
    update(value){return query(table,'update',value);},upsert(value){return query(table,'upsert',value);},
    async maybeSingle(){const result=await run();return {data:result.data?.[0]||null,error:result.error};},
    then(resolve,reject){return run().then(resolve,reject);}
  };
  async function run(){
    if(table==='modulos')return {data:[],error:null};
    if(table==='evaluacion_preguntas')return {data:[question],error:null};
    if(table==='evaluacion_feedback_ia'){
      if(action==='update'&&stored&&matches(stored,filters))stored={...stored,...payload};
      if(action==='upsert')stored={...stored,...payload};
      return {data:stored&&matches(stored,filters)?[structuredClone(stored)]:[],error:null};
    }
    throw Error(`Unexpected table: ${table}`);
  }
  return chain;
}
const replace=(file,exports)=>{const id=require.resolve(file);require.cache[id]={id,filename:id,loaded:true,exports};};
replace('../src/services/supabase.service',{from:query});
replace('../src/services/evaluaciones.service',{detail:async()=>evaluation});
const generated={resultado:'incorrecto',mensaje_inicial:'Revisémoslo',concepto:'Confirmación',mensaje_final:'Confirma siempre',palabras_clave:['confirmación'],escenas:[{narracion:'Primero compara las opciones.',intencion:'correccion',conceptos_clave:['Comparación'],elementos:[{tipo:'comparacion',texto:'Omitir|Confirmar'}],animacion:'comparar',pose:'explicacion'},{narracion:'Después confirma los datos.',intencion:'refuerzo',conceptos_clave:['Datos'],elementos:[{tipo:'flecha',texto:'Confirmar datos'}],animacion:'conectar',pose:'enfasis'}]};
replace('../src/services/gemini.service',{generateStructured:async()=>generated});
const feedback=require('../src/services/immersive-feedback.service');
const user={id:1,rol:{nombre:'Administrador'}};
(async()=>{
  const old={resultado:'incorrecto',mensaje_inicial:'Antes',concepto:'Confirmación',narracion:'Versión aprobada anterior.',mensaje_final:'Confirma',palabras_clave:['confirmar'],elementos:[{tipo:'texto',texto:'Confirmar'}]};
  stored={evaluacion_id:10,pregunta_orden:1,opcion_orden:1,source_hash:feedback.sourceHash(evaluation,'',question,question.opciones[0]),contenido:old,estado:'Aprobada',aprobado_por:1,aprobado_at:'2026-01-01T00:00:00Z',historial:[]};
  const extended=await feedback.approvedFeedback(user,10,101,1001);
  assert.equal(extended.narracion,old.narracion);
  assert.equal(extended.escenas.length,2);
  assert.match(extended.escenas[1].narracion,/Omitir la confirmación.*Confirmar los datos/);
  await feedback.generate(user,10,1,1);
  assert.equal(stored.contenido.narracion,old.narracion);
  assert.equal(stored.estado,'Aprobada');
  assert.equal((await feedback.approvedFeedback(user,10,101,1001)).narracion,old.narracion);
  const candidate=(await feedback.rows(user,10)).items[0].contenido;
  assert.equal(candidate.escenas.length,2);
  await feedback.save(user,10,1,1,{estado:'Aprobada',contenido:candidate});
  assert.equal(stored.historial.length,1);
  assert.equal(stored.historial[0].contenido.narracion,old.narracion);
  assert.equal(stored.borrador_contenido,null);
  assert.equal((await feedback.approvedFeedback(user,10,101,1001)).escenas.length,2);
  console.log('Approved feedback survives regeneration until approval; history preserved OK');
})().catch(error=>{console.error(error);process.exitCode=1;});
