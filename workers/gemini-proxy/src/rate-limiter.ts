import { DurableObject } from "cloudflare:workers";

export interface RateLimitResult {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
  day: string;
}

/**
 * Atomic per-token UTC daily request counter backed by SQLite Durable Objects.
 * Prevents runaway spend on disposable DEV_PROXY_TOKEN / STAGING_PROXY_TOKEN.
 */
export class TokenRateLimiter extends DurableObject<Env> {
  private initialized = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  private ensureTable(): void {
    if (this.initialized) return;
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS daily_usage (
        day TEXT NOT NULL,
        bucket TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (day, bucket)
      )
    `);
    this.initialized = true;
  }

  async consume(bucket: string, limit: number): Promise<RateLimitResult> {
    this.ensureTable();
    const day = new Date().toISOString().slice(0, 10);

    const rows = [
      ...this.ctx.storage.sql.exec<{ count: number }>(
        "SELECT count FROM daily_usage WHERE day = ? AND bucket = ?",
        day,
        bucket
      ),
    ];
    const current = rows[0]?.count ?? 0;

    if (current >= limit) {
      return {
        allowed: false,
        used: current,
        limit,
        remaining: 0,
        day,
      };
    }

    const next = current + 1;
    this.ctx.storage.sql.exec(
      `INSERT INTO daily_usage (day, bucket, count) VALUES (?, ?, 1)
       ON CONFLICT(day, bucket) DO UPDATE SET count = count + 1`,
      day,
      bucket
    );

    // Opportunistically prune stale day rows
    this.ctx.storage.sql.exec("DELETE FROM daily_usage WHERE day < ?", day);

    return {
      allowed: true,
      used: next,
      limit,
      remaining: Math.max(0, limit - next),
      day,
    };
  }
}
