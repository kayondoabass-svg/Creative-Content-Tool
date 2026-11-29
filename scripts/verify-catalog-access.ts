/** Checks real development routes; never uses production or sends invitations. */
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
if (process.env.NODE_ENV === "production" || !process.env.REPLIT_DEV_DOMAIN) throw new Error("Development route check only.");
const base = `https://${process.env.REPLIT_DEV_DOMAIN}`;
const { users } = JSON.parse(await readFile("/tmp/brightboard-catalog-ui-fixtures.json", "utf8"));
const founder = users.find((u: any) => u.name === "Founder"), staff = users.find((u: any) => u.name === "Staff"), other = users.find((u: any) => u.name === "Other");
async function request(user: any, path: string, method = "GET", body?: any) {
  const response = await fetch(`${base}${path}`, { method, headers: {
    Cookie: `connect.sid=${user.cookie}`, Origin: base, ...(body ? { "Content-Type": "application/json" } : {}),
  }, body: body ? JSON.stringify(body) : undefined, redirect: "error" });
  let result: any; try { result = await response.json(); } catch {}
  return { status: response.status, value: result };
}
let invitation: string | undefined, job: string | undefined;
try {
  assert.equal((await request(founder, "/api/catalog/access")).value.isOwner, true);
  assert.equal((await request(other, "/api/catalog/manage/sets")).status, 403);
  const invited = await request(founder, "/api/owner/library/staff", "POST", { email: staff.email, permissions: { edit: true, publish: false, delete: false } });
  assert.equal(invited.status, 201); invitation = invited.value.invitation.id;
  assert.equal((await request(staff, "/api/catalog/access")).value.pendingInvite, true);
  assert.equal((await request(staff, "/api/catalog/manage/sets")).status, 403);
  assert.equal((await request(staff, "/api/catalog/invitations/accept", "POST", {})).status, 200);
  assert.equal((await request(staff, "/api/catalog/manage/sets")).status, 200);
  assert.equal((await request(staff, "/api/owner/library/staff")).status, 403);
  assert.equal((await request(staff, "/api/catalog/manage/sets/animals/publish", "POST", { expectedRevision: 1 })).status, 403);
  assert.equal((await request(founder, `/api/owner/library/staff/${invitation}`, "PUT", { permissions: { edit: true, publish: true, delete: false } })).status, 204);
  assert.equal((await request(staff, "/api/catalog/access")).value.permissions.publish, true);
  assert.equal((await request(founder, `/api/owner/library/staff/${invitation}`, "DELETE")).status, 204);
  assert.equal((await request(staff, "/api/catalog/manage/sets")).status, 403);
  const role = { title: `Catalog verification ${crypto.randomUUID()}`, department: "Teaching", location: "Remote", type: "contract", description: "Isolated route check", requirements: "", salary: "", isActive: false };
  const saved = await request(founder, "/api/owner/jobs", "POST", role);
  assert.equal(saved.status, 201); job = saved.value.id;
  const publicJobs = async () => (await fetch(`${base}/api/jobs`).then(r => r.json())).jobs;
  assert.equal((await publicJobs()).some((j: any) => j.id === job), false);
  assert.equal((await request(staff, `/api/owner/jobs/${job}`, "PUT", { ...role, isActive: true })).status, 403);
  assert.equal((await request(founder, `/api/owner/jobs/${job}`, "PUT", { ...role, isActive: true })).status, 200);
  assert.equal((await publicJobs()).some((j: any) => j.id === job), true);
  assert.equal((await request(founder, `/api/owner/jobs/${job}`, "DELETE", { confirmation: job })).status, 204);
  job = undefined;
  console.log("PASS: real verified invitation acceptance, draft-only default, founder-only grants/jobs, live revocation and published-only careers.");
} finally {
  if (invitation) await request(founder, `/api/owner/library/staff/${invitation}`, "DELETE");
  if (job) await request(founder, `/api/owner/jobs/${job}`, "DELETE", { confirmation: job });
}
