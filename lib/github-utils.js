// GitScope saf yardimci fonksiyonlar (hem tarayici Side Panel hem Node.js testleri ile uyumlu)

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.GitScopeUtils = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const RESERVED_OWNER_PATHS = new Set([
    "settings",
    "notifications",
    "explore",
    "marketplace",
    "pulls",
    "issues",
    "codespaces",
    "sponsors",
    "login",
    "signup",
    "search",
    "topics",
    "trending",
    "orgs",
    "features",
    "pricing",
    "about",
    "new",
  ]);

  function parseGitHubUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return null;

    // Kullanicinin manuel "owner/repo" yazmasini da destekle
    const shortMatch = rawUrl.trim().match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
    if (shortMatch) {
      return {
        owner: shortMatch[1],
        repo: shortMatch[2].replace(/\.git$/, ""),
        type: "repo",
        prNumber: null,
        issueNumber: null,
        branch: null,
        filePath: null,
      };
    }

    let urlObj;
    try {
      urlObj = new URL(rawUrl.trim());
    } catch {
      return null;
    }

    if (urlObj.hostname !== "github.com" && urlObj.hostname !== "www.github.com") {
      return null;
    }

    const parts = urlObj.pathname.split("/").filter(Boolean);
    if (parts.length < 2) return null;

    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/, "");
    if (RESERVED_OWNER_PATHS.has(owner.toLowerCase())) return null;

    const result = {
      owner,
      repo,
      type: "repo",
      prNumber: null,
      issueNumber: null,
      branch: null,
      filePath: null,
    };

    if (parts[2] === "pull" && parts[3] && /^\d+$/.test(parts[3])) {
      result.type = "pr";
      result.prNumber = Number(parts[3]);
    } else if (parts[2] === "issues" && parts[3] && /^\d+$/.test(parts[3])) {
      result.type = "issue";
      result.issueNumber = Number(parts[3]);
    } else if (parts[2] === "blob" && parts.length >= 5) {
      result.type = "blob";
      result.branch = decodeURIComponent(parts[3]);
      result.filePath = parts.slice(4).map(decodeURIComponent).join("/");
    } else if (parts[2] === "tree" && parts.length >= 4) {
      result.type = "tree";
      result.branch = decodeURIComponent(parts[3]);
      result.filePath = parts.length > 4 ? parts.slice(4).map(decodeURIComponent).join("/") : null;
    }

    return result;
  }

  function detectTechStack(filePaths) {
    if (!Array.isArray(filePaths) || filePaths.length === 0) return [];
    const lowerSet = new Set(filePaths.map((p) => p.toLowerCase()));
    const hasPattern = (regex) => filePaths.some((p) => regex.test(p));

    const stack = [];
    const add = (label, category) => {
      if (!stack.some((s) => s.label === label)) {
        stack.push({ label, category });
      }
    };

    // Dil & ekosistem
    if (lowerSet.has("pyproject.toml") || lowerSet.has("requirements.txt") || hasPattern(/\.py$/i)) {
      add("Python", "lang");
    }
    if (lowerSet.has("package.json")) add("Node.js", "lang");
    if (lowerSet.has("tsconfig.json") || hasPattern(/\.tsx?$/i)) add("TypeScript", "lang");
    if (lowerSet.has("go.mod") || hasPattern(/\.go$/i)) add("Go", "lang");
    if (lowerSet.has("cargo.toml") || hasPattern(/\.rs$/i)) add("Rust", "lang");
    if (lowerSet.has("pom.xml") || lowerSet.has("build.gradle") || lowerSet.has("build.gradle.kts")) {
      add("Java / JVM", "lang");
    }

    // Framework / Arac
    if (hasPattern(/next\.config\.(js|mjs|ts)$/i)) add("Next.js", "framework");
    if (hasPattern(/vite\.config\.(js|ts|mjs)$/i)) add("Vite", "framework");
    if (lowerSet.has("manifest.json") && hasPattern(/(popup|sidepanel|background)\.(js|html)$/i)) {
      add("Chrome Extension", "framework");
    }
    if (hasPattern(/dockerfile/i) || lowerSet.has("docker-compose.yml") || lowerSet.has("compose.yaml")) {
      add("Docker", "infra");
    }
    if (hasPattern(/^\.github\/workflows\/.+\.ya?ml$/i)) add("GitHub Actions", "infra");
    if (hasPattern(/\.tf$/i)) add("Terraform", "infra");
    if (hasPattern(/(^|\/)tests?\//i) || hasPattern(/(test_|_test\.|\.test\.|\.spec\.)/i)) {
      add("Test Suite", "quality");
    }

    return stack;
  }

  function filterFileTree(treeItems, query = "", filterKey = "all") {
    if (!Array.isArray(treeItems)) return [];
    const q = (query || "").trim().toLowerCase();

    return treeItems.filter((item) => {
      if (item.type !== "blob") return false;
      const path = item.path || "";
      const lower = path.toLowerCase();

      if (q && !lower.includes(q)) return false;

      switch (filterKey) {
        case "all":
          return true;
        case "code":
          return /\.(py|js|jsx|ts|tsx|go|rs|java|kt|cpp|c|cs|rb|php|swift|sql)$/i.test(lower);
        case "tests":
          return /(^|\/)(tests?|__tests__|spec)\//i.test(lower) || /(test_|_test\.|\.test\.|\.spec\.)/i.test(lower);
        case "config":
          return /\.(ya?ml|json|toml|ini|env|lock)$/i.test(lower) || /(dockerfile|makefile|\.gitignore)$/i.test(lower);
        case "docs":
          return /\.(md|mdx|rst|txt)$/i.test(lower);
        default:
          return lower.endsWith(filterKey.toLowerCase());
      }
    });
  }

  function classifyPrRisk(prFiles) {
    if (!Array.isArray(prFiles) || prFiles.length === 0) {
      return { level: "low", label: "Düşük Risk", signals: [] };
    }

    const signals = [];
    let totalChanges = 0;
    let touchesWorkflow = false;
    let touchesAuthOrSec = false;
    let touchesTests = false;
    let touchesCode = false;

    for (const f of prFiles) {
      const name = (f.filename || "").toLowerCase();
      totalChanges += (f.additions || 0) + (f.deletions || 0);

      if (name.startsWith(".github/workflows/")) touchesWorkflow = true;
      if (/(auth|token|secret|security|crypt|perm|oauth|middleware)/i.test(name)) touchesAuthOrSec = true;
      if (/(test_|_test\.|\.test\.|\.spec\.|(^|\/)tests?\/)/i.test(name)) touchesTests = true;
      if (/\.(py|js|jsx|ts|tsx|go|rs|java|kt|cs|rb|php|sql)$/i.test(name)) touchesCode = true;
    }

    let score = 0;
    if (totalChanges > 500) {
      score += 2;
      signals.push(`Büyük diff (${totalChanges} satır değişiklik)`);
    } else if (totalChanges > 200) {
      score += 1;
      signals.push(`Orta ölçekli diff (${totalChanges} satır)`);
    }

    if (touchesWorkflow) {
      score += 2;
      signals.push("CI/CD workflow dosyası değişiyor");
    }
    if (touchesAuthOrSec) {
      score += 2;
      signals.push("Kimlik doğrulama / güvenlik alanı etkileniyor");
    }
    if (touchesCode && !touchesTests) {
      score += 1;
      signals.push("Kod değişiyor ancak test dosyası eklenmemiş");
    }
    if (prFiles.length > 15) {
      score += 1;
      signals.push(`Çok sayıda dosya (${prFiles.length} dosya)`);
    }

    if (score >= 4) return { level: "high", label: "Yüksek Risk", signals };
    if (score >= 2) return { level: "medium", label: "Orta Risk", signals };
    return { level: "low", label: "Düşük Risk", signals };
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderSafeMarkdown(markdown) {
    if (!markdown) return "";
    const escaped = escapeHtml(markdown);

    // Fenced code blocks'lari koru
    const codeBlocks = [];
    const withPlaceholders = escaped.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeBlocks.length;
      codeBlocks.push(`<pre class="md-pre"><code>${code.trimEnd()}</code></pre>`);
      return `@@CODEBLOCK_${idx}@@`;
    });

    const lines = withPlaceholders.split("\n");
    const htmlParts = [];
    let inList = false;

    const inlineFormat = (str) =>
      str
        .replace(/`([^`]+)`/g, '<code class="md-code">$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/\*([^*]+)\*/g, "<em>$1</em>");

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        if (inList) {
          htmlParts.push("</ul>");
          inList = false;
        }
        continue;
      }

      const codeMatch = line.match(/^@@CODEBLOCK_(\d+)@@$/);
      if (codeMatch) {
        if (inList) {
          htmlParts.push("</ul>");
          inList = false;
        }
        htmlParts.push(codeBlocks[Number(codeMatch[1])]);
        continue;
      }

      if (line.startsWith("### ")) {
        if (inList) { htmlParts.push("</ul>"); inList = false; }
        htmlParts.push(`<h4 class="md-h4">${inlineFormat(line.slice(4))}</h4>`);
      } else if (line.startsWith("## ")) {
        if (inList) { htmlParts.push("</ul>"); inList = false; }
        htmlParts.push(`<h3 class="md-h3">${inlineFormat(line.slice(3))}</h3>`);
      } else if (line.startsWith("# ")) {
        if (inList) { htmlParts.push("</ul>"); inList = false; }
        htmlParts.push(`<h2 class="md-h2">${inlineFormat(line.slice(2))}</h2>`);
      } else if (/^[-*]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
        if (!inList) {
          htmlParts.push('<ul class="md-ul">');
          inList = true;
        }
        const itemText = line.replace(/^([-*]|\d+\.)\s+/, "");
        htmlParts.push(`<li>${inlineFormat(itemText)}</li>`);
      } else {
        if (inList) { htmlParts.push("</ul>"); inList = false; }
        htmlParts.push(`<p class="md-p">${inlineFormat(line)}</p>`);
      }
    }

    if (inList) htmlParts.push("</ul>");
    return htmlParts.join("\n");
  }

  function formatBytes(bytes) {
    if (typeof bytes !== "number" || Number.isNaN(bytes)) return "";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function formatRelativeTime(isoDate) {
    if (!isoDate) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000));
    if (diffSec < 60) return "az önce";
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)} dk önce`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} sa önce`;
    const days = Math.floor(diffSec / 86400);
    if (days < 30) return `${days} gün önce`;
    return `${Math.floor(days / 30)} ay önce`;
  }

  function formatPatchLines(patch, maxLines = 40) {
    if (!patch || typeof patch !== "string") return [];
    const rawLines = patch.split("\n");
    const sliced = rawLines.slice(0, maxLines);
    const result = sliced.map((text) => {
      if (text.startsWith("@@")) return { kind: "hunk", text };
      if (text.startsWith("+")) return { kind: "add", text };
      if (text.startsWith("-")) return { kind: "del", text };
      return { kind: "ctx", text };
    });
    if (rawLines.length > maxLines) {
      result.push({ kind: "hunk", text: `... (${rawLines.length - maxLines} satır daha)` });
    }
    return result;
  }

  function createTtlCache(ttlMs = 5 * 60 * 1000, nowFn = () => Date.now()) {
    const store = new Map();
    return {
      get(key) {
        const entry = store.get(key);
        if (!entry) return undefined;
        if (nowFn() - entry.createdAt > ttlMs) {
          store.delete(key);
          return undefined;
        }
        return entry.value;
      },
      set(key, value) {
        store.set(key, { value, createdAt: nowFn() });
        return value;
      },
      delete(key) {
        store.delete(key);
      },
      clear() {
        store.clear();
      },
      size() {
        return store.size;
      },
    };
  }

  function resolveNextTheme(currentTheme) {
    return currentTheme === "light" ? "dark" : "light";
  }

  function buildRepoSummaryMarkdown(repoData, languages = {}, techStack = []) {
    if (!repoData) return "";
    const langEntries = Object.entries(languages || {});
    const totalBytes = langEntries.reduce((sum, [, b]) => sum + b, 0);
    const langsText =
      totalBytes > 0
        ? langEntries
            .slice(0, 5)
            .map(([name, b]) => `${name} (${((b / totalBytes) * 100).toFixed(1)}%)`)
            .join(", ")
        : "Belirtilmemiş";
    const stackText = techStack.length > 0 ? techStack.map((s) => `\`${s.label}\``).join(", ") : "Yok";

    return [
      `## ${repoData.full_name}`,
      repoData.description ? `\n${repoData.description}` : "",
      "",
      `- **URL:** ${repoData.html_url || `https://github.com/${repoData.full_name}`}`,
      `- **İstatistikler:** ⭐ ${repoData.stargazers_count ?? 0} · 🍴 ${repoData.forks_count ?? 0} · 🐞 ${repoData.open_issues_count ?? 0}`,
      `- **Diller:** ${langsText}`,
      `- **Teknoloji Yığını:** ${stackText}`,
    ]
      .filter((line, idx) => !(idx === 1 && line === ""))
      .join("\n");
  }

  return {
    parseGitHubUrl,
    detectTechStack,
    filterFileTree,
    classifyPrRisk,
    escapeHtml,
    renderSafeMarkdown,
    formatBytes,
    formatRelativeTime,
    resolveNextTheme,
    createTtlCache,
    formatPatchLines,
    buildRepoSummaryMarkdown,
  };
});
