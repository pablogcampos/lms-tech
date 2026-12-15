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
  for(const viewport of [{width:1366,height:768},{width:1440,height:900},{width:1920,height:1080},{width:390,height:844}]){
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
    AppState.usuario={id:2,rol:{nombre:'Estudiante'}};AppState.context='aprendizaje';AppState.cursoActual={id:1,nombre:'Curso de prueba'};AppState.studentOutlineOpen=innerWidth>900;
    const ppt={nombre_original:'Movistar.pptx',url:'https://example.supabase.co/storage/v1/object/public/lms-recursos/a.pptx'},image={nombre_original:'Movistar.png',url:'/sample.png'};
    AppState.studentLessons=[
     {titulo:'HTML interactivo',tipo_contenido:'HTML',contenido_html:'<div style="width:100%"><div style="position:relative;padding-bottom:56.25%;height:0"><iframe width="1200" height="675" style="position:absolute;width:100%;height:100%" srcdoc="<h1>Contenido interactivo</h1>" title="Contenido interactivo"></iframe></div></div>'},
     {titulo:'Presentación',tipo_contenido:'Archivo',recursos:[ppt]},
     {titulo:'Imagen',tipo_contenido:'Archivo',recursos:[image]},
     {titulo:'Enlace PPT',tipo_contenido:'URL',url_externa:ppt.url},
     {titulo:'Enlace imagen',tipo_contenido:'URL',url_externa:image.url},
     {titulo:'Varios archivos',tipo_contenido:'Archivo',recursos:[ppt,image]},
     {titulo:'Imagen temporalmente inaccesible',tipo_contenido:'Archivo',recursos:[{...image,url:'/retry.png'}]}
    ].map((lesson,index)=>({...lesson,id:index+1,progreso:{completado:true}}));
    AppState.studentLessonIndex=0;renderStudentCoursePlayer();
   });
   const layout=await page.evaluate(()=>{const box=s=>document.querySelector(s)?.getBoundingClientRect(),frame=box('.html-embed-original iframe'),embed=box('.html-embed-original'),content=box('.lesson-content'),workspace=box('.workspace'),next=box('.student-next-action .btn'),back=box('.student-player-actions>.btn'),sidebar=box('.student-player-sidebar'),actions=box('.student-player-actions');return{workspaceX:workspace.x,workspaceWidth:workspace.width,contentWidth:content.width,embedWidth:embed.width,embedHeight:embed.height,frameWidth:frame.width,frameHeight:frame.height,sidebarWidth:sidebar.width,sidebarVisible:getComputedStyle(document.querySelector('.student-player-sidebar')).display!=='none',headerVisible:getComputedStyle(document.querySelector('.focus-header')).display!=='none',nextWidth:next.width,nextRight:next.right,backX:back.x,backWidth:back.width,actionsRight:actions.right};});
   assert.equal(await page.locator('.course-lesson-controls [data-html-expand]').textContent(),'Modo inmersivo');
   assert.equal(await page.getByRole('button',{name:'Pantalla completa'}).count(),0);
   assert(Math.abs(layout.workspaceX)<1&&Math.abs(layout.workspaceWidth-viewport.width)<2,'Learning workspace must fill the browser');
   assert(!layout.headerVisible,'Course progress belongs in the outline, without a second header');
   assert(layout.embedWidth>=layout.contentWidth*.95&&layout.frameWidth>=layout.embedWidth*.95,'Authored iframe must use the available content width');
   assert(Math.abs(layout.frameHeight-layout.embedHeight)<3,'Authored iframe must retain its own ratio without clipping');
   if(viewport.width>900){assert(layout.sidebarVisible&&Math.abs(layout.sidebarWidth-280)<3,'Desktop outline must be approximately 280px');assert(layout.embedHeight>=500,'Interactive material must remain large on desktop');}
   assert(layout.nextWidth<240&&layout.backWidth<150&&layout.backX<layout.nextRight&&layout.nextRight<=layout.actionsRight+1&&layout.actionsRight-layout.nextRight<16,'Navigation controls must remain compact and at opposite ends of the footer');
   if(process.env.VIEWER_SCREENSHOTS){fs.mkdirSync(process.env.VIEWER_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.VIEWER_SCREENSHOTS,'course-html-'+viewport.width+'.png'),fullPage:true});}
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Course player must fit the viewport');
   await page.waitForFunction(()=>document.getElementById('focusTopBalance')?.textContent==='0');
   assert(await page.evaluate(()=>{const next=document.querySelector('.student-next-action');return !next||next.getBoundingClientRect().right<=innerWidth+1;}),'Next action must stay inside the viewport');
   assert(await page.evaluate(()=>{const activity={id:10,titulo:'Prueba',tipo_actividad:'Evaluacion',es_actividad:true};return renderJourneyActivity(activity).includes('course-activity-loading')&&renderJourneyActivity(activity).includes('#ui-clipboard-check')&&renderJourneyActivity({...activity,tipo_actividad:'Foro'}).includes('#ui-messages-square');}),'Activity loading states must use contextual SVG and skeletons');
   await page.evaluate(()=>setTutorOpen(true,false));
   await page.waitForTimeout(250);
   const tutorLayout=await page.evaluate(()=>{const player=document.querySelector('.student-course-player'),tutor=document.querySelector('#tutorLite'),actions=document.querySelector('.student-player-actions');return{playerRight:player.getBoundingClientRect().right,tutorLeft:tutor.getBoundingClientRect().left,tutorBottom:tutor.getBoundingClientRect().bottom,actionsTop:actions.getBoundingClientRect().top};});
   if(viewport.width>=1200)assert(tutorLayout.playerRight<=tutorLayout.tutorLeft+1,'Desktop tutor must sit beside the material');
   if(viewport.width<600)assert(tutorLayout.tutorBottom<=tutorLayout.actionsTop+6,'Mobile tutor must leave navigation available');
   if(process.env.VIEWER_SCREENSHOTS)await page.screenshot({path:path.join(process.env.VIEWER_SCREENSHOTS,'course-tutor-'+viewport.width+'.png')});
   await page.evaluate(()=>setTutorOpen(false,false));
   assert(await page.locator('#tutorLite').evaluate(el=>getComputedStyle(el).display==='none'),'Closed tutor must not cover the material');
   await page.evaluate(()=>toggleStudentOutline(true));
   assert(await page.locator('#focusOutlinePanel .focus-module').count()>0,'Course modules must remain available');
   assert(await page.locator('#focusOutlinePanel .focus-type-icon use').count()>0,'Course outline must use SVG icons');
   assert(await page.locator('#focusOutlinePanel [role="progressbar"]').count()===1,'Course progress must remain in the outline');
   assert(await page.locator('#focusOutlinePanel .focus-step-copy').first().evaluate(el=>el.getBoundingClientRect().width>130&&getComputedStyle(el).textAlign==='left'),'Outline titles must have a left-aligned text column');
   if(process.env.VIEWER_SCREENSHOTS){await page.waitForTimeout(250);await page.screenshot({path:path.join(process.env.VIEWER_SCREENSHOTS,'course-outline-'+viewport.width+'.png')});}
   await page.evaluate(()=>toggleStudentOutline(false));
   await page.evaluate(()=>toggleHtmlImmersive(true));
   assert.equal(await page.locator('.html-resource[data-html-ratio]').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(13, 23, 38)','Embedded presentation side gutters must match the immersive background');
   assert.equal(await page.locator('.html-embed-original').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)','The embedded presentation area must remain readable when its iframe is transparent');
   if(process.env.VIEWER_SCREENSHOTS)await page.screenshot({path:path.join(process.env.VIEWER_SCREENSHOTS,'course-immersive-'+viewport.width+'.png')});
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
   assert.equal(await page.locator('[data-immersive-fullscreen],[data-html-fullscreen]').count(),0);
   assert.equal(await page.evaluate(()=>document.fullscreenElement),null);
   await page.getByRole('button',{name:'Lección siguiente',exact:true}).click();await visibleMaterial(page,'image');
   assert(await page.evaluate(()=>HtmlViewer.root.classList.contains('html-immersive')),'Navigation must preserve immersive mode');
   assert.equal(await page.evaluate(()=>document.fullscreenElement),null);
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
   await page.evaluate(()=>{AppState.studentLessons[0].contenido_html='<iframe width="960" height="540" srcdoc="<h1>Marco directo</h1>" title="Marco directo"></iframe>';selectStudentLesson(0);toggleHtmlImmersive(false);});
   assert(await page.evaluate(()=>{const content=document.querySelector('.lesson-content').getBoundingClientRect(),frame=document.querySelector('.html-embed-original>iframe').getBoundingClientRect();return frame.width>=content.width*.95&&Math.abs(frame.height-frame.width*540/960)<3;}),'Direct authored iframe must use full width and its own ratio');
   await page.evaluate(()=>toggleHtmlImmersive(true));
   assert(await page.evaluate(()=>{const frame=document.querySelector('.html-embed-original>iframe').getBoundingClientRect();return frame.width>100&&frame.height>100&&frame.x>=0&&frame.right<=innerWidth+1&&frame.y>=0&&frame.bottom<=innerHeight+1;}),'Direct iframe must also fit in immersive mode');
   await page.evaluate(()=>toggleHtmlImmersive(false));
   await page.evaluate(()=>{AppState.studentLessons[0].contenido_html='<h1>HTML simple</h1>';selectStudentLesson(0);});
   assert(await page.evaluate(()=>{const content=document.querySelector('.lesson-content').getBoundingClientRect(),frame=document.querySelector('.html-document').getBoundingClientRect();return frame.width>=content.width*.95&&frame.height>=(innerWidth>900?500:320);}), 'Standalone HTML must have a useful viewport');
   await page.evaluate(()=>toggleHtmlImmersive(true));
   assert.equal(await page.locator('.html-resource:has(.html-document)').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)','Standalone HTML must retain a readable white background');
   await page.evaluate(()=>toggleHtmlImmersive(false));
   await page.evaluate(()=>{AppState.studentLessons[0].progreso={completado:false};selectStudentLesson(0);});
   assert(await page.locator('.student-next-action [onclick="navigateStudentLesson(1)"]').isDisabled(),'An incomplete step must block Next');
   assert(await page.locator('.student-player-actions [onclick="completeHtmlLesson()"]').isVisible(),'An incomplete HTML step must keep its completion control');
   assert.deepEqual(errors,[]);
   if(process.env.VIEWER_SCREENSHOTS){fs.mkdirSync(process.env.VIEWER_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.VIEWER_SCREENSHOTS,'resource-'+viewport.width+'.png')});}
   console.log('PASS resource viewer '+viewport.width+'px: navigation, URL formats, immersive mode without fullscreen, preserved iframe, multiple files, load failure/retry and timeout.');
   await page.close();
  }
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
