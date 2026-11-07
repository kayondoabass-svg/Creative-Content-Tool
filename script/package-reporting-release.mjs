import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceFiles = [
  "client/src/lib/owner-reporting.ts",
  "client/src/lib/owner-reporting.test.ts",
  "client/src/pages/owner-dashboard.tsx",
  "client/src/pages/owner-expenses.tsx",
];
const sha256 = data => createHash("sha256").update(data).digest("hex");
const baselineRef = process.argv[2] || "origin/main";
if (!/^[a-zA-Z0-9][a-zA-Z0-9_./-]*$/.test(baselineRef)) throw new Error("Invalid baseline reference.");
const { stdout: revision } = await run("git", ["rev-parse", "--verify", `${baselineRef}^{commit}`], { cwd: root });
const baselineCommit = revision.trim();
const output = path.join(root, "generated-artifacts", "reporting-release");
for (const ignore of [".gitignore", ".replitignore"]) {
  if (!(await readFile(path.join(root, ignore), "utf8")).split(/\r?\n/).includes("/generated-artifacts/")) {
    throw new Error("Generated release output must be excluded from Git and deployment.");
  }
}

async function listFiles(directory, prefix = "") {
  const result = [];
  for (const name of (await readdir(directory)).sort()) {
    const relative = path.posix.join(prefix, name);
    const location = path.join(directory, name);
    const stat = await lstat(location);
    if (stat.isSymbolicLink()) throw new Error(`Symlink in release payload: ${relative}`);
    if (stat.isDirectory()) result.push(...await listFiles(location, relative));
    else result.push(relative);
  }
  return result;
}

