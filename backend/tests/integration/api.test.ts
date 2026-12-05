import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { pool } from '../../src/db/pool';
import { app, auth, makeUser, resetDb } from './helpers';

beforeEach(resetDb);
afterAll(() => pool.end());

describe('health', () => {
  it('reports ready when the database is reachable', async () => {
    await request(app).get('/health/ready').expect(200, { status: 'ready' });
  });
});

describe('auth (REQ-01, REQ-02)', () => {
  it('registers a requester and returns a usable token', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'New@Example.com', name: 'New Person', password: 'longenough1' })
      .expect(201);
    expect(res.body.user).toMatchObject({ email: 'new@example.com', role: 'requester' });
    expect(res.body.user.password_hash).toBeUndefined();

    const me = await request(app).get('/api/auth/me').set(auth(res.body.token)).expect(200);
    expect(me.body.user.email).toBe('new@example.com');
  });

  it('rejects duplicate emails and weak passwords', async () => {
    const body = { email: 'dup@example.com', name: 'Dup', password: 'longenough1' };
    await request(app).post('/api/auth/register').send(body).expect(201);
    await request(app).post('/api/auth/register').send(body).expect(409);
    const weak = await request(app)
      .post('/api/auth/register')
      .send({ ...body, email: 'x@example.com', password: 'short' })
      .expect(400);
    expect(weak.body.details[0].path).toBe('password');
  });

  it('gives the same error for unknown email and wrong password', async () => {
    const u = await makeUser('requester');
    const a = await request(app).post('/api/auth/login').send({ email: u.email, password: 'nope' }).expect(401);
    const b = await request(app).post('/api/auth/login').send({ email: 'ghost@x.dev', password: 'nope' }).expect(401);
    expect(a.body).toEqual(b.body);
  });
});

