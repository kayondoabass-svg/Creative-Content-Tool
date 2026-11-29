import type { Pool } from "pg";
import { z } from "zod";
import type { CatalogPermissions } from "../shared/managed-flashcards";

export const permissionSchema = z.object({ edit: z.boolean(), publish: z.boolean(), delete: z.boolean() }).strict()
  .refine(p => p.edit || (!p.publish && !p.delete), "Publish/delete requires library editing access.");
export const jobSchema = z.object({
  title: z.string().trim().min(1).max(160), department: z.string().trim().max(120),
  location: z.string().trim().max(160), type: z.enum(["full-time", "part-time", "contract", "remote"]),
  description: z.string().max(12000), requirements: z.string().max(8000),
  salary: z.string().max(160).default(""), isActive: z.boolean().default(false),
}).strict();
export type LibraryUser = { id: string; email?: string | null; emailVerified?: boolean | null; isOwner?: boolean | null; firstName?: string | null };
export const ACCOUNT_CATALOG_SCHEMA = `
CREATE TABLE IF NOT EXISTS library_staff (
 id text PRIMARY KEY, email text NOT NULL UNIQUE, user_id text,
 permissions jsonb NOT NULL, revoked boolean NOT NULL DEFAULT false,
 invited_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS library_staff_audit (
 id bigserial PRIMARY KEY, actor_id text NOT NULL, action text NOT NULL,
 subject_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS job_postings (
 id varchar PRIMARY KEY, title varchar NOT NULL, department varchar NOT NULL,
 location varchar NOT NULL, type varchar NOT NULL, description varchar,
 requirements varchar, salary varchar, is_active boolean DEFAULT true,
 created_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now()
);`;
const NO_ACCESS: CatalogPermissions = { edit: false, publish: false, delete: false };
export class CatalogAccountStore {
  private ready?: Promise<unknown>;
  constructor(private pool: Pool) {}
  prepare() {
    return this.ready ??= this.pool.query(ACCOUNT_CATALOG_SCHEMA).catch(e => { this.ready = undefined; throw e; });
  }
  async access(user: LibraryUser | undefined | null) {
    if (user?.isOwner) return { isOwner: true, permissions: { edit: true, publish: true, delete: true }, pendingInvite: false };
    if (!user?.id || !user.email || !user.emailVerified) return { isOwner: false, permissions: { ...NO_ACCESS }, pendingInvite: false };
    await this.prepare();
    const { rows } = await this.pool.query("SELECT * FROM library_staff WHERE email=$1 AND revoked=false", [user.email.toLowerCase()]);
    const row = rows[0], accepted = row?.user_id === user.id;
    return { isOwner: false, permissions: accepted ? permissionSchema.parse(row.permissions) : { ...NO_ACCESS }, pendingInvite: !!row && !row.user_id };
  }
  async accept(user: LibraryUser) {
    if (!user.emailVerified || !user.email) throw Object.assign(new Error("Verify your email before accepting staff access."), { status: 403 });
    await this.prepare();
    const result = await this.pool.query("UPDATE library_staff SET user_id=$1,updated_at=now() WHERE email=$2 AND revoked=false AND (user_id IS NULL OR user_id=$1) RETURNING id", [user.id, user.email.toLowerCase()]);
    if (!result.rowCount) throw Object.assign(new Error("No active invitation exists for this verified account."), { status: 403 });
    return this.access(user);
  }
  async staff() {
    await this.prepare();
    const { rows } = await this.pool.query('SELECT id,email,user_id AS "userId",permissions,revoked,created_at AS "createdAt" FROM library_staff ORDER BY created_at DESC LIMIT 200');
    return rows;
  }
  async actorLabels(ids: string[]) {
    const { rows } = await this.pool.query("SELECT id,email,first_name FROM users WHERE id=ANY($1::text[])", [[...new Set(ids)].slice(0, 100)]);
    return Object.fromEntries(rows.map(row => [row.id, row.first_name ? `${row.first_name} (${row.email || row.id})` : row.email || row.id]));
  }
  async invite(actor: string, email: string, permissions: CatalogPermissions) {
    await this.prepare();
    // Re-inviting explicitly resets acceptance, rather than trusting an old grant.
    const { rows } = await this.pool.query(`INSERT INTO library_staff(id,email,permissions,invited_by) VALUES($1,$2,$3,$4)
      ON CONFLICT(email) DO UPDATE SET user_id=NULL,permissions=excluded.permissions,revoked=false,invited_by=excluded.invited_by,updated_at=now()
      RETURNING id,email,permissions,revoked`, [crypto.randomUUID(), email, JSON.stringify(permissions), actor]);
    await this.pool.query("INSERT INTO library_staff_audit(actor_id,action,subject_id) VALUES($1,'invite',$2)", [actor, rows[0].id]);
    return rows[0];
  }
  async updateStaff(actor: string, id: string, permissions?: CatalogPermissions) {
    await this.prepare();
    const result = permissions
      ? await this.pool.query("UPDATE library_staff SET permissions=$1,updated_at=now() WHERE id=$2 RETURNING id", [JSON.stringify(permissions), id])
      : await this.pool.query("UPDATE library_staff SET revoked=true,updated_at=now() WHERE id=$1 RETURNING id", [id]);
    if (!result.rowCount) throw Object.assign(new Error("Staff invitation not found."), { status: 404 });
    await this.pool.query("INSERT INTO library_staff_audit(actor_id,action,subject_id) VALUES($1,$2,$3)", [actor, permissions ? "permissions" : "revoke", id]);
  }
  async jobs(owner = false) {
    await this.prepare();
    const { rows } = await this.pool.query(`SELECT id,title,department,location,type,description,requirements,salary,is_active AS "isActive" FROM job_postings ${owner ? "" : "WHERE is_active=true"} ORDER BY created_at DESC LIMIT 200`);
    return rows;
  }
  async saveJob(id: string, value: z.infer<typeof jobSchema>, create = false) {
    await this.prepare();
    const args = [value.title, value.department, value.location, value.type, value.description, value.requirements, value.salary, value.isActive, id];
    const { rows } = create
      ? await this.pool.query('INSERT INTO job_postings(title,department,location,type,description,requirements,salary,is_active,id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id', args)
      : await this.pool.query('UPDATE job_postings SET title=$1,department=$2,location=$3,type=$4,description=$5,requirements=$6,salary=$7,is_active=$8,updated_at=now() WHERE id=$9 RETURNING id', args);
    if (!rows.length) throw Object.assign(new Error("Job not found."), { status: 404 });
    return { id, ...value };
  }
  async deleteJob(id: string) { await this.prepare(); await this.pool.query("DELETE FROM job_postings WHERE id=$1", [id]); }
}
