// Publish the verified selective release without pushing workspace legal drafts.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "generated-artifacts/reporting-release");
const remote = "https://github.com/kayondoabass-svg/Creative-Content-Tool.git";
const hash = data => createHash("sha256").update(data).digest("hex");
const sourceFiles = [
  "client/src/lib/owner-reporting.ts", "client/src/lib/owner-reporting.test.ts",
  "client/src/pages/owner-dashboard.tsx", "client/src/pages/owner-expenses.tsx",
];
const env = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
for (const key of Object.keys(env)) {
  if (key.startsWith("GIT_TRACE") || key === "GIT_CURL_VERBOSE") delete env[key];
}
for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY"]) delete env[key];
if (!process.env.GITHUB_PAT) throw new Error("GitHub credential is not configured.");
const stage = await mkdtemp(path.join(os.tmpdir(), "brightboard-reporting-push-"));
let step = "verify release archive";
try {
  const archive = path.join(output, "BrightBoard-reporting-only.zip");
  const expected = (await readFile(path.join(output, "SHA256SUMS.txt"), "utf8")).trim().split(/\s+/)[0];
  if (hash(await readFile(archive)) !== expected) throw new Error("ZIP checksum mismatch.");
  const repo = path.join(stage, "repository");
  const manifest = JSON.parse((await run("unzip", ["-p", archive, "BrightBoard-reporting-only/MANIFEST.json"])).stdout);
  if (!/^[a-f0-9]{40}$/.test(manifest.baselineCommit) || manifest.legalDraftsIncluded !== false ||
      JSON.stringify(manifest.sourceFiles) !== JSON.stringify(sourceFiles)) {
    throw new Error("Unexpected release scope.");
  }
  const helper = path.join(stage, "credential-helper");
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
  ], { cwd: repo, env, maxBuffer: 4 * 1024 * 1024 });
  step = "create isolated release repository";
  await run("git", ["clone", "--shared", "--no-checkout", "--quiet", root, repo], { env });
  await git(["remote", "set-url", "origin", remote]);
  await git(["fetch", "--quiet", "origin", "main"]);
  const remoteHead = (await git(["rev-parse", "FETCH_HEAD"])).stdout.trim();
  if (remoteHead !== manifest.baselineCommit) throw new Error("GitHub main advanced; rebuild against its new baseline.");
  await git(["checkout", "--quiet", "--detach", remoteHead]);
  const originalIndex = await readFile(path.join(repo, "dist/public/index.html"));
  if (hash(originalIndex) !== manifest.baselineIndexSha256) throw new Error("Baseline index differs.");
  for (const [file, expectedHash] of Object.entries(manifest.baselineSourceSha256)) {
    if (!sourceFiles.includes(file)) throw new Error("Unexpected baseline source.");
    try {
      if (hash(await readFile(path.join(repo, file))) !== expectedHash) throw new Error("Baseline source differs.");
    } catch (error) {
      if (!(error.code === "ENOENT" && expectedHash === null)) throw error;
    }
  }
  step = "apply and audit the verified reporting payload";
  for (const file of manifest.files) {
    if (path.posix.normalize(file.path) !== file.path || path.isAbsolute(file.path) ||
        !(sourceFiles.includes(file.path) || file.path === "dist/public/index.html" || file.path.startsWith("dist/public/assets/"))) {
      throw new Error("Unexpected payload path.");
    }
    const extracted = await run("unzip", ["-p", archive, `BrightBoard-reporting-only/payload/${file.path}`], {
      encoding: "buffer", maxBuffer: 8 * 1024 * 1024,
    });
    if (hash(extracted.stdout) !== file.sha256 || extracted.stdout.length !== file.bytes) throw new Error("Payload checksum differs.");
    const destination = path.join(repo, file.path);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, extracted.stdout);
  }
  await git(["add", "--", ...sourceFiles, "dist/public/index.html", "dist/public/assets"]);
  const paths = (await git(["diff", "--cached", "--name-only"])).stdout.trim().split("\n").filter(Boolean);
  if (!paths.length || paths.some(file => !manifest.files.some(entry => entry.path === file))) {
    throw new Error("Staged change is empty or outside the verified payload.");
  }
  step = "validate source whitespace";
  // Generated vendor bundles can contain upstream whitespace; lint authored files only.
  await git(["diff", "--cached", "--check", "--", ...sourceFiles, "dist/public/index.html"]);
  // Existing release checks validate the exact committed entry assets, server and TV.
  step = "validate the existing production server";
  await run(process.execPath, ["--check", "dist/index.cjs"], { cwd: repo, env });
  step = "run release integrity tests";
  const tested = await run(process.execPath, ["--test", "scripts/release.test.cjs"], { cwd: repo, env });
  console.log(tested.stdout.trim());
  step = "validate production entry assets";
  await run(process.execPath, ["scripts/release-manifest.cjs", remoteHead], { cwd: repo, env });
  step = "create selective production commit";
  await git(["-c", "user.name=BrightBoard", "-c", "user.email=agent@brightboardapp.com",
    "commit", "--quiet", "-m", "Fix owner reporting refresh and expense labels (prebuilt)"]);
  const revision = (await git(["rev-parse", "HEAD"])).stdout.trim();
  await run(process.execPath, ["scripts/release-manifest.cjs", revision], { cwd: repo, env });
  step = "fast-forward GitHub main (no force push)";
  await git(["push", "--quiet", "origin", `${revision}:refs/heads/main`]);
  const confirmed = (await git(["ls-remote", "origin", "refs/heads/main"])).stdout.trim().split(/\s+/)[0];
  if (confirmed !== revision) throw new Error("Could not confirm GitHub head.");
  const result = { revision, baselineCommit: remoteHead, changedPaths: paths, githubPushVerified: true, vpsDeploymentVerified: false };
  await writeFile(path.join(output, "PUSH-RESULT.json"), JSON.stringify(result, null, 2) + "\n");
  await copyFile(path.join(repo, ".release.json"), path.join(output, "release-check.json"));
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  // Do not echo Git stderr/config: inherited authentication errors may contain URLs.
  console.error(`Reporting release stopped at: ${step}. No force-push was used.`);
  console.error(error.code ? `Operation error code: ${error.code}` : "Check the baseline and release integrity before retrying.");
  process.exitCode = 1;
} finally {
  await rm(stage, { recursive: true, force: true });
}
