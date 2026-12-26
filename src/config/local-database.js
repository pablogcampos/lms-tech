const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const databasePath = process.env.LOCAL_DATABASE_FILE || path.join(__dirname, '..', '..', 'data', 'local-db.json');
const clone = (value) => JSON.parse(JSON.stringify(value));

const seed = () => ({
  roles: [
    { id: 1, nombre: 'Administrador', descripcion: 'Acceso total a la plataforma' },
    { id: 2, nombre: 'Instructor', descripcion: 'Gestiona cursos y estudiantes' },
    { id: 3, nombre: 'Estudiante', descripcion: 'Acceso a cursos asignados' },
    { id: 4, nombre: 'Trainer', descripcion: 'Gestión académica' },
    { id: 5, nombre: 'Moderador', descripcion: 'Seguimiento académico' },
  ],
  usuarios: [{
    id: 1, usuario: 'Admin', Nombres: 'Administrador', Correo: 'admin@ialearningsolutions.local', Estado: 'Activo', rol_id: 1,
    password_hash: bcrypt.hashSync('Admin', 10), tipo_plan: 'Premium', created_at: new Date().toISOString(),
  }],
  cursos: [{ id: 1, nombre: 'Induccion a Techcenter+', categoria: 'General', descripcion: 'Curso de demostracion local.', estado: 'Publicado', created_at: new Date().toISOString() }],
  modulos: [{ id: 1, curso_id: 1, nombre: 'Bienvenida', orden: 1 }],
  lecciones: [{ id: 1, modulo_id: 1, titulo: 'Conoce la plataforma', contenido: 'Esta es una instalacion local con datos simulados.', orden: 1 }],
  recursos: [], scorm_packages: [], scorm_attempts: [], scorm_sessions: [], evaluaciones: [], evaluacion_preguntas: [], evaluacion_opciones: [], evaluacion_respuestas: [], evaluacion_intentos: [], evaluacion_feedback_ia: [],
  foros_evaluables: [], foro_respuestas: [], curso_asignaciones: [], progreso_lecciones: [], html_step_tracking: [], certificados: [], certificado_plantillas: [], certificado_firmantes: [], certificado_firmas_auditoria: [],
  home_page_config: [],
  usuario_roles: [{usuario_id:1,rol_id:1}], lms_usuario_alcances: [], lms_acceso_auditoria: [],
  perfiles_laborales: ['Asesor comercial','Formador','Monitor de calidad','Supervisor','Otro'].map((nombre,id)=>({id:id+1,nombre,activo:true})),
  lms_campanas: [], lms_permisos: ['courses.read','courses.create','courses.update','courses.publish','courses.delete','enrollments.manage','assessments.manage','assessments.read','assessments.create','assessments.update','assessments.publish','assessments.delete','grades.read','grades.update','forums.read','forums.create','forums.update','forums.publish','forums.delete','forums.moderate','reports.read','users.read','users.create','users.update','roles.manage','permissions.manage','certificates.manage','settings.manage'].map(clave=>({clave,modulo:clave.split('.')[0],descripcion:clave})),
  lms_rol_permisos: [
    ...['courses.read','courses.create','courses.update','courses.publish','courses.delete','enrollments.manage','assessments.manage','assessments.read','assessments.create','assessments.update','assessments.publish','assessments.delete','grades.read','grades.update','forums.read','forums.create','forums.update','forums.publish','forums.delete','forums.moderate','reports.read','users.read','users.create','users.update','roles.manage','permissions.manage','certificates.manage','settings.manage'].map(permiso=>({rol_id:1,permiso})),
    ...['courses.read','courses.create','courses.update','assessments.read','assessments.create','assessments.update','assessments.publish','assessments.delete','grades.read','grades.update','forums.read','forums.create','forums.update','forums.publish','forums.delete','forums.moderate','reports.read','users.read'].map(permiso=>({rol_id:2,permiso})),
    {rol_id:3,permiso:'courses.read'},
    ...['courses.read','courses.create','courses.update','assessments.read','assessments.create','assessments.update','grades.read','grades.update','forums.read','forums.create','forums.update','forums.moderate','reports.read','users.read'].map(permiso=>({rol_id:4,permiso})),
    ...['courses.read','assessments.read','grades.read','forums.read','forums.moderate','reports.read','users.read'].map(permiso=>({rol_id:5,permiso})),
  ],
});

