// GitScope GitHub REST API & Gemini API istemcisi

const GitScopeAPI = (() => {
  const GITHUB_API = "https://api.github.com";
  const GEMINI_API = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

  let lastRateLimit = { remaining: null, limit: null };
  const responseCache =
    typeof GitScopeUtils !== "undefined" && GitScopeUtils.createTtlCache
      ? GitScopeUtils.createTtlCache(5 * 60 * 1000)
      : null;

  async function githubFetch(path, token = "", accept = "application/vnd.github+json") {
    const headers = { Accept: accept };
    if (token && token.trim()) {
      headers.Authorization = `Bearer ${token.trim()}`;
    }

    const resp = await fetch(`${GITHUB_API}${path}`, { headers });
    const remaining = resp.headers.get("X-RateLimit-Remaining");
    const limit = resp.headers.get("X-RateLimit-Limit");
    if (remaining !== null && limit !== null) {
      lastRateLimit = { remaining: Number(remaining), limit: Number(limit) };
    }

    if (!resp.ok) {
      let msg = `GitHub API hatası (${resp.status})`;
      if (resp.status === 403 && remaining === "0") {
        msg = "GitHub API saatlik limiti (60/sa) doldu. Ayarlar sekmesinden GitHub Token ekleyerek 5000/sa yapabilirsin.";
      } else if (resp.status === 404) {
        msg = "Repo veya kaynak bulunamadı (private repo ise Ayarlar'dan GitHub Token ekle).";
      }
      throw new Error(msg);
    }

    if (accept === "application/vnd.github.raw+json") {
      return resp.text();
    }
    return resp.json();
  }

  function getRateLimit() {
    return lastRateLimit;
  }

  async function fetchRepoOverview(owner, repo, token = "", bypassCache = false) {
    const cacheKey = `repo:${owner.toLowerCase()}/${repo.toLowerCase()}`;
    if (!bypassCache && responseCache) {
      const cached = responseCache.get(cacheKey);
      if (cached) return cached;
    }

    const [repoData, languages, commits] = await Promise.all([
      githubFetch(`/repos/${owner}/${repo}`, token),
      githubFetch(`/repos/${owner}/${repo}/languages`, token).catch(() => ({})),
      githubFetch(`/repos/${owner}/${repo}/commits?per_page=8`, token).catch(() => []),
    ]);

    const defaultBranch = repoData.default_branch || "main";
    let tree = [];
    let treeTruncated = false;
    try {
      const treeResp = await githubFetch(
        `/repos/${owner}/${repo}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`,
        token
      );
      tree = treeResp.tree || [];
      treeTruncated = Boolean(treeResp.truncated);
    } catch {
      tree = [];
    }

    const result = { repoData, languages, commits, tree, treeTruncated };
    if (responseCache) responseCache.set(cacheKey, result);
    return result;
  }

  async function fetchPullRequest(owner, repo, prNumber, token = "", bypassCache = false) {
    const cacheKey = `pr:${owner.toLowerCase()}/${repo.toLowerCase()}#${prNumber}`;
    if (!bypassCache && responseCache) {
      const cached = responseCache.get(cacheKey);
      if (cached) return cached;
    }

    const [pr, files] = await Promise.all([
      githubFetch(`/repos/${owner}/${repo}/pulls/${prNumber}`, token),
      githubFetch(`/repos/${owner}/${repo}/pulls/${prNumber}/files?per_page=50`, token),
    ]);
    const result = { pr, files };
    if (responseCache) responseCache.set(cacheKey, result);
    return result;
  }

  function clearCache() {
    if (responseCache) responseCache.clear();
  }

  async function fetchRawFile(owner, repo, branch, filePath, token = "") {
    const encodedPath = filePath.split("/").map(encodeURIComponent).join("/");
    return githubFetch(
      `/repos/${owner}/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`,
      token,
      "application/vnd.github.raw+json"
    );
  }

  async function fetchReadmeExcerpt(owner, repo, token = "") {
    try {
      const text = await githubFetch(`/repos/${owner}/${repo}/readme`, token, "application/vnd.github.raw+json");
      return text.slice(0, 3500);
    } catch {
      return "";
    }
  }

  async function askGemini({ apiKey, model = "gemini-2.5-flash", systemPrompt, userPrompt }) {
    if (!apiKey || !apiKey.trim()) {
      throw new Error("Gemini API anahtarı tanımlı değil. Ayarlar sekmesinden ekleyebilirsin.");
    }

    const resp = await fetch(GEMINI_API, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: model.trim() || "gemini-2.5-flash",
        temperature: 0.25,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      throw new Error(`Gemini API hatası (${resp.status}): ${errText.slice(0, 220)}`);
    }

    const data = await resp.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error("Gemini API boş yanıt döndürdü.");
    }
    return content.trim();
  }

  return {
    fetchRepoOverview,
    fetchPullRequest,
    fetchRawFile,
    fetchReadmeExcerpt,
    askGemini,
    getRateLimit,
    clearCache,
  };
})();
