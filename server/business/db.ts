import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import type { PoolClient } from 'pg';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

export interface QueryResultLike<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface SqlExecutor {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResultLike<T>>;
  exec(sqlText: string): Promise<void>;
}

export interface BusinessDatabase extends SqlExecutor {
  readonly backend: 'cloud-sql-postgres' | 'local-pglite-postgres';
  transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface BusinessDatabaseOptions {
  useAdminCredentials?: boolean;
  pgliteDataDir?: string;
  forceLocalPglite?: boolean;
}

function createPgPoolDatabase(useAdminCredentials: boolean): BusinessDatabase {
  const host = process.env.SQL_HOST?.trim();
  const database = process.env.SQL_DB_NAME?.trim();
  const user = useAdminCredentials
    ? (process.env.SQL_ADMIN_USER?.trim() || process.env.SQL_USER?.trim())
    : process.env.SQL_USER?.trim();
  const password = useAdminCredentials
    ? (process.env.SQL_ADMIN_PASSWORD || process.env.SQL_PASSWORD)
    : process.env.SQL_PASSWORD;
  const port = process.env.SQL_PORT ? Number(process.env.SQL_PORT) : undefined;

  if (!host || !database || !user || !password) {
    throw new Error(
      'Incomplete Cloud SQL PostgreSQL configuration. Set SQL_HOST, SQL_DB_NAME, SQL_USER, and SQL_PASSWORD.'
    );
  }

  // Object Method required for Cloud SQL PostgreSQL connection pooling
  const pool = new Pool({
    host,
    user,
    password,
    database,
    ...(port && !host.startsWith('/') ? { port } : {}),
    max: 10,
    connectionTimeoutMillis: 15000,
  });

  pool.on('error', (err) => {
    console.error('Unexpected error on idle PostgreSQL pool client:', err);
  });

  const wrapClient = (client: Pool | PoolClient): SqlExecutor => ({
    async query<T = Record<string, unknown>>(text: string, params?: unknown[]) {
      const res = await client.query(text, params);
      return {
        rows: res.rows as T[],
        rowCount: res.rowCount ?? res.rows.length,
      };
    },
    async exec(sqlText: string) {
      await client.query(sqlText);
    },
  });

  return {
    backend: 'cloud-sql-postgres',
    async query<T = Record<string, unknown>>(text: string, params?: unknown[]) {
      return wrapClient(pool).query<T>(text, params);
    },
    async exec(sqlText: string) {
      await pool.query(sqlText);
    },
    async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(wrapClient(client));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // Ignore rollback secondary error
        }
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}

function createPgliteDatabase(dataDir?: string): BusinessDatabase {
  const targetDir = dataDir ?? (process.env.LOCAL_PGLITE_DIR?.trim() || path.resolve(process.cwd(), '.ledgerly-data/pgdata'));
  if (targetDir !== 'memory://') {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const pglite = targetDir === 'memory://' ? new PGlite() : new PGlite(targetDir);

  // Serialize transactions cleanly on the single embedded PostgreSQL engine
  let txChain: Promise<unknown> = Promise.resolve();

  const executor: SqlExecutor = {
    async query<T = Record<string, unknown>>(text: string, params?: unknown[]) {
      const res = await pglite.query<T>(text, params);
      return {
        rows: res.rows,
        rowCount: res.affectedRows ?? res.rows.length,
      };
    },
    async exec(sqlText: string) {
      await pglite.exec(sqlText);
    },
  };

  return {
    backend: 'local-pglite-postgres',
    query: executor.query,
    exec: executor.exec,
    async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      const run = async (): Promise<T> => {
        await pglite.exec('BEGIN');
        try {
          const result = await fn(executor);
          await pglite.exec('COMMIT');
          return result;
        } catch (err) {
          try {
            await pglite.exec('ROLLBACK');
          } catch {
            // Ignore rollback error
          }
          throw err;
        }
      };

      const next = txChain.then(run, run);
      txChain = next.then(
        () => undefined,
        () => undefined
      );
      return next;
    },
    async close() {
      await pglite.close();
    },
  };
}

export function isCloudSqlConfigured(): boolean {
  return Boolean(
    process.env.SQL_HOST?.trim() &&
      process.env.SQL_DB_NAME?.trim() &&
      process.env.SQL_USER?.trim() &&
      process.env.SQL_PASSWORD
  );
}

export function createBusinessDatabase(options: BusinessDatabaseOptions = {}): BusinessDatabase {
  if (!options.forceLocalPglite && isCloudSqlConfigured()) {
    return createPgPoolDatabase(Boolean(options.useAdminCredentials));
  }
  return createPgliteDatabase(options.pgliteDataDir);
}

export async function runBusinessMigrations(db: BusinessDatabase): Promise<string[]> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const appliedNow: string[] = [];

  for (const file of files) {
    const existing = await db.query<{ version: string }>(
      'SELECT version FROM schema_migrations WHERE version = $1',
      [file]
    );
    if (existing.rows.length > 0) continue;

    const sqlText = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    await db.transaction(async (tx) => {
      await tx.exec(sqlText);
      await tx.query('INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING', [
        file,
      ]);
    });
    appliedNow.push(file);
  }

  return appliedNow;
}
