const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..','frontend-gas');
const include=name=>fs.readFileSync(path.join(root,name+'.html'),'utf8');
const index=include('index');
const blocks=(source,tag)=>[...source.matchAll(new RegExp('<'+tag+'[^>]*>([\\s\\S]*?)</'+tag+'>','g'))].map(match=>match[1]).join('\n');
const css='.view:not(.active),.dropdown-menu,.modal,.d-none{display:none!important}.table{width:100%;border-collapse:collapse}.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer}\n'+[...index.matchAll(/include\('([^']+)'\)/g)].map(match=>blocks(include(match[1]),'style')).join('\n');
const iconSource=include('ui_icons'),sprite=iconSource.match(/<svg class="ui-icon-defs"[\s\S]*?<\/svg>/)[0];
const app=include('scripts');
const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const courses=[
 {id:1,nombre:'Portabilidad Movistar',descripcion_corta:'Introducción comercial',categoria:'Ventas',campana_area:'Movistar',cantidad_modulos:4,estado:'Publicado',created_at:'2026-12-01T12:00:00Z'},
 {id:2,nombre:'Atención al cliente',descripcion_corta:'Gestión de casos',categoria:'Servicio',cantidad_modulos:2,estado:'Borrador',created_at:'2026-11-25T12:00:00Z'},
 {id:3,nombre:'Plan corporativo',descripcion_corta:'',categoria:'Ventas',cantidad_modulos:1,estado:'Inactivo',created_at:'2026-11-20T12:00:00Z'},
];
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:fs.existsSync(edge)?edge:undefined});
 try{for(const width of [390,768,1366]){
  const page=await browser.newPage({viewport:{width,height:900}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/assets/techcenter-logo*.png',route=>route.fulfill({body:fs.readFileSync(path.resolve(root,'../public/assets',path.basename(new URL(route.request().url()).pathname))),contentType:'image/png'}));
  await page.setContent('<!doctype html><html lang="es"><head><base href="http://admin.test/"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style></head><body>'+sprite+'<main id="appShell" class="app-shell">'+include('components_sidebar')+'<section class="workspace">'+include('components_navbar')+'<div class="content-wrap">'+include('components_cursos')+'</div></section></main></body></html>');
  await page.addScriptTag({content:blocks(iconSource,'script')});
  await page.addScriptTag({content:'const AppState={usuario:{Nombres:"Admin",rol:{nombre:"Administrador"}},cursos:[]};const CursosService={listar:async()=>'+JSON.stringify(courses)+'};function canManageCourses(){return true;}function isStudent(){return false;}function renderAssignedCourseOptions(){}'});
  await page.addScriptTag({content:app.slice(app.indexOf('const MENUS ='),app.indexOf("document.addEventListener('DOMContentLoaded'"))});
  await page.addScriptTag({content:app.slice(app.indexOf('function renderMenu()'),app.indexOf('function showView(viewName)'))});
  await page.addScriptTag({content:app.slice(app.indexOf('function escapeHtml(value)'),app.indexOf('function cssUrl(value)'))+app.slice(app.indexOf('async function loadCourses()'),app.indexOf('function formatDurationHours('))});
  await page.addScriptTag({content:include('admin_center').match(/function setAdminInterface\(\)[\s\S]*?(?=function adminCourses\()/)[0]});
  await page.addScriptTag({content:blocks(include('admin_design'),'script')});
  await page.evaluate(async()=>{
   setAdminInterface();renderMenu();document.querySelector('[data-view=cursos]').classList.add('active');document.getElementById('view-cursos').classList.add('active');document.getElementById('viewTitle').textContent='Cursos';
   await loadCourses();hydrateAdminIcons();
  });
  await page.locator('#sidebar .brand-logo').evaluate(img=>img.decode());
  assert.equal(await page.locator('.side-nav-group').count(),5);
  assert.equal(await page.locator('#sideNav .ui-icon use').count(),10);
  assert.equal(await page.locator('#coursesTableBody tr').count(),3);
  assert.equal(await page.locator('#courseCategoryFilter option').count(),3);
  assert.equal(await page.locator('#coursesTableBody tr').first().locator('.admin-course-actions>.btn').count(),2);
  assert.equal(await page.locator('#coursesTableBody tr').first().locator('.dropdown-item').count(),4);
  assert.equal(await page.locator('#coursesListPanel .section-logo').count(),0);
  assert.equal(await page.locator('#appShell i.fa-solid,#appShell i.fa-regular').count(),0);
  assert.equal(await page.locator('#sidebar .brand-logo').getAttribute('src'),'/assets/techcenter-logo-dark.png');
  assert(await page.evaluate(()=>Object.values(adminFaIcons).every(name=>UiIconNames.has(name))),'Legacy icon mapping contains missing Lucide symbols');
  await page.evaluate(()=>{const button=document.createElement('button');button.innerHTML='<i class="fa-solid fa-trash"></i>';document.getElementById('coursesListPanel').append(button);hydrateAdminIcons();});
  assert.equal(await page.locator('#coursesListPanel>button').getAttribute('aria-label'),'Eliminar');
  await page.locator('#coursesListPanel>button').evaluate(button=>button.remove());
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Horizontal overflow at '+width);
  if(process.env.ADMIN_UI_SCREENSHOTS){fs.mkdirSync(process.env.ADMIN_UI_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.ADMIN_UI_SCREENSHOTS,'admin-courses-'+width+'.png'),fullPage:true});}
  const actions=await page.evaluate(()=>{
   const calls=[];window.openCourseEditor=id=>calls.push(['manage',id]);window.openEditCourseModal=id=>calls.push(['edit',id]);window.duplicateCourse=id=>calls.push(['duplicate',id]);window.setCourseStatus=(id,status)=>calls.push([status,id]);window.deleteCourse=id=>calls.push(['delete',id]);
   document.querySelectorAll('#coursesTableBody tr:first-child .admin-course-actions button').forEach(button=>button.click());return calls;
  });
  assert.deepEqual(actions,[['manage',1],['edit',1],['duplicate',1],['Publicado',1],['Inactivo',1],['delete',1]]);
  assert.equal(await page.locator('#courseForm #courseName[required]').count(),1);
  await page.selectOption('#courseCategoryFilter','Servicio');await page.evaluate(()=>renderCoursesTable());assert.equal(await page.locator('#coursesTableBody tr').count(),1);
  await page.selectOption('#courseStatusFilter','Publicado');await page.evaluate(()=>renderCoursesTable());assert.match(await page.locator('#coursesTableBody').textContent(),/Sin resultados/);
  assert.deepEqual(errors,[]);
  console.log('PASS Admin UI '+width+'px: navigation, logo, course actions, filters, Lucide icons and no overflow.');
  await page.close();
 }}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
