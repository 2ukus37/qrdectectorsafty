// riskEngine.js - Security Risk Scoring Engine (0-100)
// Exposes: window.QRRiskEngine
(function () {
  'use strict';
  if (window.QRRiskEngine) return;

  var BANDS = {
    SAFE:      { label: 'SAFE',      min: 0,  max: 30,  color: '#22c55e', emoji: '✅' },
    SUSPICIOUS:{ label: 'SUSPICIOUS',min: 31, max: 70,  color: '#f59e0b', emoji: '⚠️' },
    HIGH_RISK: { label: 'HIGH RISK', min: 71, max: 100, color: '#ef4444', emoji: '🚨' }
  };

  var WEIGHTS = {
    IS_URL_SHORTENER:       30,
    IS_IP_BASED_URL:        25,
    NO_HTTPS:               15,
    SUSPICIOUS_TLD:         20,
    IDN_HOMOGRAPH:          35,
    EXCESSIVE_QUERY_PARAMS: 15,
    HIGH_PATH_ENTROPY:      20,
    DEEP_SUBDOMAIN:         15,
    HAS_PORT:               10,
    KNOWN_PHISHING_KEYWORD: 40,
    LONG_URL:               10,
    CRYPTO_ADDRESS:         20,
    DATA_URI:               25,
    CONTROL_CHARACTERS:     30,
    EXCESSIVE_LENGTH:       10
  };

  var PHISHING_KEYWORDS = [
    'login','signin','verify','account','secure','update','confirm',
    'banking','paypal','apple','microsoft','google','amazon','netflix',
    'password','credential','wallet','recover'
  ];

  var BLOCKLIST = new Set([
    'malware-test.com','phishing-example.net','evil-redirect.tk',
    'free-prize-winner.ml','login-verify-now.ga'
  ]);

  var _cache = new Map();
  var MAX_CACHE = 500;
  var _strictMode = false;

  function setStrictMode(enabled) {
    _strictMode = !!enabled;
    _cache.clear();
  }

  function isStrictMode() { return _strictMode; }

  function getBand(score) {
    if (score <= BANDS.SAFE.max)       return BANDS.SAFE;
    if (score <= BANDS.SUSPICIOUS.max) return BANDS.SUSPICIOUS;
    return BANDS.HIGH_RISK;
  }

  function analyze(data, classification, aiResult) {
    if (!data) return _build(0, 'TEXT', [], {}, null, null);

    var cacheKey = (_strictMode ? '1' : '0') + ':' + data;
    if (_cache.has(cacheKey)) return _cache.get(cacheKey);

    var type = (classification && classification.type) || 'UNKNOWN';
    var score = 0;
    var reasons = [];
    var factors = {};
    var tmp;

    switch (type) {
      case 'URL':
        tmp = _scoreURL(data, classification, score, reasons, factors);
        score = tmp[0]; reasons = tmp[1]; factors = tmp[2]; break;
      case 'CRYPTO':
        tmp = _scoreCrypto(classification, score, reasons, factors);
        score = tmp[0]; reasons = tmp[1]; factors = tmp[2]; break;
      case 'DATA_URI':
        tmp = _scoreDataURI(data, score, reasons, factors);
        score = tmp[0]; reasons = tmp[1]; factors = tmp[2]; break;
      case 'WIFI':
        tmp = _scoreWifi(classification, score, reasons, factors);
        score = tmp[0]; reasons = tmp[1]; factors = tmp[2]; break;
      case 'TEXT':
        tmp = _scoreText(data, score, reasons, factors);
        score = tmp[0]; reasons = tmp[1]; factors = tmp[2]; break;
      default:
        score = 5;
    }

    if (data.length > 500) {
      score += WEIGHTS.EXCESSIVE_LENGTH;
      reasons.push('Unusually long content (>500 characters)');
      factors.excessiveLength = true;
    }

    if ((data.match(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g) || []).length > 0) {
      score += WEIGHTS.CONTROL_CHARACTERS;
      reasons.push('Contains hidden control characters — possible obfuscation');
      factors.controlCharacters = true;
    }

    if (aiResult) {
      tmp = _mergeAI(aiResult, score, reasons, factors);
      score = tmp[0]; reasons = tmp[1]; factors = tmp[2];
    }

    if (_strictMode && score > 0) score = Math.min(100, score + 10);
    score = Math.min(100, Math.max(0, Math.round(score)));

    var result = _build(score, type, reasons, factors, classification, aiResult);
    if (_cache.size >= MAX_CACHE) _cache.delete(_cache.keys().next().value);
    _cache.set(cacheKey, result);
    return result;
  }

  function _scoreURL(data, cls, score, reasons, factors) {
    var f = cls && cls.metadata && cls.metadata.features;
    if (!f) return [score, reasons, factors];

    if (BLOCKLIST.has(f.hostname)) {
      score += 60;
      reasons.push('Domain "' + f.hostname + '" is on the known threat blocklist');
      factors.blocklisted = true;
    }
    if (f.isShortener) {
      score += WEIGHTS.IS_URL_SHORTENER;
      reasons.push('Uses URL shortener (' + f.hostname + ') — destination is hidden');
      factors.isShortener = true;
    }
    if (f.isIP) {
      score += WEIGHTS.IS_IP_BASED_URL;
      reasons.push('URL uses a raw IP address instead of a domain name');
      factors.isIP = true;
    }
    if (!f.isHTTPS) {
      score += WEIGHTS.NO_HTTPS;
      reasons.push('Connection is not encrypted (HTTP, not HTTPS)');
      factors.noHTTPS = true;
    }
    if (f.hasSuspiciousTLD) {
      score += WEIGHTS.SUSPICIOUS_TLD;
      reasons.push('Top-level domain ".' + f.tld + '" is commonly used in phishing');
      factors.suspiciousTLD = true;
    }
    if (f.hasIDN) {
      score += WEIGHTS.IDN_HOMOGRAPH;
      reasons.push('Domain contains non-ASCII characters — possible IDN homograph attack');
      factors.idnHomograph = true;
    }
    var maxP = window.QRAnalyzer ? window.QRAnalyzer.MAX_SAFE_QUERY_PARAMS : 5;
    if (f.queryParamCount > maxP) {
      score += WEIGHTS.EXCESSIVE_QUERY_PARAMS;
      reasons.push('URL has ' + f.queryParamCount + ' query parameters — may be obfuscating destination');
      factors.excessiveQueryParams = true;
    }
    var entropyT = window.QRAnalyzer ? window.QRAnalyzer.HIGH_ENTROPY_THRESHOLD : 4.2;
    if (f.pathEntropy > entropyT) {
      score += WEIGHTS.HIGH_PATH_ENTROPY;
      reasons.push('URL path appears randomized or obfuscated (high entropy)');
      factors.highEntropy = true;
    }
    if (f.subdomainDepth > 2) {
      score += WEIGHTS.DEEP_SUBDOMAIN;
      reasons.push('Unusually deep subdomain structure (' + f.subdomainDepth + ' levels)');
      factors.deepSubdomain = true;
    }
    if (f.hasPort) {
      score += WEIGHTS.HAS_PORT;
      reasons.push('URL specifies a non-standard port');
      factors.hasPort = true;
    }
    var lower = data.toLowerCase();
    var matched = PHISHING_KEYWORDS.filter(function (kw) { return lower.indexOf(kw) !== -1; });
    if (matched.length >= 2) {
      score += WEIGHTS.KNOWN_PHISHING_KEYWORD;
      reasons.push('URL contains phishing keywords: ' + matched.slice(0, 3).join(', '));
      factors.phishingKeywords = matched;
    }
    if (data.length > 200) {
      score += WEIGHTS.LONG_URL;
      reasons.push('URL is unusually long (>200 characters)');
      factors.longURL = true;
    }
    return [score, reasons, factors];
  }

  function _scoreCrypto(cls, score, reasons, factors) {
    score += WEIGHTS.CRYPTO_ADDRESS;
    var sub = (cls && cls.subtype) || 'crypto';
    reasons.push('Contains a ' + sub + ' cryptocurrency address — verify before sending funds');
    factors.cryptoAddress = true;
    return [score, reasons, factors];
  }

  function _scoreDataURI(data, score, reasons, factors) {
    score += WEIGHTS.DATA_URI;
    reasons.push('Contains an embedded data URI — could encode malicious content');
    factors.dataURI = true;
    if (data.indexOf('data:text/html') === 0 || data.indexOf('data:application/javascript') === 0) {
      score += 30;
      reasons.push('Data URI encodes HTML or JavaScript — high XSS risk');
      factors.executableDataURI = true;
    }
    return [score, reasons, factors];
  }

  function _scoreWifi(cls, score, reasons, factors) {
    var type = (cls && cls.subtype) || '';
    if (type === 'nopass' || type === '') {
      score += 15;
      reasons.push('WiFi network has no password — open network');
      factors.openWifi = true;
    }
    if (type.toUpperCase() === 'WEP') {
      score += 25;
      reasons.push('WiFi uses WEP encryption — obsolete and easily cracked');
      factors.wepEncryption = true;
    }
    return [score, reasons, factors];
  }

  function _scoreText(data, score, reasons, factors) {
    if (/https?:\/\/[^\s]+/i.test(data)) {
      score += 10;
      reasons.push('Text contains an embedded URL — inspect before visiting');
      factors.embeddedURL = true;
    }
    return [score, reasons, factors];
  }

  function _mergeAI(ai, score, reasons, factors) {
    if (!ai || ai.verdict === 'unknown') return [score, reasons, factors];
    factors.urlscan = { verdict: ai.verdict, score: ai.score };
    if (ai.verdict === 'malicious') {
      score += 50;
      reasons.push('URLScan.io: MALICIOUS — ' + ai.explanation);
      if (ai.brands && ai.brands.length) reasons.push('Impersonates: ' + ai.brands.join(', '));
    } else if (ai.verdict === 'suspicious') {
      score += 20;
      reasons.push('URLScan.io: SUSPICIOUS — ' + ai.explanation);
    } else if (ai.verdict === 'benign') {
      score = Math.max(0, score - 10);
      reasons.push('URLScan.io: No threats detected (score: ' + ai.score + '/100)');
    }
    if (ai.tags && ai.tags.length) factors.urlscanTags = ai.tags;
    return [score, reasons, factors];
  }

  function _build(score, type, reasons, factors, cls, ai) {
    var band = getBand(score);
    return {
      type:            type,
      riskScore:       score,
      verdict:         band.label,
      band:            band,
      reasons:         reasons.length > 0 ? reasons : ['No specific risk indicators detected'],
      recommendations: _recs(band.label, type, factors),
      factors:         factors,
      classification:  cls || null,
      urlscan:         ai  || null,
      analyzedAt:      Date.now()
    };
  }

  function _recs(verdict, type, factors) {
    var r = [];
    if (verdict === 'HIGH RISK') {
      r.push('Do not open this link or share personal information');
      if (factors.isShortener)  r.push('Use a URL expander to reveal the real destination');
      if (factors.idnHomograph) r.push('Domain may be visually spoofing a trusted site');
      if (factors.blocklisted)  r.push('This domain is known to be malicious — avoid entirely');
    } else if (verdict === 'SUSPICIOUS') {
      r.push('Proceed with caution — verify the source before interacting');
      if (factors.noHTTPS)       r.push('Avoid entering sensitive data on non-HTTPS pages');
      if (factors.cryptoAddress) r.push('Double-check the wallet address before sending funds');
    } else {
      if (type === 'URL')    r.push('Looks safe — still verify the domain matches what you expect');
      if (type === 'WIFI')   r.push('Only connect to WiFi networks you trust');
      if (type === 'CRYPTO') r.push('Always verify crypto addresses independently');
    }
    return r;
  }

  window.QRRiskEngine = {
    analyze:      analyze,
    getBand:      getBand,
    setStrictMode:setStrictMode,
    isStrictMode: isStrictMode,
    BANDS:        BANDS
  };
}());
