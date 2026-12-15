const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..','frontend-gas');
const read=name=>fs.readFileSync(path.join(root,name+'.html'),'utf8');
const blocks=(source,tag)=>[...source.matchAll(new RegExp('<'+tag+'[^>]*>([\\s\\S]*?)</'+tag+'>','g'))].map(match=>match[1]).join('\n');
const css=[...read('index').matchAll(/include\('([^']+)'\)/g)].map(match=>blocks(read(match[1]),'style')).join('\n');
const iconSource=read('ui_icons'),sprite=iconSource.match(/<svg class="ui-icon-defs"[\s\S]*?<\/svg>/)[0];
const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const screenshots=process.env.ACADEMIC_SCREENSHOTS||path.join(os.tmpdir(),'techcenter-academic-workspace');
const fixture={
 dashboard:{avanceGeneral:53,cursosCompletados:1,certificadosObtenidos:0,cursos:[
  {id:1,nombre:'Portabilidad Movistar: de cero a experto',descripcion_corta:'Diagnóstico, propuesta comercial y atención al cliente.',avance:100},
  {id:2,nombre:'Atención y comunicación con clientes de distintas campañas',descripcion_corta:'Practica escucha activa y respuestas claras.',avance:42},
  {id:3,nombre:'Introducción a la plataforma',descripcion_corta:'Conoce el entorno de aprendizaje.',avance:0},
 ]},
 evaluations:[
  {id:10,titulo:'Evaluación inicial',curso:{nombre:'Portabilidad Movistar'},estado_estudiante:'Pendiente',fecha_limite:'2026-12-16',intentos_permitidos:2},
  {id:11,titulo:'Evaluación final',curso:{nombre:'Portabilidad Movistar'},estado_estudiante:'Aprobado',ultimo_intento:{estado:'Aprobado',porcentaje:85,puntaje_obtenido:17,puntaje_total:20,numero_intento:1,calificado_at:'2026-12-14T15:00:00Z'},mostrar_resultado:true},
 ],
 live:{plan:{title:'Programa Movistar',dates:['2026-12-15','2026-12-16'],target:100,dailyAmount:50},attendance:[{date:'2026-12-15',status:'Presente',academic:'Acreditado',payment:'Pendiente'},{date:'2026-12-16',status:'Pendiente',academic:'Pendiente',payment:'Pendiente'}],balance:140,payment:{configured:true,validated:50,paid:0},tasks:[{id:'task-1',title:'Entregable de práctica',instructions:'Analiza un caso.',due:'2026-12-17',submission:null},{id:'task-2',title:'Caso revisado',instructions:'Presenta tu propuesta.',submission:{status:'Aprobado',answer:'Propuesta enviada',feedback:'Buen análisis',reviewedAt:'2026-12-14T15:00:00Z'}}],tickets:[],rewards:[],badges:[],messages:[]}
};

(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:fs.existsSync(edge)?edge:undefined});
 fs.mkdirSync(screenshots,{recursive:true});
 try{
  for(const viewport of [{width:1366,height:768},{width:1440,height:900},{width:1920,height:1080},{width:390,height:844}]){
   const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.setContent(`<!doctype html><html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0}.view{display:none}.view.active{display:block}${css}</style><body>${sprite}<main id="appShell" class="tc-student"><aside id="sidebar" class="sidebar"><div class="sidebar-header">Techcenter+ Learning</div></aside><section class="workspace"><header class="topbar"><span id="viewTitle">Mi ruta</span></header><div class="content-wrap"><section id="view-student-workspace" class="view sw-page active"></section></div></section></main></body></html>`);
   await page.addScriptTag({content:blocks(iconSource,'script')});
   await page.addScriptTag({content:'const AppState={usuario:{id:2,Nombres:"Ana",rol:{nombre:"Estudiante"}},context:"aprendizaje"};const escapeHtml=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll("\\\"","&quot;");const formatDate=s=>new Intl.DateTimeFormat("es-PE",{timeZone:"America/Lima",day:"numeric",month:"short",year:"numeric"}).format(new Date(s));const showBrandAlert=()=>{};const showView=()=>{};const openStudentCourse=id=>window.openedCourse=id;const takeEvaluation=id=>window.openedEvaluation=id;const viewEvaluationResult=()=>{};'});
   await page.addScriptTag({content:blocks(read('student_workspace'),'script')});
   await page.addScriptTag({content:blocks(read('learning_operations'),'script')});
   await page.evaluate(()=>{window.submitLearningTask=id=>window.openedTask=id;});
   assert.deepEqual(await page.evaluate(()=>[
    swEvaluationState({estado_estudiante:'EnProgreso'}).group,
    swEvaluationState({estado_estudiante:'PendienteCalificacion'}).group,
    swEvaluationState({estado_estudiante:'Vencida'}).group,
    swEvaluationState({estado_estudiante:'Desaprobado',permitir_reintentos:true,intentos_permitidos:2,ultimo_intento:{numero_intento:1}}).group,
    swEvaluationState({estado_estudiante:'Desaprobado',permitir_reintentos:true,intentos_permitidos:2,ultimo_intento:{numero_intento:2}}).group,
    swTaskState({submission:{status:'Devuelto'}}).group,
    swTaskState({submission:{status:'En revisión'}}).group,
   ]),['pending','review','finished','pending','finished','pending','review']);
   await page.evaluate(data=>{AppState.dashboardData=data.dashboard;AppState.evaluaciones=data.evaluations;StudentWorkspace.live=data.live;StudentWorkspace.view='plan';renderStudentWorkspace();},fixture);
   assert.equal(await page.locator('.sw-ring span').first().textContent(),'33%Cursos finalizados');
   assert.equal(await page.locator('.sw-timeline>li').count(),4);
   assert.equal(await page.locator('.sw-activity-list .sw-row').count(),2);
   assert.match(await page.locator('.sw-activity-list .sw-row').first().textContent(),/15 dic/,'A configured date must not shift to the previous day');
   assert.equal(await page.getByRole('button',{name:/Continuar curso/}).count(),1);
   await page.getByRole('button',{name:/Continuar curso/}).click();
   assert.equal(await page.evaluate(()=>window.openedCourse),2);
   assert.equal(await page.locator('.sw-timeline .ui-icon use').count()>0,true);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`Route overflow at ${viewport.width}`);
   await page.screenshot({path:path.join(screenshots,`route-${viewport.width}.png`),fullPage:true});
   await page.evaluate(()=>{StudentWorkspace.view='evaluaciones';renderStudentWorkspace();});
   assert.equal(await page.locator('.sw-metric strong').first().textContent(),'4');
   assert.equal(await page.locator('.sw-activity').count(),4);
   assert.match(await page.locator('.sw-activity').nth(1).textContent(),/85%/);
   assert.match(await page.locator('.sw-activity').nth(1).textContent(),/Intento 1/);
   assert.match(await page.locator('.sw-feedback').textContent(),/Buen análisis/);
   await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
   await page.getByRole('button',{name:'Iniciar evaluación'}).click();
   await page.waitForTimeout(50);
   assert.deepEqual(await page.evaluate(()=>({id:window.openedEvaluation,scroll:window.scrollY})),{id:10,scroll:0});
   await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
   await page.getByRole('button',{name:'Entregar actividad'}).click();
   await page.waitForTimeout(50);
   assert.deepEqual(await page.evaluate(()=>({id:window.openedTask,scroll:window.scrollY})),{id:'task-1',scroll:0});
   await page.getByRole('button',{name:'Pendientes',exact:true}).click();
   assert.equal(await page.locator('.sw-activity').count(),2);
   await page.getByRole('button',{name:'Todas',exact:true}).click();
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`Activities overflow at ${viewport.width}`);
   await page.screenshot({path:path.join(screenshots,`evaluations-${viewport.width}.png`),fullPage:true});
   await page.evaluate(()=>{StudentWorkspace.view='student-progress';StudentWorkspace.period='preparation';renderStudentWorkspace();});
   assert.equal(await page.locator('.sw-ring span').first().textContent(),'53%Avance de lecciones');
   assert.equal(await page.locator('.sw-course-progress-row').count(),3);
   assert.match(await page.locator('.sw-coins-compact').textContent(),/S\/\s*50/);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`Preparation overflow at ${viewport.width}`);
   await page.screenshot({path:path.join(screenshots,`progress-${viewport.width}.png`),fullPage:true});
   await page.getByRole('tab',{name:/Capacitación formal/}).click();
   assert.equal(await page.locator('.sw-ring span').first().textContent(),'50%Jornadas acreditadas');
   assert.equal(await page.locator('.sw-timeline>li').count(),2);
   assert.match(await page.locator('.sw-day-detail').first().textContent(),/Pago registrado: Pendiente/);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`Formal progress overflow at ${viewport.width}`);
   await page.screenshot({path:path.join(screenshots,`formal-${viewport.width}.png`),fullPage:true});
   await page.evaluate(()=>{AppState.dashboardData={cursos:[],avanceGeneral:0,cursosCompletados:0};AppState.evaluaciones=[];StudentWorkspace.live={plan:null,tasks:[],attendance:[],balance:0,payment:{configured:false},tickets:[],rewards:[],badges:[]};StudentWorkspace.view='plan';renderStudentWorkspace();});
   assert.match(await page.locator('.sw-empty-state').first().textContent(),/Sin cursos asignados/);
   await page.evaluate(()=>{StudentWorkspace.view='student-progress';StudentWorkspace.period='formal';renderStudentWorkspace();});
   assert.match(await page.locator('.sw-empty-state').first().textContent(),/Sin jornadas programadas/);
   assert.match(await page.locator('.sw-coins-compact').textContent(),/condiciones económicas.*no están disponibles/);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`Horizontal overflow at ${viewport.width}`);
   assert.deepEqual(errors,[]);
   console.log(`PASS academic workspace ${viewport.width}x${viewport.height}: route, activities, filters, feedback, progress, jornadas, economy, empty states and responsive width`);
   await page.close();
  }
 }finally{await browser.close();}
 console.log('SCREENSHOTS '+screenshots);
})().catch(error=>{console.error(error);process.exitCode=1;});
