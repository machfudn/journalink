import { swaggerUI } from '@hono/swagger-ui';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from './env.js';
import { runDailyCleanup } from './lib/cleanup.js';
import { strictCorsAndSecurity } from './middleware/security.js';
import { HealthResponseSchema } from './openapi/schemas.js';
import { authRoutes } from './routes/auth.js';
import { syncRoutes } from './routes/sync.js';

export const app = new OpenAPIHono<AppEnv>();

app.use('*', strictCorsAndSecurity);

app.openAPIRegistry.registerComponent('securitySchemes', 'BearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
  description: 'Access token JWT (berlaku singkat) dari endpoint login/register/refresh.',
});

app.openAPIRegistry.registerComponent('securitySchemes', 'RefreshCookie', {
  type: 'apiKey',
  in: 'cookie',
  name: 'jl_refresh',
  description: 'HttpOnly refresh token cookie yang diset otomatis oleh server untuk client web.',
});

const healthRoute = createRoute({
  method: 'get',
  path: '/health',
  tags: ['System'],
  summary: 'Cek kesehatan layanan API',
  description: 'Mengembalikan status layanan Journalink API beserta timestamp server saat ini.',
  responses: {
    200: {
      description: 'Layanan berjalan normal',
      content: { 'application/json': { schema: HealthResponseSchema } },
    },
  },
});

app.openapi(healthRoute, (c) =>
  c.json(
    {
      status: 'ok' as const,
      service: 'journalink-api',
      timestamp: Date.now(),
    },
    200,
  ),
);

app.route('/v1/auth', authRoutes);
app.route('/v1/sync', syncRoutes);

app.doc31('/openapi.json', {
  openapi: '3.1.0',
  info: {
    title: 'Journalink API',
    version: '0.1.0',
    description:
      'Dokumentasi API Journalink untuk autentikasi sesi dan sinkronisasi offline-first berbasis HLC.',
  },
  tags: [
    { name: 'System', description: 'Status dan kesehatan layanan' },
    {
      name: 'Auth',
      description: 'Registrasi, login, rotasi refresh token, logout, dan profil pengguna',
    },
    {
      name: 'Sync',
      description: 'Push/pull perubahan jurnal & pengingat serta resolusi konflik',
    },
  ],
});

const SWAGGER_UI_VERSION = '5.18.2';
const SWAGGER_UI_BASE = `https://cdn.jsdelivr.net/npm/swagger-ui-dist@${SWAGGER_UI_VERSION}`;
const SWAGGER_UI_CSS_SRI = 'sha384-rcbEi6xgdPk0iWkAQzT2F3FeBJXdG+ydrawGlfHAFIZG7wU6aKbQaRewysYpmrlW';
const SWAGGER_UI_JS_SRI = 'sha384-NXtFPpN61oWCuN4D42K6Zd5Rt2+uxeIT36R7kpXBuY9tLnZorzrJ4ykpqwJfgjpZ';
const SWAGGER_UI_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' https://cdn.jsdelivr.net",
  "style-src 'unsafe-inline' https://cdn.jsdelivr.net",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'self' data:",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const docsHandler = swaggerUI({
  title: 'Journalink API Docs',
  url: '/openapi.json',
  manuallySwaggerUIHtml: () => `
    <div>
      <div id="swagger-ui"></div>
      <link
        rel="stylesheet"
        href="${SWAGGER_UI_BASE}/swagger-ui.css"
        integrity="${SWAGGER_UI_CSS_SRI}"
        crossorigin="anonymous"
        referrerpolicy="no-referrer"
      />
      <script
        src="${SWAGGER_UI_BASE}/swagger-ui-bundle.js"
        integrity="${SWAGGER_UI_JS_SRI}"
        crossorigin="anonymous"
        referrerpolicy="no-referrer"
      ></script>
      <script>
        window.onload = () => {
          window.ui = SwaggerUIBundle({
            dom_id: '#swagger-ui',
            url: '/openapi.json',
            validatorUrl: null,
          });
        };
      </script>
    </div>
  `,
});

app.get(
  '/docs',
  async (c, next) => {
    c.header('Content-Security-Policy', SWAGGER_UI_CSP);
    await next();
  },
  docsHandler,
);

app.notFound((c) => c.json({ error: 'Endpoint tidak ditemukan' }, 404));

app.onError((err, c) => {
  console.error('[journalink-api]', err.message);
  return c.json({ error: 'Terjadi kesalahan pada server' }, 500);
});

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledEvent, env: AppEnv['Bindings'], ctx: ExecutionContext) {
    ctx.waitUntil(
      runDailyCleanup(env.DB).then((stats) => {
        console.log('[journalink-cleanup]', JSON.stringify(stats));
      }),
    );
  },
};
