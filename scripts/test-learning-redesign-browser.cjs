const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..','frontend-gas'),index=fs.readFileSync(path.join(root,'index.html'),'utf8');
const include=name=>fs.readFileSync(path.join(root,name+'.html'),'utf8');
const blocks=(source,tag)=>[...source.matchAll(new RegExp('<'+tag+'[^>]*>([\\s\\S]*?)</'+tag+'>','g'))].map(match=>match[1]).join('\n');
const css='.dropdown-menu{display:none}.d-none{display:none!important}\n'+[...index.matchAll(/include\('([^']+)'\)/g)].map(match=>blocks(include(match[1]),'style')).join('\n');
const iconSource=include('ui_icons'),sprite=iconSource.match(/<svg class="ui-icon-defs"[\s\S]*?<\/svg>/)[0];
const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:fs.existsSync(edge)?edge:undefined});
 try{
  for(const width of [390,768,1366]){
   const page=await browser.newPage({viewport:{width,height:840}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.setContent('<!doctype html><html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><body>'+sprite+'<main id="appShell" class="tc-student"><aside id="sidebar" class="sidebar"><div class="sidebar-header">Techcenter+ Learning</div><nav id="sideNav" class="side-nav"></nav></aside><section class="workspace">'+include('components_navbar')+'<div class="content-wrap"><section id="view-student-workspace" class="view sw-page active"></section></div></section></main></body></html>');
   await page.addScriptTag({content:blocks(iconSource,'script')});
   await page.addScriptTag({content:'const AppState={usuario:{Nombres:"Ana López",rol:{nombre:"Estudiante"}},dashboardData:{avanceGeneral:45,cursosCompletados:1,cursos:[{id:1,nombre:"Movistar",avance:45},{id:2,nombre:"Atención",avance:100}]},evaluaciones:[{id:9,titulo:"Evaluación inicial",estado_estudiante:"Pendiente"}]};const escapeHtml=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll("\\\"","&quot;");const showBrandAlert=()=>{};'});
   await page.addScriptTag({content:blocks(include('student_workspace'),'script')});
   await page.addScriptTag({content:blocks(include('learning_operations'),'script')});
   await page.addScriptTag({content:'function formatDate(value){return String(value).slice(0,10)}'});
   await page.addScriptTag({content:'function isStudent(){return true}'});
   const appSource=include('scripts');
   await page.addScriptTag({content:appSource.slice(appSource.indexOf('const MENUS ='),appSource.indexOf("document.addEventListener('DOMContentLoaded'"))+appSource.slice(appSource.indexOf('function renderMenu()'),appSource.indexOf('function showView(viewName)'))});
   await page.evaluate(()=>{renderMenu();document.querySelector('[data-view=dashboard]').classList.add('active');});
   assert.equal(await page.locator('.side-nav-group').count(),3);
   assert.equal(await page.locator('#sideNav .ui-icon use').count(),8);
   assert.equal(await page.locator('#toggleSidebar .ui-icon use').getAttribute('href'),'#ui-panel-left');
   assert.equal(await page.locator('#notificationsButton .ui-icon use').getAttribute('href'),'#ui-bell');
   assert.equal(await page.locator('.profile-avatar .ui-icon use').getAttribute('href'),'#ui-user-round');
   assert.equal(await page.locator('.main-navigation .ui-icon use').count(),5);
   await page.evaluate(()=>{StudentWorkspace.live={balance:42,plan:{title:'Programa Movistar',target:100,dates:['2026-12-01','2026-12-02','2026-12-03']},attendance:[],tickets:[],tasks:[],rewards:[],badges:[]};renderStudentWorkspace();});
   assert.equal(await page.locator('.sw-heading h1').textContent(),'Hola, Ana');
   assert.equal(await page.locator('.sw-route li').count(),3);
   assert.match(await page.locator('.sw-hero h2').textContent(),/Movistar/);
   assert.match(await page.locator('.sw-metric').last().textContent(),/42/);
   assert.equal(await page.locator('.sw-metric .ui-icon use').count(),4);
   assert.equal(await page.locator('.sw-hero-mark .ui-icon use').getAttribute('href'),'#ui-book-open');
   assert.equal(await page.locator('.sw-page i.fa-solid,.sw-page i.fa-regular').count(),0);
   assert(await page.locator('.sw-panel').evaluateAll(nodes=>nodes.every(node=>node.getBoundingClientRect().width>0)));
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Unexpected horizontal page overflow at '+width+' '+JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(node=>node.getBoundingClientRect().right>innerWidth+1&&getComputedStyle(node).position!=='fixed').slice(0,12).map(node=>[node.tagName,node.className?.baseVal||node.className,node.getBoundingClientRect().right]))));
   assert.equal(await page.locator('.side-link.active').evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(23, 58, 89)');
   if(process.env.LEARNING_UI_SCREENSHOTS){fs.mkdirSync(process.env.LEARNING_UI_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.LEARNING_UI_SCREENSHOTS,'learning-'+width+'.png'),fullPage:true});}
   await page.evaluate(()=>{StudentWorkspace.view='plan';StudentWorkspace.live.plan.dates=['2026-12-01','2026-12-02'];renderStudentWorkspace();});
   assert.equal(await page.locator('.sw-timeline>li').count(),3,'Route must show two assigned courses and a goal');
   assert.equal(await page.locator('.sw-activity-list .sw-row').count(),2,'Jornadas must follow configured dates');
   await page.evaluate(()=>{StudentWorkspace.view='dashboard';StudentWorkspace.live.plan=null;renderStudentWorkspace();});
   assert.equal(await page.locator('.sw-route li').count(),2,'Course route must use assigned courses when dates are absent');
   await page.evaluate(()=>{AppState.dashboardData.cursos.forEach(course=>course.avance=100);AppState.evaluaciones=[];StudentWorkspace.live.tasks=[];renderStudentWorkspace();});
   assert.equal(await page.locator('.sw-hero-mark use').getAttribute('href'),'#ui-trophy');
   assert.match(await page.locator('.sw-empty-state').textContent(),/Estás al día/);
   await page.evaluate(()=>{StudentWorkspace.view='evaluaciones';renderStudentWorkspace();});
   assert.match(await page.locator('.sw-empty-state').first().textContent(),/Sin actividades asignadas/);
   await page.evaluate(()=>{StudentWorkspace.view='certificados';AppState.studentCertificates=[];renderStudentWorkspace();});
   assert.match(await page.locator('.sw-empty-state').textContent(),/Sin certificados todavía/);
   await page.evaluate(()=>{document.getElementById('appShell').className='staff-live';document.getElementById('view-student-workspace').innerHTML='<article class="data-panel"><h1>Usuarios</h1><label>Buscar<input class="form-control" value=""></label><div class="table-responsive"><table class="table"><thead><tr><th>DNI</th><th>Nombre</th><th>Rol</th></tr></thead><tbody><tr><td>00000001</td><td>Persona de prueba</td><td>Formador</td></tr></tbody></table></div></article>';});
   assert(await page.locator('.data-panel').evaluate(node=>getComputedStyle(node).borderRadius==='12px'));
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Staff view overflows at '+width);
   assert.deepEqual(errors,[]);
   console.log('PASS Learning UI '+width+'px: real dashboard values, dynamic route, mobile width and no script errors.');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
