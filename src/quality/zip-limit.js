const yauzl=require('yauzl');
const AppError=require('../utils/AppError');
module.exports=buffer=>new Promise((resolve,reject)=>{
 yauzl.fromBuffer(buffer,{lazyEntries:true},(error,zip)=>{
  if(error)return reject(new AppError('Excel inválido',400));
  let size=0,count=0,actual=0,failed=false;
  const fail=()=>{if(failed)return;failed=true;zip.close();reject(new AppError('Excel demasiado grande o dañado',400));};
  zip.on('error',()=>reject(new AppError('Excel inválido',400)));
  zip.on('entry',entry=>{
   size+=entry.uncompressedSize;count++;if(size>30*1024*1024||count>500)return fail();
   if(entry.fileName.endsWith('/'))return zip.readEntry();
   zip.openReadStream(entry,(error,stream)=>{
    if(error)return fail();let tail='',rowCount=0;
    stream.on('error',fail);
    stream.on('data',chunk=>{
     actual+=chunk.length;
     if(/^xl\/worksheets\//.test(entry.fileName)){
      const text=tail+chunk.toString('utf8');const boundary=Math.max(0,text.length-20);
      rowCount+=(text.slice(0,boundary).match(/<row[\s>]/g)||[]).length;tail=text.slice(boundary);
     }
     if(actual>30*1024*1024||rowCount>1001){stream.destroy();fail();}
    });
    stream.on('end',()=>{if(!failed)zip.readEntry();});
   });
  });
  zip.on('end',resolve);zip.readEntry();
 });
});
