import type {Pool} from "pg";
import type {Attempt} from "./observer";
import {decimalToNano, nanoToDecimal} from "./pricing";
import type {parseBillingCsv} from "./billing";
type Bill = ReturnType<typeof parseBillingCsv>;

export class SpendingStore {
  constructor(private pool: Pool) {}
  async initialize() {
    // Additive tables on the application's existing PostgreSQL. No legacy
    // expense mutation or content-retention changes.
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS api_usage_ledger (
        id uuid PRIMARY KEY, job_id text, started_at timestamptz NOT NULL,
        project_id text, content_id integer, record jsonb NOT NULL
      );
      CREATE INDEX IF NOT EXISTS api_usage_ledger_started ON api_usage_ledger(started_at);
      CREATE INDEX IF NOT EXISTS api_usage_ledger_job ON api_usage_ledger(job_id);
      CREATE TABLE IF NOT EXISTS api_billing_imports (
        id bigserial PRIMARY KEY, digest text UNIQUE NOT NULL,
        imported_at timestamptz NOT NULL DEFAULT now(),
        superseded boolean NOT NULL DEFAULT false, record jsonb NOT NULL
      );
      CREATE TABLE IF NOT EXISTS api_spending_settings (
        id integer PRIMARY KEY CHECK (id=1), project_id text NOT NULL,
        configured_at timestamptz NOT NULL DEFAULT now()
      );
    `);
  }
  async save(a: Attempt) {
    const query = {
      text: `INSERT INTO api_usage_ledger(id,job_id,started_at,project_id,record)
        VALUES($1,$2,$3,(SELECT project_id FROM api_spending_settings WHERE id=1),$4::jsonb)
        ON CONFLICT(id) DO UPDATE SET record=EXCLUDED.record`,
      values: [a.id, a.jobId || null, a.startedAt, JSON.stringify(a)], query_timeout: 2000,
    };
    await this.pool.query(query);
  }
  async link(jobId: string, contentId: number) {
    await this.pool.query("UPDATE api_usage_ledger SET content_id=$2 WHERE job_id=$1", [jobId, contentId]);
  }
  async setProject(project: string) {
    if (!/^[a-z][a-z0-9-]{4,62}$/.test(project)) throw new Error("Enter the Google project ID, not an API key.");
    await this.pool.query(`INSERT INTO api_spending_settings(id,project_id) VALUES(1,$1)
      ON CONFLICT(id) DO UPDATE SET project_id=EXCLUDED.project_id,configured_at=now()`, [project]);
  }
  async importBill(bill: Bill, replace: boolean) {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT pg_advisory_xact_lock(583927104)");
      const same = await c.query("SELECT id FROM api_billing_imports WHERE digest=$1", [bill.digest]);
      if (same.rowCount) throw new Error("This billing report has already been imported.");
      const overlap = await c.query(`SELECT id,record FROM api_billing_imports WHERE NOT superseded
        AND record->>'project'=$1 AND record->>'currency'=$2
        AND record->>'start'<$4 AND record->>'end'>$3`, [bill.project,bill.currency,bill.start,bill.end]);
      if (overlap.rowCount) {
        if (!replace || overlap.rows.some(r => r.record.start !== bill.start || r.record.end !== bill.end))
          throw new Error("Overlapping billing period. Only an explicitly confirmed replacement of the exact same period is allowed.");
        if (overlap.rows.some(r => r.record.reportStatus === "final") && bill.reportStatus !== "final")
          throw new Error("A preliminary report cannot replace a final report.");
        await c.query("UPDATE api_billing_imports SET superseded=true WHERE id=ANY($1::bigint[])", [overlap.rows.map(r => r.id)]);
      }
      await c.query("INSERT INTO api_billing_imports(digest,record) VALUES($1,$2::jsonb)", [bill.digest, JSON.stringify(bill)]);
      await c.query("COMMIT");
    } catch (e) {await c.query("ROLLBACK"); throw e;}
    finally {c.release();}
  }
  async report(start: string, end: string) {
    const [usage, totals, bills, settings, jobs] = await Promise.all([
      this.pool.query(`SELECT record,content_id,project_id FROM api_usage_ledger
        WHERE started_at >= $1 AND started_at < $2 ORDER BY started_at DESC LIMIT 500`, [start,end]),
      this.pool.query(`SELECT count(*)::int AS requests,
        count(*) FILTER(WHERE record->'pricing'->>'nanoUsd' IS NULL)::int AS unpriced,
        coalesce(sum((record->'pricing'->>'nanoUsd')::numeric),0)::text AS nanos
        FROM api_usage_ledger WHERE started_at >= $1 AND started_at < $2`, [start,end]),
      this.pool.query(`SELECT id,imported_at,superseded,record FROM api_billing_imports
        WHERE (record->>'start')::date < $2::timestamptz AND (record->>'end')::date > $1::timestamptz
        ORDER BY imported_at DESC LIMIT 100`,[start,end]),
      this.pool.query("SELECT project_id,configured_at FROM api_spending_settings WHERE id=1"),
      this.pool.query(`SELECT job_id,count(*)::int AS requests,
        count(*) FILTER(WHERE record->'pricing'->>'nanoUsd' IS NULL)::int AS unpriced,
        coalesce(sum((record->'pricing'->>'nanoUsd')::numeric),0)::text AS nanos
        FROM api_usage_ledger WHERE started_at >= $1 AND started_at < $2 AND job_id IS NOT NULL GROUP BY job_id`,[start,end]),
    ]);
    const comparisons = [];
    for (const b of bills.rows) {
      const r = b.record as Bill;
      if (b.superseded) {comparisons.push({...b, comparison: null}); continue;}
      const result = await this.pool.query(`SELECT count(*)::int AS requests,
        count(*) FILTER(WHERE record->'pricing'->>'nanoUsd' IS NULL)::int AS unpriced,
        coalesce(sum((record->'pricing'->>'nanoUsd')::numeric),0)::text AS nanos
        FROM api_usage_ledger WHERE project_id=$1 AND started_at >= $2 AND started_at < $3`, [r.project,r.start,r.end]);
      const v = result.rows[0];
      comparisons.push({...b, comparison: r.currency === "USD" && v.requests > 0 ? {
        requests: v.requests, unpriced: v.unpriced, calculatedUsd: nanoToDecimal(BigInt(v.nanos)),
        differenceUsd: nanoToDecimal(decimalToNano(r.net) - BigInt(v.nanos)),
        note: "Difference from recorded standard-price usage only. May include external/unrecorded usage, credits and discounts; not a per-lesson invoice match.",
      } : null});
    }
    const t = totals.rows[0];
    return {
      start, end, requests: t.requests, unpriced: t.unpriced, calculatedUsd: nanoToDecimal(BigInt(t.nanos)),
      attempts: usage.rows.map(r => ({...r.record,
        status: r.record.status === "pending" && Date.now()-Date.parse(r.record.startedAt)>600000 ? "interrupted_or_unconfirmed" : r.record.status,
        contentId: r.content_id, projectId: r.project_id})),
      jobs: Object.fromEntries(jobs.rows.map(r => [r.job_id,{requests:r.requests,unpriced:r.unpriced,nanos:r.nanos}])),
      truncated: t.requests > usage.rows.length, imports: comparisons,
      project: settings.rows[0] || null,
      coverage: "Direct Google REST generateContent/predict calls using the shared transport. Streaming/SDK audio or image paths are not priced unless their response usage is observed. No external project usage is inferred.",
    };
  }
}
