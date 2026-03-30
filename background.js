/**
 * Background Service Worker
 * Handles extension lifecycle and messaging
 */

const tabQRCodes = new Map();

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const tabId = sender.tab?.id;

  if (!tabId) {
    sendResponse({ error: 'No valid tab ID' });
    return true;
  }

  switch (message.type) {
    case 'QR_DETECTED': {
      const existing = tabQRCodes.get(tabId) || [];
      const newCodes = message.codes.filter(code =>
        !existing.some(e => e.data === code.data)
      );
      tabQRCodes.set(tabId, [...existing, ...newCodes]);

      const total = tabQRCodes.get(tabId).length;
      const hasHighRisk = tabQRCodes.get(tabId).some(c => c.verdict === 'HIGH RISK');
      const hasSuspicious = tabQRCodes.get(tabId).some(c => c.verdict === 'SUSPICIOUS');

      chrome.action.setBadgeText({ tabId, text: String(total) }).catch(() => {});
      chrome.action.setBadgeBackgroundColor({
        tabId,
        color: hasHighRisk ? '#ef4444' : hasSuspicious ? '#f59e0b' : '#22c55e'
      }).catch(() => {});

      sendResponse({ success: true });
      break;
    }

    case 'GET_QR_CODES':
      sendResponse({ codes: tabQRCodes.get(tabId) || [] });
      break;

    case 'CLEAR_QR_CODES':
      tabQRCodes.delete(tabId);
      chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
      sendResponse({ success: true });
      break;

    default:
      sendResponse({ error: 'Unknown message type' });
  }

  return true;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabQRCodes.delete(tabId);
});

// Full injection list — must match manifest.json content_scripts order
const INJECT_SCRIPTS = [
  'jsQR.min.js',
  'zxing-reader.js',
  'qrDecoder.js',
  'analyzer.js',
  'riskEngine.js',
  'urlscanAdapter.js',
  'scanner.js',
  'ui.js',
  'content.js',
];

const RESTRICTED_PREFIXES = [
  'chrome://', 'chrome-extension://', 'edge://',
  'about:', 'file://', 'https://chrome.google.com',
];

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id || tab.id === chrome.tabs.TAB_ID_NONE) return;

  const url = tab.url || '';
  if (RESTRICTED_PREFIXES.some(p => url.startsWith(p)) || url === '') {
    console.log('[QR Analyzer] Cannot run on this page:', url);
    return;
  }

  try {
    // Content script already loaded — just toggle the panel
    await chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_UI' });
  } catch {
    // Message failed — tab may not have finished loading yet, retry once
    setTimeout(async () => {
      try {
        await chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_UI' });
      } catch (e) {
        console.warn('[QR Analyzer] Could not reach content script:', e.message);
      }
    }, 800);
  }
});

console.log('[QR Analyzer] Background service worker initialized');
