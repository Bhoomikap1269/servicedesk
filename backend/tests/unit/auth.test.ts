import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { signToken, verifyToken } from '../../src/auth/jwt';
import { hashPassword, verifyPassword } from '../../src/auth/password';
import { authenticate, authorize } from '../../src/middleware/auth';
import { errorHandler } from '../../src/middleware/errors';
import { config } from '../../src/config';

describe('jwt (REQ-02)', () => {
  it('round-trips a payload', () => {
    const token = signToken({ sub: 7, role: 'agent', name: 'Sam' });
    expect(verifyToken(token)).toEqual({ sub: 7, role: 'agent', name: 'Sam' });
  });

  it('rejects a token signed with another secret', () => {
    const forged = jwt.sign({ role: 'admin' }, 'not-the-secret', { subject: '1' });
    expect(verifyToken(forged)).toBeNull();
  });

  it('rejects a token carrying an unknown role', () => {
    const odd = jwt.sign({ role: 'root' }, config.jwtSecret, { subject: '1' });
    expect(verifyToken(odd)).toBeNull();
  });

  it('rejects an expired token', () => {
    const expired = jwt.sign({ role: 'admin' }, config.jwtSecret, { subject: '1', expiresIn: -10 });
    expect(verifyToken(expired)).toBeNull();
  });
});

describe('password hashing', () => {
  it('verifies the right password and rejects the wrong one', async () => {
    const hash = await hashPassword('correct horse');
    expect(hash).not.toContain('correct horse');
    expect(await verifyPassword('correct horse', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });
});

describe('authenticate + authorize middleware (REQ-03)', () => {
  const app = express();
  app.get('/admin-only', authenticate, authorize('user:list'), (_req, res) => res.json({ ok: true }));
  app.use(errorHandler);

  it('returns 401 with no token', async () => {
    await request(app).get('/admin-only').expect(401);
  });

  it('returns 403 for a role without the permission', async () => {
    const token = signToken({ sub: 2, role: 'agent', name: 'Sam' });
    await request(app).get('/admin-only').set('Authorization', `Bearer ${token}`).expect(403);
  });

  it('lets an admin through', async () => {
    const token = signToken({ sub: 1, role: 'admin', name: 'Avery' });
    await request(app).get('/admin-only').set('Authorization', `Bearer ${token}`).expect(200, { ok: true });
  });
});
