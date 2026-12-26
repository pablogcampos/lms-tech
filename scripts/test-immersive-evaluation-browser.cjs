const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const source=fs.readFileSync(path.join(__dirname,'../frontend-gas/immersive_evaluation.html'),'utf8');
const avatar=fs.readFileSync(path.join(__dirname,'../frontend-gas/assets/tutor-panda-poses.png')).toString('base64');
const css='body{font-family:Arial,sans-serif;margin:0}'+source.match(/<style>([\s\S]*?)<\/style>/)[1].replace('/assets/tutor-panda-poses.png','data:image/png;base64,'+avatar);
const script=source.match(/<script>([\s\S]*?)<\/script>/)[1];
(async()=>{
 const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
 const browser=await chromium.launch({headless:true,executablePath:fs.existsSync(edge)?edge:undefined});
 try{for(const width of [390,1366]){
   const page=await browser.newPage({viewport:{width,height:768}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.setContent(`<!doctype html><html lang="es"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style><body><div id="immersiveEvaluationRoot" hidden></div><div id="immersiveFeedbackAdminRoot" hidden></div></body></html>`);
   await page.evaluate(()=>{window.escapeHtml=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');window.Swal={fire:()=>{}};});
   await page.addScriptTag({content:script});
   await page.evaluate(()=>{ImmersiveEvaluation.preview=true;ImmersiveEvaluation.previewFeedbacks=[{pregunta_orden:1,opcion_orden:1,contenido:{mensaje_inicial:'Respuesta de ejemplo',concepto:'Revisa el material del curso',narracion:'Esta es una explicación aprobada.',elementos:[{tipo:'texto',texto:'Idea clave',pose:'explicacion'}],mensaje_final:'Continúa.'}}];ImmersiveEvaluation.data={evaluacion:{titulo:'Evaluación de prueba',preguntas:[{id:1,orden:1,tipo:'OpcionUnica',enunciado:'¿Cuál es la respuesta correcta?',opciones:[{id:11,orden:1,texto:'Alternativa corta',es_correcta:true},{id:12,orden:2,texto:'Alternativa con una descripción más extensa',es_correcta:false}]}],curso:{nombre:'Curso de prueba'}},intento:{id:0,estado:'EnProgreso',numero_intento:1}};ImmersiveEvaluation.root.hidden=false;ImmersiveEvaluation.render();});
   assert.equal(await page.locator('.ie-option').count(),2);
   assert.equal(await page.locator('.ie-avatar').getAttribute('data-pose'),'neutra');
   assert(await page.locator('.ie-avatar').evaluate(e=>getComputedStyle(e).backgroundImage.includes('data:image/png')));
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Horizontal overflow at '+width);
   await page.locator('.ie-option').first().click();await page.getByRole('button',{name:'Confirmar respuesta'}).click();
   assert.match(await page.locator('.ie-content').textContent(),/Respuesta de ejemplo/);
   await page.getByRole('button',{name:'Ver explicación'}).click();assert.equal(await page.locator('.ie-board').count(),1);
   await page.waitForTimeout(1450);assert.equal(await page.locator('.ie-board-item.visible').count(),1);
   await page.getByRole('button',{name:'Finalizar evaluación'}).click();assert.match(await page.locator('.ie-result').textContent(),/No se creó ningún intento/);
   await page.evaluate(()=>{window.EvaluacionesService={feedback:async()=>({items:[{pregunta:'Pregunta aprobada',opcion:'Respuesta A',pregunta_orden:1,opcion_orden:1,es_correcta:true,estado:'Borrador',desactualizada:false,contenido:{mensaje_inicial:'Bien hecho',concepto:'Concepto',narracion:'Explicación aprobada',palabras_clave:['idea'],elementos:[{tipo:'texto',texto:'Idea clave',pose:'explicacion'}],mensaje_final:'Continúa',requiere_revision:false}}]})};});
   await page.evaluate(()=>{ImmersiveEvaluation.adminRoot.hidden=false;return ImmersiveEvaluation.refreshFeedbackAdmin(1)});
   assert.equal(await page.locator('#ie-message-0').count(),1);assert.equal(await page.evaluate(()=>ImmersiveEvaluation.editorContent(0).concepto),'Concepto');
   await page.locator('.ie-admin-card summary').click();await page.getByRole('button',{name:'Previsualizar'}).click();assert.equal(await page.locator('.ie-board').count(),1);
   await page.getByRole('button',{name:'Volver al editor'}).click();assert.equal(await page.locator('#immersiveFeedbackAdminRoot').getAttribute('hidden'),null);
   assert.deepEqual(errors,[]);
   if(process.env.IMMERSIVE_SCREENSHOTS){fs.mkdirSync(process.env.IMMERSIVE_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.IMMERSIVE_SCREENSHOTS,`immersive-${width}.png`)});}
   await page.close();console.log('Immersive evaluation UI '+width+'px OK');
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
