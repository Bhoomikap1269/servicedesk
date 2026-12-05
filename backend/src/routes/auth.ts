import { Router } from 'express';
import { z } from 'zod';
import { hashPassword, verifyPassword } from '../auth/password';
import { signToken } from '../auth/jwt';
import { authenticate } from '../middleware/auth';
import { HttpError } from '../middleware/errors';
import * as users from '../repositories/users';

export const authRouter = Router();

const registerSchema = z.object({
  email: z.string().trim().email(),
  name: z.string().trim().min(1).max(100),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

// Self-registration always creates a requester. Only an admin can promote someone.
authRouter.post('/register', async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body);
    if (await users.findByEmail(body.email)) throw new HttpError(409, 'An account with that email already exists');
    const user = await users.create(body.email, body.name, await hashPassword(body.password));
    res.status(201).json({ user, token: signToken({ sub: user.id, role: user.role, name: user.name }) });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const user = await users.findByEmail(body.email);
    // Same message either way so the endpoint doesn't reveal which emails exist.
    if (!user || !(await verifyPassword(body.password, user.password_hash))) {
      throw new HttpError(401, 'Invalid email or password');
    }
    const { password_hash: _omit, ...publicUser } = user;
    res.json({ user: publicUser, token: signToken({ sub: user.id, role: user.role, name: user.name }) });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', authenticate, async (req, res, next) => {
  try {
    const user = await users.findById(req.user!.sub);
    if (!user) throw new HttpError(401, 'Account no longer exists');
    res.json({ user });
  } catch (err) {
    next(err);
  }
});
