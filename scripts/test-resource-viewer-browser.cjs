// Real browser layout/lifecycle regression. Office itself is stubbed, not a live-service test.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const express=require('express'),sharp=require('sharp'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),dir=path.join(root,'frontend-gas');
const read=name=>fs.readFileSync(path.join(dir,name+'.html'),'utf8');
const blocks=(text,tag)=>[...text.matchAll(new RegExp('<'+tag+'[^>]*>([\\s\\S]*?)</'+tag+'>','g'))].map(m=>m[1]).join('\n');
const styles=[...read('index').matchAll(/include\('([^']+)'\)/g)].map(m=>blocks(read(m[1]),'style')).join('\n');
const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||(fs.existsSync(edge)?edge:undefined);
const sprite=read('ui_icons').match(/<svg class="ui-icon-defs"[\s\S]*?<\/svg>/)[0];
const fixture='<body class="course-focus">'+sprite+'<main id="appShell" class="tc-student"><section class="workspace"><div class="content-wrap"><section id="view-student-course-player" class="view active"><div id="studentCoursePlayerBody"></div></section></div></section></main><input id="aiAssistantToggle" type="checkbox" hidden>';

async function visibleMaterial(page,kind,immersive=true){
 await page.waitForFunction(k=>{
  const section=document.querySelector('[data-resource-kind="'+k+'"]');
  const media=section?.querySelector('img,iframe'),rect=media?.getBoundingClientRect();
  return section?.getAttribute('aria-busy')==='false'&&section.querySelector('.lesson-resource-state').hidden&&rect?.width>80&&rect.height>80;
 },kind);
 const box=await page.locator('[data-resource-kind="'+kind+'"] img,[data-resource-kind="'+kind+'"] iframe').first().boundingBox();
 if(immersive){assert(box.y>=0&&box.y+box.height<=page.viewportSize().height+1,JSON.stringify(box));assert(box.x>=0&&box.x+box.width<=page.viewportSize().width+1);}
 if(kind==='image')assert(await page.locator('[data-resource-kind="image"] img').first().evaluate(img=>img.complete&&img.naturalWidth===1200));
 if(kind==='office')assert.match(await page.frameLocator('[data-resource-kind="office"] iframe').first().locator('h1').textContent(),/Presentación/);
}

(async()=>{
 const picture=await sharp({create:{width:1200,height:675,channels:3,background:'#00a9e0'}}).png().toBuffer();
 let imageFails=true,officeStalls=false,pendingOffice=null;
 const app=express();
 app.get(['/sample.png','/retry.png'],(req,res)=>req.path==='/retry.png'&&imageFails?res.status(503).send('unavailable'):res.type('png').send(picture));
 app.use('/assets',express.static(path.join(dir,'assets')));
 app.get('/',(req,res)=>res.send('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0}.d-none{display:none!important}'+styles+'</style>'+fixture));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 const browser=await chromium.launch({headless:true,executablePath});
 try{
  for(const viewport of [{width:1366,height:768},{width:390,height:844}]){
   const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',e=>errors.push(e.message));
   const officeResponse={contentType:'text/html; charset=utf-8',body:'<body style="background:#00a9e0;color:white"><h1>Presentación de prueba</h1></body>'};
   await page.route('https://view.officeapps.live.com/**',async route=>{if(officeStalls){pendingOffice=route;return;}await route.fulfill(officeResponse);});
   await page.goto('http://127.0.0.1:'+server.address().port);
   // Load after DOMContentLoaded: exercise the real renderer without booting/authenticating the application.
   await page.addScriptTag({content:blocks(read('ui_icons'),'script')});
   await page.addScriptTag({content:blocks(read('scripts'),'script')});
   await page.addScriptTag({content:'const ApiService={request:async()=>({data:{balance:0,rewards:[]}})};'});
   for(const name of ['course_focus','html_viewer','tutor_lite','lesson_studio','resource_viewer'])await page.addScriptTag({content:blocks(read(name),'script')});
   await page.evaluate(()=>{
    AppState.usuario={id:2,rol:{nombre:'Estudiante'}};AppState.cursoActual={id:1,nombre:'Curso de prueba'};AppState.studentOutlineOpen=false;
    const ppt={nombre_original:'Movistar.pptx',url:'https://example.supabase.co/storage/v1/object/public/lms-recursos/a.pptx'},image={nombre_original:'Movistar.png',url:'/sample.png'};
    AppState.studentLessons=[
     {titulo:'HTML',tipo_contenido:'HTML',contenido_html:'<h1>HTML de prueba</h1>'},
     {titulo:'Presentación',tipo_contenido:'Archivo',recursos:[ppt]},
     {titulo:'Imagen',tipo_contenido:'Archivo',recursos:[image]},
     {titulo:'Enlace PPT',tipo_contenido:'URL',url_externa:ppt.url},
     {titulo:'Enlace imagen',tipo_contenido:'URL',url_externa:image.url},
     {titulo:'Varios archivos',tipo_contenido:'Archivo',recursos:[ppt,image]},
     {titulo:'Imagen temporalmente inaccesible',tipo_contenido:'Archivo',recursos:[{...image,url:'/retry.png'}]}
    ].map((lesson,index)=>({...lesson,id:index+1,progreso:{completado:true}}));
    AppState.studentLessonIndex=0;renderStudentCoursePlayer();
   });
   if(process.env.VIEWER_SCREENSHOTS){fs.mkdirSync(process.env.VIEWER_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.VIEWER_SCREENSHOTS,'course-html-'+viewport.width+'.png'),fullPage:true});}
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Course player must fit the viewport');
   await page.waitForFunction(()=>document.getElementById('focusTopBalance')?.textContent==='0');
   assert(await page.evaluate(()=>{const next=document.querySelector('.student-next-action');return !next||next.getBoundingClientRect().right<=innerWidth+1;}),'Next action must stay inside the viewport');
   assert(await page.evaluate(()=>{const activity={id:10,titulo:'Prueba',tipo_actividad:'Evaluacion',es_actividad:true};return renderJourneyActivity(activity).includes('course-activity-loading')&&renderJourneyActivity(activity).includes('#ui-clipboard-check')&&renderJourneyActivity({...activity,tipo_actividad:'Foro'}).includes('#ui-messages-square');}),'Activity loading states must use contextual SVG and skeletons');
   await page.evaluate(()=>setTutorOpen(true,false));
   await page.waitForTimeout(250);
   const tutorLayout=await page.evaluate(()=>{const player=document.querySelector('.student-course-player'),tutor=document.querySelector('#tutorLite'),actions=document.querySelector('.student-player-actions');return{playerRight:player.getBoundingClientRect().right,tutorLeft:tutor.getBoundingClientRect().left,tutorBottom:tutor.getBoundingClientRect().bottom,actionsTop:actions.getBoundingClientRect().top};});
   if(viewport.width>=1200)assert(tutorLayout.playerRight<=tutorLayout.tutorLeft+1,'Desktop tutor must sit beside the material');
   if(process.env.VIEWER_SCREENSHOTS)await page.screenshot({path:path.join(process.env.VIEWER_SCREENSHOTS,'course-tutor-'+viewport.width+'.png')});
   await page.evaluate(()=>setTutorOpen(false,false));
   await page.evaluate(()=>toggleStudentOutline(true));
   assert(await page.locator('#focusOutlinePanel .focus-module').count()>0,'Course modules must remain available');
   assert(await page.locator('#focusOutlinePanel .focus-type-icon use').count()>0,'Course outline must use SVG icons');
   if(process.env.VIEWER_SCREENSHOTS){await page.waitForTimeout(250);await page.screenshot({path:path.join(process.env.VIEWER_SCREENSHOTS,'course-outline-'+viewport.width+'.png')});}
   await page.evaluate(()=>toggleStudentOutline(false));
   await page.evaluate(()=>toggleHtmlImmersive(true));
   // Actual Next button: HTML -> PPT -> image -> PPT URL -> image URL, preserving immersion.
   for(const kind of ['office','image','office','image']){
    await page.getByRole('button',{name:'Lección siguiente',exact:true}).click();
    await page.waitForFunction(()=>HtmlViewer.root.classList.contains('html-immersive'));
    await visibleMaterial(page,kind);
   }
   await page.evaluate(()=>selectStudentLesson(1));await visibleMaterial(page,'office');
   await page.evaluate(()=>{window.originalMedia=document.querySelector('.lesson-content iframe');window.originalFrame=originalMedia.contentWindow;toggleHtmlImmersive(false);});
   await visibleMaterial(page,'office',false);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Office player must fit the viewport');
   if(process.env.VIEWER_SCREENSHOTS)await page.screenshot({path:path.join(process.env.VIEWER_SCREENSHOTS,'course-office-'+viewport.width+'.png')});
   await page.evaluate(()=>toggleHtmlImmersive(true));await visibleMaterial(page,'office');
   assert(await page.evaluate(()=>originalMedia===document.querySelector('.lesson-content iframe')&&originalFrame===originalMedia.contentWindow),'Mode switches must preserve the resource browsing context');
   await page.locator('[data-immersive-fullscreen]').click();
   await page.waitForFunction(()=>document.fullscreenElement?.id==='studentCoursePlayerBody');
   await page.getByRole('button',{name:'Lección siguiente',exact:true}).click();await visibleMaterial(page,'image');
   assert(await page.evaluate(()=>document.fullscreenElement?.id==='studentCoursePlayerBody'),'Navigation must keep native fullscreen');
   await page.evaluate(()=>document.exitFullscreen());
   await page.evaluate(()=>selectStudentLesson(5));await visibleMaterial(page,'office');
   await page.locator('[data-resource-kind="image"]').scrollIntoViewIfNeeded();await visibleMaterial(page,'image');
   await page.evaluate(()=>{selectStudentLesson(2);});await visibleMaterial(page,'image');
   await page.locator('[data-immersive-index]').click();await page.getByRole('button',{name:'Cerrar índice',exact:true}).click();await visibleMaterial(page,'image');
   // A real failing image request must produce a usable error, then recover on retry.
   imageFails=true;await page.evaluate(()=>selectStudentLesson(6));
   await page.getByRole('button',{name:'Reintentar carga',exact:true}).waitFor({state:'visible'});
   assert.match(await page.locator('.lesson-resource-state p').textContent(),/No se pudo cargar/);
   imageFails=false;await page.getByRole('button',{name:'Reintentar carga',exact:true}).click();await visibleMaterial(page,'image');
   // Hung external viewer: advance the timeout, verify fallback, then retry it.
   officeStalls=true;await page.clock.install();await page.evaluate(()=>selectStudentLesson(1));
   await page.waitForFunction(()=>document.querySelector('.lesson-resource-preview')?.getAttribute('aria-busy')==='true');
   await page.clock.fastForward(16000);
   await page.getByRole('button',{name:'Reintentar carga',exact:true}).waitFor({state:'visible'});
   assert.match(await page.locator('.lesson-resource-state p').textContent(),/no respondió/);
   officeStalls=false;if(pendingOffice){await pendingOffice.abort();pendingOffice=null;}
   await page.getByRole('button',{name:'Reintentar carga',exact:true}).click();await page.clock.resume();await visibleMaterial(page,'office');
   // No stale callbacks from the previous file may cover the next lesson.
   await page.evaluate(()=>{selectStudentLesson(1);selectStudentLesson(2);});await visibleMaterial(page,'image');
   await page.evaluate(()=>{AppState.studentLessons[0].progreso={completado:false};selectStudentLesson(0);});
   assert(await page.locator('.student-next-action [onclick="navigateStudentLesson(1)"]').isDisabled(),'An incomplete step must block Next');
   assert.deepEqual(errors,[]);
   if(process.env.VIEWER_SCREENSHOTS){fs.mkdirSync(process.env.VIEWER_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.VIEWER_SCREENSHOTS,'resource-'+viewport.width+'.png')});}
   console.log('PASS resource viewer '+viewport.width+'px: navigation, URL formats, immersive/fullscreen, preserved iframe, multiple files, load failure/retry and timeout.');
   await page.close();
  }
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
