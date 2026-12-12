const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const studio = fs.readFileSync(path.join(root, 'frontend-gas/certificate_studio.html'), 'utf8');
const content = fs.readFileSync(path.join(root, 'frontend-gas/components_administracion.html'), 'utf8');
const css = studio.match(/<style>([\s\S]*?)<\/style>/)[1];
const script = studio.match(/<script>([\s\S]*?)<\/script>/)[1];
const layout = require('../src/config/certificate-layout.json');

(async () => {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1050 }, hasTouch: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/assets/certificates/techcenter-institutional.png', route => route.fulfill({ contentType: 'image/png', body: fs.readFileSync(path.join(root, 'frontend-gas/assets/certificates/techcenter-institutional.png')) }));
    await page.route('**/assets/fonts/Montserrat-*.ttf', route => route.fulfill({ contentType: 'font/ttf', body: fs.readFileSync(path.join(root, 'frontend-gas/assets/fonts', path.basename(new URL(route.request().url()).pathname))) }));
    await page.setContent(`<!doctype html><html><head><base href="http://certificate.test/"><style>body{margin:0;background:#f3f6fa;font:14px Arial}button,input,select{font:inherit}.form-control,.form-select{display:block;width:100%;box-sizing:border-box;padding:8px;border:1px solid #c7d4e2;border-radius:6px}.btn{padding:8px 12px;border:1px solid #9fb4c9;border-radius:7px;background:#fff;cursor:pointer}.modal{display:none}.modal.show{display:block;position:fixed;inset:0;background:#0008;z-index:20}.modal-dialog{width:min(800px,90vw);margin:8vh auto}.modal-content{background:white;padding:20px;border-radius:12px}.view:not(.active){display:none}.data-panel{padding:20px}.d-flex{display:flex} ${css}</style></head><body class="tc-admin-mode"><main id="appShell"><div id="view-certificados" class="view active">${content.split('<section id="view-certificados"')[1].split('<div class="modal fade" id="certificateTemplateModal"')[0].replace(/^/, '<section id="view-certificados"')}</div></main></body></html>`);
    await page.addScriptTag({ content: `window.API_URL='http://certificate.test';window.AppState={cursos:[],usuario:{id:1,rol:{nombre:'Administrador'}}};window.escapeHtml=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));window.uiIcon=()=>'<svg></svg>';window.toastSuccess=()=>{};window.Swal={fire:async()=>({isConfirmed:true})};window.bootstrap={Modal:{getOrCreateInstance:node=>({show(){node.classList.add('show');node.dispatchEvent(new Event('shown.bs.modal'))},hide(){node.classList.remove('show')}})}};window.ApiService={request:async url=>({data:url.endsWith('/configuracion')?{layout:${JSON.stringify(layout)},fondo_institucional:'/assets/certificates/techcenter-institutional.png',width:1491,height:1055}:[]}),upload:async()=>({}),getToken:()=>''};window.CertificadosService={listarPlantillas:async()=>[{id:1,nombre:'Institucional',activo:true,predeterminada:true,fondo_url:'/assets/certificates/techcenter-institutional.png',layout:${JSON.stringify(layout)}}],actualizarPlantilla:async(id,payload)=>{window.savedTemplate=payload;return{id,...payload}}};` });
    await page.addScriptTag({ content: script });
    await page.evaluate(() => document.querySelectorAll('#view-certificados').forEach(node => node.classList.add('active')));
    await page.evaluate(() => document.dispatchEvent(new Event('DOMContentLoaded')));
    await page.evaluate(() => loadCertificateStudio());
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.locator('#csBackground').evaluate(img => img.naturalWidth), 1491);
    if (process.env.CERTIFICATE_UI_SCREENSHOTS) {
      fs.mkdirSync(process.env.CERTIFICATE_UI_SCREENSHOTS, { recursive: true });
      await page.screenshot({ path: path.join(process.env.CERTIFICATE_UI_SCREENSHOTS, 'certificate-editor.png'), fullPage: true });
    }
    const before = await page.evaluate(() => CertificateStudio.layout.student.x);
    const box = await page.locator('.cs-field[data-key="student"]').boundingBox();
    if (!box) throw new Error(JSON.stringify(await page.evaluate(() => ({ status: document.getElementById('csSaveStatus')?.textContent, count: document.querySelectorAll('.cs-field').length, hidden: getComputedStyle(document.querySelector('.cs-field')).display, studio: getComputedStyle(document.getElementById('certificateStudio')).display, sections: document.querySelectorAll('#view-certificados').length }))));
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 55, box.y + box.height / 2 + 15, { steps: 5 });
    await page.mouse.up();
    assert((await page.evaluate(() => CertificateStudio.layout.student.x)) > before);
    await page.locator('.cs-field[data-key="student"]').focus();
    const keyboardX = await page.evaluate(() => CertificateStudio.layout.student.x);
    await page.keyboard.press('ArrowRight');
    assert((await page.evaluate(() => CertificateStudio.layout.student.x)) > keyboardX);
    await page.evaluate(() => { CertificateStudio.signerId = 1; csOpenSignature(); });
    if (process.env.CERTIFICATE_UI_SCREENSHOTS) await page.screenshot({ path: path.join(process.env.CERTIFICATE_UI_SCREENSHOTS, 'signature-board.png') });
    const board = page.locator('#csSignatureCanvas');
    const rect = await board.boundingBox();
    await page.mouse.move(rect.x + 60, rect.y + 100);
    await page.mouse.down();
    await page.mouse.move(rect.x + 200, rect.y + 70, { steps: 8 });
    await page.mouse.up();
    assert.equal(await page.locator('#csSaveSignature').isEnabled(), true);
    assert.equal(await page.evaluate(() => CertificateStudio.strokes.length), 1);
    await page.evaluate(() => csUndoStroke());
    assert.equal(await page.locator('#csSaveSignature').isDisabled(), true);
    await page.evaluate(() => { const canvas=csBoard(),rect=canvas.getBoundingClientRect(),capture=canvas.setPointerCapture;canvas.setPointerCapture=()=>{};for(const [type,x,y] of [['pointerdown',80,100],['pointermove',160,55],['pointerup',160,55]])canvas.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:7,pointerType:'touch',clientX:rect.x+x,clientY:rect.y+y}));canvas.setPointerCapture=capture; });
    assert.equal(await page.locator('#csSaveSignature').isEnabled(), true);
    const transparent = await page.evaluate(async () => { const blob=await csSignatureBlob(),bitmap=await createImageBitmap(blob),canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d').drawImage(bitmap,0,0);return{width:bitmap.width,height:bitmap.height,alpha:canvas.getContext('2d').getImageData(0,0,1,1).data[3]}; });
    assert.equal(transparent.alpha, 0);
    assert(transparent.width < 1200);
    await page.evaluate(() => csClearSignature());
    assert.equal(await page.locator('#csSaveSignature').isDisabled(), true);
    await page.evaluate(() => csSaveTemplate());
    assert.equal(await page.evaluate(() => window.savedTemplate.layout.student.x > 0), true);
    await page.setViewportSize({ width: 390, height: 850 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Editor overflows on mobile');
    assert.deepEqual(errors, []);
    console.log('PASS certificate studio browser: official image, pointer drag, keyboard positioning, mouse/touch signature, undo, clear, transparent crop and saved relative layout.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
