/** Synthetic development only. Never prints session cookies or real content. */
import { pool } from "../server/db";
import { ReviewStore } from "../server/founder-review";
import { FOUNDER_REVIEW_NOTICE } from "../shared/founder-review";
import { readFile, writeFile, unlink } from "node:fs/promises";
const path = "/tmp/brightboard-review-fixtures.json";
const policyPath = "founder-review-policy.config.json";
if (process.env.NODE_ENV === "production") throw new Error("Development only.");
if (process.argv.includes("--cleanup")) {
  const fixture = JSON.parse(await readFile(path, "utf8"));
  for (const id of fixture.expenseIds) await pool.query("DELETE FROM expenses WHERE id=$1 AND description LIKE 'SYNTHETIC REVIEW%'", [id]);
  for (const id of fixture.contentIds) await pool.query("DELETE FROM generated_content WHERE id=$1 AND user_id=$2", [id, fixture.creatorId]);
  await pool.query("DELETE FROM founder_review_audit WHERE actor_id=$1", [fixture.founderId]);
  const current = JSON.parse(await readFile(policyPath, "utf8").catch(() => "{}"));
  if (current.assessmentReference === "synthetic-development-test-only") await unlink(policyPath);
  await unlink(path);
  console.log("Synthetic review records and preview-only approval removed.");
} else {
  if (await readFile(policyPath).then(() => true, () => false)) throw new Error("Existing private policy must not be overwritten.");
  const fixture = JSON.parse(await readFile("/tmp/brightboard-catalog-ui-fixtures.json", "utf8"));
  const creator = fixture.users.find((u: any) => u.name === "Other"), founder = fixture.users.find((u: any) => u.name === "Founder");
  const store = new ReviewStore(pool);
  await store.prepare();
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9N0AAAAASUVORK5CYII=";
  const bodies: Record<string, unknown> = {
    image: { title: "SYNTHETIC REVIEW image", imageUrl: png },
    presentation: { title: "SYNTHETIC REVIEW presentation", slides: [{ title: "Verified mathematics", content: ["2 + 2 = 4", "Saved output, not regenerated"], image: png }, { title: "Calendar", content: ["November has 30 days."] }] },
    worksheet: { title: "SYNTHETIC REVIEW worksheet", layout: "trueOrFalse", statements: [{ text: "2 + 2 = 4", answer: true }] },
    text: { title: "SYNTHETIC REVIEW text", text: "Actual saved synthetic teaching notes." },
    storyboard: { title: "SYNTHETIC REVIEW storyboard", frames: [{ scene: 1, description: "A synthetic classroom", image: png, narration: "Hello class" }] },
    activity: { title: "SYNTHETIC REVIEW activity", gameType: "quiz", questions: [{ question: "2 + 2?", options: ["4", "5"], correctAnswer: "4" }] },
    mindmap: { title: "SYNTHETIC REVIEW mindmap", centralTopic: "Classroom", branches: [{ title: "Mathematics", children: ["Addition"] }] },
  };
  const expenseIds: number[] = [], contentIds: number[] = [], records: any[] = [];
  for (const [type, body] of Object.entries(bodies)) {
    const id = (await pool.query(`INSERT INTO generated_content(user_id,type,title,prompt,content,created_at)
      VALUES($1,$2,$3,$4,$5,now() AT TIME ZONE 'UTC') RETURNING id`,
    [creator.id, type, `SYNTHETIC REVIEW ${type}`, `Synthetic request for ${type}; no personal data.`, JSON.stringify(body)])).rows[0].id;
    const expenseId = (await pool.query(`INSERT INTO expenses(category,description,amount,currency,date,is_automatic,metadata)
      VALUES('gemini',$1,0,'USD',now(),true,$2) RETURNING id`,
    [`SYNTHETIC REVIEW ${type}`, JSON.stringify({ contentId: id, userId: creator.id, contentType: type })])).rows[0].id;
    if (type !== "presentation") await store.setPermission(id, creator.id, true);
    expenseIds.push(expenseId); contentIds.push(id); records.push({ type, contentId: id, expenseId });
  }
  await writeFile(policyPath, JSON.stringify({
    enabled: true, environment: "development", noticeVersion: FOUNDER_REVIEW_NOTICE,
    approvedAt: new Date().toISOString(), assessmentReference: "synthetic-development-test-only", testUserIds: [creator.id],
  }), { mode: 0o600, flag: "wx" });
  await writeFile(path, JSON.stringify({ expenseIds, contentIds, creatorId: creator.id, founderId: founder.id, records }), { mode: 0o600, flag: "wx" });
  console.log("Seven synthetic review results prepared; presentation requires the test creator's explicit permission.");
}
await pool.end();
