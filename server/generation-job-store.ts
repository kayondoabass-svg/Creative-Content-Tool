import type {Job, JobPersistence} from "./jobQueue";

interface Query {
  (text: string, values?: any[]): Promise<{rows: any[]}>;
}

/**
 * Only owner-scoped status and a saved-content ID are journalled here.
 * No prompts, image payloads, credentials or completed documents are copied.
 */
export class GenerationJobStore implements JobPersistence {
  private initialized?: Promise<unknown>;
  constructor(private query: Query, private loadContent: (id: number) => Promise<any>) {}

  private prepare() {
    if (!this.initialized) {
      this.initialized = this.query(`CREATE TABLE IF NOT EXISTS generation_jobs (
        id text PRIMARY KEY, user_id text NOT NULL, instance_id text NOT NULL,
        state jsonb NOT NULL, expires_at timestamptz NOT NULL
      );
      CREATE INDEX IF NOT EXISTS generation_jobs_expiry_idx ON generation_jobs(expires_at);`)
        .catch(error => { this.initialized = undefined; throw error; });
    }
    return this.initialized;
  }

  async save(job: Job, ownerId: string, instanceId: string) {
    await this.prepare();
    const {result, ...state} = job;
    if (result?.id && !state.resultId) state.resultId = result.id;
    await this.query(`INSERT INTO generation_jobs (id,user_id,instance_id,state,expires_at)
      VALUES ($1,$2,$3,$4::jsonb,to_timestamp($5 / 1000.0) + interval '24 hours')
      ON CONFLICT (id) DO UPDATE SET instance_id=EXCLUDED.instance_id,state=EXCLUDED.state
      WHERE generation_jobs.user_id=EXCLUDED.user_id`,
      [job.id, ownerId, instanceId, JSON.stringify(state), job.createdAt]);
  }

  async read(id: string, ownerId: string) {
    await this.prepare();
    const found = await this.query(`SELECT state,instance_id FROM generation_jobs
      WHERE id=$1 AND user_id=$2 AND expires_at>now()`, [id, ownerId]);
    const row = found.rows[0];
    return row ? {job: row.state as Job, instanceId: row.instance_id as string} : undefined;
  }

  async result(id: number, ownerId: string) {
    const record = await this.loadContent(id);
    return record?.userId === ownerId ? record : undefined;
  }

  /** Private founder baseline from the existing, expiring job journal.
   * Never return user IDs, errors, prompts, or document bodies.
   */
  async qualityBaseline() {
    await this.prepare();
    const result = await this.query(`WITH recent AS (
      SELECT user_id, state->>'status' AS status,
        (state->>'resultId' ~ '^[1-9][0-9]*$') AS has_saved_result
      FROM generation_jobs WHERE expires_at>now()
    ), creators AS (
      SELECT user_id, count(*) FILTER (WHERE status='complete' AND has_saved_result) AS saved
      FROM recent GROUP BY user_id
    )
    SELECT count(*) AS attempts,
      count(*) FILTER (WHERE status='complete' AND has_saved_result) AS saved,
      count(*) FILTER (WHERE status='error') AS failed,
      count(*) FILTER (WHERE status='queued') AS queued,
      count(*) FILTER (WHERE status='processing') AS processing,
      (SELECT count(*) FROM creators) AS creators,
      (SELECT count(*) FROM creators WHERE saved>=2) AS repeat_creators FROM recent`);
    const row = result.rows[0];
    const number = (key: string) => {
      const value = Number(row?.[key]);
      if (!Number.isSafeInteger(value) || value < 0) throw new Error("The job baseline is unavailable.");
      return value;
    };
    const attempts = number("attempts"), saved = number("saved"), failed = number("failed"),
      queued = number("queued"), processing = number("processing"), creators = number("creators"),
      repeatCreators = number("repeat_creators");
    const unconfirmed = attempts - saved - failed - queued - processing;
    if (unconfirmed < 0 || repeatCreators > creators || creators > attempts) throw new Error("The job baseline is inconsistent.");
    return {status: "available" as const, asOf: new Date().toISOString(), windowHours: 24,
      attempts, savedCompletions: saved, failedAttempts: failed, queued, processing, unconfirmed, creators, repeatCreators,
      savedCompletionRate: saved + failed ? saved / (saved + failed) : null,
      repeatCreatorRate: creators ? repeatCreators / creators : null,
      scope: "Unexpired 24-hour job statuses. Saved results are not certified usable lessons. Repeat creators made at least two saved results in this window, not necessarily a return visit.",
      unavailableMeasurements: ["educational usefulness", "export completion", "repair success", "visitor-to-paid attribution"]};
  }

  async cleanup() {
    await this.prepare();
    await this.query("DELETE FROM generation_jobs WHERE expires_at<=now()");
  }
}
