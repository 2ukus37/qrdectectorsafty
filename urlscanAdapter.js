// urlscanAdapter.js - URLScan.io AI Adapter
// Exposes: window.URLScanAdapter
(function () {
  'use strict';
  if (window.URLScanAdapter) return;

  var BASE        = 'https://urlscan.io/api/v1';
  var RESULT_BASE = 'https://urlscan.io/api/v1/result';
  var MAX_SCAN_AGE_MS      = 7 * 24 * 60 * 60 * 1000;
  var POLL_INITIAL_WAIT_MS = 8000;
  var POLL_INTERVAL_MS     = 4000;
  var POLL_MAX_ATTEMPTS    = 8;

  var _inFlight = new Map();
  var _cache    = new Map();
  var MAX_CACHE = 200;

  var _config = {
    apiKey:         '019d3d04-3146-7225-8729-311b2a7a76c9',
    visibility:     'private',
    requireConsent: false,
    tags:           ['qr-analyzer']
  };

  function configure(opts) {
    Object.keys(opts).forEach(function (k) { _config[k] = opts[k]; });
  }

  function analyze(data, classification) {
    if (!classification || classification.type !== 'URL') return Promise.resolve(null);

    var url;
    try { url = new URL(data).href; } catch (e) { return Promise.resolve(null); }

    var cached = _cache.get(url);
    if (cached && Date.now() - cached.ts < MAX_SCAN_AGE_MS) {
      return Promise.resolve(Object.assign({}, cached.result, { fromCache: true }));
    }

    if (_inFlight.has(url)) return _inFlight.get(url);

    var promise = _run(url).then(function (r) { _inFlight.delete(url); return r; },
                                 function (e) { _inFlight.delete(url); return null; });
    _inFlight.set(url, promise);
    return promise;
  }

  function _run(url) {
    return _searchExisting(url).then(function (existing) {
      if (existing) {
        var r = _mapResult(existing, true);
        _storeCache(url, r);
        return r;
      }
      if (_config.requireConsent) return null;
      return _submit(url).then(function (sub) {
        if (!sub || !sub.uuid) return null;
        return _pollResult(sub.uuid).then(function (scan) {
          if (!scan) return null;
          var r = _mapResult(scan, false);
          r.scanUrl    = 'https://urlscan.io/result/' + sub.uuid + '/';
          r.screenshot = 'https://urlscan.io/screenshots/' + sub.uuid + '.png';
          _storeCache(url, r);
          return r;
        });
      });
    }).catch(function (err) {
      console.warn('[URLScanAdapter] Error:', err.message);
      return null;
    });
  }

  function _searchExisting(url) {
    var q = encodeURIComponent('page.url:"' + url + '"');
    return _fetch(BASE + '/search/?q=' + q + '&size=1', 'GET').then(function (res) {
      if (!res.ok) return null;
      return res.json().then(function (data) {
        if (!data.results || !data.results.length) return null;
        var hit = data.results[0];
        var scanTime = new Date((hit.task && hit.task.time) || 0).getTime();
        if (Date.now() - scanTime > MAX_SCAN_AGE_MS) return null;
        return _fetch(RESULT_BASE + '/' + hit._id + '/', 'GET').then(function (r2) {
          return r2.ok ? r2.json() : null;
        });
      });
    }).catch(function () { return null; });
  }

  function _submit(url) {
    return _fetch(BASE + '/scan/', 'POST', { url: url, visibility: _config.visibility, tags: _config.tags })
      .then(function (res) {
        if (res.status === 429) { console.warn('[URLScanAdapter] Rate limited'); return null; }
        if (!res.ok) return null;
        return res.json();
      }).catch(function () { return null; });
  }

  function _pollResult(uuid) {
    return _sleep(POLL_INITIAL_WAIT_MS).then(function () {
      return _poll(uuid, 0);
    });
  }

  function _poll(uuid, attempt) {
    if (attempt >= POLL_MAX_ATTEMPTS) {
      console.warn('[URLScanAdapter] Poll timeout:', uuid);
      return Promise.resolve(null);
    }
    return _fetch(RESULT_BASE + '/' + uuid + '/', 'GET').then(function (res) {
      if (res.status === 404) return _sleep(POLL_INTERVAL_MS).then(function () { return _poll(uuid, attempt + 1); });
      if (res.status === 410) return null;
      if (res.ok) return res.json();
      return null;
    }).catch(function () { return null; });
  }

  function _mapResult(data, fromCache) {
    var overall    = (data && data.verdicts && data.verdicts.overall) || {};
    var malicious  = overall.malicious  || false;
    var score      = overall.score      || 0;
    var tags       = overall.tags       || [];
    var categories = overall.categories || [];
    var brands     = (data && data.verdicts && data.verdicts.urlscan && data.verdicts.urlscan.brands) || [];

    var verdict = malicious || score >= 70 ? 'malicious' : score >= 30 ? 'suspicious' : 'benign';

    var parts = [];
    if (malicious)         parts.push('URLScan flagged this URL as malicious');
    if (tags.length)       parts.push('Tags: ' + tags.join(', '));
    if (categories.length) parts.push('Categories: ' + categories.join(', '));
    if (brands.length)     parts.push('Impersonated brands: ' + brands.join(', '));
    if (!parts.length)     parts.push('No threats detected by URLScan.io');

    return {
      source:      'urlscan.io',
      verdict:     verdict,
      score:       score,
      tags:        tags,
      categories:  categories,
      brands:      brands,
      scanUrl:     (data && data.task && data.task.reportURL)     || null,
      screenshot:  (data && data.task && data.task.screenshotURL) || null,
      explanation: parts.join(' · '),
      fromCache:   fromCache
    };
  }

  function _fetch(url, method, body) {
    var opts = {
      method:  method,
      headers: { 'API-Key': _config.apiKey, 'Content-Type': 'application/json' }
    };
    if (body) opts.body = JSON.stringify(body);
    return fetch(url, opts);
  }

  function _sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function _storeCache(url, result) {
    if (_cache.size >= MAX_CACHE) _cache.delete(_cache.keys().next().value);
    _cache.set(url, { result: result, ts: Date.now() });
  }

  window.URLScanAdapter = { analyze: analyze, configure: configure };
}());
