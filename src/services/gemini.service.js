const AppError = require('../utils/AppError');
// Server-only; never include provider payloads or credentials in client errors.
async function answer(message) {
  if (!process.env.GEMINI_API_KEY || !process.env.GEMINI_MODEL) throw new AppError('La IA requiere configurar GEMINI_API_KEY y GEMINI_MODEL en el servidor.',503);
  let response;
  try {
    response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(process.env.GEMINI_MODEL)+':generateContent', {
      method:'POST',signal:AbortSignal.timeout(20000),
      headers:{'Content-Type':'application/json','x-goog-api-key':process.env.GEMINI_API_KEY},
      body:JSON.stringify({systemInstruction:{parts:[{text:'Eres el asistente educativo de Techcenter+ Learning. Responde en español en un máximo de 100 palabras. Ayuda a practicar habilidades de aprendizaje y atención al cliente. No tienes acceso a cursos, calificaciones, pagos ni datos administrativos: para esas consultas indica que deben revisarse con el formador. No inventes políticas ni respuestas de evaluaciones.'}]},contents:[{role:'user',parts:[{text:message}]}],generationConfig:{temperature:0.2,maxOutputTokens:512}})
    });
  } catch { throw new AppError('La IA no respondió a tiempo. Intenta más tarde.',502); }
  if(!response.ok) throw new AppError(response.status===429?'La IA alcanzó su límite temporal. Intenta más tarde.':'No se pudo consultar la IA. Revisa la configuración del servidor.',response.status===429?429:502);
  const body=await response.json().catch(()=>({}));
  const text=body.candidates?.[0]?.content?.parts?.filter(p=>!p.thought).map(p=>p.text||'').join('').trim();
  if(!text)throw new AppError('La IA no pudo generar una respuesta. Consulta al formador.',502);
  return text.split(/\s+/).slice(0,100).join(' ');
}
module.exports={answer};
