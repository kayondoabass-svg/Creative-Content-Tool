/** Isolated development accounts/sessions, no provider calls and no email. */
import { pool } from "../server/db";
import { randomUUID, createHmac } from "node:crypto";
import { readFile, writeFile, unlink } from "node:fs/promises";
const file = "/tmp/brightboard-catalog-ui-fixtures.json";
if (process.env.NODE_ENV === "production") throw new Error("Development fixtures cannot run in production.");
if (process.argv.includes("--cleanup")) {
  const data = JSON.parse(await readFile(file, "utf8"));
  for (const user of data.users) {
    await pool.query("DELETE FROM library_staff WHERE email=$1", [user.email]);
    await pool.query("DELETE FROM library_staff_audit WHERE actor_id=$1", [user.id]);
    await pool.query("DELETE FROM sessions WHERE sid=$1", [user.sid]);
    await pool.query("DELETE FROM users WHERE id=$1 AND email LIKE 'catalog-%@example.invalid'", [user.id]);
  }
  await unlink(file);
  console.log("Catalog development sessions/accounts removed.");
} else {
  if (!process.env.SESSION_SECRET) throw new Error("Session configuration is required.");
  const users = [];
  for (const name of ["Founder", "Staff", "Other"]) {
    const id = randomUUID(), sid = randomUUID(), email = `catalog-${id}@example.invalid`;
    await pool.query("INSERT INTO users(id,email,first_name,last_name,email_verified,subscription_tier,is_owner) VALUES($1,$2,$3,'Test',true,'free',$4)", [id, email, name, name === "Founder"]);
    const expires = new Date(Date.now() + 2 * 60 * 60 * 1000);
    await pool.query("INSERT INTO sessions(sid,sess,expire) VALUES($1,$2,$3)", [sid, JSON.stringify({
      cookie: { originalMaxAge: 7200000, expires: expires.toISOString(), httpOnly: true, secure: false, sameSite: "lax", path: "/" }, userId: id,
    }), expires]);
    const signature = `${sid}.${createHmac("sha256", process.env.SESSION_SECRET).update(sid).digest("base64").replace(/=+$/, "")}`;
    users.push({ id, name, email, sid, cookie: encodeURIComponent(`s:${signature}`) });
  }
  await writeFile(file, JSON.stringify({ users }), { mode: 0o600 });
  console.log(`Private development session fixtures saved to ${file}; no values logged.`);
}
await pool.end();
