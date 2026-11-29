import { log } from './lib/logger.js';
import { prisma } from './lib/prisma.js';
import { startNotificationWorker } from './modules/integrations/worker.js';

const worker = startNotificationWorker();
log('info', 'fincore_worker_started', { queue: 'fincore-notifications' });

async function shutdown(signal: string) {
  log('info', 'worker_shutdown_started', { signal });
  await worker.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
