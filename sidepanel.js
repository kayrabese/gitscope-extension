// GitScope Side Panel Controller

const LANG_COLORS = {
  Python: "#3572A5",
  JavaScript: "#f1e05a",
  TypeScript: "#3178c6",
  HTML: "#e34c26",
  CSS: "#563d7c",
  Go: "#00ADD8",
  Rust: "#dea584",
  Java: "#b07219",
  Shell: "#89e051",
  Dockerfile: "#384d54",
  SQL: "#e38c00",
};

const state = {
  context: null,
  repoData: null,
  languages: {},
  commits: [],
  tree: [],
  treeTruncated: false,
  prData: null,
  prFiles: [],
  activeFilter: "all",
  lastAiMarkdown: "",
  settings: {
    geminiApiKey: "",
    geminiModel: "gemini-2.5-flash",
    githubToken: "",
    theme: "dark",
  },
};

const $ = (id) => document.getElementById(id);

function showBanner(message, type = "info") {
  const el = $("status-banner");
  if (!message) {
    el.className = "banner hidden";
    el.textContent = "";
    return;
  }
  el.className = `banner ${type}`;
  el.textContent = message;
}

function applyTheme(theme) {
  const normalized = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", normalized);
  const btn = $("theme-toggle-btn");
  if (btn) {
    btn.textContent = normalized === "light" ? "☾" : "☀";
    btn.title = normalized === "light" ? "Koyu temaya geç" : "Açık temaya geç";
  }
}

async function loadSettings() {
  const stored = await chrome.storage.local.get(["geminiApiKey", "geminiModel", "githubToken", "theme"]);
  state.settings = {
    geminiApiKey: stored.geminiApiKey || "",
    geminiModel: stored.geminiModel || "gemini-2.5-flash",
    githubToken: stored.githubToken || "",
    theme: stored.theme === "light" ? "light" : "dark",
  };
  $("setting-gemini-key").value = state.settings.geminiApiKey;
  $("setting-gemini-model").value = state.settings.geminiModel;
  $("setting-github-token").value = state.settings.githubToken;
  applyTheme(state.settings.theme);
}

function updateRateLimitDisplay() {
  const rl = GitScopeAPI.getRateLimit();
  if (rl.remaining !== null && rl.limit !== null) {
    $("rate-limit-info").textContent = `Kalan GitHub API hakkı: ${rl.remaining} / ${rl.limit}`;
  }
}

function updateAiButtons() {
  const hasRepo = Boolean(state.context && state.repoData);
  const isPr = Boolean(state.context?.type === "pr" && state.prData);
  const isBlob = Boolean(state.context?.type === "blob" && state.context?.filePath);

  $("ai-arch-btn").disabled = !hasRepo;
  $("ai-pr-btn").disabled = !isPr;
  $("ai-file-btn").disabled = !isBlob;
}

