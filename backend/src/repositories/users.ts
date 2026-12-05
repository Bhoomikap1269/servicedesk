import { pool } from '../db/pool';
import { Role } from '../domain/roles';

export interface UserRow {
  id: number;
  email: string;
  name: string;
  role: Role;
  password_hash: string;
  created_at: Date;
}

export type PublicUser = Omit<UserRow, 'password_hash'>;

const PUBLIC_COLUMNS = 'id, email, name, role, created_at';

export async function findByEmail(email: string): Promise<UserRow | null> {
  const { rows } = await pool.query<UserRow>('SELECT * FROM users WHERE email = $1', [email.toLowerCase()]);
  return rows[0] ?? null;
}

export async function findById(id: number): Promise<PublicUser | null> {
  const { rows } = await pool.query<PublicUser>(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

export async function create(email: string, name: string, passwordHash: string, role: Role = 'requester') {
  const { rows } = await pool.query<PublicUser>(
    `INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING ${PUBLIC_COLUMNS}`,
    [email.toLowerCase(), name, passwordHash, role],
  );
  return rows[0];
}

export async function list(): Promise<PublicUser[]> {
  const { rows } = await pool.query<PublicUser>(`SELECT ${PUBLIC_COLUMNS} FROM users ORDER BY id`);
  return rows;
}

export async function updateRole(id: number, role: Role): Promise<PublicUser | null> {
  const { rows } = await pool.query<PublicUser>(
    `UPDATE users SET role = $2 WHERE id = $1 RETURNING ${PUBLIC_COLUMNS}`,
    [id, role],
  );
  return rows[0] ?? null;
}
