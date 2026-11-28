import 'dotenv/config';
import { createBusinessDatabase, runBusinessMigrations } from './db.ts';

async function main() {
  const db = createBusinessDatabase({ useAdminCredentials: true });
  try {
    const applied = await runBusinessMigrations(db);
    if (applied.length === 0) {
      console.log(`Migrations up to date (${db.backend}).`);
    } else {
      console.log(`Applied ${applied.length} migration(s) on ${db.backend}: ${applied.join(', ')}`);
    }
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
