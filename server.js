const path = require('path');
const express = require('express');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');
const { createAnalyticsRouter } = require('./routes/analyticsRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

// CORS y parseo JSON
app.use(
  cors({
    origin: process.env.ALLOWED_ORIGINS
      ? process.env.ALLOWED_ORIGINS.split(',').map((s) => s.trim())
      : true,
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));

// Cliente administrativo de Supabase (Service Role para analytics.events_raw)
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  console.warn('[server] Advertencia: faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
}

const supabaseAdmin =
  supabaseUrl && supabaseServiceKey
    ? createClient(supabaseUrl, supabaseServiceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

// Healthcheck para Render
app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'subastalatam-backend', timestamp: new Date().toISOString() });
});

// Rutas automáticas de analítica, píxeles y refresco de MVs
if (supabaseAdmin) {
  app.use(
    '/api/analytics',
    createAnalyticsRouter({
      supabaseAdmin,
      refreshToken: process.env.ANALYTICS_REFRESH_TOKEN || null,
    })
  );
}

// Servir frontend estático (Vite/React build) si existe
const distDir = path.join(__dirname, '..', 'frontend', 'dist');
app.use(express.static(distDir));

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(distDir, 'index.html'), (err) => {
    if (err) next();
  });
});

// Manejador global de errores
app.use((err, _req, res, _next) => {
  console.error('[server] Unhandled error:', err);
  res.status(500).json({ ok: false, error: 'Error interno del servidor' });
});

app.listen(PORT, () => {
  console.log(`[server] SubastaLatam escuchando en puerto ${PORT}`);
});