function renderOverview() {
  if (!state.context || !state.repoData) {
    $("empty-state").classList.remove("hidden");
    $("overview-content").classList.add("hidden");
    return;
  }

  $("empty-state").classList.add("hidden");
  $("overview-content").classList.remove("hidden");

  const r = state.repoData;
  $("repo-fullname").textContent = r.full_name;
  $("repo-visibility").textContent = r.private ? "Private" : "Public";
  $("repo-description").textContent = r.description || "Açıklama bulunmuyor.";

  $("stat-stars").textContent = (r.stargazers_count ?? 0).toLocaleString("tr-TR");
  $("stat-forks").textContent = (r.forks_count ?? 0).toLocaleString("tr-TR");
  $("stat-issues").textContent = (r.open_issues_count ?? 0).toLocaleString("tr-TR");
  const blobCount = state.tree.filter((i) => i.type === "blob").length;
  $("stat-files").textContent = state.treeTruncated ? `${blobCount}+` : String(blobCount);
  $("file-count-pill").textContent = String(blobCount);

  // Teknoloji yigini
  const stack = GitScopeUtils.detectTechStack(state.tree.map((i) => i.path));
  const stackSection = $("tech-stack-section");
  const stackTags = $("tech-stack-tags");
  stackTags.innerHTML = "";
  if (stack.length > 0) {
    stackSection.classList.remove("hidden");
    for (const s of stack) {
      const span = document.createElement("span");
      span.className = "tag";
      span.textContent = s.label;
      stackTags.appendChild(span);
    }
  } else {
    stackSection.classList.add("hidden");
  }

  // Dil dagilimi
  const langEntries = Object.entries(state.languages || {});
  const totalBytes = langEntries.reduce((acc, [, v]) => acc + v, 0);
  const langSection = $("lang-section");
  const langBar = $("lang-bar");
  const langLegend = $("lang-legend");
  langBar.innerHTML = "";
  langLegend.innerHTML = "";

  if (totalBytes > 0) {
    langSection.classList.remove("hidden");
    langEntries.slice(0, 6).forEach(([lang, bytes]) => {
      const pct = ((bytes / totalBytes) * 100).toFixed(1);
      const color = LANG_COLORS[lang] || "#8b949e";
      const seg = document.createElement("div");
      seg.style.width = `${pct}%`;
      seg.style.background = color;
      seg.title = `${lang}: ${pct}%`;
      langBar.appendChild(seg);

      const item = document.createElement("span");
      item.innerHTML = `<span class="lang-dot" style="background:${color}"></span>${GitScopeUtils.escapeHtml(lang)} ${pct}%`;
      langLegend.appendChild(item);
    });
  } else {
    langSection.classList.add("hidden");
  }

  // Son commitler
  const commitsList = $("commits-list");
  commitsList.innerHTML = "";
  for (const c of state.commits.slice(0, 8)) {
    const li = document.createElement("li");
    const firstLine = (c.commit?.message || "").split("\n")[0];
    const author = c.commit?.author?.name || c.author?.login || "unknown";
    const relTime = GitScopeUtils.formatRelativeTime(c.commit?.author?.date);
    const sha = (c.sha || "").slice(0, 7);

    const link = document.createElement("a");
    link.href = c.html_url || "#";
    link.target = "_blank";
    link.rel = "noopener";
    link.className = "commit-msg";
    link.textContent = firstLine;

    const meta = document.createElement("div");
    meta.className = "commit-meta";
    meta.textContent = `${sha} · ${author} · ${relTime}`;

    li.appendChild(link);
    li.appendChild(meta);
    commitsList.appendChild(li);
  }

  renderPrCard();
}

function renderPrCard() {
  const prCard = $("pr-card");
  if (!state.prData) {
    prCard.classList.add("hidden");
    return;
  }

  prCard.classList.remove("hidden");
  const pr = state.prData;
  const risk = GitScopeUtils.classifyPrRisk(state.prFiles);

  $("pr-number-label").textContent = `PR #${pr.number} · ${pr.state.toUpperCase()}`;
  const riskBadge = $("pr-risk-badge");
  riskBadge.textContent = risk.label;
  riskBadge.className = `badge badge-${risk.level}`;

  $("pr-title").textContent = pr.title;
  $("pr-meta").textContent =
    `${pr.user?.login || "?"} · ${state.prFiles.length} dosya · +${pr.additions || 0} / -${pr.deletions || 0}`;

  const signalsEl = $("pr-risk-signals");
  signalsEl.innerHTML = "";
  for (const sig of risk.signals) {
    const div = document.createElement("div");
    div.textContent = `⚠ ${sig}`;
    signalsEl.appendChild(div);
  }

  const filesEl = $("pr-files-preview");
  filesEl.innerHTML = "";
  for (const f of state.prFiles.slice(0, 20)) {
    const wrapper = document.createElement("div");
    wrapper.className = "pr-file-item";

    const row = document.createElement("div");
    row.className = "pr-file-row";
    row.title = "Diff önizlemesini aç/kapat";
    row.innerHTML = `
      <span class="pr-file-name">${GitScopeUtils.escapeHtml(f.filename)}</span>
      <span><span class="diff-add">+${f.additions}</span><span class="diff-del">-${f.deletions}</span></span>
    `;

    const diffBox = document.createElement("div");
    diffBox.className = "pr-diff-box hidden";
    const lines = GitScopeUtils.formatPatchLines(f.patch, 40);
    if (lines.length === 0) {
      diffBox.innerHTML = '<div class="diff-line diff-line-ctx">Bu dosya için metin diff bulunmuyor (ikili veya çok büyük dosya).</div>';
    } else {
      diffBox.innerHTML = lines
        .map((ln) => `<div class="diff-line diff-line-${ln.kind}">${GitScopeUtils.escapeHtml(ln.text)}</div>`)
        .join("");
    }

    row.addEventListener("click", () => {
      diffBox.classList.toggle("hidden");
    });

    wrapper.appendChild(row);
    wrapper.appendChild(diffBox);
    filesEl.appendChild(wrapper);
  }
}

