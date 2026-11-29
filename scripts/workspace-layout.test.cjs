const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

const source = ts.createSourceFile("home.tsx",
  fs.readFileSync("client/src/pages/home.tsx", "utf8"),
  ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const elements = new Map();
const attribute = (node, name) => {
  const attr = node.openingElement.attributes.properties.find(a => a.name?.text === name);
  return attr?.initializer && ts.isStringLiteral(attr.initializer) ? attr.initializer.text : "";
};
function visit(node) {
  if (ts.isJsxElement(node)) {
    const id = attribute(node, "data-testid");
    if (id) elements.set(id, node);
  }
  ts.forEachChild(node, visit);
}
visit(source);
const get = id => {
  assert.ok(elements.has(id), `Missing ${id}`);
  return elements.get(id);
};
const classes = id => attribute(get(id), "className").split(/\s+/);
const children = node => node.children.filter(ts.isJsxElement);

test("footer follows both workspace columns at full available width", () => {
  const workspace = get("home-workspace");
  assert.deepEqual(children(workspace), [get("home-workspace-columns"), get("home-workspace-footer")]);
  assert.deepEqual(children(get("home-workspace-columns")), [get("home-workspace-main"), get("home-workspace-history")]);
  assert.ok(get("home-workspace-footer").children.some(n =>
    ts.isJsxSelfClosingElement(n) && n.tagName.getText(source) === "Footer"));
  assert.equal([...source.text.matchAll(/<Footer\s*\/>/g)].length, 1);
});

test("workspace uses natural height and the shell page scroll instead of a nested main scroller", () => {
  assert.ok(classes("home-workspace").includes("min-h-full"));
  assert.ok(classes("home-workspace").includes("flex-col"));
  assert.ok(!classes("home-workspace").includes("h-full"));
  assert.ok(!classes("home-workspace-main").some(c => /^overflow-(?:y-auto|auto|scroll)$/.test(c)));
  assert.ok(!classes("home-workspace-columns").includes("h-full"));
});

test("history content stays bounded above the footer instead of stretching the page", () => {
  assert.ok(classes("home-workspace-history").includes("relative"));
  assert.ok(classes("home-workspace-history").includes("overflow-hidden"));
  assert.ok(classes("home-workspace-history-panel").includes("absolute"));
  assert.ok(classes("home-workspace-history-panel").includes("inset-0"));
  assert.ok(classes("home-workspace-history").includes("hidden"));
  assert.ok(classes("home-workspace-history").includes("lg:block"));
  assert.ok(source.text.includes('data-testid="button-mobile-history"'));
  const history = fs.readFileSync("client/src/components/history-sidebar.tsx", "utf8");
  assert.match(history, /h-full overflow-y-auto/);
});
