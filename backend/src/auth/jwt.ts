import jwt from 'jsonwebtoken';
import { config } from '../config';
import { Role, isRole } from '../domain/roles';

export interface TokenPayload {
  sub: number;
  role: Role;
  name: string;
}

export function signToken(payload: TokenPayload): string {
  return jwt.sign({ role: payload.role, name: payload.name }, config.jwtSecret, {
    subject: String(payload.sub),
    expiresIn: config.jwtExpiresIn,
  } as jwt.SignOptions);
}

/** Returns the payload, or null if the token is missing, expired, tampered with, or malformed. */
export function verifyToken(token: string): TokenPayload | null {
  try {
    const decoded = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload;
    const sub = Number(decoded.sub);
    if (!Number.isInteger(sub) || !isRole(decoded.role)) return null;
    return { sub, role: decoded.role, name: String(decoded.name ?? '') };
  } catch {
    return null;
  }
}
