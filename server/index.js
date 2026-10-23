import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, VERSION } from './app.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT ?? 3000);
const dataDir = path.resolve(process.env.DATA_DIR ?? path.join(root, 'data'));

const app = createApp({
  dataDir,
  secureCookies: process.env.COOKIE_SECURE === 'true',
  autoBackups: process.env.AUTO_BACKUPS !== 'false',
});
app.listen(port, () => {
  console.log(`Where's Jug? v${VERSION} is running at http://localhost:${port}  (data: ${dataDir})`);
});