const stage = await mkdtemp(path.join(os.tmpdir(), "brightboard-reporting-release-"));
try {
  const snapshot = path.join(stage, "baseline");
  await mkdir(snapshot);
  const tar = path.join(stage, "baseline.tar");
  await run("git", ["archive", "--format=tar", "-o", tar, baselineCommit], { cwd: root });
  await run("tar", ["-xf", tar, "-C", snapshot]);
  const baselineIndexHash = sha256(await readFile(path.join(snapshot, "dist/public/index.html")));
  const baselineSourceSha256 = {};
  for (const file of sourceFiles) {
    try {
      baselineSourceSha256[file] = sha256(await readFile(path.join(snapshot, file)));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      baselineSourceSha256[file] = null; // New file: do not overwrite an unknown existing version.
    }
  }
  const originalLegal = {};
  for (const page of ["privacy", "terms", "refund"]) {
    originalLegal[page] = sha256(await readFile(path.join(snapshot, `client/src/pages/${page}.tsx`)));
  }
  for (const file of sourceFiles) {
    const destination = path.join(snapshot, file);
    await mkdir(path.dirname(destination), { recursive: true });
    await cp(path.join(root, file), destination);
  }
  await symlink(path.join(root, "node_modules"), path.join(snapshot, "node_modules"), "dir");
  const cleanEnv = { PATH: process.env.PATH || "", HOME: os.homedir(), NODE_ENV: "production" };
  const tested = await run(process.execPath, [
    path.join(root, "node_modules/tsx/dist/cli.mjs"), "--test", "client/src/lib/owner-reporting.test.ts",
  ], { cwd: snapshot, env: cleanEnv });
  console.log(tested.stdout.trim());
  const build = path.join(stage, "built-client");
  await mkdir(output, { recursive: true });
  const built = await run(process.execPath, [
    path.join(root, "node_modules/vite/bin/vite.js"), "build", "--outDir", build, "--emptyOutDir",
  ], { cwd: snapshot, env: cleanEnv, maxBuffer: 4 * 1024 * 1024 });
  await writeFile(path.join(output, "build.log"), built.stdout + built.stderr);
  for (const page of Object.keys(originalLegal)) {
    if (sha256(await readFile(path.join(snapshot, `client/src/pages/${page}.tsx`))) !== originalLegal[page]) {
      throw new Error("Baseline legal content changed.");
    }
  }
  // Only package the new app entrypoint/chunks and the four authorised source files.
  // Do not package/rebuild the server, TV, Editor downloads, database or storage config.
  const releaseName = "BrightBoard-reporting-only";
  const release = path.join(stage, releaseName);
  const payload = path.join(release, "payload");
  await mkdir(path.join(payload, "dist/public"), { recursive: true });
  await cp(path.join(build, "index.html"), path.join(payload, "dist/public/index.html"));
  await cp(path.join(build, "assets"), path.join(payload, "dist/public/assets"), { recursive: true });
  for (const file of sourceFiles) {
    await mkdir(path.dirname(path.join(payload, file)), { recursive: true });
    await cp(path.join(snapshot, file), path.join(payload, file));
  }
  const files = await listFiles(payload);
  const fileManifest = [];
  let browserCode = "";
  for (const file of files) {
    if (!(sourceFiles.includes(file) || file === "dist/public/index.html" || file.startsWith("dist/public/assets/"))) {
      throw new Error(`Unexpected payload path: ${file}`);
    }
    if (file.split("/").some(part => /^(\.env.*|\.git|\.npmrc|node_modules)$/i.test(part)) || /\.(pem|key|sql)$/i.test(file)) {
      throw new Error(`Forbidden release file: ${file}`);
    }
    const data = await readFile(path.join(payload, file));
    const text = data.toString("utf8");
    if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|sk-proj-[a-zA-Z0-9_-]{20,}|AKIA[0-9A-Z]{16}/.test(text)) {
      throw new Error(`Credential-pattern audit failed for: ${file}`);
    }
    if (file.startsWith("dist/public/assets/") && file.endsWith(".js")) browserCode += text;
    fileManifest.push({ path: file, bytes: data.length, sha256: sha256(data) });
  }
  for (const expected of ["Google Gemini API", "AfroAI Emails", "Refreshes every minute while this page is visible."]) {
    if (!browserCode.includes(expected)) throw new Error(`Missing release behaviour: ${expected}`);
  }
  for (const excluded of ["Review draft — not yet effective.", "Country and regional privacy notices", "SHAMBA COMPLEX P44"]) {
    if (browserCode.includes(excluded)) throw new Error("Unapproved legal draft leaked into the reporting-only release.");
  }
  const manifest = {
    release: releaseName,
    preparedAt: new Date().toISOString(),
    baselineCommit,
    baselineReference: baselineRef,
    baselineIndexSha256: baselineIndexHash,
    baselineSourceSha256,
    scope: "Owner-report refresh and expense labels only",
    sourceFiles,
    baselineLegalSourceSha256: originalLegal,
    legalDraftsIncluded: false,
    dependencyChanges: false,
    serverChanges: false,
    databaseChanges: false,
    requiresDependencyInstall: false,
    automaticDeploy: false,
    verification: { regressionTests: 5, baselineBuildPassed: true, cleanBuildEnvironment: true, fileAuditPassed: true },
    files: fileManifest,
  };
  await writeFile(path.join(release, "MANIFEST.json"), JSON.stringify(manifest, null, 2) + "\n");
  await writeFile(path.join(release, "SHA256SUMS.txt"), fileManifest.map(file => `${file.sha256}  payload/${file.path}`).join("\n") + "\n");
  await writeFile(path.join(release, "README.txt"), `BRIGHTBOARD REPORTING-ONLY RELEASE

PREPARED ONLY. NOT PUSHED OR DEPLOYED.
Baseline: ${baselineCommit}

Changes: owner totals/recent signup trends and expense reports refresh every 60
seconds while visible and when opened/refocused/reconnected. Gemini and AfroAI
email categories have distinct labels. Historical entries and amounts remain.

This is a private BrightBoard website patch, not an open-source TV/Editor release.
Use only for the private BrightBoard repository or /var/www/brightboardapp.com.
Never upload it to the public BrightboardTV or BrightBoard Editor repositories.

Included: four source files plus prebuilt main-site index.html and assets.
Excluded: new legal drafts, .env, credentials, server code, dependency lockfiles,
database data/schema, Cloudflare config, TV relay, TV/Editor downloads and media.
The currently pushed legal pages are retained as-is, not certified compliant.

BEFORE A FUTURE DEPLOYMENT
1. Obtain approval to apply the release. Preparation did not authorise deployment.
2. Verify the ZIP's external checksum, then extract into a temporary directory.
3. From this extracted folder run: sha256sum -c SHA256SUMS.txt
4. Check the target BrightBoard version. Its existing dist/public/index.html must
   match baselineIndexSha256 in MANIFEST.json. STOP if different: do not downgrade
   an unknown/newer site. The same index alone is not full version attestation;
   also compare the source files against baselineSourceSha256 before applying
   source changes. A null hash means that file did not exist in the baseline;
   STOP rather than overwrite a different/newer existing file.
5. Back up only the existing BrightBoard index and the four modified source files
   to a private backup location. Do not back up or distribute .env in this ZIP.
6. Copy new assets into dist/public/assets without deleting existing assets.
   Do not replace the entire dist/public directory: it also contains TV/Editor
   files and downloads which are not part of this patch.
7. Apply the four source files only against a confirmed compatible baseline.
   To keep GitHub authoritative, commit this source patch and its rebuilt web
   assets on a dedicated branch based on the baseline, not the draft-containing
   workspace main branch.
8. Switch to the new index.html only AFTER the new assets exist, preferably by
   atomic rename on the same filesystem. Retain the old index for recovery.
9. Refresh the owner pages and check the totals, labels and minute refresh.
   No npm install, migration, Cloudflare redeploy or server rebuild is needed.
   No process is restarted by this package. Do not restart all PM2 applications.
   Do not clear browser site data: that could destroy locally saved lessons.

Recovery: restore the backed-up BrightBoard index/source files only; retain the
assets so open tabs can still finish loading. No database rollback is involved.

Checks: 5 regression tests and an isolated baseline production frontend build.
Bundle checked for required labels and absence of the new legal-draft markers.
Build environment contains no application secrets. Payload audited for forbidden
paths, symlinks and common credential patterns; this is not a full security scan.
`);
  const zip = path.join(output, `${releaseName}.zip`);
  await rm(zip, { force: true });
  await run("zip", ["-qr", zip, releaseName], { cwd: stage });
  await run("unzip", ["-tq", zip]);
  const checksum = `${sha256(await readFile(zip))}  ${path.basename(zip)}\n`;
  await writeFile(path.join(output, "SHA256SUMS.txt"), checksum);
  await cp(path.join(release, "MANIFEST.json"), path.join(output, "MANIFEST.json"));
  await cp(path.join(release, "README.txt"), path.join(output, "README.txt"));
  console.log(JSON.stringify({ release: path.relative(root, zip), baselineCommit, payloadFiles: files.length, legalDraftsIncluded: false, deployed: false }, null, 2));
} finally {
  await rm(stage, { recursive: true, force: true });
}
