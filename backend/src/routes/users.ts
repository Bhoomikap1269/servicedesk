import { Router } from 'express';
import { z } from 'zod';
import { ROLES } from '../domain/roles';
import { authenticate, authorize } from '../middleware/auth';
import { HttpError } from '../middleware/errors';
import * as users from '../repositories/users';

export const usersRouter = Router();
usersRouter.use(authenticate);

usersRouter.get('/', authorize('user:list'), async (_req, res, next) => {
  try {
    res.json({ items: await users.list() });
  } catch (err) {
    next(err);
  }
});

const roleBody = z.object({ role: z.enum(ROLES) });

usersRouter.patch('/:id/role', authorize('user:change-role'), async (req, res, next) => {
  try {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const { role } = roleBody.parse(req.body);
    // Keeps an admin from locking everyone out by demoting themselves.
    if (id === req.user!.sub && role !== 'admin') throw new HttpError(409, 'Admins cannot remove their own admin role');
    const updated = await users.updateRole(id, role);
    if (!updated) throw new HttpError(404, 'User not found');
    res.json(updated);
  } catch (err) {
    next(err);
  }
});
