/**
 * app.js — QR Analyzer Web App Controller
 *
 * Handles:
 *   - File upload + drag-and-drop
 *   - Camera capture (getUserMedia)
 *   - QR decode via QRDecoderInstance (shared with extension)
 *   - Analysis via QRAnalyzer + QRRiskEngine (shared modules)
 *   - Rendering results with risk UI
 *
 * No framework dependencies — vanilla JS only.
 */

(function () {
  'use strict';

  // ── DOM refs ──────────────────────────────────────────────────────────────
  const dropZone      = document.getElementById('dropZone');
  const fileInput     = document.getElementById('fileInput');
  const uploadBtn     = document.getElementById('uploadBtn');
  const cameraBtn     = document.getElementById('cameraBtn');
  const captureBtn    = document.getElementById('captureBtn');
  const stopCameraBtn = document.getElementById('stopCameraBtn');
  const cameraContainer = document.getElementById('cameraContainer');
  const cameraVideo   = document.getElementById('cameraVideo');
  const previewCanvas = document.getElementById('previewCanvas');
  const resultsPlaceholder = document.getElementById('resultsPlaceholder');
  const resultsList   = document.getElementById('resultsList');
  const strictToggle  = document.getElementById('strictModeToggle');

  let cameraStream = null;

  // ── Strict mode ───────────────────────────────────────────────────────────
  strictToggle.addEventListener('change', () => {
    if (window.QRRiskEngine) {
      window.QRRiskEngine.setStrictMode(strictToggle.checked);
    }
  });

  // ── Upload ────────────────────────────────────────────────────────────────
  uploadBtn.addEventListener('click', (e) => { e.stopPropagation(); fileInput.click(); });
  fileInput.addEventListener('change', () => {
    if (fileInput.files[0]) processFile(fileInput.files[0]);
  });

  dropZone.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') fileInput.click(); });

  dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('drag-over'); });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith('image/')) processFile(file);
  });

  // ── Camera ────────────────────────────────────────────────────────────────
  cameraBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      cameraVideo.srcObject = cameraStream;
      cameraContainer.classList.remove('hidden');
      dropZone.classList.add('hidden');
    } catch (err) {
      alert('Camera access denied or unavailable: ' + err.message);
    }
  });

  captureBtn.addEventListener('click', () => {
    previewCanvas.width  = cameraVideo.videoWidth;
    previewCanvas.height = cameraVideo.videoHeight;
    const ctx = previewCanvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(cameraVideo, 0, 0);
    stopCamera();
    const imageData = ctx.getImageData(0, 0, previewCanvas.width, previewCanvas.height);
    analyzeImageData(imageData);
  });

  stopCameraBtn.addEventListener('click', () => {
    stopCamera();
    dropZone.classList.remove('hidden');
  });

  function stopCamera() {
    if (cameraStream) { cameraStream.getTracks().forEach(t => t.stop()); cameraStream = null; }
    cameraContainer.classList.add('hidden');
    dropZone.classList.remove('hidden');
  }

  // ── File Processing ───────────────────────────────────────────────────────
  function processFile(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        previewCanvas.width  = img.naturalWidth;
        previewCanvas.height = img.naturalHeight;
        const ctx = previewCanvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, previewCanvas.width, previewCanvas.height);
        analyzeImageData(imageData);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  // ── Core Analysis ─────────────────────────────────────────────────────────
  function analyzeImageData(imageData) {
    showScanning();

    // Yield to browser to render the spinner before heavy decode work
    setTimeout(async () => {
      try {
        if (!window.QRDecoderInstance) { showError('QR decoder not loaded.'); return; }

        // decode() may return a Promise when ZXing fallback is used
        const result = await Promise.resolve(window.QRDecoderInstance.decode(imageData));

        if (!result) {
          showNoResult();
          return;
        }

        const classification = window.QRAnalyzer
          ? window.QRAnalyzer.classify(result.data)
          : { type: 'UNKNOWN', subtype: null, metadata: {} };

        // Local risk score first — show immediately
        const risk = window.QRRiskEngine
          ? window.QRRiskEngine.analyze(result.data, classification, null)
          : null;

        const detection = { data: result.data, classification, risk, urlscan: null };
        showResults([detection]);

        // Async URLScan enrichment — update card when result arrives
        if (window.URLScanAdapter && classification && classification.type === 'URL') {
          window.URLScanAdapter.analyze(result.data, classification)
            .then(aiResult => {
              if (!aiResult) return;
              const enrichedRisk = window.QRRiskEngine
                ? window.QRRiskEngine.analyze(result.data, classification, aiResult)
                : risk;
              detection.risk    = enrichedRisk;
              detection.urlscan = aiResult;
              // Replace the card with enriched version
              resultsList.innerHTML = '';
              resultsList.appendChild(buildCard(detection));
            })
            .catch(() => {});
        }

      } catch (err) {
        showError('Analysis failed: ' + err.message);
      }
    }, 30);
  }

  // ── UI Rendering ──────────────────────────────────────────────────────────
  function showScanning() {
    resultsPlaceholder.classList.add('hidden');
    resultsList.classList.add('hidden');
    resultsList.innerHTML = '';

    const indicator = document.createElement('div');
    indicator.className = 'scanning-indicator';
    indicator.id = 'scanningIndicator';
    indicator.innerHTML = `<div class="spinner"></div><span>Analyzing QR code…</span>`;
    resultsList.appendChild(indicator);
    resultsList.classList.remove('hidden');
  }

  function showNoResult() {
    resultsList.innerHTML = '';
    const msg = document.createElement('div');
    msg.className = 'results-placeholder';
    msg.innerHTML = `
      <svg viewBox="0 0 24 24" width="36" height="36" fill="currentColor" style="color:#f59e0b">
        <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/>
      </svg>
      <p>No QR code found in this image. Try a clearer or higher-resolution image.</p>
    `;
    resultsList.appendChild(msg);
  }

  function showError(msg) {
    resultsList.innerHTML = '';
    const el = document.createElement('div');
    el.className = 'results-placeholder';
    el.style.color = '#ef4444';
    el.textContent = msg;
    resultsList.appendChild(el);
  }

  function showResults(detections) {
    resultsList.innerHTML = '';
    resultsList.classList.remove('hidden');
    resultsPlaceholder.classList.add('hidden');
    detections.forEach(d => resultsList.appendChild(buildCard(d)));
  }

  function buildCard(detection) {
    const { data, classification: cls, risk } = detection;
    const score   = risk?.riskScore ?? 0;
    const verdict = risk?.verdict   ?? 'SAFE';
    const band    = window.QRRiskEngine ? window.QRRiskEngine.getBand(score) : { color: '#22c55e', emoji: '✅', label: 'SAFE' };
    const isURL   = cls?.type === 'URL';

    const card = document.createElement('div');
    card.className = 'result-card';

    // Header
    const header = document.createElement('div');
    header.className = 'result-card-header';

    const typeEl = document.createElement('div');
    typeEl.className = 'result-type';
    typeEl.textContent = _typeLabel(cls);

    const pill = document.createElement('span');
    pill.className = 'risk-pill';
    pill.style.background = band.color;
    pill.textContent = `${band.emoji} ${verdict} · ${score}/100`;

    header.appendChild(typeEl);
    header.appendChild(pill);

    // Risk meter
    const meter = document.createElement('div');
    meter.className = 'risk-meter';
    const fill = document.createElement('div');
    fill.className = 'risk-meter-fill';
    fill.style.width = `${score}%`;
    fill.style.background = band.color;
    meter.appendChild(fill);

    // Data preview (textContent — never innerHTML with raw data)
    const dataEl = document.createElement('div');
    dataEl.className = 'result-data';
    dataEl.textContent = data;

    // Accordion
    const accordion = buildAccordion(risk?.reasons || [], risk?.recommendations || []);

    // Actions
    const actions = document.createElement('div');
    actions.className = 'result-actions';

    if (isURL) {
      const openBtn = _btn('Open Safely', 'btn-primary btn-sm', () => {
        if (verdict === 'HIGH RISK') {
          if (!confirm('HIGH RISK (score: ' + score + ')\n\n' + (risk && risk.reasons ? risk.reasons.join('\n') : '') + '\n\nOpen anyway?')) return;
        }
        window.open(data, '_blank', 'noopener,noreferrer');
      });
      actions.appendChild(openBtn);
    }

    const copyBtn = _btn('Copy', 'btn-secondary btn-sm', () => {
      navigator.clipboard.writeText(data).catch(() => {});
    });

    actions.appendChild(copyBtn);

    // URLScan.io result section
    if (detection.urlscan) {
      const usSection = document.createElement('div');
      usSection.className = 'urlscan-result';
      const usColor = detection.urlscan.verdict === 'malicious' ? '#ef4444'
                    : detection.urlscan.verdict === 'suspicious' ? '#f59e0b'
                    : '#22c55e';
      const usHeader = document.createElement('div');
      usHeader.className = 'urlscan-header';
      usHeader.style.color = usColor;
      usHeader.textContent = 'URLScan.io: ' + detection.urlscan.verdict.toUpperCase()
        + ' (score: ' + detection.urlscan.score + '/100)';

      const usDetail = document.createElement('div');
      usDetail.className = 'urlscan-detail';
      usDetail.textContent = detection.urlscan.explanation;

      usSection.appendChild(usHeader);
      usSection.appendChild(usDetail);

      if (detection.urlscan.scanUrl) {
        const usLink = document.createElement('a');
        usLink.href = detection.urlscan.scanUrl;
        usLink.target = '_blank';
        usLink.rel = 'noopener noreferrer';
        usLink.className = 'urlscan-link';
        usLink.textContent = 'View full URLScan report';
        usSection.appendChild(usLink);
      }

      card.appendChild(usSection);
    } else if (isURL) {
      const pending = document.createElement('div');
      pending.className = 'urlscan-pending';
      pending.textContent = 'URLScan.io analysis in progress...';
      card.appendChild(pending);
    }

    card.appendChild(header);
    card.appendChild(meter);
    card.appendChild(dataEl);
    card.appendChild(accordion);
    card.appendChild(actions);
    return card;
  }

  function buildAccordion(reasons, recommendations) {
    const wrapper = document.createElement('div');

    const toggle = document.createElement('button');
    toggle.className = 'result-accordion-toggle';
    toggle.innerHTML = `
      <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg>
      Why? (${reasons.length} factor${reasons.length !== 1 ? 's' : ''})
    `;

    const body = document.createElement('div');
    body.className = 'result-accordion-body';

    if (reasons.length > 0) {
      const ul = document.createElement('ul');
      ul.className = 'reasons-list';
      reasons.forEach(r => { const li = document.createElement('li'); li.textContent = r; ul.appendChild(li); });
      body.appendChild(ul);
    }

    if (recommendations.length > 0) {
      const h = document.createElement('div');
      h.className = 'rec-heading';
      h.textContent = 'Recommendations:';
      body.appendChild(h);
      const ul = document.createElement('ul');
      ul.className = 'rec-list';
      recommendations.forEach(r => { const li = document.createElement('li'); li.textContent = r; ul.appendChild(li); });
      body.appendChild(ul);
    }

    toggle.addEventListener('click', () => body.classList.toggle('open'));

    wrapper.appendChild(toggle);
    wrapper.appendChild(body);
    return wrapper;
  }

  // ── Helpers ───────────────────────────────────────────────────────────────
  function _typeLabel(cls) {
    if (!cls) return '❓ Unknown';
    const icons = {
      URL:'🔗', EMAIL:'📧', PHONE:'📞', SMS:'💬', WIFI:'📶',
      GEO:'📍', VCARD:'👤', VEVENT:'📅', CRYPTO:'₿', DATA_URI:'📦',
      TEXT:'📝', UNKNOWN:'❓',
    };
    const sub = cls.subtype ? ` · ${cls.subtype}` : '';
    return `${icons[cls.type] || '❓'} ${cls.type}${sub}`;
  }

  function _btn(label, classes, onClick) {
    const btn = document.createElement('button');
    btn.className = `btn ${classes}`;
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    return btn;
  }

})();
