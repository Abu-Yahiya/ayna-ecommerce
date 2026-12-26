// Creates a consistent copy of the database (safe while the server is running) in backups/.
// Keeps the newest 30 backups. Schedule it daily with cron, e.g.:
//   0 3 * * * cd /path/to/store && npm run backup
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../src/config.js';
import { db } from '../src/db.js';

fs.mkdirSync(config.backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
const file = path.join(config.backupDir, `index-${stamp}.db`);
db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
console.log(`Backup written: ${path.relative(process.cwd(), file)}`);

const KEEP = Number(process.env.BACKUP_KEEP || 30);
const old = fs.readdirSync(config.backupDir).filter((f) => /^index-.*\.db$/.test(f)).sort().reverse().slice(KEEP);
for (const f of old) fs.rmSync(path.join(config.backupDir, f));
if (old.length) console.log(`Removed ${old.length} old backup(s).`);
console.log('Remember to also copy the uploads/ folder (product images) to off-site storage.');
