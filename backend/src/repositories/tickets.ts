import { PoolClient } from 'pg';
import { pool } from '../db/pool';
import { Priority, Status } from '../domain/status';

export interface Ticket {
  id: number;
  title: string;
  description: string;
  priority: Priority;
  status: Status;
  requester_id: number;
  requester_name?: string;
  assignee_id: number | null;
  assignee_name?: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface TicketEvent {
  id: number;
  ticket_id: number;
  actor_id: number;
  actor_name?: string;
  action: 'created' | 'status_changed' | 'assigned' | 'commented';
  from_status: Status | null;
  to_status: Status | null;
  note: string | null;
  created_at: Date;
}

export interface ListFilter {
  status?: Status;
  priority?: Priority;
  requesterId?: number; // set for requesters so they only see their own tickets
  assigneeId?: number;
  limit: number;
  offset: number;
}

const SELECT_TICKET = `
  SELECT t.*, r.name AS requester_name, a.name AS assignee_name
  FROM tickets t
  JOIN users r ON r.id = t.requester_id
  LEFT JOIN users a ON a.id = t.assignee_id`;

export async function list(filter: ListFilter): Promise<{ items: Ticket[]; total: number }> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.status) {
    params.push(filter.status);
    where.push(`t.status = $${params.length}`);
  }
  if (filter.priority) {
    params.push(filter.priority);
    where.push(`t.priority = $${params.length}`);
  }
  if (filter.requesterId !== undefined) {
    params.push(filter.requesterId);
    where.push(`t.requester_id = $${params.length}`);
  }
  if (filter.assigneeId !== undefined) {
    params.push(filter.assigneeId);
    where.push(`t.assignee_id = $${params.length}`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const total = await pool.query<{ count: string }>(`SELECT count(*) FROM tickets t ${whereSql}`, params);
  const items = await pool.query<Ticket>(
    `${SELECT_TICKET} ${whereSql} ORDER BY t.updated_at DESC, t.id DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, filter.limit, filter.offset],
  );
  return { items: items.rows, total: Number(total.rows[0].count) };
}

export async function findById(id: number, db: Pick<PoolClient, 'query'> = pool): Promise<Ticket | null> {
  const { rows } = await db.query<Ticket>(`${SELECT_TICKET} WHERE t.id = $1`, [id]);
  return rows[0] ?? null;
}

/** Locks the row for the rest of the transaction so concurrent updates can't interleave. */
export async function lockById(client: PoolClient, id: number): Promise<Ticket | null> {
  const { rows } = await client.query<Ticket>('SELECT * FROM tickets WHERE id = $1 FOR UPDATE', [id]);
  return rows[0] ?? null;
}

export async function insert(
  client: PoolClient,
  data: { title: string; description: string; priority: Priority; requesterId: number },
): Promise<Ticket> {
  const { rows } = await client.query<Ticket>(
    `INSERT INTO tickets (title, description, priority, requester_id)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [data.title, data.description, data.priority, data.requesterId],
  );
  return rows[0];
}

export async function setStatus(client: PoolClient, id: number, status: Status) {
  await client.query('UPDATE tickets SET status = $2, updated_at = now() WHERE id = $1', [id, status]);
}

export async function setAssignee(client: PoolClient, id: number, assigneeId: number | null) {
  await client.query('UPDATE tickets SET assignee_id = $2, updated_at = now() WHERE id = $1', [id, assigneeId]);
}

export async function touch(client: PoolClient, id: number) {
  await client.query('UPDATE tickets SET updated_at = now() WHERE id = $1', [id]);
}

export async function addEvent(
  client: PoolClient,
  e: { ticketId: number; actorId: number; action: TicketEvent['action']; from?: Status; to?: Status; note?: string },
) {
  await client.query(
    `INSERT INTO ticket_events (ticket_id, actor_id, action, from_status, to_status, note)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [e.ticketId, e.actorId, e.action, e.from ?? null, e.to ?? null, e.note ?? null],
  );
}

export async function events(ticketId: number): Promise<TicketEvent[]> {
  const { rows } = await pool.query<TicketEvent>(
    `SELECT e.*, u.name AS actor_name FROM ticket_events e
     JOIN users u ON u.id = e.actor_id
     WHERE e.ticket_id = $1 ORDER BY e.created_at, e.id`,
    [ticketId],
  );
  return rows;
}
