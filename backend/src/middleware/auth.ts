import { NextFunction, Request, Response } from 'express';
import { verifyToken, TokenPayload } from '../auth/jwt';
import { Permission, can } from '../domain/roles';
import { HttpError } from './errors';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: TokenPayload;
    }
  }
}

/** Requires a valid Bearer token. Sets req.user. */
export function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization ?? '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) return next(new HttpError(401, 'Authentication required'));

  const payload = verifyToken(token);
  if (!payload) return next(new HttpError(401, 'Invalid or expired token'));

  req.user = payload;
  next();
}

/** Requires the signed-in user's role to hold the given permission. */
export function authorize(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new HttpError(401, 'Authentication required'));
    if (!can(req.user.role, permission)) return next(new HttpError(403, 'You do not have permission to do that'));
    next();
  };
}
