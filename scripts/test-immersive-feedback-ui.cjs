const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');

(async()=>{
  const html=fs.readFileSync(path.join(__dirname,'../frontend-gas/immersive_evaluation.html'),'utf8');
  new Function(html.match(/<script>([\s\S]*?)<\/script>/)?.[1]);
  const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:900}});
    await page.route('http://localhost/assets/tutor-panda-poses.png',route=>route.fulfill({body:fs.readFileSync(path.join(__dirname,'../frontend-gas/assets/tutor-panda-poses.png')),contentType:'image/png'}));
    await page.setContent(`<base href="http://localhost/"><script>function escapeHtml(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}</script>${html}`);
    await page.evaluate(()=>{
      window.spoken=[];
      Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{speak(){window.spoken.push(1)},cancel(){}}});
      ImmersiveEvaluation.data={evaluacion:{id:10,titulo:'Evaluación piloto',preguntas:[{id:1,orden:1,enunciado:'¿Qué acción corresponde?',tipo:'OpcionUnica',opciones:[{id:11,orden:1,texto:'Primera',es_correcta:true},{id:12,orden:2,texto:'Segunda',es_correcta:false}]}],intentos_permitidos:1},intento:{id:0,numero_intento:1,estado:'EnProgreso'}};
      ImmersiveEvaluation.feedback={concepto:'Diferencia entre acciones',mensaje_final:'Idea clave',escenas:[
        {narracion:'Primera explicación.',intencion:'correccion',conceptos_clave:['Diferencia'],elementos:[{tipo:'comparacion',texto:'Primera | Segunda'},{tipo:'flecha',texto:'Acción correcta'}],animacion:'comparar',pose:'abiertos'},
        {narracion:'Segunda aplicación.',intencion:'ejemplo',conceptos_clave:['Aplicación'],elementos:[{tipo:'diagrama',texto:'Inicio → Acción → Resultado'}],animacion:'resaltar',pose:'enfasis'}]};
      ImmersiveEvaluation.root.hidden=false;ImmersiveEvaluation.phase='board';ImmersiveEvaluation.render();
    });
    await page.waitForFunction(()=>document.querySelector('#iePlay')?.disabled);
    assert.equal(await page.locator('#ieSceneCaption').textContent(),'Primera explicación.');
    assert.match(await page.locator('.ie-board').textContent(),/Segunda aplicación/,'written explanation remains when audio is absent');
    assert.equal(await page.locator('#iePlay').isDisabled(),true);
    assert.equal(await page.evaluate(()=>window.spoken.length),0);
    assert.equal(await page.getByText('Voz del dispositivo').count(),0);
    assert.equal(await page.getByText('Reintentar voz').count(),0);
    assert.equal(await page.locator('.ie-main').getAttribute('data-phase'),'board');
    assert.equal(await page.locator('.ie-avatar').getAttribute('data-motion'),'idle');

    await page.evaluate(()=>{
      window.API_URL='';window.ApiService={getToken:()=> 'test-token'};
      window.audioRequests=[];window.audioPlayed=0;window.audioPaused=0;
      window.fetch=async(url,options)=>{window.audioRequests.push({url,method:options.method,body:options.body});return {ok:true,blob:async()=>new Blob([new Uint8Array(2000)],{type:'audio/wav'})};};
      window.Audio=function(){this.duration=20;this.currentTime=0;this.paused=true;this.play=()=>{this.paused=false;window.audioPlayed++;return Promise.resolve()};this.pause=()=>{this.paused=true;window.audioPaused++}};
      ImmersiveEvaluation.preview=true;ImmersiveEvaluation.muted=false;ImmersiveEvaluation.animateBoard();
    });
    await page.waitForFunction(()=>window.audioPlayed===1);
    assert.equal(await page.locator('#iePlay').getAttribute('aria-label'),'Pausar explicación');
    assert.equal(await page.locator('.ie-avatar').getAttribute('data-motion'),'playing');
    await page.evaluate(()=>{ImmersiveEvaluation.audio.currentTime=10;ImmersiveEvaluation.audio.ontimeupdate()});
    assert.equal(await page.locator('#ieWave .played').count(),14);
    assert.match(await page.locator('#ieAudioTime').textContent(),/0:10 \/ 0:20/);
    await page.locator('#iePlay').click();
    assert.equal(await page.locator('#iePlay').getAttribute('aria-label'),'Reproducir explicación');
    assert.equal(await page.locator('.ie-avatar').getAttribute('data-motion'),'paused');
    await page.locator('#iePlay').click();
    assert.equal(await page.locator('.ie-avatar').getAttribute('data-motion'),'playing');
    await page.locator('#ieReplay').click();
    await page.waitForFunction(()=>window.audioPlayed===3);
    assert.equal(await page.locator('#ieWave .played').count(),0);
    await page.evaluate(()=>ImmersiveEvaluation.audio.onended());
    await page.waitForFunction(()=>document.querySelector('#ieSceneCaption')?.textContent==='Segunda aplicación.'&&window.audioPlayed===4);
    assert.equal(await page.locator('.ie-avatar').getAttribute('data-pose'),'enfasis');
    for(const [width,height] of [[1920,1080],[1440,900],[1366,768],[390,844]]){
      await page.setViewportSize({width,height});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`no horizontal overflow at ${width}`);
      assert.equal(await page.locator('.ie-board').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(20, 44, 67)');
      await page.screenshot({path:path.join(__dirname,`../data/immersive-redesign-${width}.png`)});
    }
    await page.evaluate(()=>ImmersiveEvaluation.advance());
    assert.ok(await page.evaluate(()=>window.audioPaused)>=2,'old audio stops on navigation');

    await page.evaluate(async()=>{
      ImmersiveEvaluation.openPreview({id:10,titulo:'Evaluación piloto',preguntas:[{id:1,orden:1,enunciado:'¿Qué acción corresponde?',tipo:'OpcionUnica',opciones:[{id:11,orden:1,texto:'Primera',es_correcta:true},{id:12,orden:2,texto:'Segunda',es_correcta:false}]}]},'course-preview',[
        {pregunta_orden:1,opcion_orden:1,contenido:ImmersiveEvaluation.feedback},
        {pregunta_orden:1,opcion_orden:2,contenido:ImmersiveEvaluation.feedback}
      ]);
      document.querySelector('input[value="12"]').checked=true;
      await ImmersiveEvaluation.confirm();
    });
    assert.equal(await page.evaluate(()=>ImmersiveEvaluation.correct),false);
    assert.equal(await page.evaluate(()=>ImmersiveEvaluation.phase),'board');
    assert.equal(await page.getByRole('button',{name:'Ver explicación'}).count(),0);
    assert.equal(await page.locator('.ie-head span').textContent(),'Vista previa · Pregunta 1 de 1');
    await page.evaluate(()=>ImmersiveEvaluation.advance());
    assert.equal(await page.evaluate(()=>ImmersiveEvaluation.phase),'result');
    assert.match(await page.locator('.ie-result').textContent(),/respuestas no se guardaron/);
    assert.equal(await page.evaluate(()=>window.spoken.length),0);
    console.log('Immersive redesign: audio, progress, pause, replay, fallback, preview, mobile OK');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
