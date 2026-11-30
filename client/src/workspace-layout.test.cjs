const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const home = fs.readFileSync("client/src/pages/home.tsx", "utf8");
const shell = fs.readFileSync("client/src/components/authenticated-app-shell-layout.tsx", "utf8");
const fixture = fs.readFileSync("client/src/workspace-layout.fixture.tsx", "utf8");
const app = fs.readFileSync("client/src/App.tsx", "utf8");

test("authenticated shell owns exactly one vertical page scrollport", () => {
  assert.match(app, /<AuthenticatedAppShellLayout header=\{<HeaderWithLogo \/>}>/);
  assert.match(shell, /h-\[100dvh\].*min-h-0.*overflow-hidden/);
  assert.match(shell, /min-h-0 flex-1 overflow-y-auto/);
  assert.equal((shell.match(/overflow-y-auto/g) || []).length, 1);
});

test("Home keeps footer in natural flow after both columns and prevents flex-shrink clipping", () => {
  assert.match(home, /<div className="flex min-h-full flex-col bg-background page-shell" data-testid="home-workspace">/);
  assert.match(home, /<div className="flex flex-1 items-stretch" data-testid="home-workspace-columns">/);
  assert.match(home, /<div className="w-full shrink-0" data-testid="home-workspace-footer">/);
  const workspaceStart = home.indexOf('data-testid="home-workspace"');
  const columnsStart = home.indexOf('data-testid="home-workspace-columns"', workspaceStart);
  const footerStart = home.indexOf('data-testid="home-workspace-footer"', columnsStart);
  assert.ok(columnsStart > workspaceStart && footerStart > columnsStart);
  assert.match(home, /sticky top-0 w-72 max-h-\[calc\(100dvh-4rem\)\] shrink-0 border-l.*overflow-hidden/);
});

test("local fixture renders Home inside the production shell and reports geometric assertions", () => {
  assert.match(fixture, /<AuthenticatedAppShellLayout/);
  assert.match(fixture, /<Home \/>/);
  assert.match(fixture, /\/api\/content/);
  assert.match(fixture, /\/api\/user\/usage/);
  assert.match(fixture, /footerSpansWorkspace/);
  assert.match(fixture, /historyEndsAboveFooter/);
  assert.match(fixture, /footerReachableByPageScroll/);
  assert.match(fixture, /historyIsScrollableWhenPopulated/);
  assert.match(fixture, /data-layout-baseline="true"/);
  assert.doesNotMatch(fixture, /\/api\/auth\/(login|signup)|isAuthenticated\s*=\s*true/);
});
