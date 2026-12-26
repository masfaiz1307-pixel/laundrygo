import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import { env } from './config/env.js';
import { query } from './config/db.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';
import { AppError } from './utils/errors.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, '../../frontend');
const ASSETS_DIR = path.resolve(__dirname, '../../assets');

import authRoutes from './routes/auth.routes.js';
import servicesRoutes from './routes/services.routes.js';
import profileRoutes from './routes/profile.routes.js';
import addressesRoutes from './routes/addresses.routes.js';
import ordersRoutes from './routes/orders.routes.js';
import notificationsRoutes from './routes/notifications.routes.js';
import paymentsRoutes from './routes/payments.routes.js';
import adminRoutes from './routes/admin.routes.js';

export function createApp() {
  const app = express();

  // Trust the first reverse proxy (Render, Railway, Fly.io, etc.) so rate limiting
  // and Secure cookies work accurately behind HTTPS termination.
  if (env.isProd) {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          // Only upgrade HTTP -> HTTPS in production; localhost dev runs over HTTP
          upgradeInsecureRequests: env.isProd ? [] : null,
        },
      },
    })
  );
  app.use(
    cors({
      origin(origin, callback) {
        // Allow same-origin/curl requests with no Origin header or allowlisted origins
        if (!origin || env.clientOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new AppError(`CORS blocked for origin: ${origin}`, 403));
      },
      credentials: true,
    })
  );
  app.use(morgan(env.isProd ? 'combined' : 'dev'));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // Health check endpoint (verifies API + PostgreSQL connectivity)
  app.get('/api/health', async (_req, res) => {
    try {
      await query('SELECT 1');
      res.json({ status: 'ok', database: 'connected' });
    } catch (err) {
      res.status(503).json({ status: 'degraded', database: 'disconnected', error: err.message });
    }
  });

  // Public & Customer routes
  app.use('/api/auth', authRoutes);
  app.use('/api/services', servicesRoutes);
  app.use('/api/profile', profileRoutes);
  app.use('/api/addresses', addressesRoutes);
  app.use('/api/orders', ordersRoutes);
  app.use('/api/notifications', notificationsRoutes);
  app.use('/api/payments', paymentsRoutes);

  // Admin routes (JWT + role === 'admin')
  app.use('/api/admin', adminRoutes);

  // Serve responsive frontend & brand assets on the same origin (HttpOnly cookies work smoothly)
  app.use('/assets', express.static(ASSETS_DIR));
  app.use(express.static(FRONTEND_DIR));

  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return app;
}
