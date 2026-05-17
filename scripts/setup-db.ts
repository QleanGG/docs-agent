/**
 * Initialize SQLite schema.
 * Run once during setup: npm run db:setup
 */

import { getDb } from '../src/db/index.js';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main() {
  const db = getDb();
  const schema = readFileSync(join(__dirname, '../src/db/schema.sql'), 'utf-8');

  // Split on empty lines and execute each statement
  for (const statement of schema.split(';')) {
    const trimmed = statement.trim();
    if (trimmed) {
      db.exec(trimmed);
    }
  }

  console.log('SQLite schema initialized successfully');
}

main();