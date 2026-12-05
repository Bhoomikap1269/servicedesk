import request from 'supertest';
import { createApp } from '../../src/app';
import { migrate } from '../../src/db/migrate';
import { pool } from '../../src/db/pool';
import { hashPassword } from '../../src/auth/password';
import { Role } from '../../src/domain/roles';

export const app = createApp();

export async function resetDb() {
  await migrate();
  await pool.query('TRUNCATE ticket_events, tickets, users RESTART IDENTITY CASCADE');
}

/** Creates a user directly in the database and returns a logged-in token for them. */
export async function makeUser(role: Role, email = `${role}-${Date.now()}-${Math.random()}@test.dev`) {
  const { rows } = await pool.query<{ id: number }>(
    'INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id',
    [email, `Test ${role}`, await hashPassword('Password123!'), role],
  );
  const res = await request(app).post('/api/auth/login').send({ email, password: 'Password123!' }).expect(200);
  return { id: rows[0].id, email, token: res.body.token as string };
}

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
