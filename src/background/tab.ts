// Service worker for the tab build: shared handlers plus opening the screen in a tab from the toolbar.
import { startWorker } from "./worker";

startWorker();

// The tab opens next to the one where the button was clicked, and records that tab as its source.
// The click grants activeTab on the source, so the screen can read it while the grant lasts.
chrome.action.onClicked.addListener((tab) => {
  const source = typeof tab.id === "number" && Number.isSafeInteger(tab.id) && tab.id >= 0 ? tab.id : undefined;
  // Clicking on a screen tab itself opens nothing new.
  if (tab.url?.startsWith(chrome.runtime.getURL("tab.html"))) return;
  const url = chrome.runtime.getURL(source === undefined ? "tab.html" : `tab.html?source=${source}`);
  void chrome.tabs.create({ url, windowId: tab.windowId, index: tab.index + 1, ...(source === undefined ? {} : { openerTabId: source }) })
    .catch((error: unknown) => { console.error("Failed to open the screen tab.", error); });
});
