const fs=require('fs'),path=require('path'),crypto=require('crypto');
const root=path.resolve(__dirname,'../..');
const tables=['roles','usuarios','cursos','modulos','lecciones','recursos','curso_asignaciones','progreso_lecciones','evaluaciones','evaluacion_preguntas','evaluacion_opciones','evaluacion_intentos','evaluacion_respuestas','foros_evaluables','foro_respuestas','certificados','certificado_plantillas','home_page_config'];
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function schema(){let files=fs.readdirSync(path.join(root,'database')).filter(f=>f.endsWith('.sql')&&f!=='013_default_certificate_template.sql').sort();let text=files.map(f=>{let sql=fs.readFileSync(path.join(root,'database',f),'utf8');if(f.startsWith('001_'))sql=sql.replace(/insert into public.roles[\s\S]*?;\s*/i,'').replace(/insert into public.usuarios[\s\S]*?;\s*/i,'');if(f.startsWith('010_'))sql=sql.replace(/insert into public.home_page_config[\s\S]*?;\s*/i,'');if(f.startsWith('014_'))sql=sql.replace(/insert into public\.certificado_plantillas[\s\S]*?(?=notify pgrst)/i,'');return sql;}).join('\n');return text+'\n'+['20261123_tutor_lite.sql','20261125_supabase_persistence.sql','20261125_manual_dni_access.sql'].map(f=>fs.readFileSync(path.join(root,'migrations',f),'utf8')).join('\n');}
function normalize(db){db=structuredClone(db);const changes=[];
 for(const key of Object.keys(db))if(!tables.includes(key))throw Error('Tabla desconocida: '+key);
 for(const table of tables){db[table]||=[];if(!Array.isArray(db[table]))throw Error('Tabla inválida: '+table);const ids=new Set();for(const r of db[table]){if(ids.has(r.id))throw Error('ID duplicado en '+table);ids.add(r.id);}}
 for(const r of db.usuarios){if(r.tipo_plan==='Premium'){r.tipo_plan='Pagado';changes.push('usuarios: Premium → Pagado');}if(r.tipo_plan&&!['Gratuito','Pagado'].includes(r.tipo_plan))throw Error('Plan desconocido');}
 for(const r of db.cursos){if(r.descripcion&&!r.descripcion_completa)r.descripcion_completa=r.descripcion;if(r.descripcion&&!r.descripcion_corta)r.descripcion_corta=r.descripcion;delete r.descripcion;}
 for(const r of db.lecciones){if(r.contenido&&!r.contenido_texto)r.contenido_texto=r.contenido;delete r.contenido;if(r.requisito&&!r.requisito_avance)r.requisito_avance=r.requisito;delete r.requisito;r.estado||='Publicado';r.tipo_contenido||='Texto';}
 for(const r of db.modulos)r.estado||='Publicado';
 if(!db.roles.some(r=>r.nombre==='Analista'))db.roles.push({id:Math.max(0,...db.roles.map(r=>r.id))+1,nombre:'Analista',descripcion:'Consulta de reportes'});
 const roleIds=new Set(db.roles.map(r=>r.id));for(const u of db.usuarios)if(!roleIds.has(u.rol_id))throw Error('Rol de usuario inexistente');
 return {db,changes:[...new Set(changes)]};
}
function literal(v){return "'"+JSON.stringify(v).replaceAll("'","''")+"'::jsonb";}
function insert(table,row){const cols=Object.keys(row);if(!cols.length)return '';const q=s=>'"'+s.replaceAll('"','""')+'"';return 'insert into public.'+q(table)+' ('+cols.map(q).join(',')+') select '+cols.map(q).join(',')+' from jsonb_populate_record(null::public.'+q(table)+','+literal(row)+');';}
function walk(dir){if(!fs.existsSync(dir))return [];return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{if(e.isSymbolicLink())throw Error('No se exportan enlaces simbólicos');const p=path.join(dir,e.name);return e.isDirectory()?walk(p):[p];});}
function prepare({dataDir=path.join(root,'data'),out,targetUrl}={}){
 targetUrl||='https://migration-target.invalid';if(new URL(targetUrl).protocol!=='https:')throw Error('Define MIGRATION_SUPABASE_URL (https://proyecto.supabase.co)');targetUrl=targetUrl.replace(/\/$/,'');
 out=path.resolve(out||path.join(root,'migration-artifacts',new Date().toISOString().replace(/[:.]/g,'-')));if(fs.existsSync(out))throw Error('La carpeta de salida ya existe: no se sobrescribe');
 const sourceFiles=['local-db.json','learning-workspace.json','tutor-lite.json'];const snapshots=Object.fromEntries(sourceFiles.filter(f=>fs.existsSync(path.join(dataDir,f))).map(f=>[f,fs.readFileSync(path.join(dataDir,f),'utf8')]));
 const source=JSON.parse(snapshots['local-db.json']);const {db,changes}=normalize(source);
 const read=(f,fallback)=>snapshots[f]?JSON.parse(snapshots[f]):fallback;
 const learning=read('learning-workspace.json',{plans:{},rewards:[],tasks:[],submissions:[],tickets:[],attendance:[],chats:{},files:[]});learning.files||=[];
 const tutor=read('tutor-lite.json',{usage:{},cache:{}});tutor.pending={};
 const files=[];for(const sourceFile of walk(path.join(dataDir,'uploads'))){const key=path.relative(path.join(dataDir,'uploads'),sourceFile).split(path.sep).join('/');files.push({bucket:'lms-recursos',key,sourceFile});}
 for(const item of learning.files){if(!/^[a-zA-Z0-9-]+$/.test(item.id))throw Error('Identificador de archivo inválido');const sourceFile=path.join(dataDir,'learning-files',item.id);if(!fs.existsSync(sourceFile))throw Error('Falta un archivo de entrega');item.storagePath=item.userId+'/'+item.id;files.push({bucket:'lms-entregas',key:item.storagePath,sourceFile});}
 const known=new Set(files.filter(f=>f.bucket==='lms-recursos').map(f=>f.key));
 function rewrite(v){if(typeof v==='string')return v.replace(/(?:https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?)?\/uploads\/([^\s"'<>]+)/g,(_,key)=>{if(!known.has(decodeURIComponent(key)))throw Error('URL de archivo sin respaldo: '+key);return targetUrl+'/storage/v1/object/public/lms-recursos/'+key;});if(Array.isArray(v))return v.map(rewrite);if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,rewrite(x)]));return v;}
 const migrated=rewrite(db),workspace=rewrite(learning);fs.mkdirSync(path.join(out,'backup'),{recursive:true});
 for(const [f,bytes]of Object.entries(snapshots))fs.writeFileSync(path.join(out,'backup',f),bytes);
 for(const f of files){const bytes=fs.readFileSync(f.sourceFile);f.sha256=hash(bytes);f.size=bytes.length;f.local='files/'+f.bucket+'/'+f.key;fs.mkdirSync(path.dirname(path.join(out,f.local)),{recursive:true});fs.writeFileSync(path.join(out,f.local),bytes);delete f.sourceFile;}
 let sql="begin;\n"+schema()+'\n';
 for(const t of [...tables,'lms_state'])sql+='lock table public."'+t+'" in access exclusive mode;\nDO $$ BEGIN IF EXISTS(select 1 from public."'+t+'") THEN RAISE EXCEPTION $msg$El destino contiene datos; no se sobrescribe$msg$; END IF; END $$;\n';
 for(const t of tables)for(const row of migrated[t])sql+=insert(t,row)+'\n';
 sql+=insert('lms_state',{name:'learning',payload:workspace,revision:1})+'\n'+insert('lms_state',{name:'tutor',payload:tutor,revision:1})+'\n';
 for(const t of tables.filter(t=>t!=='home_page_config'))sql+="select setval(pg_get_serial_sequence('public."+t+"','id'), greatest(coalesce((select max(id) from public."+t+"),0),1), exists(select 1 from public."+t+"));\n";
 sql+='commit;\n';fs.writeFileSync(path.join(out,'migration.sql'),sql);
 const manifest={version:1,uploadReady:!targetUrl.endsWith('.invalid'),createdAt:new Date().toISOString(),targetUrl,changes,counts:Object.fromEntries(tables.map(t=>[t,migrated[t].length])),files,sqlSha256:hash(sql),sourceSha256:hash(JSON.stringify(source)),stateHashes:{learning:hash(JSON.stringify(workspace)),tutor:hash(JSON.stringify(tutor))}};
 const expected=JSON.stringify({tables:migrated,states:{learning:workspace,tutor}},null,2);manifest.expectedSha256=hash(expected);fs.writeFileSync(path.join(out,'expected.json'),expected);for(const [f,bytes]of Object.entries(snapshots))if(fs.readFileSync(path.join(dataDir,f),'utf8')!==bytes)throw Error('Los datos cambiaron durante la exportación. Detén escrituras y genera otro paquete.');fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify(manifest,null,2));
 if(out.startsWith(path.join(root,'migration-artifacts')+path.sep)){fs.mkdirSync(path.join(root,'migration-artifacts'),{recursive:true});fs.writeFileSync(path.join(root,'migration-artifacts','LATEST.txt'),out+'\n');}console.log('Paquete preparado: '+out);if(!manifest.uploadReady)console.log('Destino pendiente: paquete de ensayo local, no apto para subir sin regenerar.');console.log(JSON.stringify({counts:manifest.counts,files:files.length,changes}));return {out,manifest};
}
if(require.main===module){require('dotenv').config({quiet:true});try{prepare({targetUrl:process.env.MIGRATION_SUPABASE_URL,out:process.argv[2]});}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={prepare,normalize,schema,tables,hash};
