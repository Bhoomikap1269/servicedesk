import { pool } from './pool';
import { isRole } from '../domain/roles';

/**
 * Changes a user's role from the command line. Used to create the first admin in an
 * environment, since self-registration only ever creates requesters.
 *
 *   node dist/db/promote.js <email> [requester|agent|admin]   (role defaults to admin)
 */
async function main() {
  const [email, role = 'admin'] = process.argv.slice(2);
  if (!email || !isRole(role)) {
    console.error('Usage: node dist/db/promote.js <email> [requester|agent|admin]');
    process.exitCode = 1;
    return;
  }

  const { rowCount } = await pool.query('UPDATE users SET role = $2 WHERE email = $1', [email.toLowerCase(), role]);
  if (rowCount === 0) {
    console.error(`No user with email ${email}`);
    process.exitCode = 1;
  } else {
    console.log(`${email} is now ${role}`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
