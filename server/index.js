// OneInbox entry point. Loads .env (if present), starts the HTTP server.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const rootDir = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

try {
  process.loadEnvFile(path.join(rootDir, '.env'));
} catch (err) {
  if (err?.code !== 'ENOENT') console.warn('[server] could not load .env:', err.message);
}

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '0.0.0.0';
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(rootDir, 'data');

const app = createApp({ rootDir, dataDir });
const server = app.listen(port, host, () => {
  console.log(`OneInbox is running at http://localhost:${port}`);
  console.log(`Data folder: ${dataDir}`);
});

function shutdown() {
  server.close(() => {
    app.locals.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 3000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
