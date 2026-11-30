const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const home = fs.readFileSync("client/src/pages/home.tsx", "utf8");
const shell = fs.readFileSync("client/src/components/authenticated-app-shell-layout.tsx", "utf8");
const fixture = fs.readFileSync("client/src/workspace-layout.fixture.tsx", "utf8");
const app = fs.readFileSync("client/src/App.tsx", "utf8");

test("authenticated shell supports document flow without changing other app routes", () => {
  assert.match(app, /<AuthenticatedAppShellLayout[\s\S]*?header=\{<HeaderWithLogo \/>}/);
  assert.match(app, /naturalDocumentFlow=\{location === "\/"\}/);
  assert.match(shell, /naturalDocumentFlow\?: boolean/);
  assert.match(shell, /h-\[100dvh\].*min-h-0.*overflow-hidden/);
  assert.match(shell, /min-h-0 flex-1 overflow-y-auto/);
  assert.equal((shell.match(/overflow-y-auto/g) || []).length, 1);
});

test("Home uses page flow and places footer after full-width workspace columns", () => {
  assert.match(home, /<div className="flex min-h-full flex-1 flex-col bg-background page-shell" data-testid="home-workspace">/);
  assert.match(home, /<div className="flex flex-1 items-stretch" data-testid="home-workspace-columns">/);
  assert.match(home, /<div className="w-full shrink-0" data-testid="home-workspace-footer">/);
  const workspaceStart = home.indexOf('data-testid="home-workspace"');
  const columnsStart = home.indexOf('data-testid="home-workspace-columns"', workspaceStart);
  const footerStart = home.indexOf('data-testid="home-workspace-footer"', columnsStart);
  assert.ok(columnsStart > workspaceStart && footerStart > columnsStart);
  assert.match(home, /sticky top-16 w-72 max-h-\[calc\(100dvh-4rem\)\] shrink-0 border-l.*overflow-hidden/);
});

test("local fixture checks footer width, document end, and scrollable recent creations", () => {
  assert.match(fixture, /<AuthenticatedAppShellLayout/);
  assert.match(fixture, /<Home \/>/);
  assert.match(fixture, /naturalDocumentFlow/);
  assert.match(fixture, /\/api\/content/);
  assert.match(fixture, /\/api\/user\/usage/);
  assert.match(fixture, /footerSpansWorkspace/);
  assert.match(fixture, /historyEndsAboveFooter/);
  assert.match(fixture, /footerReachableByPageScroll/);
  assert.match(fixture, /documentEndsAtFooter/);
  assert.match(fixture, /documentBottomGap/);
  assert.match(fixture, /noBodyExtraScroll/);
  assert.match(fixture, /historyIsScrollableWhenPopulated/);
  assert.match(fixture, /data-layout-baseline="true"/);
  assert.doesNotMatch(fixture, /\/api\/auth\/(login|signup)|isAuthenticated\s*=\s*true/);
});
