// analyzer.js - QR Content Classification Engine
// Exposes: window.QRAnalyzer
(function () {
  'use strict';
  if (window.QRAnalyzer) return;

  var PATTERNS = {
    url:           /^https?:\/\//i,
    urlLoose:      /^(https?|ftp):\/\/[^\s/$.?#].[^\s]*/i,
    email:         /^mailto:|^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/i,
    phone:         /^tel:|^\+?[\d\s\-().]{7,20}$/,
    sms:           /^smsto?:/i,
    wifi:          /^WIFI:/i,
    geo:           /^geo:/i,
    vcard:         /^BEGIN:VCARD/i,
    vevent:        /^BEGIN:VEVENT/i,
    bitcoin:       /^(bitcoin|btc):[13][a-km-zA-HJ-NP-Z1-9]{25,34}/i,
    ethereum:      /^(ethereum:|0x)[a-fA-F0-9]{40}/i,
    cryptoGeneric: /^(litecoin|dogecoin|monero|ripple|stellar):/i,
    ipv4Url:       /^https?:\/\/(\d{1,3}\.){3}\d{1,3}/i,
    dataUri:       /^data:/i
  };

  var URL_SHORTENERS = new Set([
    'bit.ly','tinyurl.com','t.co','goo.gl','ow.ly','buff.ly','dlvr.it',
    'short.link','rb.gy','cutt.ly','is.gd','v.gd','tiny.cc','lnkd.in',
    'adf.ly','bc.vc','shorte.st','clk.sh','linktr.ee','snip.ly',
    'bl.ink','rebrand.ly','smarturl.it','yourls.org','po.st'
  ]);

  var SUSPICIOUS_TLDS = new Set([
    'tk','ml','ga','cf','gq','xyz','top','club','online','site',
    'website','space','fun','icu','buzz','click','link','live'
  ]);

  var IDN_REGEX = /[^\x00-\x7F]/;
  var MAX_SAFE_QUERY_PARAMS = 5;
  var HIGH_ENTROPY_THRESHOLD = 4.2;

  function classify(data) {
    if (!data || typeof data !== 'string') {
      return { type: 'UNKNOWN', subtype: null, metadata: {} };
    }
    var t = data.trim();
    if (PATTERNS.wifi.test(t))          return _classifyWifi(t);
    if (PATTERNS.vcard.test(t))         return { type: 'VCARD',    subtype: null, metadata: { raw: t } };
    if (PATTERNS.vevent.test(t))        return { type: 'VEVENT',   subtype: null, metadata: { raw: t } };
    if (PATTERNS.geo.test(t))           return _classifyGeo(t);
    if (PATTERNS.sms.test(t))           return { type: 'SMS',      subtype: null, metadata: { raw: t } };
    if (PATTERNS.email.test(t))         return { type: 'EMAIL',    subtype: null, metadata: { address: t.replace(/^mailto:/i, '') } };
    if (PATTERNS.phone.test(t))         return { type: 'PHONE',    subtype: null, metadata: { number: t.replace(/^tel:/i, '') } };
    if (PATTERNS.bitcoin.test(t))       return { type: 'CRYPTO',   subtype: 'BITCOIN',  metadata: { address: t } };
    if (PATTERNS.ethereum.test(t))      return { type: 'CRYPTO',   subtype: 'ETHEREUM', metadata: { address: t } };
    if (PATTERNS.cryptoGeneric.test(t)) return { type: 'CRYPTO',   subtype: 'OTHER',    metadata: { address: t } };
    if (PATTERNS.dataUri.test(t))       return { type: 'DATA_URI', subtype: null, metadata: {} };
    if (PATTERNS.urlLoose.test(t))      return _classifyURL(t);
    return { type: 'TEXT', subtype: null, metadata: { text: t } };
  }

  function extractURLFeatures(url) {
    try {
      var parsed = new URL(url);
      var hostname = parsed.hostname.toLowerCase();
      var tld = hostname.split('.').pop();
      var queryParams = Array.from(parsed.searchParams.entries());
      return {
        hostname:         hostname,
        tld:              tld,
        protocol:         parsed.protocol,
        pathSegments:     parsed.pathname.split('/').filter(Boolean),
        queryParams:      queryParams,
        queryParamCount:  queryParams.length,
        isIP:             PATTERNS.ipv4Url.test(url),
        isShortener:      URL_SHORTENERS.has(hostname),
        hasIDN:           IDN_REGEX.test(hostname),
        hasSuspiciousTLD: SUSPICIOUS_TLDS.has(tld),
        pathEntropy:      _shannonEntropy(parsed.pathname),
        subdomainDepth:   hostname.split('.').length - 2,
        hasPort:          !!parsed.port,
        isHTTPS:          parsed.protocol === 'https:',
        fullPath:         parsed.pathname + parsed.search
      };
    } catch (e) {
      return null;
    }
  }

  function _classifyURL(raw) {
    var f = extractURLFeatures(raw);
    return {
      type: 'URL',
      subtype: f && f.isShortener ? 'SHORTENED' : f && f.isIP ? 'IP_BASED' : 'STANDARD',
      metadata: { url: raw, features: f }
    };
  }

  function _classifyWifi(raw) {
    var ssid   = (raw.match(/S:([^;]+)/) || [])[1] || '';
    var type   = (raw.match(/T:([^;]+)/) || [])[1] || 'WPA';
    var hidden = raw.indexOf('H:true') !== -1;
    return { type: 'WIFI', subtype: type, metadata: { ssid: ssid, hidden: hidden } };
  }

  function _classifyGeo(raw) {
    var coords = raw.replace('geo:', '').split(',');
    return {
      type: 'GEO',
      subtype: null,
      metadata: { lat: coords[0], lon: coords[1], alt: coords[2] || null }
    };
  }

  function _shannonEntropy(str) {
    if (!str || str.length === 0) return 0;
    var freq = {};
    var i, ch;
    for (i = 0; i < str.length; i++) {
      ch = str[i];
      freq[ch] = (freq[ch] || 0) + 1;
    }
    var len = str.length;
    var entropy = 0;
    var keys = Object.keys(freq);
    for (i = 0; i < keys.length; i++) {
      var p = freq[keys[i]] / len;
      entropy -= p * Math.log2(p);
    }
    return entropy;
  }

  var _aiAdapter = null;

  function setAIAdapter(adapter) {
    if (!adapter || typeof adapter.analyze !== 'function') {
      throw new Error('AI adapter must implement analyze()');
    }
    _aiAdapter = adapter;
  }

  function runAIAnalysis(data, classification) {
    if (!_aiAdapter) return Promise.resolve(null);
    return Promise.resolve(_aiAdapter.analyze(data, classification)).catch(function (e) {
      console.warn('[QRAnalyzer] AI adapter error:', e.message);
      return null;
    });
  }

  window.QRAnalyzer = {
    classify:               classify,
    extractURLFeatures:     extractURLFeatures,
    setAIAdapter:           setAIAdapter,
    runAIAnalysis:          runAIAnalysis,
    URL_SHORTENERS:         URL_SHORTENERS,
    SUSPICIOUS_TLDS:        SUSPICIOUS_TLDS,
    HIGH_ENTROPY_THRESHOLD: HIGH_ENTROPY_THRESHOLD,
    MAX_SAFE_QUERY_PARAMS:  MAX_SAFE_QUERY_PARAMS
  };

}());