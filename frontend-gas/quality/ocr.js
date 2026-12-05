/* Browser-only adapter. Engine, WASM and Spanish data are served by this LMS. */
window.QualityOCR=(()=>{
 let workerPromise,queue=Promise.resolve(),progress=()=>{};
 function load(){return new Promise((resolve,reject)=>{if(window.Tesseract)return resolve();const s=document.createElement('script');s.src='/quality/vendor/tesseract.min.js';s.onload=resolve;s.onerror=()=>{s.remove();reject(Error('No se pudo cargar el OCR local'));};document.head.append(s);});}
 async function worker(){if(!workerPromise)workerPromise=(async()=>{await load();const w=await Tesseract.createWorker('spa',1,{workerPath:'/quality/vendor/worker.min.js',corePath:'/quality/vendor/core',langPath:'/quality/vendor/lang',workerBlobURL:false,errorHandler:()=>{},logger:m=>progress(m)});await w.setParameters({tessedit_pageseg_mode:'6',preserve_interword_spaces:'1'});return w;})();return workerPromise;}
 async function run(blob,onProgress){
  progress=onProgress||(()=>{});let timer;
  try{return await Promise.race([(async()=>{const w=await worker(),bitmap=await createImageBitmap(blob),c=document.createElement('canvas');const scale=Math.min(2,3000/Math.max(bitmap.width,bitmap.height));c.width=Math.round(bitmap.width*scale);c.height=Math.round(bitmap.height*scale);const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(bitmap,0,0,c.width,c.height);bitmap.close();const {data}=await w.recognize(c);c.width=c.height=1;return {text:data.text,confidence:data.confidence};})(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('El reconocimiento tardó demasiado. Puedes reintentar o completar los datos manualmente.')),90000);})]);}
  catch(e){const old=workerPromise;workerPromise=null;old?.then(w=>w.terminate()).catch(()=>{});throw e;}finally{clearTimeout(timer);progress=()=>{};}
 }
 return {recognize(blob,onProgress){const job=queue.catch(()=>{}).then(()=>run(blob,onProgress));queue=job;return job;},terminate(){const old=workerPromise;workerPromise=null;old?.then(w=>w.terminate()).catch(()=>{});}};
})();
