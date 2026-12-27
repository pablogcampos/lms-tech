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
async function generateStructured(prompt) {
  if (!process.env.GEMINI_API_KEY || !process.env.GEMINI_MODEL) throw new AppError('La IA requiere GEMINI_API_KEY y GEMINI_MODEL.',503);
  let response;
  try {
    response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(process.env.GEMINI_MODEL)+':generateContent',{
      method:'POST',signal:AbortSignal.timeout(30000),headers:{'Content-Type':'application/json','x-goog-api-key':process.env.GEMINI_API_KEY},
      body:JSON.stringify({systemInstruction:{parts:[{text:'Eres un formador experto, cercano y dinámico de Techcenter+ Learning para adultos. Explica como un profesor que conversa con el estudiante: identifica el acierto o la confusión específica, razona por qué, aplica el concepto a una situación laboral y cierra con una idea memorable. Varía las expresiones; evita repetir el enunciado o leer las alternativas. Devuelve solo JSON válido con entre dos y cuatro escenas pedagógicas breves. El guion narrado contiene únicamente palabras que se deben pronunciar; la intención, la pose y la animación van en campos separados. Usa exclusivamente el material oficial y la explicación del instructor proporcionados; si no respaldan un dato o un ejemplo, evita inventarlo e indica requiere_revision=true. No cambies la respuesta correcta ni incluyas HTML, código o enlaces nuevos.'}]},contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{temperature:0.5,maxOutputTokens:3200,responseMimeType:'application/json'}})
    });
  } catch { throw new AppError('La IA no respondió a tiempo. Intenta de nuevo.',502); }
  if (!response.ok) throw new AppError(response.status===429?'La IA alcanzó su límite temporal.':'No se pudo consultar Gemini.',response.status===429?429:502);
  const body=await response.json().catch(()=>({}));
  const raw=body.candidates?.[0]?.content?.parts?.filter(p=>!p.thought).map(p=>p.text||'').join('').trim();
  try { return JSON.parse(raw); } catch { throw new AppError('Gemini no devolvió una retroalimentación válida.',502); }
}
module.exports={answer,generateStructured};