function renderFileTree() {
  const listEl = $("file-tree-list");
  listEl.innerHTML = "";
  if (!state.context || !state.repoData) {
    $("file-filter-summary").textContent = "Önce bir GitHub reposu aç.";
    return;
  }

  const query = $("file-search-input").value;
  const filtered = GitScopeUtils.filterFileTree(state.tree, query, state.activeFilter);
  const shown = filtered.slice(0, 200);
  $("file-filter-summary").textContent =
    filtered.length > 200
      ? `${filtered.length} dosyadan ilk 200 tanesi gösteriliyor`
      : `${filtered.length} dosya listeleniyor`;

  const branch = state.context.branch || state.repoData.default_branch || "main";
  const { owner, repo } = state.context;

  for (const item of shown) {
    const li = document.createElement("li");
    li.className = "file-row";
    li.title = item.path;
    li.innerHTML = `
      <span class="file-path">${GitScopeUtils.escapeHtml(item.path)}</span>
      <span class="file-size">${GitScopeUtils.formatBytes(item.size)}</span>
    `;
    li.addEventListener("click", async () => {
      const targetUrl = `https://github.com/${owner}/${repo}/blob/${encodeURIComponent(branch)}/${item.path}`;
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (activeTab?.id) {
        chrome.tabs.update(activeTab.id, { url: targetUrl });
      } else {
        chrome.tabs.create({ url: targetUrl });
      }
    });
    listEl.appendChild(li);
  }
}

async function loadContext(rawUrl, forceRefresh = false) {
  const parsed = GitScopeUtils.parseGitHubUrl(rawUrl);
  if (!parsed) {
    if (!state.context) {
      $("context-badge").textContent = "GitHub sayfası bekleniyor";
      renderOverview();
      renderFileTree();
      updateAiButtons();
    }
    return;
  }

  const sameRepo =
    !forceRefresh &&
    state.context &&
    state.context.owner === parsed.owner &&
    state.context.repo === parsed.repo;

  state.context = parsed;
  const badgeText =
    parsed.type === "pr"
      ? `${parsed.owner}/${parsed.repo} #${parsed.prNumber}`
      : parsed.type === "blob"
      ? `${parsed.owner}/${parsed.repo} · ${parsed.filePath.split("/").pop()}`
      : `${parsed.owner}/${parsed.repo}`;
  $("context-badge").textContent = badgeText;
  $("manual-repo-input").value = `${parsed.owner}/${parsed.repo}`;

  showBanner("GitHub verileri yükleniyor...", "info");

  try {
    if (!sameRepo || !state.repoData) {
      const data = await GitScopeAPI.fetchRepoOverview(
        parsed.owner,
        parsed.repo,
        state.settings.githubToken,
        forceRefresh
      );
      state.repoData = data.repoData;
      state.languages = data.languages;
      state.commits = data.commits;
      state.tree = data.tree;
      state.treeTruncated = data.treeTruncated;
    }

    if (parsed.type === "pr" && parsed.prNumber) {
      const prResp = await GitScopeAPI.fetchPullRequest(
        parsed.owner,
        parsed.repo,
        parsed.prNumber,
        state.settings.githubToken,
        forceRefresh
      );
      state.prData = prResp.pr;
      state.prFiles = prResp.files;
    } else {
      state.prData = null;
      state.prFiles = [];
    }

    showBanner("");
  } catch (err) {
    showBanner(err.message, "error");
  }

  updateRateLimitDisplay();
  renderOverview();
  renderFileTree();
  updateAiButtons();
}

