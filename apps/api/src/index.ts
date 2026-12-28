import { Hono } from 'hono';
import type { AppEnv } from './env.js';
import { runDailyCleanup } from './lib/cleanup.js';
import { strictCorsAndSecurity } from './middleware/security.js';
import { authRoutes } from './routes/auth.js';
import { syncRoutes } from './routes/sync.js';

export const app = new Hono<AppEnv>();

app.use('*', strictCorsAndSecurity);

app.get('/health', (c) =>
  c.json({
    status: 'ok',
    service: 'journalink-api',
    timestamp: Date.now(),
  }),
);

app.route('/v1/auth', authRoutes);
app.route('/v1/sync', syncRoutes);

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
