require('dotenv').config();

const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const authRoutes = require('./routes/auth.routes');
const rolesRoutes = require('./routes/roles.routes');
const usuariosRoutes = require('./routes/usuarios.routes');
const cursosRoutes = require('./routes/cursos.routes');
const modulosRoutes = require('./routes/modulos.routes');
const leccionesRoutes = require('./routes/lecciones.routes');
const evaluacionesRoutes = require('./routes/evaluaciones.routes');
const dashboardRoutes = require('./routes/dashboard.routes');
const estudianteRoutes = require('./routes/estudiante.routes');
const homePageRoutes = require('./routes/home-page.routes');
const certificadosRoutes = require('./routes/certificados.routes');
const aiRoutes = require('./routes/ai.routes');
const { notFoundHandler, errorHandler } = require('./middlewares/error.middleware');

const app = express();
const PORT = process.env.PORT || 8080;
const publicDir = path.join(__dirname, '..', 'public');
const dataMode = String(process.env.DATA_MODE || 'offline').trim().toLowerCase();
const isOfflineMode = dataMode === 'offline';

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json({ limit: '2mb' }));

app.get('/api', (req, res) => {
  res.json({
    ok: true,
    message: isOfflineMode ? 'LMS ejecutandose con base de datos local simulada' : 'LMS conectado a Supabase',
    dataMode,
  });
});

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'lms-an-api',
    dataMode,
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/version', (req, res) => {
  res.json({
    app: 'AN Academy',
    version: '1.0.0',
    environment: process.env.NODE_ENV,
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/home-page', homePageRoutes);
app.use('/api/roles', rolesRoutes);
app.use('/api/identity', require('./routes/identity.routes'));
app.use('/api/usuarios', usuariosRoutes);
app.use('/api/cursos', cursosRoutes);
app.use('/api/modulos', modulosRoutes);
app.use('/api/lecciones', leccionesRoutes);
app.use('/api/scorm', require('./scorm/routes'));
app.use('/api/evaluaciones', evaluacionesRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/estudiante', estudianteRoutes);
app.use('/api/certificados', certificadosRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/tutor-lite', require('./routes/tutor-lite.routes')); 
app.use('/api/learning', require('./routes/learning-workspace.routes'));
app.use('/api/quality', require('./quality/routes').createRouter());
app.use('/api/rooms', require('./rooms/routes').createRouter());
app.get(['/reservar-ambiente','/reservar-ambiente/cancelar'],(req,res)=>{
  res.set('Cache-Control','no-store');
  res.set('Referrer-Policy','no-referrer');
  res.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  res.sendFile(path.join(publicDir,'rooms','index.html'));
});
app.use(['/centro-calidad','/quality'],(req,res,next)=>{
  res.set('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  next();
});
app.get('/centro-calidad', (req,res) => {
  res.set('Cache-Control','no-store');
  res.sendFile(path.join(publicDir,'quality','index.html'));
});
if (isOfflineMode) app.use('/uploads', express.static(path.join(path.dirname(require('./config/local-database').databasePath), 'uploads'), { dotfiles:'deny', fallthrough:false, setHeaders(res){ res.setHeader('X-Content-Type-Options','nosniff'); res.setHeader('Content-Security-Policy',"sandbox; default-src 'none'; style-src 'unsafe-inline'"); } }));

app.use(express.static(publicDir));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  return res.sendFile(path.join(publicDir, 'index.html'));
});

app.use(notFoundHandler);
app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`Servidor LMS AN escuchando en el puerto ${PORT} (${dataMode})`);
});
