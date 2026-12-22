const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const express = require('express');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const tracking = fs.readFileSync(path.join(root, 'frontend-gas/html_tracking.html'), 'utf8');
const scripts = fs.readFileSync(path.join(root, 'frontend-gas/scripts.html'), 'utf8');
const action = scripts.slice(scripts.indexOf('function renderStudentCurrentAction('), scripts.indexOf('function studentNextActionHint('));
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

(async () => {
  const app = express();
  app.get('/', (_req, res) => res.send(`<!doctype html><html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1">${tracking.match(/<style>[\s\S]*?<\/style>/)[0]}<body><section id="view-student-course-player" class="active"><div id="studentCoursePlayerBody"><div class="student-player-actions"></div><button data-immersive-complete disabled>Marcar como completado</button></div></section></body></html>`));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined });
  try {
    for (const viewport of [{width:1366,height:768},{width:390,height:844}]) {
      const page = await browser.newPage({ viewport });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${server.address().port}`);
      await page.addScriptTag({content:`const AppState={previewMode:false,studentLessonIndex:0,studentLessons:[]};const ApiService={getToken:()=>null};const API_URL=location.origin;const calls=[];const CursosService={seguirHtml:async(id,session,event)=>{calls.push(event);return {leccion_id:id,visible_seconds:event==='tick'?60:0,first_access_at:'2026-12-19T00:00:00Z',last_access_at:'2026-12-19T00:00:00Z'};}};const getStudentPlayerContainer=()=>document.getElementById('studentCoursePlayerBody');const isJourneyItemComplete=l=>!!l.progreso?.completado;const canFinishCurrentCourse=()=>false;const uiIcon=()=>'';const escapeHtml=s=>String(s);${action}`});
      await page.addScriptTag({content:tracking.match(/<script>([\s\S]*?)<\/script>/)[1]});
      await page.evaluate(() => { const lesson={id:50,tipo_contenido:'HTML',html_min_visible_seconds:60,html_tracking:null};AppState.studentLessons=[lesson];document.querySelector('.student-player-actions').innerHTML=renderStudentCurrentAction(lesson); });
      assert.equal(await page.locator('[data-html-tracking-status]').textContent(),'No iniciado · 0:00 / 1:00');
      assert.equal(await page.locator('.student-player-actions button').isDisabled(),true);
      await page.evaluate(() => startHtmlTracking(AppState.studentLessons[0]));
      assert.equal(await page.locator('[data-immersive-complete]').textContent(),'Disponible en 1:00');
      await page.waitForFunction(() => calls.includes('start'));
      assert.match(await page.locator('[data-html-tracking-status]').textContent(),/En progreso/);
      await page.evaluate(() => queueHtmlTracking(HtmlTracking.active,'tick'));
      assert.equal(await page.locator('.student-player-actions button').isEnabled(),true);
      assert.equal(await page.locator('[data-immersive-complete]').isEnabled(),true);
      assert.equal(await page.locator('[data-immersive-complete]').textContent(),'Marcar como completado');
      await page.evaluate(() => {Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'));});
      await page.waitForFunction(() => calls.includes('stop'));
      assert.equal(await page.evaluate(() => HtmlTracking.active),null);
      assert.deepEqual(errors,[]);
      await page.close();
    }
    console.log('PASS HTML browser: status, minimum gate, button and immersive control, hidden-page stop at desktop and mobile widths');
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
