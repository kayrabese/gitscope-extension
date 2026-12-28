const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const utils = require("../lib/github-utils.js");
const ROOT = path.resolve(__dirname, "..");

test("parseGitHubUrl handles repo, PR, blob, short owner/repo, and ignores non-repo pages", () => {
  assert.deepEqual(utils.parseGitHubUrl("https://github.com/kayrabese/daily-algo-forge"), {
    owner: "kayrabese",
    repo: "daily-algo-forge",
    type: "repo",
    prNumber: null,
    issueNumber: null,
    branch: null,
    filePath: null,
  });

  const pr = utils.parseGitHubUrl("https://github.com/kayrabese/ai-engineering-labs/pull/42/files");
  assert.equal(pr.type, "pr");
  assert.equal(pr.prNumber, 42);

  const blob = utils.parseGitHubUrl("https://github.com/kayrabese/daily-algo-forge/blob/main/scripts/generate_kata.py");
  assert.equal(blob.type, "blob");
  assert.equal(blob.branch, "main");
  assert.equal(blob.filePath, "scripts/generate_kata.py");

  const shortRepo = utils.parseGitHubUrl("facebook/react");
  assert.equal(shortRepo.owner, "facebook");
  assert.equal(shortRepo.repo, "react");

  assert.equal(utils.parseGitHubUrl("https://github.com/settings/tokens"), null);
  assert.equal(utils.parseGitHubUrl("https://google.com"), null);
});

test("detectTechStack identifies Python, Chrome Extension, Docker, GitHub Actions, and Test Suite", () => {
  const stack = utils.detectTechStack([
    "manifest.json",
    "sidepanel.js",
    "background.js",
    ".github/workflows/ci.yml",
    "Dockerfile",
    "tests/app.test.js",
    "scripts/helper.py",
  ]);
  const labels = stack.map((s) => s.label);
  assert.ok(labels.includes("Chrome Extension"));
  assert.ok(labels.includes("GitHub Actions"));
  assert.ok(labels.includes("Docker"));
  assert.ok(labels.includes("Test Suite"));
  assert.ok(labels.includes("Python"));
});

test("filterFileTree filters by query and category accurately", () => {
  const tree = [
    { type: "tree", path: "src" },
    { type: "blob", path: "src/auth.py", size: 1200 },
    { type: "blob", path: "tests/test_auth.py", size: 900 },
    { type: "blob", path: ".github/workflows/ci.yml", size: 500 },
    { type: "blob", path: "README.md", size: 2000 },
  ];

  assert.equal(utils.filterFileTree(tree, "", "all").length, 4);
  assert.equal(utils.filterFileTree(tree, "auth", "all").length, 2);
  assert.equal(utils.filterFileTree(tree, "", "tests").length, 1);
  assert.equal(utils.filterFileTree(tree, "", "config").length, 1);
  assert.equal(utils.filterFileTree(tree, "", "docs").length, 1);
});

test("classifyPrRisk flags high-risk PRs touching workflows and auth without tests", () => {
  const highRisk = utils.classifyPrRisk([
    { filename: ".github/workflows/deploy.yml", additions: 120, deletions: 10 },
    { filename: "src/auth/token_service.py", additions: 450, deletions: 30 },
  ]);
  assert.equal(highRisk.level, "high");
  assert.ok(highRisk.signals.length >= 3);

  const lowRisk = utils.classifyPrRisk([
    { filename: "README.md", additions: 15, deletions: 2 },
  ]);
  assert.equal(lowRisk.level, "low");
});

test("renderSafeMarkdown escapes XSS and renders headings, lists, and code blocks", () => {
  const md = "# Özet\n\n- **Güvenli** `kod`\n\n<script>alert(1)</script>\n\n```js\nconst x = 1;\n```";
  const html = utils.renderSafeMarkdown(md);
  assert.ok(!html.includes("<script>"), "XSS script etiketi kacirilmamis!");
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes('<h2 class="md-h2">Özet</h2>'));
  assert.ok(html.includes("<strong>Güvenli</strong>"));
  assert.ok(html.includes('<pre class="md-pre"><code>const x = 1;</code></pre>'));
});

test("formatPatchLines classifies hunk, add, del, ctx lines and truncates cleanly", () => {
  const patch = "@@ -1,2 +1,2 @@\n-old line\n+new line\n context";
  const lines = utils.formatPatchLines(patch, 3);
  assert.equal(lines.length, 4); // 3 satir + truncation bilgisi
  assert.equal(lines[0].kind, "hunk");
  assert.equal(lines[1].kind, "del");
  assert.equal(lines[2].kind, "add");
  assert.equal(lines[3].kind, "hunk");
  assert.ok(lines[3].text.includes("1 satır daha"));
  assert.deepEqual(utils.formatPatchLines(""), []);
});

test("createTtlCache returns cached values before TTL and evicts after expiry", () => {
  let fakeNow = 1000;
  const cache = utils.createTtlCache(5000, () => fakeNow);

  cache.set("repo:a/b", { stars: 42 });
  assert.deepEqual(cache.get("repo:a/b"), { stars: 42 });
  assert.equal(cache.size(), 1);

  fakeNow += 4999;
  assert.deepEqual(cache.get("repo:a/b"), { stars: 42 });

  fakeNow += 2;
  assert.equal(cache.get("repo:a/b"), undefined);
  assert.equal(cache.size(), 0);

  cache.set("k", "v");
  cache.clear();
  assert.equal(cache.size(), 0);
});

test("resolveNextTheme toggles between dark and light and light theme CSS exists", () => {
  assert.equal(utils.resolveNextTheme("dark"), "light");
  assert.equal(utils.resolveNextTheme("light"), "dark");
  assert.equal(utils.resolveNextTheme(undefined), "light");

  const css = fs.readFileSync(path.join(ROOT, "sidepanel.css"), "utf8");
  assert.ok(css.includes(':root[data-theme="light"]'));
});

test("buildRepoSummaryMarkdown formats stars, languages, and tech stack cleanly", () => {
  const md = utils.buildRepoSummaryMarkdown(
    { full_name: "kayrabese/gitscope-extension", description: "Assistant", stargazers_count: 12, forks_count: 3, open_issues_count: 1 },
    { JavaScript: 750, CSS: 250 },
    [{ label: "Chrome Extension", category: "framework" }]
  );
  assert.ok(md.includes("## kayrabese/gitscope-extension"));
  assert.ok(md.includes("JavaScript (75.0%)"));
  assert.ok(md.includes("`Chrome Extension`"));
});

test("manifest.json and all referenced extension files exist and are valid", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(fs.existsSync(path.join(ROOT, manifest.background.service_worker)));
  assert.ok(fs.existsSync(path.join(ROOT, manifest.side_panel.default_path)));
  for (const iconPath of Object.values(manifest.icons)) {
    const full = path.join(ROOT, iconPath);
    assert.ok(fs.existsSync(full), `Eksik ikon: ${iconPath}`);
    assert.ok(fs.statSync(full).size > 50, `Bos ikon: ${iconPath}`);
  }
});
