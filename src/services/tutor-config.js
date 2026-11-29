const crypto=require('crypto');
const AppError=require('../utils/AppError');
const empty=()=>({easy:'',example:'',context:'',faqs:[]});
function validate(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw new AppError('Configuración de tutor inválida',400);
 const out=empty();for(const k of ['easy','example','context']){if(typeof value[k]!=='string'||value[k].length>3000)throw new AppError('Tutor: máximo 3000 caracteres por campo',400);out[k]=value[k].trim();}
 if(!Array.isArray(value.faqs)||value.faqs.length>20)throw new AppError('Tutor: máximo 20 preguntas frecuentes',400);
 out.faqs=value.faqs.map(f=>{if(!f||typeof f.question!=='string'||typeof f.answer!=='string'||!f.question.trim()||!f.answer.trim()||f.question.length>300||f.answer.length>1500)throw new AppError('Pregunta frecuente inválida',400);return{question:f.question.trim(),answer:f.answer.trim()};});return out;
}
const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9\s]/g,' ').replace(/\s+/g,' ').trim();
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const version=l=>hash(JSON.stringify([l.updated_at,l.titulo,l.contenido_texto,l.contenido_html,l.url_externa,l.tutor_lite]));
function faq(config,question){const q=normalize(question),exact=config.faqs.find(f=>normalize(f.question)===q);if(exact)return exact.answer;
 const terms=s=>[...new Set(normalize(s).split(' ').filter(t=>!['que','es','el','la','los','las','un','una','por','favor','me','explicas','explica','puedes'].includes(t)))].sort().join(' ');
 const key=terms(question);if(key.length<5)return null;const matches=config.faqs.filter(f=>terms(f.question)===key);return matches.length===1?matches[0].answer:null;}

module.exports={empty,validate,normalize,hash,version,faq};
