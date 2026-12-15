const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const assert=require('node:assert/strict');
const express=require('express');
const {chromium}=require('playwright');

const root=path.resolve(__dirname,'..','frontend-gas');
const read=(name)=>fs.readFileSync(path.join(root,name+'.html'),'utf8');
const blocks=(source,tag)=>[...source.matchAll(new RegExp('<'+tag+'[^>]*>([\\s\\S]*?)</'+tag+'>','g'))].map((match)=>match[1]).join('\n');
const index=read('index');
const css=[...index.matchAll(/include\('([^']+)'\)/g)].map((match)=>blocks(read(match[1]),'style')).join('\n');
const sprite=read('ui_icons').match(/<svg class="ui-icon-defs"[\s\S]*?<\/svg>/)[0];
const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const screenshots=process.env.UX_SCREENSHOTS||path.join(os.tmpdir(),'techcenter-student-courses-ux');
const app=express();
app.use('/assets',express.static(path.join(root,'assets')));
app.get('/',(_,res)=>res.send(`<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0}.d-none{display:none!important}.view{display:none}.view.active{display:block}${css}</style></head><body>${sprite}<main id="appShell" class="tc-student"><aside id="sidebar" class="sidebar"><div class="sidebar-header">Techcenter+ Learning</div></aside><section class="workspace"><header class="topbar"><span id="viewTitle">Mis cursos</span></header><div class="content-wrap"><section id="view-student-workspace" class="view sw-page active"></section><section id="view-student-course-player" class="view" data-title="Contenido del curso"><div id="studentCoursePlayerBody"></div></section></div></section></main></body></html>`));

const courses=[
  {id:1,nombre:'Venta',descripcion_corta:'Introducción.',avance:18},
  {id:2,nombre:'Portabilidad Movistar: de cero a experto en asesoría comercial y atención al cliente',descripcion_corta:'Aprende a diagnosticar necesidades, presentar una propuesta de valor y resolver preguntas frecuentes durante una conversación con clientes de distintas campañas.',avance:53},
  {id:3,nombre:'Comunicación efectiva para equipos',descripcion_corta:'Practica técnicas de escucha y respuestas claras para mejorar cada interacción.',avance:72},
  {id:4,nombre:'Curso de seguimiento',descripcion_corta:'Retoma tu formación.',avance:41},
];

(async()=>{
  const server=app.listen(0,'127.0.0.1');
  await new Promise((resolve)=>server.once('listening',resolve));
  const browser=await chromium.launch({headless:true,executablePath:fs.existsSync(edge)?edge:undefined});
  fs.mkdirSync(screenshots,{recursive:true});
  try{
    for(const viewport of [{width:1366,height:768},{width:1440,height:900},{width:1920,height:1080}]){
      const page=await browser.newPage({viewport});
      const errors=[];page.on('pageerror',(error)=>errors.push(error.message));
      await page.goto(`http://127.0.0.1:${server.address().port}`);
      await page.addScriptTag({content:blocks(read('ui_icons'),'script')});
      await page.addScriptTag({content:blocks(read('scripts'),'script')});
      await page.addScriptTag({content:blocks(read('student_workspace'),'script')});
      await page.evaluate((fixtures)=>{
        AppState.usuario={id:2,Nombres:'Ana',rol:{nombre:'Estudiante'}};
        AppState.context='aprendizaje';
        AppState.dashboardData={cursos:fixtures,cursosCompletados:0,avanceGeneral:46};
        StudentWorkspace.view='student-courses';StudentWorkspace.live={};
        renderStudentWorkspace();
        window.CursosService={aprender:async(id)=>({id,nombre:'Curso de seguimiento',modulos:[{id:1,nombre:'Inicio',lecciones:[{id:1,titulo:'Introducción',tipo_contenido:'Texto',contenido:'Material de prueba'}]}],actividades:[]})};
        window.renderStudentCoursePlayer=()=>{
          const body=document.getElementById('studentCoursePlayerBody');
          body.innerHTML='<main class="student-player-content" style="height:520px;overflow:auto"><h1>Contenido del curso</h1><div style="height:2000px">Lección</div></main>';
          body.querySelector('.student-player-content').scrollTop=180;
        };
      },courses);
      await page.locator('.sw-course img').first().waitFor({state:'visible'});
      const metrics=await page.locator('.sw-course').evaluateAll((cards)=>cards.slice(0,3).map((card)=>{
        const box=(selector)=>card.querySelector(selector).getBoundingClientRect();
        const title=card.querySelector('h3'),description=card.querySelector('p');
        return {height:card.getBoundingClientRect().height,cover:box('.sw-cover').height,titleHeight:title.getBoundingClientRect().height,titleLine:parseFloat(getComputedStyle(title).lineHeight),descriptionHeight:description.getBoundingClientRect().height,descriptionLine:parseFloat(getComputedStyle(description).lineHeight),statusY:box('.sw-split').y,barY:box('.sw-bar').y,buttonY:box('.sw-btn').y,buttonHeight:box('.sw-btn').height};
      }));
      assert.equal(metrics.length,3);
      for(const metric of metrics){
        assert(metric.titleHeight<=metric.titleLine*2+1,`Title exceeds two lines: ${JSON.stringify(metric)}`);
        assert(metric.descriptionHeight<=metric.descriptionLine*2+1,`Description exceeds two lines: ${JSON.stringify(metric)}`);
        for(const key of ['height','cover','statusY','barY','buttonY','buttonHeight'])assert(Math.abs(metric[key]-metrics[0][key])<1,`${key} is misaligned at ${viewport.width}px: ${JSON.stringify(metrics)}`);
      }
      await page.screenshot({path:path.join(screenshots,`courses-${viewport.width}.png`),fullPage:true});
      await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
      assert(await page.evaluate(()=>window.scrollY>100),'The course list must be scrollable before resuming');
      await page.locator('.sw-course .sw-btn').last().click();
      await page.locator('#view-student-course-player.active').waitFor();
      await page.waitForTimeout(50);
      const first=await page.evaluate(()=>({windowY:window.scrollY,documentY:document.scrollingElement.scrollTop,contentY:document.querySelector('.student-player-content').scrollTop,focused:document.activeElement?.id}));
      assert.deepEqual(first,{windowY:0,documentY:0,contentY:0,focused:'view-student-course-player'});
      await page.screenshot({path:path.join(screenshots,`player-${viewport.width}.png`)});
      await page.evaluate(()=>{window.scrollTo(0,document.documentElement.scrollHeight);document.querySelector('.student-player-content').scrollTop=160;showView('student-course-player');});
      await page.waitForTimeout(50);
      assert.equal(await page.evaluate(()=>window.scrollY),0);
      assert.equal(await page.evaluate(()=>document.querySelector('.student-player-content').scrollTop),0);
      assert.deepEqual(errors,[]);
      console.log(`PASS student courses ${viewport.width}x${viewport.height}: equal cards, two-line truncation, aligned progress/buttons, resume and mount scroll reset`);
      await page.close();
    }
    console.log('SCREENSHOTS '+screenshots);
  }finally{await browser.close();await new Promise((resolve)=>server.close(resolve));}
})().catch((error)=>{console.error(error);process.exitCode=1;});
