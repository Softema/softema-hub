import 'reflect-metadata';
import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { toNodeHandler } from 'better-auth/node';
import express from 'express';
import helmet from 'helmet';
import { type AppDeps, AppModule } from './app.module';
import type { Config } from './config';
import { AUTH } from './tokens';
import { type Auth, PUBLIC_AUTH_PATHS } from './auth/auth';

export async function createApp(config: Config, deps: AppDeps = {}) {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config, deps),{ bodyParser: false, logger: config.NODE_ENV === 'test' ? false : ['error', 'warn', 'log'] });
  app.use(helmet());
  // Every API answer is private (sessions, contacts, team), so no browser or CDN may keep a copy.
  app.use((_req: Request, res: Response, next: NextFunction) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  // Behind the Vercel proxy only: a request without the shared secret did not come through our web, so it is refused
  // before any route, including Better-Auth. The health check stays open for the server's own monitoring.
  if (config.HUB_PROXY_SECRET) {
    const expected = Buffer.from(config.HUB_PROXY_SECRET);
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.path === '/api/health') return next();
      const got = Buffer.from(String(req.headers['x-hub-proxy'] ?? ''));
      if (got.length === expected.length && timingSafeEqual(got, expected)) { delete req.headers['x-hub-proxy']; return next(); }
      res.status(403).json({ code: 'BAD_ORIGIN', message: 'Požadavek nepřišel přes web Softema Hub.' });
    });
  }
  // Better-Auth reads the raw body, so it is mounted before the JSON parser. Only the allow-listed POST endpoints
  // reach it; the exact, undecoded path is compared, so other spellings or methods get the same 404.
  const authHandler = toNodeHandler(app.get<Auth>(AUTH));
  const authPaths = new Set(PUBLIC_AUTH_PATHS.map(p => `/api/auth${p}`));
  app.getHttpAdapter().getInstance().all('/api/auth/{*path}', (req: Request, res: Response) => {
    if (req.method === 'POST' && authPaths.has(req.path)) return authHandler(req, res);
    res.status(404).json({ code: 'NOT_FOUND', message: 'Tato adresa neexistuje.' });
  });
  // A CSV import batch (250 rows) may be larger than an ordinary request; everything else stays small.
  const small = express.json({ limit: '100kb' }), importBatch = express.json({ limit: '2mb' });
  app.use((req: Request, res: Response, next: NextFunction) => (req.method === 'POST' && /^\/api\/v1\/workspaces\/[^/]+\/contacts\/import$/.test(req.path) ? importBatch : small)(req, res, next));
  return app;
}
