import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { query } from '../config/db.js';
import { AppError } from '../utils/errors.js';

export function signAuthToken(user) {
  if (!env.jwtSecret) {
    throw new AppError('Server JWT_SECRET is not configured.', 500);
  }
  return jwt.sign(
    { sub: user.id, role: user.role },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

export function setAuthCookie(res, token) {
  res.cookie(env.cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.cookieSecure,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(env.cookieName, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.cookieSecure,
    path: '/',
  });
}

/**
 * Verifies JWT from HttpOnly cookie (preferred) or Authorization Bearer header,
 * then loads the active user from PostgreSQL so role/status changes take effect immediately.
 */
export async function requireAuth(req, _res, next) {
  try {
    const cookieToken = req.cookies?.[env.cookieName];
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const token = cookieToken || bearerToken;

    if (!token) {
      throw new AppError('Authentication required. Please log in.', 401);
    }

    let payload;
    try {
      payload = jwt.verify(token, env.jwtSecret);
    } catch {
      throw new AppError('Invalid or expired session. Please log in again.', 401);
    }

    const result = await query(
      `SELECT id, email, role, full_name, phone, is_active
       FROM users
       WHERE id = $1`,
      [payload.sub]
    );

    if (result.rowCount === 0 || !result.rows[0].is_active) {
      throw new AppError('Account not found or deactivated.', 401);
    }

    req.user = result.rows[0];
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Restricts route access to specific roles (e.g., requireRole('admin')).
 */
export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError('Forbidden: insufficient permissions.', 403));
    }
    next();
  };
}
