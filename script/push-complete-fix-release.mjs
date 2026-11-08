// Fast-forward an explicitly scoped, already-verified release onto GitHub main.
// Never push workspace checkpoint history or modify VPS configuration.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { cp, mkdir, readFile, readdir, writeFile, chmod } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "generated-artifacts/complete-fix-release");
const repo = path.join(output, "repository");
const remote = "https://github.com/kayondoabass-svg/Creative-Content-Tool.git";
const baseline = "7054aeb581a2d92e67abccf9d89081b9f1aea48b";
const sources = [
  "client/src/components/document-sharing.tsx",
  "client/src/components/generated-content-display.tsx",
  "client/src/components/legal-document.tsx",
  "client/src/components/prompt-input.tsx",
  "client/src/lib/sharing-regressions.test.ts",
  "client/src/lib/sharing.ts",
  "client/src/pages/home.tsx",
  "client/src/pages/legal/privacy-policy.tsx",
  "client/src/pages/legal/refund-information.tsx",
  "client/src/pages/legal/regional-notices.tsx",
  "client/src/pages/legal/terms-and-conditions.tsx",
  "client/src/pages/privacy.tsx",
  "client/src/pages/refund.tsx",
  "client/src/pages/terms.tsx",
  "docs/legal-policy-review.md",
  "docs/legal-regional-review.md",
  "script/legal-policies.test.mjs",
  "server/document-sharing-routes.ts",
  "server/educationalImageService.ts",
  "server/index.ts",
  "server/routes.ts",
  "server/worksheet-export.ts",
  "server/worksheet-quality.test.ts",
  "shared/schema.ts",
  "shared/worksheet-quality.ts",
];
const env = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
for (const key of Object.keys(env)) {
  if (key.startsWith("GIT_TRACE") || [
    "GIT_CURL_VERBOSE", "GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE",
    "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY",
  ].includes(key)) delete env[key];
}
const cleanEnv = { PATH: process.env.PATH, HOME: process.env.HOME };
let step = "prepare isolated repository";
try {
  if (!process.env.GITHUB_PAT) throw new Error("Missing configured GitHub credential");
  await mkdir(output, { recursive: true });
  await chmod(output, 0o700);
  const helper = path.join(output, "credential-helper");
  await writeFile(helper, `#!/bin/sh
set +x
set +v
[ "\${1:-}" = get ] || exit 0
protocol=
host=
while IFS= read -r field && [ -n "$field" ]; do
  case "$field" in protocol=*) protocol=\${field#protocol=} ;; host=*) host=\${field#host=} ;; esac
done
[ "$protocol" = https ] && [ "$host" = github.com ] || exit 0
printf 'username=x-access-token\\npassword=%s\\n\\n' "$GITHUB_PAT"
`, { mode: 0o700 });
  const git = args => run("git", [
    "-c", `url.${remote}.insteadOf=${remote}`,
    "-c", `url.${remote}.pushInsteadOf=${remote}`,
    "-c", "credential.helper=", "-c", `credential.helper=${helper}`, ...args,
  ], { cwd: repo, env, maxBuffer: 8 * 1024 * 1024 });
  await run("git", ["clone", "--shared", "--no-checkout", "--quiet", root, repo], { env });
  await git(["remote", "set-url", "origin", remote]);
  await git(["fetch", "--quiet", "origin", "main"]);
  const head = (await git(["rev-parse", "FETCH_HEAD"])).stdout.trim();
  if (head !== baseline) throw new Error("Remote advanced; re-evaluate scope before pushing");
  await git(["checkout", "--quiet", "--detach", head]);
  const drift = (await run("git", ["diff", "--name-only", head, "--",
    "client", "server", "shared", "package.json", "package-lock.json"],
  { cwd: root, env })).stdout.trim().split("\n").filter(Boolean);
  if (drift.some(file => !sources.includes(file))) throw new Error("Unapproved source drift");
  step = "apply approved source and prebuilt website";
  for (const file of [...sources, "dist/index.cjs", "dist/public/index.html"]) {
    await mkdir(path.dirname(path.join(repo, file)), { recursive: true });
    await cp(path.join(root, file), path.join(repo, file));
  }
  // Add new assets; retain every baseline asset for tabs opened before release.
  await cp(path.join(root, "dist/public/assets"), path.join(repo, "dist/public/assets"), { recursive: true });
  await git(["add", "--", ...sources, "dist/index.cjs", "dist/public/index.html", "dist/public/assets"]);
  const changed = (await git(["diff", "--cached", "--name-only"])).stdout.trim().split("\n").filter(Boolean);
  if (!changed.length || changed.some(file => !(sources.includes(file) ||
      ["dist/index.cjs", "dist/public/index.html"].includes(file) ||
      file.startsWith("dist/public/assets/")))) throw new Error("Unexpected staged paths");
  const deleted = (await git(["diff", "--cached", "--diff-filter=D", "--name-only"])).stdout.trim();
  if (deleted) throw new Error("Release must not delete baseline files");
  for (const file of changed) {
    if (/(^|\/)(\.env[^/]*|node_modules|\.npmrc)(\/|$)|\.(pem|key|sql)$/.test(file)) throw new Error("Forbidden file");
    const data = await readFile(path.join(repo, file), "utf8");
    if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|sk-proj-[a-zA-Z0-9_-]{20,}|AKIA[0-9A-Z]{16}/.test(data)) {
      throw new Error("Credential-pattern audit failed");
    }
  }
  step = "check staged source and release integrity";
  await git(["diff", "--cached", "--check", "--", ...sources]);
  await run(process.execPath, ["--check", "dist/index.cjs"], { cwd: repo, env: cleanEnv });
  for (const test of ["scripts/release.test.cjs", "script/legal-policies.test.mjs"]) {
    const result = await run(process.execPath, ["--test", test], { cwd: repo, env: cleanEnv });
    console.log(result.stdout.trim());
  }
  await run(process.execPath, ["scripts/release-manifest.cjs", head], { cwd: repo, env: cleanEnv });
  const assetNames = await readdir(path.join(repo, "dist/public/assets"));
  const index = await readFile(path.join(repo, "dist/public/index.html"), "utf8");
  if (!index.includes("index-ENfU_HP0.js") || !assetNames.includes("index-ENfU_HP0.js")) throw new Error("Unexpected verified browser build");
  step = "commit complete fix release";
  await git(["-c", "user.name=BrightBoard", "-c", "user.email=agent@brightboardapp.com",
    "commit", "--quiet", "-m", "Fix document sharing, worksheet exports and accuracy; update legal notices"]);
  const revision = (await git(["rev-parse", "HEAD"])).stdout.trim();
  await run(process.execPath, ["scripts/release-manifest.cjs", revision], { cwd: repo, env: cleanEnv });
  await cp(path.join(repo, ".release.json"), path.join(output, "release-check.json"));
  step = "fast-forward push and confirm GitHub head";
  await git(["push", "--quiet", "origin", `${revision}:refs/heads/main`]);
  const confirmed = (await git(["ls-remote", "origin", "refs/heads/main"])).stdout.trim().split(/\s+/)[0];
  if (confirmed !== revision) throw new Error("Remote confirmation failed");
  const result = { revision, baseline, changedPaths: changed, githubPushVerified: true,
    vpsDeploymentVerified: false, dependencyChanges: false, databaseMigration: false,
    tvInfrastructureChanged: false, existingAssetsPreserved: true };
  await writeFile(path.join(output, "PUSH-RESULT.json"), JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  // Never echo credential-bearing Git configuration or raw authentication stderr.
  console.error(`Complete release stopped at: ${step}. No force push used.`);
  console.error(error.code ? `Operation code: ${error.code}` : error.message);
  process.exitCode = 1;
}
