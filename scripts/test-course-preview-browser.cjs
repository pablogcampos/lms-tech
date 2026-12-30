const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const express = require('express');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const dir = path.join(root, 'frontend-gas');
const read = name => fs.readFileSync(path.join(dir, name + '.html'), 'utf8');
const blocks = (html, tag) => [...html.matchAll(new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)</' + tag + '>', 'g'))].map(match => match[1]).join('\n');
const styles = [...read('index').matchAll(/include\('([^']+)'\)/g)].map(match => blocks(read(match[1]), 'style')).join('\n');
const sprite = read('ui_icons').match(/<svg class="ui-icon-defs"[\s\S]*?<\/svg>/)[0];
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (fs.existsSync(edge) ? edge : undefined);
const viewports = [{ width: 1366, height: 768 }, { width: 1440, height: 900 }, { width: 1920, height: 1080 }, { width: 768, height: 1024 }, { width: 390, height: 844 }];

(async () => {
  const app = express();
  app.use('/assets', express.static(path.join(dir, 'assets')));
  app.get('/', (_request, response) => response.send('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0}.d-none{display:none!important}' + styles + '</style><body>' + sprite + '<main id="appShell" class="tc-student"><section class="workspace"><div class="content-wrap"><section id="view-student-course-player" class="view active"><div class="course-preview-banner" role="status"><span class="course-preview-title">Modo vista previa</span><span>No se registrará progreso ni recompensas</span><button onclick="exitCoursePreview()">Salir de vista previa</button></div><div id="studentCoursePlayerBody"></div></section></div></section></main><input id="aiAssistantToggle" type="checkbox" hidden>'));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const browser = await chromium.launch({ headless: true, executablePath });
  try {
    for (const viewport of viewports) {
      for (const preview of [false, true]) {
        const page = await browser.newPage({ viewport });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto('http://127.0.0.1:' + server.address().port);
        for (const name of ['ui_icons', 'scripts', 'course_focus', 'html_viewer', 'tutor_lite', 'lesson_studio', 'resource_viewer']) {
          await page.addScriptTag({ content: blocks(read(name), 'script') });
        }
        await page.addScriptTag({ content: 'const ApiService={request:async (...args)=>{window.apiCalls.push(args);return {data:{balance:0,rewards:[]}}}}; const EvaluacionesService={obtener:async()=>({titulo:"Evaluación",preguntas:[{id:9,tipo:"TextoCorto",enunciado:"Pregunta de prueba",puntaje:1}]}),obtenerForo:async()=>({id:3,titulo:"Foro",descripcion:"Participa"})};' });
        await page.evaluate(previewMode => {
          window.apiCalls = [];
          AppState.usuario = { id: previewMode ? 1 : 2, rol: { nombre: previewMode ? 'Administrador' : 'Estudiante' } };
          AppState.context = previewMode ? 'gestion' : 'aprendizaje';
          AppState.previewMode = previewMode;
          AppState.cursoActual = { id: 1, nombre: 'Curso de prueba', descripcion_corta: 'Contenido del curso' };
          AppState.studentLessons = [
            { id: 11, titulo: 'HTML interactivo', modulo_nombre: 'Módulo uno', tipo_contenido: 'HTML', contenido_html: '<div style="padding:30px;background:#e4f4fc"><h2>Contenido interactivo</h2><p>Presentación de prueba</p></div>', progreso: { completado: false } },
            { id: 12, titulo: 'Texto', modulo_nombre: 'Módulo uno', tipo_contenido: 'Texto', contenido_texto: 'Segundo paso', progreso: { completado: false } },
          ];
          AppState.studentLessonIndex = 0;
          AppState.studentOutlineOpen = innerWidth > 900;
          document.body.className = 'course-focus' + (previewMode ? ' course-preview tc-admin-mode' : '');
          renderStudentCoursePlayer();
        }, preview);
        await page.waitForTimeout(350);
        const layout = await page.evaluate(() => {
          const rect = selector => document.querySelector(selector)?.getBoundingClientRect();
          const player = rect('.student-course-player');
          const material = rect('.lesson-content');
          const banner = rect('.course-preview-banner');
          const sidebar = rect('.student-player-sidebar');
          const radius = selector => parseFloat(getComputedStyle(document.querySelector(selector)).borderTopLeftRadius);
          return { playerWidth: player.width, materialWidth: material.width, materialBottom: material.bottom, sidebarLeft: sidebar.left, sidebarWidth: sidebar.width, actionTop: rect('.student-player-actions').top, bannerHeight: banner.height, bannerY: banner.y, topbarY: rect('.studio-topbar').y, learningStudio: document.querySelector('.student-course-player').classList.contains('learning-studio'), scrollWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth, background: getComputedStyle(document.querySelector('.student-course-player')).backgroundColor, heading: getComputedStyle(document.querySelector('.premium-lesson-intro h1')).color, viewerRadius: radius('.lesson-content'), documentRadius: radius('.html-document'), sidebarRadius: radius('.student-player-sidebar'), moduleRadius: radius('.focus-module summary'), activeRadius: radius('.student-outline-step.active'), sidebarTitle: document.querySelector('.student-player-sidebar-title strong').textContent, stepType: document.querySelector('.student-outline-step.active small').textContent, progress: document.querySelector('.course-progress-labels').textContent };
        });
        assert(layout.learningStudio, 'The shared lesson studio must render in both modes');
        assert(layout.materialWidth > viewport.width * (viewport.width < 600 ? .65 : .45), 'Material should use the available width');
        assert(layout.scrollWidth <= viewport.width + 1, 'The page must not overflow horizontally');
        assert.equal(layout.background, 'rgb(11, 32, 53)', 'The course shell uses the reference navy');
        assert.equal(layout.heading, 'rgb(241, 245, 249)', 'Activity title must contrast with the dark shell');
        assert(layout.viewerRadius === 20 && layout.documentRadius === 20 && layout.sidebarRadius === 20, 'Viewer, embedded document and syllabus must share the rounded geometry');
        assert(layout.moduleRadius === 12 && layout.activeRadius === 12, 'Module and selected activity must use consistent corners');
        assert.equal(layout.sidebarTitle, 'Contenido del curso', 'The syllabus must have one heading');
        assert(layout.stepType.includes('Interactivo') && !layout.stepType.includes('HTML'), 'HTML activity must have a human-readable label');
        assert(layout.progress.includes('0 de 2 actividades') && layout.progress.includes('0%'), 'Progress labels must reflect learner data');
        assert(layout.actionTop >= layout.materialBottom, 'Controls must follow the viewer');
        assert(layout.actionTop < viewport.height, 'Primary controls must begin inside the viewport');
        if (viewport.width > 900) assert(layout.sidebarLeft >= layout.materialWidth, 'Outline must appear to the right of the viewer');
        assert(preview ? layout.bannerHeight >= 40 && layout.bannerHeight <= 75 : layout.bannerHeight === 0, 'The preview banner must only appear for administrators');
        if (preview) assert(layout.bannerY <= 1 && layout.topbarY >= layout.bannerHeight - 1 && layout.topbarY <= layout.bannerHeight + 1, 'Preview banner should be the first visible row: ' + JSON.stringify(layout));
        if (process.env.PREVIEW_SCREENSHOTS) {
          fs.mkdirSync(process.env.PREVIEW_SCREENSHOTS, { recursive: true });
          await page.screenshot({ path: path.join(process.env.PREVIEW_SCREENSHOTS, (preview ? 'preview-' : 'student-') + viewport.width + '.png'), fullPage: true });
        }
        await page.evaluate(() => { window.viewerBeforeOutline = document.querySelector('.lesson-content iframe'); });
        if (viewport.width > 900) {
          await page.locator('.student-player-sidebar-title button').click();
          assert(await page.locator('.premium-intro-controls [data-focus-toggle]').isVisible(), 'Syllabus reopen control must appear when collapsed');
          await page.locator('.premium-intro-controls [data-focus-toggle]').click();
        } else {
          await page.locator('.premium-intro-controls [data-focus-toggle]').click();
          await page.locator('.student-player-sidebar-title button').click();
        }
        assert(await page.evaluate(() => window.viewerBeforeOutline === document.querySelector('.lesson-content iframe')), 'Toggling the syllabus must keep the viewer mounted');
        await page.evaluate(() => { window.viewerBeforeToggle = document.querySelector('.lesson-content iframe'); });
        await page.getByRole('button', { name: 'Modo inmersivo', exact: true }).click();
        assert(await page.locator('.student-course-player.html-immersive').count(), 'Immersive mode must open');
        const immersive = await page.evaluate(() => ({ introHidden: getComputedStyle(document.querySelector('.premium-lesson-intro')).display === 'none', viewerWidth: document.querySelector('.lesson-content').getBoundingClientRect().width }));
        assert(immersive.introHidden && immersive.viewerWidth > viewport.width * .7, 'Immersive viewer must hide course chrome and use the viewport');
        if (process.env.PREVIEW_SCREENSHOTS) await page.screenshot({ path: path.join(process.env.PREVIEW_SCREENSHOTS, (preview ? 'preview-' : 'student-') + viewport.width + '-immersive.png') });
        await page.getByRole('button', { name: 'Salir del modo inmersivo' }).click();
        assert.equal(await page.locator('.student-course-player.html-immersive').count(), 0, 'Immersive mode must close without rerendering');
        assert(await page.evaluate(() => window.viewerBeforeToggle === document.querySelector('.lesson-content iframe')), 'Toggling immersive mode must keep the embedded viewer mounted');
        if (preview) {
          const previewUrl = await page.evaluate(() => { const original = window.open; let opened; window.open = (url, target, features) => { opened = { url, target, features }; }; previewCurrentCourse(1); window.open = original; return opened; });
          assert.equal(new URL(previewUrl.url).searchParams.get('previewCourse'), '1');
          assert.equal(new URL(previewUrl.url).searchParams.get('paso'), '1');
          assert.equal(previewUrl.target, '_blank');
          const before = await page.evaluate(() => apiCalls.length);
          await page.evaluate(() => completeStudentLesson());
          assert.equal(await page.evaluate(() => apiCalls.length), before, 'Preview completion must not write progress');
          await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
          assert.equal(await page.evaluate(() => AppState.studentLessonIndex), 1, 'Preview must navigate to the next step');
          assert.equal(await page.evaluate(() => apiCalls.length), before, 'Preview navigation must not call academic APIs');
          await page.evaluate(() => selectStudentLesson(0));
          const activity = await page.evaluate(async () => {
            const evaluation = document.createElement('section'); evaluation.id = 'integratedEvaluation-4'; document.body.appendChild(evaluation);
            const forum = document.createElement('section'); forum.id = 'integratedForum-3'; document.body.appendChild(forum);
            await loadIntegratedEvaluation(4);
            await loadForumWorkspace(3, forum.id, { preview: true });
            await submitInlineForumResponse(3, forum.id);
            return { evaluationReadOnly: evaluation.querySelector('.readonly') !== null, questionDisabled: evaluation.querySelector('input')?.disabled, forumReadOnly: forum.querySelector('.forum-response-editor') === null, calls: apiCalls.length };
          });
          assert(activity.evaluationReadOnly && activity.questionDisabled && activity.forumReadOnly, 'Activities must be read-only in preview');
          assert.equal(activity.calls, before, 'Preview activities must not call write APIs');
          const scroll = await page.evaluate(() => {
            document.body.style.paddingBottom = '1200px';
            window.scrollTo({ top: 500, behavior: 'instant' });
            const before = window.scrollY;
            navigateStudentLesson(1);
            return { before, after: window.scrollY };
          });
          assert(scroll.before > 0 && scroll.after === 0, 'Lesson navigation must reset document scroll');
        }
        const embed = await page.evaluate(() => {
          AppState.studentLessonIndex = 0;
          AppState.studentLessons[0].contenido_html = '<iframe width="1600" height="900" srcdoc="<body style=\'background:#e4f4fc\'>Material interactivo</body>"></iframe>';
          renderStudentCoursePlayer();
          const resource = document.querySelector('.html-embed-original');
          const frame = resource?.querySelector('iframe');
          const outer = resource?.getBoundingClientRect();
          const inner = frame?.getBoundingClientRect();
          return { outer: outer && { width: outer.width, height: outer.height }, inner: inner && { width: inner.width, height: inner.height }, scrollWidth: document.documentElement.scrollWidth };
        });
        assert(embed.outer && embed.inner, 'Authored iframe must render');
        assert(Math.abs(embed.outer.width / embed.outer.height - 16 / 9) < .03, 'The authored 16:9 ratio must be preserved');
        assert(Math.abs(embed.inner.width - embed.outer.width) < 2 && Math.abs(embed.inner.height - embed.outer.height) < 2, 'The iframe must fit its frame without clipping');
        assert(embed.scrollWidth <= viewport.width + 1, 'The authored frame must not overflow the page');
        assert.deepEqual(errors, [], 'Browser errors: ' + errors.join('; '));
        await page.close();
      }
      console.log('Course preview parity:', viewport.width + 'x' + viewport.height);
    }
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
