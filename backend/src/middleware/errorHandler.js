import { env } from '../config/env.js';

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

export function errorHandler(err, _req, res, _next) {
  // PostgreSQL unique violation (e.g., duplicate email or service code)
  if (err?.code === '23505') {
    return res.status(409).json({
      error: 'A record with that unique value already exists.',
    });
  }

  // PostgreSQL invalid UUID syntax
  if (err?.code === '22P02') {
    return res.status(400).json({
      error: 'Invalid identifier format.',
    });
  }

  const statusCode = err.statusCode || 500;
  const payload = {
    error: statusCode >= 500 && env.isProd ? 'Internal server error.' : err.message || 'Internal server error.',
  };

  if (err.details) {
    payload.details = err.details;
  }

  if (statusCode >= 500) {
    console.error('[error]', err);
  }

  res.status(statusCode).json(payload);
}
