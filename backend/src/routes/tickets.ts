import { Request, Router } from 'express';
import { z } from 'zod';
import { withTransaction } from '../db/pool';
import { can } from '../domain/roles';
import { PRIORITIES, STATUSES, canTransition, nextStatuses } from '../domain/status';
import { authenticate, authorize } from '../middleware/auth';
import { HttpError } from '../middleware/errors';
import * as tickets from '../repositories/tickets';
import * as users from '../repositories/users';

export const ticketsRouter = Router();
ticketsRouter.use(authenticate);

const idParam = z.coerce.number().int().positive();

const listQuery = z.object({
  status: z.enum(STATUSES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  mine: z.enum(['assigned']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

const createBody = z.object({
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(5000).default(''),
  priority: z.enum(PRIORITIES).default('medium'),
});

const statusBody = z.object({
  status: z.enum(STATUSES),
  note: z.string().trim().max(2000).optional(),
});

const assignBody = z.object({ assigneeId: z.number().int().positive().nullable() });
const commentBody = z.object({ note: z.string().trim().min(1).max(2000) });

/** Loads a ticket and enforces row-level access: requesters only see their own. */
async function loadVisibleTicket(req: Request) {
  const id = idParam.parse(req.params.id);
  const ticket = await tickets.findById(id);
  // 404 rather than 403 so requesters can't probe which ticket IDs exist.
  if (!ticket) throw new HttpError(404, 'Ticket not found');
  if (!can(req.user!.role, 'ticket:read:all') && ticket.requester_id !== req.user!.sub) {
    throw new HttpError(404, 'Ticket not found');
  }
  return ticket;
}

ticketsRouter.get('/', authorize('ticket:read:own'), async (req, res, next) => {
  try {
    const q = listQuery.parse(req.query);
    const seesAll = can(req.user!.role, 'ticket:read:all');
    const result = await tickets.list({
      status: q.status,
      priority: q.priority,
      requesterId: seesAll ? undefined : req.user!.sub,
      assigneeId: q.mine === 'assigned' ? req.user!.sub : undefined,
      limit: q.pageSize,
      offset: (q.page - 1) * q.pageSize,
    });
    res.json({ ...result, page: q.page, pageSize: q.pageSize });
  } catch (err) {
    next(err);
  }
});

ticketsRouter.post('/', authorize('ticket:create'), async (req, res, next) => {
  try {
    const body = createBody.parse(req.body);
    const created = await withTransaction(async (client) => {
      const t = await tickets.insert(client, { ...body, requesterId: req.user!.sub });
      await tickets.addEvent(client, { ticketId: t.id, actorId: req.user!.sub, action: 'created', to: 'open' });
      return t;
    });
    res.status(201).location(`/api/tickets/${created.id}`).json(await tickets.findById(created.id));
  } catch (err) {
    next(err);
  }
});

ticketsRouter.get('/:id', async (req, res, next) => {
  try {
    const ticket = await loadVisibleTicket(req);
    const allowedNext = can(req.user!.role, 'ticket:transition') ? nextStatuses(ticket.status) : [];
    res.json({ ticket, events: await tickets.events(ticket.id), allowedNextStatuses: allowedNext });
  } catch (err) {
    next(err);
  }
});

ticketsRouter.patch('/:id/status', authorize('ticket:transition'), async (req, res, next) => {
  try {
    const id = idParam.parse(req.params.id);
    const body = statusBody.parse(req.body);
    await withTransaction(async (client) => {
      const current = await tickets.lockById(client, id);
      if (!current) throw new HttpError(404, 'Ticket not found');
      if (!canTransition(current.status, body.status)) {
        throw new HttpError(409, `Cannot move a ticket from ${current.status} to ${body.status}`, {
          allowed: nextStatuses(current.status),
        });
      }
      await tickets.setStatus(client, id, body.status);
      await tickets.addEvent(client, {
        ticketId: id,
        actorId: req.user!.sub,
        action: 'status_changed',
        from: current.status,
        to: body.status,
        note: body.note,
      });
    });
    res.json(await tickets.findById(id));
  } catch (err) {
    next(err);
  }
});

ticketsRouter.patch('/:id/assign', authorize('ticket:assign'), async (req, res, next) => {
  try {
    const id = idParam.parse(req.params.id);
    const { assigneeId } = assignBody.parse(req.body);
    let assigneeName: string | null = null;
    if (assigneeId !== null) {
      const assignee = await users.findById(assigneeId);
      if (!assignee || !can(assignee.role, 'ticket:transition')) {
        throw new HttpError(422, 'Tickets can only be assigned to an agent or admin');
      }
      assigneeName = assignee.name;
    }
    await withTransaction(async (client) => {
      const current = await tickets.lockById(client, id);
      if (!current) throw new HttpError(404, 'Ticket not found');
      if (current.status === 'closed') throw new HttpError(409, 'Closed tickets cannot be reassigned');
      await tickets.setAssignee(client, id, assigneeId);
      await tickets.addEvent(client, {
        ticketId: id,
        actorId: req.user!.sub,
        action: 'assigned',
        note: assigneeName === null ? 'Unassigned' : `Assigned to ${assigneeName}`,
      });
    });
    res.json(await tickets.findById(id));
  } catch (err) {
    next(err);
  }
});

ticketsRouter.post('/:id/comments', authorize('ticket:comment'), async (req, res, next) => {
  try {
    const ticket = await loadVisibleTicket(req);
    const { note } = commentBody.parse(req.body);
    await withTransaction(async (client) => {
      await tickets.addEvent(client, { ticketId: ticket.id, actorId: req.user!.sub, action: 'commented', note });
      await tickets.touch(client, ticket.id);
    });
    res.status(201).json({ events: await tickets.events(ticket.id) });
  } catch (err) {
    next(err);
  }
});
