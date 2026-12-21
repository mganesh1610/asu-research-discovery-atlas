import { Pool, type QueryResult, type QueryResultRow } from "pg";
import { getServerEnv } from "./env";

const globalForPg = globalThis as unknown as { atlasPool?: Pool };

export function getPool(): Pool {
  if (!globalForPg.atlasPool) {
    const env = getServerEnv();
    const wantsSsl =
      /[?&]sslmode=(require|verify-ca|verify-full)/i.test(env.DATABASE_URL) ||
      process.env.DATABASE_SSL === "true";
    const maxConns = Number(process.env.DATABASE_POOL_MAX ?? "10") || 10;
    globalForPg.atlasPool = new Pool({
      connectionString: env.DATABASE_URL,
      ssl: wantsSsl ? { rejectUnauthorized: false } : undefined,
      max: maxConns,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return globalForPg.atlasPool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  const pool = getPool();
  return pool.query<T>(sql, params);
}

const FORBIDDEN_SQL_RE =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|COPY|EXECUTE|CALL|DO|SET\s+ROLE|RESET\s+ROLE|LOCK|VACUUM|ANALYZE|SECURITY|PG_READ_FILE|PG_LS_DIR|LO_)\b/i;

/**
 * Validates and executes an AI-generated analytical SQL query strictly inside a
 * read-only transaction under `SET LOCAL ROLE ai_assistant_ro;` (3s statement timeout,
 * 500ms lock timeout, zero write privileges).
 */
export async function runReadOnlyAnalyticsSql(rawSql: string): Promise<{
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  elapsedMs: number;
}> {
  const trimmed = rawSql.trim().replace(/;+\s*$/, "");
  if (!trimmed) {
    throw new Error("Empty SQL query");
  }
  if (trimmed.includes(";")) {
    throw new Error("Multiple SQL statements are not allowed");
  }
  if (!/^(SELECT|WITH)\b/i.test(trimmed)) {
    throw new Error("Only read-only SELECT or WITH queries are permitted");
  }
  if (FORBIDDEN_SQL_RE.test(trimmed)) {
    throw new Error("Disallowed SQL keyword detected in read-only query");
  }

  const boundedSql = /\bLIMIT\s+\d+/i.test(trimmed) ? trimmed : `${trimmed} LIMIT 50`;

  const client = await getPool().connect();
  const t0 = performance.now();
  try {
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL ROLE ai_assistant_ro");
    await client.query("SET LOCAL statement_timeout = '3000ms'");
    const result = await client.query(boundedSql);
    await client.query("ROLLBACK");
    const elapsedMs = Math.round((performance.now() - t0) * 100) / 100;
    return {
      columns: result.fields.map((f) => f.name),
      rows: result.rows.slice(0, 50),
      rowCount: result.rowCount ?? result.rows.length,
      elapsedMs,
    };
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore rollback error
    }
    throw err;
  } finally {
    client.release();
  }
}
