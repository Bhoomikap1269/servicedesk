import { createApp } from './app';
import { config } from './config';
import { migrate } from './db/migrate';
import { pool } from './db/pool';

async function main() {
  if (process.env.RUN_MIGRATIONS_ON_START === 'true') {
    const applied = await migrate();
    if (applied.length) console.log(`Applied migrations: ${applied.join(', ')}`);
  }

  const server = createApp().listen(config.port, () => {
    console.log(`API listening on :${config.port} (${config.env})`);
  });

  // ECS/Kubernetes send SIGTERM on deploy. Finish in-flight requests, then close the pool.
  const shutdown = (signal: string) => {
    console.log(`${signal} received, shutting down`);
    server.close(() => pool.end().then(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
