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
  ],
  usuarios: [{
    id: 1, usuario: 'Admin', Nombres: 'Administrador', Correo: 'admin@ialearningsolutions.local', Estado: 'Activo', rol_id: 1,
    password_hash: bcrypt.hashSync('Admin', 10), tipo_plan: 'Premium', created_at: new Date().toISOString(),
  }],
  cursos: [{ id: 1, nombre: 'Induccion a Techcenter+', categoria: 'General', descripcion: 'Curso de demostracion local.', estado: 'Publicado', created_at: new Date().toISOString() }],
  modulos: [{ id: 1, curso_id: 1, nombre: 'Bienvenida', orden: 1 }],
  lecciones: [{ id: 1, modulo_id: 1, titulo: 'Conoce la plataforma', contenido: 'Esta es una instalacion local con datos simulados.', orden: 1 }],
  recursos: [], evaluaciones: [], evaluacion_preguntas: [], evaluacion_opciones: [], evaluacion_respuestas: [], evaluacion_intentos: [],
  foros_evaluables: [], foro_respuestas: [], curso_asignaciones: [], progreso_lecciones: [], certificados: [], certificado_plantillas: [], certificado_firmantes: [], certificado_firmas_auditoria: [],
  home_page_config: [],
});

const read = () => {
  if (!fs.existsSync(databasePath)) {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
    const initial = seed();
    fs.writeFileSync(databasePath, JSON.stringify(initial, null, 2));
    return initial;
  }
  return JSON.parse(fs.readFileSync(databasePath, 'utf8'));
};

const write = (database) => { const temp = databasePath + '.tmp'; fs.writeFileSync(temp, JSON.stringify(database, null, 2)); fs.renameSync(temp, databasePath); };
const valueEquals = (left, right) => String(left) === String(right);
const foreignKeys = {usuarios:'usuario_id',roles:'rol_id',cursos:'curso_id',modulos:'modulo_id',lecciones:'leccion_id',evaluaciones:'evaluacion_id',evaluacion_preguntas:'pregunta_id',evaluacion_opciones:'opcion_id',evaluacion_intentos:'intento_id',foros_evaluables:'foro_id',foro_respuestas:'respuesta_id'};
const projection = (row, fields) => fields.trim()==='*' ? clone(row) : Object.fromEntries(fields.split(',').map(s=>s.trim().replaceAll('"','')).filter(key=>key in row).map(key=>[key,clone(row[key])]));
const defaults = (table) => ({
  curso_asignaciones: {estado:'Asignado',assigned_at:new Date().toISOString()},
  progreso_lecciones: {completado:false},
  evaluacion_intentos: {estado:'EnProgreso',iniciado_at:new Date().toISOString(),puntaje_obtenido:0,puntaje_total:0,porcentaje:0},
  evaluacion_preguntas: {activo:true,puntaje:1,orden:1,calificacion_parcial:false},
  evaluacion_opciones: {es_correcta:false,orden:1},
  evaluaciones: {estado:'Borrador',intentos_permitidos:1,puntaje_minimo:70,mostrar_resultado:true,permitir_reintentos:true},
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
    const rootFields=this.selection.replace(/(?:\w+:)?\w+\([^)]*\)/g,'').split(',').map(s=>s.trim()).filter(Boolean).join(',');
    const item = rootFields.split(',').includes('*') ? clone(row) : projection(row,rootFields);
    for (const match of this.selection.matchAll(/(?:(\w+):)?(\w+)\(([^)]*)\)/g)) {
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