describe('tickets (REQ-04 .. REQ-07)', () => {
  it('creates a ticket and records a "created" event', async () => {
    const r = await makeUser('requester');
    const res = await request(app)
      .post('/api/tickets')
      .set(auth(r.token))
      .send({ title: 'VPN drops every hour', description: 'Since Monday', priority: 'high' })
      .expect(201);
    expect(res.headers.location).toBe(`/api/tickets/${res.body.id}`);
    expect(res.body).toMatchObject({ status: 'open', priority: 'high', requester_id: r.id });

    const detail = await request(app).get(`/api/tickets/${res.body.id}`).set(auth(r.token)).expect(200);
    expect(detail.body.events).toHaveLength(1);
    expect(detail.body.events[0]).toMatchObject({ action: 'created', to_status: 'open' });
    expect(detail.body.allowedNextStatuses).toEqual([]); // requesters can't move status
  });

  it('validates input', async () => {
    const r = await makeUser('requester');
    const res = await request(app).post('/api/tickets').set(auth(r.token)).send({ title: 'x', priority: 'urgent' });
    expect(res.status).toBe(400);
    expect(res.body.details.map((d: { path: string }) => d.path).sort()).toEqual(['priority', 'title']);
  });

  it('hides other people’s tickets from requesters but not from agents', async () => {
    const alice = await makeUser('requester');
    const bob = await makeUser('requester');
    const agent = await makeUser('agent');
    const t = await request(app).post('/api/tickets').set(auth(alice.token)).send({ title: 'Alice ticket' });

    await request(app).get(`/api/tickets/${t.body.id}`).set(auth(bob.token)).expect(404);
    const bobList = await request(app).get('/api/tickets').set(auth(bob.token)).expect(200);
    expect(bobList.body.total).toBe(0);

    const agentList = await request(app).get('/api/tickets').set(auth(agent.token)).expect(200);
    expect(agentList.body.total).toBe(1);
  });

  it('runs the full workflow and keeps an ordered audit trail', async () => {
    const r = await makeUser('requester');
    const agent = await makeUser('agent');
    const { body: t } = await request(app).post('/api/tickets').set(auth(r.token)).send({ title: 'Printer jam' });

    await request(app).patch(`/api/tickets/${t.id}/assign`).set(auth(agent.token)).send({ assigneeId: agent.id }).expect(200);
    await request(app).patch(`/api/tickets/${t.id}/status`).set(auth(agent.token)).send({ status: 'in_progress' }).expect(200);
    await request(app).post(`/api/tickets/${t.id}/comments`).set(auth(r.token)).send({ note: 'Still jammed' }).expect(201);
    const resolved = await request(app)
      .patch(`/api/tickets/${t.id}/status`)
      .set(auth(agent.token))
      .send({ status: 'resolved', note: 'Replaced roller' })
      .expect(200);
    expect(resolved.body).toMatchObject({ status: 'resolved', assignee_id: agent.id });

    const { body } = await request(app).get(`/api/tickets/${t.id}`).set(auth(agent.token));
    expect(body.events.map((e: { action: string }) => e.action)).toEqual([
      'created',
      'assigned',
      'status_changed',
      'commented',
      'status_changed',
    ]);
    expect(body.events[4]).toMatchObject({ from_status: 'in_progress', to_status: 'resolved', note: 'Replaced roller' });
    expect(body.allowedNextStatuses).toEqual(['closed', 'in_progress']);
  });

  it('rejects illegal status moves with 409 and the allowed list', async () => {
    const r = await makeUser('requester');
    const agent = await makeUser('agent');
    const { body: t } = await request(app).post('/api/tickets').set(auth(r.token)).send({ title: 'Jump ahead' });
    const res = await request(app)
      .patch(`/api/tickets/${t.id}/status`)
      .set(auth(agent.token))
      .send({ status: 'resolved' })
      .expect(409);
    expect(res.body.details.allowed).toEqual(['in_progress', 'closed']);
  });

  it('blocks requesters from changing status or assigning', async () => {
    const r = await makeUser('requester');
    const { body: t } = await request(app).post('/api/tickets').set(auth(r.token)).send({ title: 'Mine' });
    await request(app).patch(`/api/tickets/${t.id}/status`).set(auth(r.token)).send({ status: 'closed' }).expect(403);
    await request(app).patch(`/api/tickets/${t.id}/assign`).set(auth(r.token)).send({ assigneeId: r.id }).expect(403);
  });

  it('only assigns to agents or admins', async () => {
    const r = await makeUser('requester');
    const agent = await makeUser('agent');
    const { body: t } = await request(app).post('/api/tickets').set(auth(r.token)).send({ title: 'Assign me' });
    await request(app).patch(`/api/tickets/${t.id}/assign`).set(auth(agent.token)).send({ assigneeId: r.id }).expect(422);
  });

  it('filters and paginates', async () => {
    const r = await makeUser('requester');
    const agent = await makeUser('agent');
    for (let i = 1; i <= 5; i++) {
      await request(app).post('/api/tickets').set(auth(r.token)).send({ title: `Ticket ${i}` });
    }
    await request(app).patch('/api/tickets/1/status').set(auth(agent.token)).send({ status: 'in_progress' });

    const open = await request(app).get('/api/tickets?status=open').set(auth(agent.token));
    expect(open.body.total).toBe(4);

    const page2 = await request(app).get('/api/tickets?page=2&pageSize=2').set(auth(agent.token));
    expect(page2.body).toMatchObject({ total: 5, page: 2, pageSize: 2 });
    expect(page2.body.items).toHaveLength(2);
  });

  it('filters by priority, alone and combined with status', async () => {
    const r = await makeUser('requester');
    const agent = await makeUser('agent');
    for (const priority of ['high', 'high', 'low', 'medium']) {
      await request(app).post('/api/tickets').set(auth(r.token)).send({ title: `A ${priority} one`, priority });
    }
    await request(app).patch('/api/tickets/1/status').set(auth(agent.token)).send({ status: 'in_progress' });

    const high = await request(app).get('/api/tickets?priority=high').set(auth(agent.token)).expect(200);
    expect(high.body.total).toBe(2);
    expect(high.body.items.every((t: { priority: string }) => t.priority === 'high')).toBe(true);

    const highOpen = await request(app).get('/api/tickets?priority=high&status=open').set(auth(agent.token));
    expect(highOpen.body.total).toBe(1);

    await request(app).get('/api/tickets?priority=urgent').set(auth(agent.token)).expect(400);
  });
});

describe('user admin (REQ-08)', () => {
  it('lets admins promote users and blocks everyone else', async () => {
    const admin = await makeUser('admin');
    const agent = await makeUser('agent');
    const r = await makeUser('requester');

    await request(app).get('/api/users').set(auth(agent.token)).expect(403);
    await request(app).patch(`/api/users/${r.id}/role`).set(auth(agent.token)).send({ role: 'admin' }).expect(403);

    const res = await request(app).patch(`/api/users/${r.id}/role`).set(auth(admin.token)).send({ role: 'agent' }).expect(200);
    expect(res.body.role).toBe('agent');
  });

  it('stops an admin from demoting themselves', async () => {
    const admin = await makeUser('admin');
    await request(app).patch(`/api/users/${admin.id}/role`).set(auth(admin.token)).send({ role: 'agent' }).expect(409);
  });
});