async function runAiAnalysis(title, systemPrompt, userPrompt) {
  showBanner("Gemini analizi hazırlanıyor...", "info");
  $("ai-output-card").classList.remove("hidden");
  $("ai-output-title").textContent = title;
  $("ai-output-body").innerHTML = '<p class="muted">Model yanıtı bekleniyor...</p>';

  try {
    const md = await GitScopeAPI.askGemini({
      apiKey: state.settings.geminiApiKey,
      model: state.settings.geminiModel,
      systemPrompt,
      userPrompt,
    });
    state.lastAiMarkdown = md;
    $("ai-output-body").innerHTML = GitScopeUtils.renderSafeMarkdown(md);
    showBanner("");
  } catch (err) {
    $("ai-output-body").innerHTML = "";
    showBanner(err.message, "error");
  }
}

async function handleArchitectureSummary() {
  const { owner, repo } = state.context;
  const readme = await GitScopeAPI.fetchReadmeExcerpt(owner, repo, state.settings.githubToken);
  const sampleTree = state.tree
    .filter((i) => i.type === "blob")
    .map((i) => i.path)
    .slice(0, 120)
    .join("\n");

  const systemPrompt =
    "Sen kıdemli bir Staff Software Engineer'sın. Verilen GitHub deposunu Türkçe, net ve aksiyon alınabilir şekilde analiz et: " +
    "1) Amaç & Özet, 2) Mimari & Klasör Yapısı, 3) Teknoloji Yığını, 4) Koda Nereden Başlanmalı (Giriş Noktaları), 5) Geliştirme Önerileri.";

  const userPrompt =
    `Repo: ${owner}/${repo}\nAçıklama: ${state.repoData.description || "-"}\n` +
    `Diller: ${Object.keys(state.languages).join(", ")}\n\n` +
    `Dosya Ağacı (ilk 120):\n${sampleTree}\n\nREADME Özeti:\n${readme}`;

  await runAiAnalysis("Mimari Özet", systemPrompt, userPrompt);
}

async function handlePrReview() {
  const pr = state.prData;
  const diffSnippet = state.prFiles
    .slice(0, 15)
    .map((f) => `### ${f.filename} (+${f.additions}/-${f.deletions})\n${(f.patch || "").slice(0, 1200)}`)
    .join("\n\n");

  const systemPrompt =
    "Sen deneyimli bir Code Reviewer'sın. Verilen Pull Request'i Türkçe incele: " +
    "1) Değişiklik Özeti, 2) Potansiyel Hata & Güvenlik Riskleri, 3) Test & Performans Önerileri, 4) Genel Değerlendirme (Onay / Düzenleme Gerekli).";

  const userPrompt =
    `PR #${pr.number}: ${pr.title}\nAçıklama: ${(pr.body || "-").slice(0, 1000)}\n\n` +
    `Değişen Dosyalar & Diff:\n${diffSnippet.slice(0, 12000)}`;

  await runAiAnalysis(`PR #${pr.number} İncelemesi`, systemPrompt, userPrompt);
}

async function handleExplainFile() {
  const { owner, repo, branch, filePath } = state.context;
  const raw = await GitScopeAPI.fetchRawFile(
    owner,
    repo,
    branch || state.repoData.default_branch || "main",
    filePath,
    state.settings.githubToken
  );

  const systemPrompt =
    "Sen kıdemli bir yazılımcısın. Verilen kaynak kod dosyasını Türkçe açıkla: " +
    "1) Dosyanın Sorumluluğu, 2) Önemli Fonksiyonlar/Sınıflar, 3) Uç Durumlar & İyileştirme Fikirleri.";

  const userPrompt = `Dosya: ${filePath}\n\n${raw.slice(0, 12000)}`;
  await runAiAnalysis(`Dosya Analizi: ${filePath.split("/").pop()}`, systemPrompt, userPrompt);
}

async function handleCustomQuestion(question) {
  if (!state.context || !state.repoData) {
    showBanner("Önce bir GitHub reposu açmalısın.", "error");
    return;
  }
  const { owner, repo } = state.context;
  const sampleTree = state.tree
    .filter((i) => i.type === "blob")
    .map((i) => i.path)
    .slice(0, 100)
    .join("\n");

  const systemPrompt = "Verilen GitHub deposu bağlamında kullanıcının sorusunu Türkçe, net ve teknik olarak yanıtla.";
  const userPrompt =
    `Repo: ${owner}/${repo}\nAçıklama: ${state.repoData.description || "-"}\n` +
    `PR: ${state.prData ? `#${state.prData.number} ${state.prData.title}` : "Yok"}\n` +
    `Dosyalar:\n${sampleTree}\n\nSoru: ${question}`;

  await runAiAnalysis("AI Yanıtı", systemPrompt, userPrompt);
}

