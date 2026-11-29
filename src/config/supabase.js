const { createClient } = require('@supabase/supabase-js');
const WebSocket = require('ws');

const normalizeEnvValue = (value) => {
  if (!value) return value;

  return value.trim().replace(/^(['"])(.*)\1$/, '$2');
};

const dataMode = String(process.env.DATA_MODE || 'offline').trim().toLowerCase();
if(!['offline','supabase'].includes(dataMode))throw new Error('DATA_MODE debe ser offline o supabase');
if (dataMode === 'offline') {
  const localDatabase = require('./local-database');
  console.log(`Base de datos local simulada: ${localDatabase.databasePath}`);
  module.exports = localDatabase;
  return;
}

const supabaseUrl = normalizeEnvValue(process.env.SUPABASE_URL);
const supabaseKey = normalizeEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY);




if (!supabaseUrl || !supabaseKey) {
  throw new Error('Faltan variables de entorno SUPABASE_URL o SUPABASE_KEY');
}

let serverKey=supabaseKey.startsWith('sb_secret_');
if(!serverKey){try{serverKey=JSON.parse(Buffer.from(supabaseKey.split('.')[1],'base64url').toString()).role==='service_role';}catch{}}
if(!serverKey)throw new Error('Supabase requiere una clave de servidor service_role/secret; no uses anon/publishable.');
const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
  realtime: {
    transport: WebSocket,
  },
});

module.exports = supabase;