const read = () => {
  if (!fs.existsSync(databasePath)) {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
    const initial = seed();
    fs.writeFileSync(databasePath, JSON.stringify(initial, null, 2));
    return initial;
  }
  const data = JSON.parse(fs.readFileSync(databasePath, 'utf8'));
  const fresh = seed();
  for(const key of ['usuario_roles','lms_usuario_alcances','lms_acceso_auditoria','perfiles_laborales','lms_campanas','lms_permisos','lms_rol_permisos','scorm_packages','scorm_attempts','scorm_sessions','html_step_tracking','evaluacion_feedback_ia'])if(!Array.isArray(data[key]))data[key]=fresh[key] || [];
  for(const role of fresh.roles)if(!data.roles.some(item=>item.nombre===role.nombre))data.roles.push(role);
  return data;
};

const write = (database) => { const temp = databasePath + '.tmp'; fs.writeFileSync(temp, JSON.stringify(database, null, 2)); fs.renameSync(temp, databasePath); };
const valueEquals = (left, right) => String(left) === String(right);
const foreignKeys = {usuarios:'usuario_id',roles:'rol_id',cursos:'curso_id',modulos:'modulo_id',lecciones:'leccion_id',evaluaciones:'evaluacion_id',evaluacion_preguntas:'pregunta_id',evaluacion_opciones:'opcion_id',evaluacion_intentos:'intento_id',foros_evaluables:'foro_id',foro_respuestas:'respuesta_id'};
const projection = (row, fields) => fields.trim()==='*' ? clone(row) : Object.fromEntries(fields.split(',').map(s=>s.trim().replaceAll('"','')).filter(key=>key in row).map(key=>[key,clone(row[key])]));
const defaults = (table) => ({
  curso_asignaciones: {estado:'Asignado',assigned_at:new Date().toISOString()},
  progreso_lecciones: {completado:false},
  scorm_attempts: {lesson_status:'not attempted',completed:false,cmi:{},total_seconds:0},
  scorm_sessions: {last_seconds:0},
  evaluacion_intentos: {estado:'EnProgreso',iniciado_at:new Date().toISOString(),puntaje_obtenido:0,puntaje_total:0,porcentaje:0},
  evaluacion_preguntas: {activo:true,puntaje:1,orden:1,calificacion_parcial:false},
  evaluacion_opciones: {es_correcta:false,orden:1},
  evaluaciones: {estado:'Borrador',modalidad:'Tradicional',retroalimentacion_momento:'AlFinal',intentos_permitidos:1,puntaje_minimo:70,mostrar_resultado:true,permitir_reintentos:true},
  certificados: {emitido_at:new Date().toISOString()},
}[table] || {});

