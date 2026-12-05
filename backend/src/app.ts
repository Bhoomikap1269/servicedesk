import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config';
import { pool } from './db/pool';
import { errorHandler, notFound } from './middleware/errors';
import { authRouter } from './routes/auth';
import { ticketsRouter } from './routes/tickets';
import { usersRouter } from './routes/users';

/** Builds the Express app without listening, so tests can drive it with supertest. */
export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigin.split(',') }));
  app.use(express.json({ limit: '100kb' }));

  // Liveness: process is up. Readiness: database is reachable. Load balancers use /health/ready.
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/health/ready', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ready' });
    } catch {
      res.status(503).json({ status: 'database unavailable' });
    }
  });

  app.use('/api/auth', authRouter);
  app.use('/api/tickets', ticketsRouter);
  app.use('/api/users', usersRouter);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
