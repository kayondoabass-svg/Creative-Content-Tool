const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync, readdirSync } = require("node:fs");
const { join, relative } = require("node:path");

const read = path => readFileSync(path, "utf8");
const contentExceptions = new Set([
  "components/logo-settings.tsx",
  "components/mindmap-canvas.tsx",
  "components/games/mystery-box.tsx",
  "components/games/pop-and-learn.tsx",
  "components/games/lucky-spinner.tsx",
  "pages/flashcards.tsx",
  "pages/studio.tsx",
]);
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]);
}
function rgb([h, s, l]) {
  s /= 100; l /= 100;
  const a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map(n => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  });
}
function luminance(hsl) {
  return rgb(hsl).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
    .reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0);
}
function contrast(a, b) {
  const values = [luminance(a), luminance(b)].sort((a, b) => b - a);
  return (values[0] + .05) / (values[1] + .05);
}

test("light and dark shared surfaces are solid with readable blue controls", () => {
  const css = read("client/src/index.css");
  assert.doesNotMatch(css, /(?:linear|radial|conic)-gradient\(/);
  for (const selector of [":root", ".dark"]) {
    const block = css.slice(css.indexOf(selector)).match(/\{([^}]+)\}/s)[1];
    const tokens = Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(\d+)\s+([\d.]+)%\s+([\d.]+)%/g)]
      .map(([, name, h, s, l]) => [name, [h, s, l].map(Number)]));
    assert.ok(tokens.primary[0] >= 195 && tokens.primary[0] <= 220, `${selector}: blue primary`);
    for (const [bg, fg] of [["primary", "primary-foreground"], ["background", "foreground"], ["card", "card-foreground"], ["secondary", "secondary-foreground"]]) {
      const ratio = contrast(tokens[bg], tokens[fg]);
      assert.ok(ratio >= 4.5, `${selector} ${bg}/${fg}: ${ratio.toFixed(2)} must reach 4.5:1`);
    }
  }
});

test("fixed frontend branding has no purple or decorative gradients", () => {
  for (const path of files("client/src").filter(p => /\.(tsx?|css)$/.test(p))) {
    const name = relative("client/src", path);
    if (contentExceptions.has(name)) continue;
    const lines = read(path).split("\n");
    for (const [i, line] of lines.entries()) {
      // Instagram uses its own registered brand colours, not BrightBoard branding.
      if (line.includes("from-[#fd5949]") && line.includes("to-[#285AEB]")) continue;
      assert.doesNotMatch(line, /(?:purple|violet|fuchsia|indigo)-\d|#(?:7c3aed|8b5cf6|9333ea|a855f7|6366f1)\b|(?:linear|radial|conic)-gradient\(|bg-gradient-to-/i,
        `${path}:${i + 1}`);
    }
  }
});

test("browser branding and managed emails use solid blue", () => {
  assert.equal(JSON.parse(read("client/public/manifest.json")).theme_color, "#1769c2");
  assert.match(read("client/index.html"), /name="theme-color" content="#1769c2"/);
  for (const path of ["server/emailService.ts", "server/seo-meta.ts", "client/src/main.tsx"]) {
    assert.doesNotMatch(read(path), /#(?:7c3aed|8b5cf6|ddd6fe|f5f3ff)\b|(?:linear|radial|conic)-gradient\(/i, path);
  }
});

test("externally delivered support widget follows the local theme", () => {
  const css = read("client/src/index.css");
  assert.match(css, /\.afroai-btn[^{}]*\{[^}]*background:\s*hsl\(var\(--primary\)\)\s*!important/s);
  assert.match(css, /\.afroai-win\s*\{[^}]*background:\s*hsl\(var\(--card\)\)\s*!important/s);
});