class LocalQuery {
  constructor(table) { this.table = table; this.filters = []; this.action = 'select'; this.payload = null; this.selection = '*'; this.returnSingle = false; this.allowNull = false; this.sort = null; this.max = null; }
  select(selection = '*', options = {}) { this.selection = selection; this.count = options.count; this.head = options.head; return this; }
  insert(payload) { this.action = 'insert'; this.payload = payload; return this; }
  update(payload) { this.action = 'update'; this.payload = payload; return this; }
  upsert(payload, options = {}) { this.action = 'upsert'; this.payload = payload; this.conflict = options.onConflict ? options.onConflict.split(',').map(s=>s.trim()) : ['id']; return this; }
  delete() { this.action = 'delete'; return this; }
  eq(field, value) { this.filters.push((row) => valueEquals(row[field], value)); return this; }
  is(field, value) { this.filters.push((row) => row[field] === value || (value === null && row[field] == null)); return this; }
  neq(field, value) { this.filters.push((row) => !valueEquals(row[field], value)); return this; }
  in(field, values) { this.filters.push((row) => values.some((value) => valueEquals(row[field], value))); return this; }
  ilike(field, value) { const needle = String(value).replace(/%/g, '').toLowerCase(); this.filters.push((row) => String(row[field] || '').toLowerCase().includes(needle)); return this; }
  order(field, options = {}) { this.sort = { field, ascending: options.ascending !== false }; return this; }
  limit(value) { this.max = Number(value); return this; }
  single() { this.returnSingle = true; return this; }
  maybeSingle() { this.returnSingle = true; this.allowNull = true; return this; }
  _related(database, row, alias, table) {
    const foreignKey = `${alias}_id`;
    const target = database[table] || [];
    const id = row[foreignKey] ?? row[`${table.replace(/s$/, '')}_id`];
    return clone(target.find((item) => valueEquals(item.id, id)) || null);
  }
  _decorate(database, row) {
    const rootFields=this.selection.replace(/(?:\w+:)?\w+(?:!\w+)?\([^)]*\)/g,'').split(',').map(s=>s.trim()).filter(Boolean).join(',');
    const item = rootFields.split(',').includes('*') ? clone(row) : projection(row,rootFields);
    for (const match of this.selection.matchAll(/(?:(\w+):)?(\w+)(?:!\w+)?\(([^)]*)\)/g)) {
      const [,alias,table,fields]=match,key=alias||table,target=database[table]||[];
      const forwardKey=`${alias||table.replace(/s$/,'')}_id`;
      const fk=forwardKey in row?forwardKey:foreignKeys[table];
      if(fk&&fk in row){const related=target.find(r=>valueEquals(r.id,row[fk]));item[key]=related?projection(related,fields):null;}
      else {const children=target.filter(child=>valueEquals(child[foreignKeys[this.table]||`${this.table.replace(/s$/,'')}_id`],row.id));item[key]=fields==='count'?[{count:children.length}]:children.map(child=>projection(child,fields));}
    }
    return item;
  }
  _execute() {
    const database = read();
    const rows = database[this.table] || (database[this.table] = []);
    const matches = () => rows.filter((row) => this.filters.every((filter) => filter(row)));
    let result;
    if (this.action === 'insert') {
      const entries = Array.isArray(this.payload) ? this.payload : [this.payload];
      let nextId = Math.max(0, ...rows.map((row) => Number(row.id) || 0), ...entries.map(entry => Number(entry.id) || 0)) + 1;
      result = entries.map((entry) => ({ ...defaults(this.table), ...entry, id: entry.id || nextId++, created_at: entry.created_at || new Date().toISOString() }));
      rows.push(...result); write(database);
    } else if (this.action === 'update') {
      result = matches(); result.forEach((row) => Object.assign(row, this.payload, { updated_at: new Date().toISOString() })); write(database);
    } else if (this.action === 'delete') {
      result = matches(); database[this.table] = rows.filter((row) => !result.includes(row)); write(database);
    } else if (this.action === 'upsert') {
      const entries = Array.isArray(this.payload) ? this.payload : [this.payload];
      result = entries.map((entry) => {
        const existing = rows.find((row) => this.conflict.every(key => entry[key] != null && valueEquals(row[key],entry[key])));
        if (existing) return Object.assign(existing, entry, { updated_at: new Date().toISOString() });
        const added = { ...defaults(this.table), ...entry, id: entry.id || Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1, created_at: new Date().toISOString() }; rows.push(added); return added;
      }); write(database);
    } else result = matches();
    if (this.sort) result.sort((a, b) => (a[this.sort.field] > b[this.sort.field] ? 1 : a[this.sort.field] < b[this.sort.field] ? -1 : 0) * (this.sort.ascending ? 1 : -1));
    if (this.max !== null) result = result.slice(0, this.max);
    const count = result.length;
    const data = result.map((row) => this._decorate(database, row));
    if (this.returnSingle) return { data: data[0] || null, error: !data[0] && !this.allowNull ? { message: 'Registro no encontrado', code: 'PGRST116' } : null };
    return { data: this.head ? null : data, error: null, ...(this.count?{count}:{}) };
  }
  then(resolve, reject) { return Promise.resolve().then(() => this._execute()).then(resolve, reject); }
}

