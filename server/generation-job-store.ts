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

  async cleanup() {
    await this.prepare();
    await this.query("DELETE FROM generation_jobs WHERE expires_at<=now()");
  }
}
