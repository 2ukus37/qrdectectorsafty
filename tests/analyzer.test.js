/**
 * tests/analyzer.test.js
 *
 * Example test cases for QRAnalyzer + QRRiskEngine.
 * Run in any browser console or Node environment that loads the modules.
 *
 * Format: { input, expectedType, expectedVerdict, description }
 */

const TEST_CASES = [
  // ── SAFE URLs ──────────────────────────────────────────────────────────
  {
    input: 'https://www.google.com',
    expectedType: 'URL',
    expectedVerdict: 'SAFE',
    description: 'Plain HTTPS URL — should be safe',
  },
  {
    input: 'https://github.com/user/repo',
    expectedType: 'URL',
    expectedVerdict: 'SAFE',
    description: 'GitHub URL — should be safe',
  },

  // ── SUSPICIOUS URLs ────────────────────────────────────────────────────
  {
    input: 'http://bit.ly/3xAbc12',
    expectedType: 'URL',
    expectedVerdict: 'SUSPICIOUS',
    description: 'URL shortener (bit.ly) — suspicious',
  },
  {
    input: 'http://example.com/login?user=admin&token=abc&redirect=evil.com&ref=1&src=2&extra=3',
    expectedType: 'URL',
    expectedVerdict: 'SUSPICIOUS',
    description: 'Excessive query params + HTTP — suspicious',
  },
  {
    input: 'https://free-prize.xyz/claim',
    expectedType: 'URL',
    expectedVerdict: 'SUSPICIOUS',
    description: 'Suspicious TLD (.xyz) — suspicious',
  },

  // ── HIGH RISK URLs ─────────────────────────────────────────────────────
  {
    input: 'http://192.168.1.1/login?verify=account&password=reset',
    expectedType: 'URL',
    expectedVerdict: 'HIGH RISK',
    description: 'IP-based URL + HTTP + phishing keywords — high risk',
  },
  {
    input: 'http://paypal-secure-login.tk/verify/account/confirm',
    expectedType: 'URL',
    expectedVerdict: 'HIGH RISK',
    description: 'Phishing keywords + suspicious TLD + HTTP — high risk',
  },
  {
    input: 'https://аpple.com/signin',  // Cyrillic 'а' in domain
    expectedType: 'URL',
    expectedVerdict: 'HIGH RISK',
    description: 'IDN homograph attack (Cyrillic а in apple.com) — high risk',
  },

  // ── Non-URL types ──────────────────────────────────────────────────────
  {
    input: 'mailto:user@example.com',
    expectedType: 'EMAIL',
    expectedVerdict: 'SAFE',
    description: 'Email address — safe',
  },
  {
    input: 'WIFI:T:WPA;S:MyNetwork;P:password123;;',
    expectedType: 'WIFI',
    expectedVerdict: 'SAFE',
    description: 'WPA WiFi — safe',
  },
  {
    input: 'WIFI:T:WEP;S:OldNet;P:abc;;',
    expectedType: 'WIFI',
    expectedVerdict: 'SUSPICIOUS',
    description: 'WEP WiFi — suspicious (deprecated encryption)',
  },
  {
    input: 'bitcoin:1A1zP1eP5QGefi2DMPTfTL5SLmv7Divf Na',
    expectedType: 'CRYPTO',
    expectedVerdict: 'SUSPICIOUS',
    description: 'Bitcoin address — suspicious (verify before sending)',
  },
  {
    input: 'data:text/html,<script>alert(1)</script>',
    expectedType: 'DATA_URI',
    expectedVerdict: 'HIGH RISK',
    description: 'HTML data URI with script — high risk',
  },
  {
    input: 'Hello, this is plain text',
    expectedType: 'TEXT',
    expectedVerdict: 'SAFE',
    description: 'Plain text — safe',
  },
  {
    input: 'geo:37.7749,-122.4194',
    expectedType: 'GEO',
    expectedVerdict: 'SAFE',
    description: 'Geo coordinates — safe',
  },
];

// ── Simple test runner ─────────────────────────────────────────────────────
function runTests() {
  if (!window.QRAnalyzer || !window.QRRiskEngine) {
    console.error('Modules not loaded. Include analyzer.js and riskEngine.js first.');
    return;
  }

  let passed = 0;
  let failed = 0;

  console.group('QR Analyzer Test Suite');

  TEST_CASES.forEach((tc, i) => {
    const cls  = QRAnalyzer.classify(tc.input);
    const risk = QRRiskEngine.analyze(tc.input, cls);

    const typeOk    = cls.type    === tc.expectedType;
    const verdictOk = risk.verdict === tc.expectedVerdict;
    const ok = typeOk && verdictOk;

    if (ok) {
      passed++;
      console.log(`✅ [${i+1}] ${tc.description}`);
    } else {
      failed++;
      console.warn(`❌ [${i+1}] ${tc.description}`);
      if (!typeOk)    console.warn(`   Type:    expected "${tc.expectedType}", got "${cls.type}"`);
      if (!verdictOk) console.warn(`   Verdict: expected "${tc.expectedVerdict}", got "${risk.verdict}" (score: ${risk.riskScore})`);
      console.warn(`   Reasons:`, risk.reasons);
    }
  });

  console.log(`\nResults: ${passed}/${TEST_CASES.length} passed, ${failed} failed`);
  console.groupEnd();
}

// Auto-run if in browser
if (typeof window !== 'undefined') {
  window.addEventListener('load', () => {
    // Small delay to ensure modules are initialized
    setTimeout(runTests, 200);
  });
}
