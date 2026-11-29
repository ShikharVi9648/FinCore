import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { NotFoundError } from './lib/errors.js';
import { prisma } from './lib/prisma.js';
import { errorHandler } from './middleware/errorHandler.js';
import { requestContextMiddleware } from './middleware/requestContext.js';
import { accountsRouter } from './modules/accounts/accounts.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { beneficiariesRouter } from './modules/beneficiaries/beneficiaries.routes.js';
import { disputesRouter } from './modules/disputes/disputes.routes.js';
import { paymentsRouter } from './modules/payments/payments.routes.js';
import { statementsRouter } from './modules/statements/statements.routes.js';
import { transfersRouter } from './modules/transfers/transfers.routes.js';
import { walletsRouter } from './modules/wallets/wallets.routes.js';
import { webhooksRouter } from './modules/integrations/webhooks.routes.js';

const metrics = {
  requestsTotal: 0,
  startedAt: Date.now(),
};

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(requestContextMiddleware);

  app.use((_req, _res, next) => {
    metrics.requestsTotal += 1;
    next();
  });

  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'fincore-api',
      mode: 'simulated',
      uptimeSeconds: Math.floor((Date.now() - metrics.startedAt) / 1000),
    });
  });

  app.get('/ready', async (req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({ status: 'ready', database: 'connected', requestId: req.requestId });
    } catch {
      res.status(503).json({ status: 'not_ready', database: 'disconnected', requestId: req.requestId });
    }
  });

  app.get('/metrics', (_req, res) => {
    const uptime = Math.floor((Date.now() - metrics.startedAt) / 1000);
    res.setHeader('Content-Type', 'text/plain; version=0.0.4');
    res.status(200).send(
      [
        '# HELP fincore_http_requests_total Total HTTP requests handled by fincore-api',
        '# TYPE fincore_http_requests_total counter',
        `fincore_http_requests_total ${metrics.requestsTotal}`,
        '# HELP fincore_uptime_seconds Process uptime in seconds',
        '# TYPE fincore_uptime_seconds gauge',
        `fincore_uptime_seconds ${uptime}`,
      ].join('\n'),
    );
  });

  const v1 = express.Router();
  v1.use('/auth', authRouter);
  v1.use('/accounts', accountsRouter);
  v1.use('/wallets', walletsRouter);
  v1.use('/beneficiaries', beneficiariesRouter);
  v1.use('/transfers', transfersRouter);
  v1.use('/payment-intents', paymentsRouter);
  v1.use('/disputes', disputesRouter);
  v1.use('/statements', statementsRouter);
  v1.use('/webhooks', webhooksRouter);

  app.use('/api/v1', v1);

  app.use((req, _res, next) => {
    next(new NotFoundError(`Route ${req.method} ${req.originalUrl} not found`));
  });

  app.use(errorHandler);

  return app;
}
