import 'dotenv/config';
import { createBusinessDatabase, runBusinessMigrations } from './db.ts';
import { createPrivateObjectStore } from './objectStorage.ts';
import { seedTrialCompany } from './seedTrialCompany.ts';

async function main() {
  const db = createBusinessDatabase();
  const objectStore = createPrivateObjectStore();

  try {
    console.log(
      `Seeding LedgerLikho trial company on ${db.backend} with ${objectStore.backend} object storage...`
    );
    await runBusinessMigrations(db);
    const summary = await seedTrialCompany({ db, objectStore });
    console.log(
      `Trial company ready: ${summary.companyName} (${summary.companyId})\n` +
        `  + Suppliers added: ${summary.insertedSuppliers}\n` +
        `  + Purchase orders added: ${summary.insertedPurchaseOrders}\n` +
        `  + Warehouse receipts (GRNs) added: ${summary.insertedReceipts}\n` +
        `  + Supporting ledger records added: ${summary.insertedSupportingRecords}\n` +
        `  + Seeded invoices added: ${summary.insertedInvoices}\n` +
        `  + Sample PDFs written/restored: ${summary.restoredPdfObjects}\n` +
        `  + Saved approval/override decisions added: ${summary.insertedDecisions}`
    );
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Trial company seed failed:', err);
  process.exit(1);
});
