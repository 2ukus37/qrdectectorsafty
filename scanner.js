// scanner.js - QR Extraction and Analysis Pipeline
// Exposes: window.QRScannerInstance
(function () {
  'use strict';
  if (window.QRScannerInstance) return;

  function QRScanner() {
    this.decoder         = null;
    this.scannedElements = new WeakSet();
    this.detectedQRCodes = new Map();
    this.observer        = null;
    this.isScanning      = false;
    this.scanQueue       = [];
    this.processingQueue = false;
    this.scanTimer       = null;
    this._periodicTimer  = null;
    this.config = {
      debounceDelay:      300,
      maxConcurrentScans: 8,
      minImageSize:       20,
      scanShadowDOM:      true,
      scanIframes:        true,
      rescanInterval:     3000
    };
  }

  QRScanner.prototype._contextValid = function () {
    return window.__qrContextValid ? window.__qrContextValid() : false;
  };

  QRScanner.prototype._send = function (msg) {
    if (window.__qrSendMessage) window.__qrSendMessage(msg);
  };

  QRScanner.prototype.init = function () {
    var self = this;
    if (!this._contextValid()) return Promise.resolve();
    return this._waitForDecoder().then(function () {
      setTimeout(function () { self.fullScan(); }, 600);
      self._setupMutationObserver();
      self._setupScrollListener();
      self._setupResizeListener();
      self._setupNavigationListener();
      self._startPeriodicScan();
    });
  };

  QRScanner.prototype._startPeriodicScan = function () {
    var self = this;
    this._periodicTimer = setInterval(function () {
      if (!self.isScanning && self._contextValid()) self._scanNewElements();
    }, this.config.rescanInterval);
  };

  QRScanner.prototype._waitForDecoder = function () {
    var self = this;
    return new Promise(function (resolve) {
      function check() {
        if (window.QRDecoderInstance) { self.decoder = window.QRDecoderInstance; resolve(); }
        else setTimeout(check, 50);
      }
      check();
    });
  };

  QRScanner.prototype.fullScan = function () {
    var self = this;
    if (this.isScanning || !this._contextValid()) return Promise.resolve();
    this.isScanning = true;
    return this._scanAllImages()
      .then(function () { return self._scanAllCanvases(); })
      .then(function () { return self._scanAllSVGs(); })
      .then(function () { return self._scanBackgroundImages(); })
      .then(function () { return self._scanVideos(); })
      .then(function () { if (self.config.scanShadowDOM) return self._scanShadowDOMs(document.body); })
      .then(function () { if (self.config.scanIframes) return self._scanIframes(); })
      .then(function () { self._reportDetectedCodes(); })
      .catch(function (e) { console.error('[QRScanner] fullScan error:', e); })
      .then(function () { self.isScanning = false; });
  };

  QRScanner.prototype._scanNewElements = function () {
    var self = this;
    var els = document.querySelectorAll('img, canvas, svg');
    var hasNew = false;
    for (var i = 0; i < els.length; i++) {
      if (!this.scannedElements.has(els[i])) { hasNew = true; break; }
    }
    if (hasNew) return this.fullScan();
    return Promise.resolve();
  };

  QRScanner.prototype._scanAllImages = function () {
    var self = this;
    var imgs = document.querySelectorAll('img');
    var chain = Promise.resolve();
    for (var i = 0; i < imgs.length; i++) {
      (function (img) {
        if (self.scannedElements.has(img)) return;
        chain = chain.then(function () {
          return self._queue(function () {
            return self._waitForLoad(img).then(function () {
              var w = img.naturalWidth || img.width;
              var h = img.naturalHeight || img.height;
              if (w < self.config.minImageSize || h < self.config.minImageSize) {
                self.scannedElements.add(img); return;
              }
              return Promise.resolve(self.decoder.decodeFromImage(img)).then(function (result) {
                if (result) self._register(img, result, 'img');
                self.scannedElements.add(img);
              });
            }).catch(function () { self.scannedElements.add(img); });
          });
        });
      })(imgs[i]);
    }
    return chain;
  };

  QRScanner.prototype._scanAllCanvases = function () {
    var self = this;
    var canvases = document.querySelectorAll('canvas');
    var chain = Promise.resolve();
    for (var i = 0; i < canvases.length; i++) {
      (function (canvas) {
        chain = chain.then(function () {
          return self._queue(function () {
            if (canvas.width < self.config.minImageSize || canvas.height < self.config.minImageSize) return Promise.resolve();
            return Promise.resolve(self.decoder.decodeFromCanvas(canvas)).then(function (result) {
              if (result) self._register(canvas, result, 'canvas');
              self.scannedElements.add(canvas);
            }).catch(function () {});
          });
        });
      })(canvases[i]);
    }
    return chain;
  };

  QRScanner.prototype._scanAllSVGs = function () {
    var self = this;
    var svgs = document.querySelectorAll('svg');
    var chain = Promise.resolve();
    for (var i = 0; i < svgs.length; i++) {
      (function (svg) {
        if (self.scannedElements.has(svg)) return;
        var rect = svg.getBoundingClientRect();
        if (rect.width < 20 || rect.height < 20) { self.scannedElements.add(svg); return; }
        chain = chain.then(function () {
          return self._queue(function () {
            return self._decodeSVG(svg).then(function (result) {
              if (result) self._register(svg, result, 'svg');
              self.scannedElements.add(svg);
            }).catch(function () {});
          });
        });
      })(svgs[i]);
    }
    return chain;
  };

  QRScanner.prototype._decodeSVG = function (svg) {
    var self = this;
    return new Promise(function (resolve) {
      try {
        var rect = svg.getBoundingClientRect();
        var bw = svg.width && svg.width.baseVal ? svg.width.baseVal.value : 200;
        var bh = svg.height && svg.height.baseVal ? svg.height.baseVal.value : 200;
        var w = Math.max(rect.width, bw) * 2;
        var h = Math.max(rect.height, bh) * 2;
        var canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        var ctx = canvas.getContext('2d', { willReadFrequently: true });
        var blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml;charset=utf-8' });
        var url = URL.createObjectURL(blob);
        var img = new Image();
        img.onload = function () {
          ctx.fillStyle = 'white';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          URL.revokeObjectURL(url);
          resolve(self.decoder.decode(ctx.getImageData(0, 0, w, h)));
        };
        img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
        img.src = url;
      } catch (e) { resolve(null); }
    });
  };

  QRScanner.prototype._scanBackgroundImages = function () {
    var self = this;
    var els = document.querySelectorAll('*');
    var chain = Promise.resolve();
    for (var i = 0; i < els.length; i++) {
      (function (el) {
        try {
          var bg = getComputedStyle(el).backgroundImage;
          if (!bg || bg === 'none' || bg.indexOf('url(') === -1) return;
          var matches = bg.match(/url\(['"]?([^'"()]+)['"]?\)/g) || [];
          matches.forEach(function (match) {
            var url = match.replace(/url\(['"]?|['"]?\)/g, '');
            if (url.indexOf('data:') !== 0 && url.indexOf('qr') === -1 && url.indexOf('code') === -1) return;
            chain = chain.then(function () {
              return self._queue(function () {
                return Promise.resolve(self.decoder.decodeFromURL(url)).then(function (result) {
                  if (result) self._register(el, result, 'background');
                }).catch(function () {});
              });
            });
          });
        } catch (e) {}
      })(els[i]);
    }
    return chain;
  };

  QRScanner.prototype._scanVideos = function () {
    var self = this;
    var videos = document.querySelectorAll('video');
    var chain = Promise.resolve();
    for (var i = 0; i < videos.length; i++) {
      (function (video) {
        if (video.videoWidth < self.config.minImageSize) return;
        chain = chain.then(function () {
          return self._queue(function () {
            try {
              var result = self.decoder.decodeFromVideo(video);
              if (result) self._register(video, result, 'video');
            } catch (e) {}
            return Promise.resolve();
          });
        });
      })(videos[i]);
    }
    return chain;
  };

  QRScanner.prototype._scanShadowDOMs = function (root) {
    var self = this;
    if (!root) return Promise.resolve();
    var els = root.querySelectorAll('*');
    var chain = Promise.resolve();
    for (var i = 0; i < els.length; i++) {
      (function (el) {
        if (!el.shadowRoot) return;
        var imgs = el.shadowRoot.querySelectorAll('img');
        for (var j = 0; j < imgs.length; j++) {
          (function (img) {
            if (self.scannedElements.has(img)) return;
            chain = chain.then(function () {
              return self._queue(function () {
                return Promise.resolve(self.decoder.decodeFromImage(img)).then(function (r) {
                  if (r) self._register(img, r, 'shadow-img');
                  self.scannedElements.add(img);
                }).catch(function () {});
              });
            });
          })(imgs[j]);
        }
        var canvases = el.shadowRoot.querySelectorAll('canvas');
        for (var k = 0; k < canvases.length; k++) {
          (function (canvas) {
            chain = chain.then(function () {
              return self._queue(function () {
                return Promise.resolve(self.decoder.decodeFromCanvas(canvas)).then(function (r) {
                  if (r) self._register(canvas, r, 'shadow-canvas');
                }).catch(function () {});
              });
            });
          })(canvases[k]);
        }
        chain = chain.then(function () { return self._scanShadowDOMs(el.shadowRoot); });
      })(els[i]);
    }
    return chain;
  };

  QRScanner.prototype._scanIframes = function () {
    var self = this;
    var iframes = document.querySelectorAll('iframe');
    var chain = Promise.resolve();
    for (var i = 0; i < iframes.length; i++) {
      (function (iframe) {
        chain = chain.then(function () {
          try {
            var doc = iframe.contentDocument || (iframe.contentWindow && iframe.contentWindow.document);
            if (!doc) return Promise.resolve();
            var imgs = doc.querySelectorAll('img');
            var inner = Promise.resolve();
            for (var j = 0; j < imgs.length; j++) {
              (function (img) {
                inner = inner.then(function () {
                  return self._queue(function () {
                    return Promise.resolve(self.decoder.decodeFromImage(img)).then(function (r) {
                      if (r) self._register(img, r, 'iframe-img');
                    }).catch(function () {});
                  });
                });
              })(imgs[j]);
            }
            return inner;
          } catch (e) { return Promise.resolve(); }
        });
      })(iframes[i]);
    }
    return chain;
  };

  QRScanner.prototype._queue = function (fn) {
    var self = this;
    return new Promise(function (resolve) {
      self.scanQueue.push({ fn: fn, resolve: resolve });
      self._processQueue();
    });
  };

  QRScanner.prototype._processQueue = function () {
    var self = this;
    if (this.processingQueue) return;
    this.processingQueue = true;
    function next() {
      if (self.scanQueue.length === 0) { self.processingQueue = false; return; }
      var batch = self.scanQueue.splice(0, self.config.maxConcurrentScans);
      Promise.all(batch.map(function (item) {
        return Promise.resolve().then(item.fn).catch(function () {}).then(function () { item.resolve(); });
      })).then(function () { setTimeout(next, 0); });
    }
    next();
  };

  QRScanner.prototype._register = function (element, decodeResult, source) {
    var self = this;
    var existing = false;
    self.detectedQRCodes.forEach(function (entry) {
      if (entry.data === decodeResult.data) existing = true;
    });
    if (existing) return;

    var id = 'qr_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);

    var classification = window.QRAnalyzer
      ? window.QRAnalyzer.classify(decodeResult.data)
      : { type: 'UNKNOWN', subtype: null, metadata: {} };

    var risk = window.QRRiskEngine
      ? window.QRRiskEngine.analyze(decodeResult.data, classification, null)
      : null;

    var record = {
      id:             id,
      element:        element,
      data:           decodeResult.data,
      location:       decodeResult.location,
      source:         source,
      timestamp:      Date.now(),
      rect:           element.getBoundingClientRect(),
      classification: classification,
      risk:           risk,
      urlscan:        null,
      enriched:       false
    };

    self.detectedQRCodes.set(id, record);
    window.dispatchEvent(new CustomEvent('qr-detected', { detail: record }));

    if (window.URLScanAdapter && classification && classification.type === 'URL') {
      window.URLScanAdapter.analyze(decodeResult.data, classification).then(function (aiResult) {
        if (!aiResult) return;
        var enrichedRisk = window.QRRiskEngine
          ? window.QRRiskEngine.analyze(decodeResult.data, classification, aiResult)
          : risk;
        record.risk     = enrichedRisk;
        record.urlscan  = aiResult;
        record.enriched = true;
        window.dispatchEvent(new CustomEvent('qr-enriched', { detail: record }));
      }).catch(function () {});
    }
  };

  QRScanner.prototype._reportDetectedCodes = function () {
    if (this.detectedQRCodes.size === 0 || !this._contextValid()) return;
    var codes = [];
    this.detectedQRCodes.forEach(function (d) {
      codes.push({
        id:        d.id,
        data:      d.data,
        source:    d.source,
        timestamp: d.timestamp,
        type:      d.classification ? d.classification.type : null,
        riskScore: d.risk ? d.risk.riskScore : null,
        verdict:   d.risk ? d.risk.verdict : null
      });
    });
    this._send({ type: 'QR_DETECTED', codes: codes });
  };

  QRScanner.prototype._setupMutationObserver = function () {
    var self = this;
    this.observer = new MutationObserver(function () { self._debouncedScan(); });
    this.observer.observe(document.body, {
      childList: true, subtree: true,
      attributes: true, attributeFilter: ['src', 'style', 'class']
    });
  };

  QRScanner.prototype._setupScrollListener = function () {
    var self = this;
    window.addEventListener('scroll', function () { self._debouncedScan(); }, { passive: true });
  };

  QRScanner.prototype._setupResizeListener = function () {
    var self = this;
    window.addEventListener('resize', function () { self._debouncedScan(); }, { passive: true });
  };

  QRScanner.prototype._setupNavigationListener = function () {
    var self = this;
    var orig = history.pushState;
    history.pushState = function () { orig.apply(history, arguments); self._onNavigate(); };
    window.addEventListener('popstate',   function () { self._onNavigate(); });
    window.addEventListener('hashchange', function () { self._onNavigate(); });
  };

  QRScanner.prototype._onNavigate = function () {
    this.detectedQRCodes.clear();
    this.scannedElements = new WeakSet();
    this._send({ type: 'CLEAR_QR_CODES' });
    window.dispatchEvent(new CustomEvent('qr-cleared'));
    var self = this;
    setTimeout(function () { self.fullScan(); }, 600);
  };

  QRScanner.prototype._debouncedScan = function () {
    var self = this;
    clearTimeout(this.scanTimer);
    this.scanTimer = setTimeout(function () { self.fullScan(); }, this.config.debounceDelay);
  };

  QRScanner.prototype._waitForLoad = function (img) {
    return new Promise(function (resolve) {
      if (img.complete && img.naturalWidth > 0) { resolve(); return; }
      var t = setTimeout(resolve, 3000);
      function done() {
        clearTimeout(t);
        img.removeEventListener('load', done);
        img.removeEventListener('error', done);
        resolve();
      }
      img.addEventListener('load', done);
      img.addEventListener('error', done);
    });
  };

  QRScanner.prototype.getDetectedCodes = function () {
    var arr = [];
    this.detectedQRCodes.forEach(function (v) { arr.push(v); });
    return arr;
  };

  QRScanner.prototype.rescan = function () {
    this.scannedElements = new WeakSet();
    return this.fullScan();
  };

  QRScanner.prototype.destroy = function () {
    if (this.observer) this.observer.disconnect();
    clearInterval(this._periodicTimer);
    clearTimeout(this.scanTimer);
    this.detectedQRCodes.clear();
    this.scanQueue = [];
  };

  window.QRScannerInstance = new QRScanner();

}());