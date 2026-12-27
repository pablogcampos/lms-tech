const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const source = fs.readFileSync(path.join(__dirname, '../frontend-gas/scripts.html'), 'utf8');
  const start = source.indexOf('async function loadIntegratedEvaluation(');
  const end = source.indexOf('async function submitIntegratedEvaluationAttempt(', start);
  assert(start >= 0 && end > start);
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined });
  try {
    const page = await browser.newPage();
    await page.setContent('<div id="integratedEvaluation-3"></div>');
    await page.addScriptTag({ content: `
      const AppState={previewMode:false,integratedEvaluationAttempts:{}};
      let starts=0;
      const metadata={id:3,titulo:'Evaluación anterior',modalidad:'Tradicional',descripcion:'Prueba',intentos:[{id:9,estado:'Aprobado',porcentaje:100}],intentos_permitidos:2,permitir_reintentos:true,mostrar_resultado:true,preguntas:[]};
      const EvaluacionesService={obtener:async()=>metadata,iniciar:async()=>{starts++;return {evaluacion:metadata,intento:{id:10,estado:'EnProgreso',numero_intento:2},respuestas:[]}}};
      const escapeHtml=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;');
      const uiIcon=()=>'';
      const ImmersiveEvaluation={};
      const renderIntegratedEvaluationQuestions=()=>'';
      ${source.slice(start, end)}
    ` });
    await page.evaluate(() => loadIntegratedEvaluation(3));
    assert.equal(await page.evaluate(() => starts), 0, 'Opening a completed evaluation must not create a retry');
    assert(await page.getByText('Intento finalizado: Aprobado · 100%').isVisible());
    await page.getByRole('button', { name: 'Nuevo intento' }).click();
    await page.waitForFunction(() => starts === 1);
    assert(await page.locator('.student-integrated-evaluation-form').isVisible());
  } finally { await browser.close(); }
  console.log('PASS Completed evaluation stays complete; only the explicit retry starts a new attempt.');
})().catch(error => { console.error(error); process.exitCode = 1; });
