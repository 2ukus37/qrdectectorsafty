// content.js - Extension Bootstrap Entry Point
// Waits for all modules then initialises UI and Scanner.
(function () {
  'use strict';

  if (window.__qrDetectorInitialized) return;
  window.__qrDetectorInitialized = true;

  window.__qrContextValid = function () {
    try { return !!(chrome && chrome.runtime && chrome.runtime.id); }
    catch (e) { return false; }
  };

  window.__qrSendMessage = function (message) {
    try {
      if (!window.__qrContextValid()) return Promise.resolve(null);
      return chrome.runtime.sendMessage(message).catch(function () { return null; });
    } catch (e) {
      return Promise.resolve(null);
    }
  };

  function onReady(cb) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', cb, { once: true });
    } else {
      cb();
    }
  }

  function waitFor(condition, name, timeout) {
    timeout = timeout || 5000;
    return new Promise(function (resolve) {
      var start = Date.now();
      function check() {
        if (!window.__qrContextValid()) { resolve(); return; }
        if (condition())               { resolve(); return; }
        if (Date.now() - start > timeout) {
          console.warn('[QR Analyzer] Timeout waiting for ' + name);
          resolve();
          return;
        }
        setTimeout(check, 50);
      }
      check();
    });
  }

  function init() {
    if (!window.__qrContextValid()) return;

    if (typeof jsQR === 'undefined') {
      console.error('[QR Analyzer] jsQR not loaded.');
      return;
    }

    waitFor(function () { return window.QRDecoderInstance;  }, 'QRDecoderInstance')
    .then(function () { return waitFor(function () { return window.QRAnalyzer;       }, 'QRAnalyzer'); })
    .then(function () { return waitFor(function () { return window.QRRiskEngine;     }, 'QRRiskEngine'); })
    .then(function () { return waitFor(function () { return window.URLScanAdapter;   }, 'URLScanAdapter'); })
    .then(function () { return waitFor(function () { return window.QRScannerInstance;}, 'QRScannerInstance'); })
    .then(function () { return waitFor(function () { return window.QRUIInstance;     }, 'QRUIInstance'); })
    .then(function () {
      if (!window.__qrContextValid()) return;
      window.QRUIInstance.init();
      return window.QRScannerInstance.init();
    })
    .then(function () { console.log('[QR Analyzer] Ready.'); })
    .catch(function (e) { console.debug('[QR Analyzer] Init error:', e); });
  }

  onReady(init);
}());
