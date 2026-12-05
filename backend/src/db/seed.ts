import { pool } from './pool';
import { hashPassword } from '../auth/password';

/** Demo accounts for local runs. Every account uses the password "Password123!". */
const users = [
  { email: 'admin@example.com', name: 'Avery Admin', role: 'admin' },
  { email: 'agent@example.com', name: 'Sam Agent', role: 'agent' },
  { email: 'requester@example.com', name: 'Riley Requester', role: 'requester' },
];

async function seed() {
  const hash = await hashPassword('Password123!');
  for (const u of users) {
    await pool.query(
      `INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO NOTHING`,
      [u.email, u.name, hash, u.role],
    );
  }
  console.log('Seeded demo users (password: Password123!)');
  await pool.end();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
