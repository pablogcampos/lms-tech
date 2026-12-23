const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const express = require('express');
const { chromium } = require('playwright');

const source = fs.readFileSync(path.join(__dirname, '../frontend-gas/html_viewer.html'), 'utf8');
const styles = [...source.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(match => match[1]).join('\n');
const functions = source.slice(source.indexOf('function htmlEmbedInfo('), source.indexOf('function enhanceHtmlViewer('));
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

(async () => {
  const app = express();
  app.get('/', (_req, res) => res.send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0}.lesson-content{height:60vh}${styles}</style><section id="view-student-course-player"><div id="studentCoursePlayerBody"><div class="html-player"><div class="lesson-content"></div></div></div></section>`));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined });
  try {
    for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
      const page = await browser.newPage({ viewport });
      await page.route('https://view.genially.com/test', async route => {
        await new Promise(resolve => setTimeout(resolve, 500));
        await route.fulfill({ contentType: 'text/html', body: '<h1>Material cargado</h1>' });
      });
      await page.goto(`http://127.0.0.1:${server.address().port}`);
      await page.addScriptTag({ content: `const escapeHtml=s=>String(s).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');${functions}` });
      await page.evaluate(() => {
        const lesson = { titulo: 'Genially', contenido_html: '<iframe width="1200" height="675" src="https://view.genially.com/test" title="Genially"></iframe>' };
        document.querySelector('.lesson-content').innerHTML = renderStudentHtml(lesson);
        mountHtmlEmbedStatus(document.querySelector('.html-resource'));
      });
      assert(await page.locator('.html-embed-loading').isVisible());
      assert.equal(await page.locator('.html-embed-open').getAttribute('href'), 'https://view.genially.com/test');
      assert.equal(await page.locator('.html-embed-original iframe').getAttribute('loading'), 'eager');
      await page.locator('.html-embed-loading').waitFor({ state: 'hidden' });
      assert.equal(await page.frameLocator('iframe').locator('h1').textContent(), 'Material cargado');
      await page.close();
    }
    console.log('PASS HTML embed: visible loading state, eager iframe and direct fallback link on desktop and mobile');
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
