const {chromium}=require('playwright'),fs=require('fs'),path=require('path');
module.exports=async({base,advisor,png,check,assert})=>{
 const executable=process.env.QUALITY_BROWSER_PATH;
 const fallback='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
 const browser=await chromium.launch({headless:true,...(executable?{executablePath:executable}:fs.existsSync(fallback)?{executablePath:fallback}:{})});
 try {
  const context=await browser.newContext({viewport:{width:1440,height:1000},permissions:['clipboard-read','clipboard-write'],acceptDownloads:true});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await check('browser password login, dashboard and new alert layout',async()=>{
   await page.goto(base+'/centro-calidad');await page.locator('#loginForm [name=usuario]').fill('1');await page.locator('#loginForm [name=password]').fill('test-password');await page.locator('#loginForm button').click();
   await page.locator('.kpis').waitFor();await page.locator('aside>.primary').click();await page.locator('#alertForm').waitFor();
   await page.locator('[name=advisor_id]').selectOption(advisor);await page.locator('[name=lead_id]').fill('BROWSER-TEST');
   const local=d=>new Date(d-5*3600000).toISOString().slice(0,19);
   await page.locator('[name=assigned_at]').fill(local(Date.now()-300000));await page.locator('[name=detected_at]').fill(local(Date.now()));
   assert.ok((await page.locator('[name=campaign]').inputValue()).includes('Campaña'));
  });
  await check('browser native clipboard paste and image redaction',async()=>{
   await page.evaluate(async base64=>{const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));await navigator.clipboard.write([new ClipboardItem({'image/png':new Blob([bytes],{type:'image/png'})})]);},png.toString('base64'));
   await page.locator('#drop').focus();await page.keyboard.press('Control+V');await page.locator('#evidence figure').waitFor();
   await page.locator('[data-image="0"]').click();await page.locator('#imageDialog').waitFor();const box=await page.locator('#imageCanvas').boundingBox();
   await page.mouse.move(box.x+5,box.y+5);await page.mouse.down();await page.mouse.move(box.x+40,box.y+35);await page.mouse.up();
   await page.locator('#applyEdit').click();const pixel=await page.locator('#imageCanvas').evaluate(c=>[...c.getContext('2d').getImageData(10,10,1,1).data]);assert.deepEqual(pixel,[16,24,32,255]);await page.locator('#saveImage').click();
   await page.locator('#imageDialog').waitFor({state:'hidden'});assert.equal(await page.locator('#previewEvidence img').count(),1);
   fs.mkdirSync('.tools/screenshots',{recursive:true});await page.screenshot({path:'.tools/screenshots/quality-alert.png',fullPage:true});
  });
  await check('browser save/copy once; retries do not create another record',async()=>{
   const preview=await page.evaluate(()=>Q.message);
   let posts=0;page.on('request',r=>{if(r.method()==='POST'&&r.url()===base+'/api/quality/alerts')posts++;});
   await page.locator('#save').click();await page.waitForFunction(()=>!!Q.saved);assert.equal(posts,1);assert.equal(await page.evaluate(()=>Q.saved.message),preview);
   assert.ok(await page.locator('#save').isDisabled());await page.locator('#copy').click();const text=await page.evaluate(()=>navigator.clipboard.readText());assert.ok(text.includes('*ID Lead:* BROWSER-TEST'));assert.ok(!text.includes('undefined'));
   await page.evaluate(()=>{Q.nativeCopy=navigator.clipboard.writeText.bind(navigator.clipboard);navigator.clipboard.writeText=()=>Promise.reject(new DOMException('Denied','NotAllowedError'));});
   await page.locator('#copy').click();await page.locator('#copyFallback').waitFor({state:'visible'});assert.equal(posts,1);
   await page.evaluate(()=>{navigator.clipboard.writeText=Q.nativeCopy;});
   await page.getByRole('button',{name:'Ver registro guardado'}).click();await page.locator('#storedEvidence img').waitFor();assert.equal(await page.locator('.timeline li').count(),1);
  });
  await check('browser dashboard filters, Excel export and responsive screen',async()=>{
   await page.locator('nav [data-view=dashboard]').click();await page.locator('.kpis').waitFor();assert.equal(await page.locator('.kpi strong').first().textContent(),'2');
   await page.locator('[data-chart=campaigns]').first().click();await page.locator('#export').waitFor();
   const pending=page.waitForEvent('download');await page.locator('#export').click();const download=await pending;assert.equal(download.suggestedFilename(),'alertas-calidad.xlsx');
   await page.locator('nav [data-view=config]').click();await page.locator('#templateBody').waitFor();assert.ok(await page.locator('#templatePreview').textContent());
   await page.setViewportSize({width:390,height:844});await page.locator('aside>.primary').click();await page.locator('#alertForm').waitFor();
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);assert.equal(overflow,false);await page.screenshot({path:'.tools/screenshots/quality-mobile.png',fullPage:true});
   assert.deepEqual(errors,[]);
  });
 } finally {await browser.close();}
};