function bindEvents() {
  // Sekme gecisleri
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      $(`tab-${btn.dataset.tab}`).classList.add("active");
    });
  });

  // Manuel repo arama
  $("manual-repo-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const val = $("manual-repo-input").value.trim();
    if (val) loadContext(val, true);
  });

  $("theme-toggle-btn").addEventListener("click", async () => {
    const nextTheme = GitScopeUtils.resolveNextTheme(state.settings.theme);
    state.settings.theme = nextTheme;
    applyTheme(nextTheme);
    await chrome.storage.local.set({ theme: nextTheme });
  });

  $("refresh-btn").addEventListener("click", () => {
    if (state.context) {
      const url =
        state.context.type === "pr"
          ? `https://github.com/${state.context.owner}/${state.context.repo}/pull/${state.context.prNumber}`
          : `https://github.com/${state.context.owner}/${state.context.repo}`;
      loadContext(url, true);
    }
  });

  // Dosya arama & filtre cipleri
  $("file-search-input").addEventListener("input", renderFileTree);
  $("file-filter-chips").addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    document.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    state.activeFilter = chip.dataset.filter;
    renderFileTree();
  });

  $("copy-repo-summary-btn").addEventListener("click", async () => {
    if (!state.repoData) return;
    const stack = GitScopeUtils.detectTechStack(state.tree.map((i) => i.path));
    const md = GitScopeUtils.buildRepoSummaryMarkdown(state.repoData, state.languages, stack);
    await navigator.clipboard.writeText(md);
    showBanner("Repo özeti Markdown olarak panoya kopyalandı.", "info");
    setTimeout(() => showBanner(""), 2000);
  });

  $("copy-tree-btn").addEventListener("click", async () => {
    const filtered = GitScopeUtils.filterFileTree(state.tree, $("file-search-input").value, state.activeFilter);
    const text = filtered.map((f) => f.path).join("\n");
    await navigator.clipboard.writeText(text);
    showBanner(`${filtered.length} dosya yolu panoya kopyalandı.`, "info");
    setTimeout(() => showBanner(""), 2000);
  });

  // AI butonlari
  $("ai-arch-btn").addEventListener("click", handleArchitectureSummary);
  $("ai-pr-btn").addEventListener("click", handlePrReview);
  $("ai-file-btn").addEventListener("click", handleExplainFile);
  $("ai-question-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = $("ai-question-input").value.trim();
    if (q) handleCustomQuestion(q);
  });

  $("copy-ai-btn").addEventListener("click", async () => {
    if (!state.lastAiMarkdown) return;
    await navigator.clipboard.writeText(state.lastAiMarkdown);
    showBanner("Analiz Markdown olarak panoya kopyalandı.", "info");
    setTimeout(() => showBanner(""), 2000);
  });

  // Ayarlar
  $("settings-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    state.settings = {
      ...state.settings,
      geminiApiKey: $("setting-gemini-key").value.trim(),
      geminiModel: $("setting-gemini-model").value.trim() || "gemini-2.5-flash",
      githubToken: $("setting-github-token").value.trim(),
    };
    await chrome.storage.local.set(state.settings);
    $("settings-feedback").textContent = "Ayarlar kaydedildi.";
    setTimeout(() => ($("settings-feedback").textContent = ""), 2500);
  });

  $("clear-settings-btn").addEventListener("click", async () => {
    await chrome.storage.local.remove(["geminiApiKey", "geminiModel", "githubToken"]);
    await loadSettings();
    $("settings-feedback").textContent = "Ayarlar temizlendi.";
  });

  // Aktif sekme degistiginde otomatik guncelle
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "GITSCOPE_TAB_UPDATED" && msg.url) {
      loadContext(msg.url);
    }
  });
}

async function init() {
  await loadSettings();
  bindEvents();
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (activeTab?.url) {
    loadContext(activeTab.url);
  }
}

init();
