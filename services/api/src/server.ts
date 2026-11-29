import { createApp } from './app.js';
import { env } from './config/env.js';
import { log } from './lib/logger.js';
import { prisma } from './lib/prisma.js';

const app = createApp();

const server = app.listen(env.API_PORT, () => {
  log('info', 'fincore_api_started', {
    port: env.API_PORT,
    env: env.APP_ENV,
  });
});

async function shutdown(signal: string) {
  log('info', 'graceful_shutdown_started', { signal });
  server.close(async () => {
    await prisma.$disconnect();
    log('info', 'graceful_shutdown_complete', { signal });
    process.exit(0);
  });
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
