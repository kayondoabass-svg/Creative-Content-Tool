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
  assert.ok(classes("home-workspace-history").includes("sticky"));
  assert.ok(classes("home-workspace-history").includes("max-h-[calc(100dvh-4rem)]"));
  assert.ok(classes("home-workspace-history").includes("overflow-hidden"));
  assert.ok(classes("home-workspace-history-panel").includes("absolute"));
  assert.ok(classes("home-workspace-history-panel").includes("inset-0"));
  assert.ok(classes("home-workspace-history").includes("hidden"));
  assert.ok(classes("home-workspace-history").includes("lg:block"));
  assert.ok(source.text.includes('data-testid="button-mobile-history"'));
  const history = fs.readFileSync("client/src/components/history-sidebar.tsx", "utf8");
  assert.match(history, /h-full overflow-y-auto/);
});

test("all library management navigation links require server-backed access", () => {
  for (const path of ["client/src/App.tsx", "client/src/components/footer.tsx", "client/src/pages/flashcards.tsx"]) {
    const file = ts.createSourceFile(path, fs.readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let links = 0;
    function check(node) {
      if (ts.isJsxElement(node) && attribute(node, "href") === "/library/manage") {
        links++;
        let parent = node.parent;
        while (parent && !(ts.isJsxExpression(parent) && parent.expression &&
          ts.isBinaryExpression(parent.expression) &&
          parent.expression.left.getText(file) === "canManage" &&
          parent.expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)) parent = parent.parent;
        assert.ok(parent, `${path}: management link must be inside canManage &&`);
      }
      ts.forEachChild(node, check);
    }
    check(file);
    assert.equal(links, 1, `${path}: expected one guarded management link`);
  }
});

test("direct management navigation gates the editor and isolates account-local drafts", () => {
  const manager = fs.readFileSync("client/src/pages/library-manage.tsx", "utf8");
  const workspace = manager.indexOf("return <LibraryManageWorkspace");
  for (const guard of ["if (accessLoading)", "if (accessError)", 'if (!canManage) return <Redirect to="/flashcards"']) {
    assert.ok(manager.indexOf(guard) > 0 && manager.indexOf(guard) < workspace);
  }
  assert.match(manager, /LibraryManageWorkspace key=\{user\?\.id/);
  const hook = fs.readFileSync("client/src/hooks/use-library-access.ts", "utf8");
  assert.match(hook, /queryKey = \["\/api\/catalog\/access", user\?\.id/);
  assert.match(hook, /enabled: !!user\?\.id/);
  assert.match(hook, /!query\.isError/);
});

test("all ten tool cards share sizing and Templates remains explicitly unavailable", () => {
  const home = source.text;
  const card = fs.readFileSync("client/src/components/content-type-card.tsx", "utf8");
  assert.match(home, /grid-cols-2 gap-3 lg:grid-cols-5.*data-testid="content-type-selector"/);
  const nodes = [];
  function collect(node) {
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(source) === "ContentTypeCard") nodes.push(node);
    ts.forEachChild(node, collect);
  }
  collect(source);
  // Six generated types are mapped once; the other four reuse the same component.
  assert.equal(nodes.length, 5);
  const templates = nodes.find(n => n.attributes.properties.some(a => a.name?.text === "testId" && a.initializer?.text === "card-type-templates"));
  assert.ok(templates);
  assert.ok(templates.attributes.properties.some(a => a.name?.text === "disabled" && !a.initializer));
  assert.match(templates.getText(source), /status="Coming soon"/);
  assert.match(templates.getText(source), /PPT templates, worksheets, mind maps, and more\./);
  assert.match(card, /h-full min-h-\[184px\]/);
  assert.match(card, /onClick=\{disabled \? undefined : onClick\}/);
  assert.match(card, /aria-disabled=\{disabled\}/);
});

test("generated results omit the repeated troubleshooting panel but preserve the privacy disclosure", () => {
  const display = fs.readFileSync("client/src/components/generated-content-display.tsx", "utf8");
  assert.doesNotMatch(display, /FounderReviewNotice|founder-review-notice/);
  const privacy = fs.readFileSync("client/src/pages/legal/privacy-policy.tsx", "utf8");
  assert.match(privacy, /id: "founder-review"/);
  assert.match(privacy, /inspect saved generation requests/);
});
