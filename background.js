// GitScope Background Service Worker (Manifest V3)
// Eklenti ikonuna tiklandiginda Chrome Side Panel'i acar ve aktif sekme degisikliklerini bildirir.

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((err) => console.error("GitScope setPanelBehavior error:", err));

function notifyTabChange(tabId, url) {
  if (!url) return;
  chrome.runtime.sendMessage({
    type: "GITSCOPE_TAB_UPDATED",
    tabId,
    url,
  }).catch(() => {
    // Side panel kapaliysa mesaj alicisi olmaz; bu normaldir.
  });
}

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    notifyTabChange(tabId, tab.url);
  } catch {
    // Sekme kapatilmis olabilir
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (tab.active && (changeInfo.url || changeInfo.status === "complete")) {
    notifyTabChange(tabId, changeInfo.url || tab.url);
  }
});