module.exports = {
  from: (table) => new LocalQuery(table),
  rpc: async (name,args) => {
    if(name==='evaluacion_immersive_confirm'||name==='evaluacion_immersive_finish'){
      const data=read(),attempt=data.evaluacion_intentos.find(x=>valueEquals(x.id,args.p_attempt_id)&&valueEquals(x.evaluacion_id,args.p_evaluation_id)&&valueEquals(x.usuario_id,args.p_user_id)),evaluation=data.evaluaciones.find(x=>valueEquals(x.id,args.p_evaluation_id));
      const invalid=message=>({data:null,error:{message}});
      if(!attempt||attempt.estado!=='EnProgreso'||evaluation?.modalidad!=='Inmersiva')return invalid('Intento no disponible');
      const questions=data.evaluacion_preguntas.filter(q=>valueEquals(q.evaluacion_id,evaluation.id)&&q.activo!==false).sort((a,b)=>a.orden-b.orden);
      const answers=data.evaluacion_respuestas.filter(r=>valueEquals(r.intento_id,attempt.id));
      if(name==='evaluacion_immersive_finish'){
        if(answers.length!==questions.length&&!(evaluation.tiempo_limite_min&&Date.now()>new Date(attempt.iniciado_at).getTime()+Number(evaluation.tiempo_limite_min)*60000))return invalid('Confirma todas las preguntas');
        attempt.estado='Enviado';attempt.enviado_at=new Date().toISOString();write(data);return {data:clone(attempt),error:null};
      }
      if(evaluation.estado!=='Publicada')return invalid('Evaluación no disponible');
      if(evaluation.tiempo_limite_min&&Date.now()>new Date(attempt.iniciado_at).getTime()+Number(evaluation.tiempo_limite_min)*60000)return invalid('El tiempo de evaluación terminó');
      const existing=answers.find(r=>valueEquals(r.pregunta_id,args.p_question_id));if(existing)return {data:clone(existing),error:null};
      const question=questions.find(q=>!answers.some(r=>valueEquals(r.pregunta_id,q.id)));if(!question||!valueEquals(question.id,args.p_question_id))return invalid('Confirma las preguntas en orden');
      const options=data.evaluacion_opciones.filter(o=>valueEquals(o.pregunta_id,question.id));const review=['TextoCorto','TextoLargo'].includes(question.tipo);
      const selected=review?[]:question.tipo==='OpcionMultiple'?(args.p_option_ids||[]).map(Number):[Number(args.p_option_id)];
      if(review?!(String(args.p_text||'').trim()&&String(args.p_text).length<=10000):(!selected.length||new Set(selected).size!==selected.length||selected.some(id=>!options.some(o=>Number(o.id)===id))))return invalid('Respuesta no válida');
      const correct=options.filter(o=>o.es_correcta).map(o=>Number(o.id)).sort((a,b)=>a-b),chosen=selected.slice().sort((a,b)=>a-b),right=review?null:JSON.stringify(chosen)===JSON.stringify(correct);
      const row={id:Math.max(0,...data.evaluacion_respuestas.map(r=>Number(r.id)||0))+1,intento_id:attempt.id,pregunta_id:question.id,opcion_id:review||question.tipo==='OpcionMultiple'?null:chosen[0],opciones_ids:question.tipo==='OpcionMultiple'?chosen:null,respuesta_texto:review?String(args.p_text).trim():options.filter(o=>chosen.includes(Number(o.id))).map(o=>o.texto).join('; '),puntaje_obtenido:review?null:right?Number(question.puntaje):0,correcta:right,requiere_revision:review};
      data.evaluacion_respuestas.push(row);write(data);return {data:clone(row),error:null};
    }
    if(name==='html_tracking_sync'){
      const data=read(),lesson=data.lecciones.find(item=>valueEquals(item.id,args.p_lesson_id));
      if(lesson?.tipo_contenido!=='HTML'||!['start','tick','stop'].includes(args.p_event))return {data:null,error:{message:'Paso o evento HTML inválido'}};
      const now=new Date(),stamp=now.toISOString();
      let row=data.html_step_tracking.find(item=>valueEquals(item.usuario_id,args.p_user_id)&&valueEquals(item.leccion_id,args.p_lesson_id));
      if(!row){row={usuario_id:args.p_user_id,leccion_id:args.p_lesson_id,first_access_at:stamp,last_access_at:stamp,visible_seconds:0,active_session_id:null,last_tick_at:null};data.html_step_tracking.push(row);}
      if(args.p_event==='start'){row.active_session_id=args.p_session_id;row.last_tick_at=stamp;row.last_access_at=stamp;}
      else if(row.active_session_id===args.p_session_id){row.visible_seconds+=Math.min(15,Math.max(0,Math.floor((now-new Date(row.last_tick_at))/1000)));row.last_access_at=stamp;row.last_tick_at=args.p_event==='stop'?null:stamp;row.active_session_id=args.p_event==='stop'?null:args.p_session_id;}
      write(data);return {data:clone(row),error:null};
    }
    if(name!=='lms_set_user_roles')return {data:null,error:{message:'Función no disponible en modo local'}};
    const data=read(),admin=data.roles.find((role)=>role.nombre==='Administrador');
    const actor=data.usuarios.find((user)=>user.id===args.p_actor&&user.Estado==='Activo');
    const user=data.usuarios.find((item)=>item.id===args.p_user);
    const hasAdmin=(item)=>item&&(item.rol_id===admin?.id||data.usuario_roles.some((assignment)=>assignment.usuario_id===item.id&&assignment.rol_id===admin?.id));
    if(!hasAdmin(actor)||!user)return {data:null,error:{message:'Administrador o usuario no válido'}};
    const roles=[...new Set(args.p_roles||[])];
    if(!roles.includes(args.p_primary)||roles.some((id)=>!data.roles.some((role)=>role.id===id)))return {data:null,error:{message:'Roles no válidos'}};
    if(hasAdmin(user)&&!roles.includes(admin.id)&&!data.usuarios.some((item)=>item.id!==user.id&&item.Estado==='Activo'&&hasAdmin(item)))return {data:null,error:{message:'No se puede retirar el último administrador'}};
    data.usuario_roles=data.usuario_roles.filter((assignment)=>assignment.usuario_id!==user.id);
    for(const roleId of roles)data.usuario_roles.push({usuario_id:user.id,rol_id:roleId,assigned_by:actor.id,assigned_at:new Date().toISOString()});
    user.rol_id=args.p_primary;
    if(!roles.some((id)=>data.roles.find((role)=>role.id===id)?.nombre==='Estudiante'))user.dni_access_enabled=false;
    data.lms_acceso_auditoria.push({id:data.lms_acceso_auditoria.length+1,actor_id:actor.id,usuario_id:user.id,accion:'roles.update',detalle:{roles},created_at:new Date().toISOString()});
    write(data);return {data:null,error:null};
  },
  storage: {
    from: () => ({
      upload: async (file,buffer,options={}) => {
        try {
          const root=path.join(path.dirname(databasePath),'uploads'),target=path.resolve(root,file);
          if(!target.startsWith(path.resolve(root)+path.sep)||!Buffer.isBuffer(buffer)||buffer.length>50*1024*1024)throw new Error('Archivo inválido');
          if(!/\.(pdf|doc|docx|xls|xlsx|ppt|pptx|jpg|jpeg|png|webp|mp4|mov|webm|zip)$/i.test(target))throw new Error('Formato no permitido');
          fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,buffer,{flag:options.upsert?'w':'wx'});
          return {data:{path:file},error:null};
        }catch(error){return {error:{message:error.message}};}
      },
      getPublicUrl: (file) => ({ data: { publicUrl: `/uploads/${file.split('/').map(encodeURIComponent).join('/')}` } }),
    }),
  },
  auth: {
    admin: {
      generateLink: async () => ({
        data: { properties: { action_link: null } },
        error: { message: 'El correo no esta disponible en modo local' },
      }),
    },
    getUser: async () => ({
      data: { user: null },
      error: { message: 'No disponible en modo local' },
    }),
  },
  isLocalDatabase: true,
  databasePath,
};
