const { Router } = require('express');

const { requireAuth } = require('../middlewares/auth.middleware');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');

const router = Router();
const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = process.env.GROQ_MODEL || 'llama-3.1-8b-instant';

router.post('/chat', requireAuth, asyncHandler(async (req, res) => {
  const message = String(req.body.message || '').trim();
  if (!message) throw new AppError('Escribe una consulta para el asistente', 400);
  if(message.length>2000)throw new AppError('Máximo 2000 caracteres',400);
  const workspace=require('../services/learning-workspace.service');

  if (!process.env.GROQ_API_KEY && !process.env.GEMINI_API_KEY) {
    const current=await workspace.adminOverview();
    const history=current?.chats[req.user.id]||[];
    const steps=[
      'Caso de práctica: un cliente quiere cambiar de operador pero teme perder su número. ¿Cómo iniciarías la conversación y confirmarías su necesidad?',
      'Compara tu respuesta con esta pauta: saluda, formula una pregunta abierta y confirma lo que entendiste. Ahora presenta un beneficio concreto sin prometer condiciones que no conoces.',
      'El cliente responde: «Me parece caro». ¿Qué pregunta harías para comprender su objeción antes de ofrecer una alternativa?',
      'Revisa tu propuesta: escucha sin interrumpir, valida la preocupación, relaciona el beneficio con su necesidad y acuerda un siguiente paso. Escribe un cierre breve.',
      'Práctica terminada. Comprueba que escuchaste, confirmaste la necesidad, evitaste promesas no verificadas y acordaste el siguiente paso. Puedes comenzar otra práctica.'
    ];
    const restart=/quiero practicar|ayúdame a repasar|simular/i.test(message);
    const step=restart?0:history.filter(m=>m.role==='user').length%steps.length;
    const answer='Modo guía local (sin IA generativa).\n'+steps[step];
    await workspace.chat(req.user.id,message,answer);
    return res.json({ok:true,data:{answer,model:'guia-local',generative:false}});
  }

  if (process.env.GEMINI_API_KEY) {
    const answer = await require('../services/gemini.service').answer(message);
    await workspace.chat(req.user.id,message,answer);
    return res.json({ok:true,data:{answer,model:process.env.GEMINI_MODEL,generative:true}});
  }

  const groqResponse = await fetch(GROQ_API_URL, {
    signal: AbortSignal.timeout(30000),
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      temperature: 0.3,
      max_tokens: 180,
      messages: [
        {
          role: 'system',
          content: 'Eres el Asistente Techcenter+ del LMS. Responde siempre en espanol, corto y directo: maximo 4 lineas o 3 bullets breves. No uses markdown pesado, titulos largos ni parrafos extensos. Ayuda con dudas de aprendizaje, cursos, evaluaciones y rutas. No inventes credenciales ni datos administrativos.',
        },
        { role: 'user', content: message },
      ],
    }),
  });

  const payload = await groqResponse.json().catch(() => ({}));
  if (!groqResponse.ok) {
    throw new AppError('No se pudo consultar Groq', groqResponse.status >= 500 ? 502 : 400, payload.error?.message || null);
  }

  const answer=payload.choices?.[0]?.message?.content || 'No pude generar una respuesta en este momento.';
  await workspace.chat(req.user.id,message,answer);
  res.json({
    ok: true,
    data: {
      answer,
      model: payload.model || GROQ_MODEL,
    },
  });
}));

module.exports = router;
