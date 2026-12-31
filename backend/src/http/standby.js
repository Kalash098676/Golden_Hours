// What a server answers that may not decide: before its turn, or when it has lost contact with the database.

import express from 'express';
import { allowOrigins } from './cors.js';
import { HttpError, errorHandler } from './errors.js';
import { followRequests } from './requestLog.js';
import { securityHeaders } from './securityHeaders.js';

const notNow = () => new HttpError(503, 'STANDBY', 'This server does not lead right now. If no other one answers, use the paper process.');

/** The whole server while it waits. A load balancer sends people to the one that is ready. */
export function createStandbyApp({ allowedOrigins, behindProxy = false }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(followRequests());
  app.use(securityHeaders({ https: behindProxy }));
  app.use(allowOrigins(allowedOrigins));
  app.get('/api/alive', (req, res) => res.json({ server: 'ok' }));
  app.use((req, res, next) => next(notNow()));
  app.use(errorHandler());
  return app;
}

/** In the running server: no command and no answer that could be old. */
export const requireLeading = (isLeading) => (req, res, next) => next(isLeading() ? undefined : notNow());
