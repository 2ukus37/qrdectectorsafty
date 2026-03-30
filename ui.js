if (typeof window.QRUIInstance === 'undefined') {

/**
 * ui.js — Intelligent QR Analyzer UI
 *
 * Responsibilities:
 *   - Render risk-aware panel with color-coded verdicts
 *   - Show expandable "Why is this risky?" explanations
 *   - Provide safe-open, copy, locate, and report actions
 *   - Support strict mode toggle
 *   - Sanitize ALL decoded data before rendering (no innerHTML with raw QR data)
 */

class QRUI {
  constructor() {
    this.container        = null;
    this.floatingButton   = null;
    this.panel            = null;
    this.highlights       = new Map();
    this.isPanelOpen      = false;
    this.highlightsEnabled= false;
  }

  // ─── Bootstrap ────────────────────────────────────────────────────────────

  init() {
    this._createContainer();
    this._createFloatingButton();
    this._createPanel();
    this._setupEventListeners();
  }

  _createContainer() {
    this.container = document.createElement('div');
    this.container.id = 'qr-detector-container';
    this.container.setAttribute('data-qr-detector', 'true');
    document.body.appendChild(this.container);
  }

  _createFloatingButton() {
    this.floatingButton = document.createElement('button');
    this.floatingButton.id = 'qr-detector-fab';
    this.floatingButton.className = 'qr-detector-fab qr-detector-hidden';
    this.floatingButton.title = 'QR Analyzer';
    this.floatingButton.innerHTML = `
      <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true">
        <path d="M3 11h8V3H3v8zm2-6h4v4H5V5zm8-2v8h8V3h-8zm6 6h-4V5h4v4zM3 21h8v-8H3v8zm2-6h4v4H5v-4zm13 2h-2v2h2v2h-2v-2h-2v2h-2v-2h2v-2h-2v-2h2v2h2v-2h2v2zm0 2v2h2v-2h-2zm0-6h2v2h-2v-2z"/>
      </svg>
      <span class="qr-detector-badge" aria-label="QR codes found">0</span>
    `;
    this.container.appendChild(this.floatingButton);
  }

  _createPanel() {
    this.panel = document.createElement('div');
    this.panel.id = 'qr-detector-panel';
    this.panel.className = 'qr-detector-panel qr-detector-hidden';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-label', 'QR Code Analyzer');
    this.panel.innerHTML = `
      <div class="qr-detector-panel-header">
        <span class="qr-panel-title">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" style="vertical-align:middle;margin-right:6px">
            <path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z"/>
          </svg>
          QR Analyzer
        </span>
        <div class="qr-detector-panel-actions">
          <button class="qr-detector-strict-toggle" title="Toggle Strict Mode" aria-pressed="false">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg>
          </button>
          <button class="qr-detector-rescan" title="Rescan Page" aria-label="Rescan page for QR codes">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/></svg>
          </button>
          <button class="qr-detector-toggle-highlights" title="Toggle Highlights" aria-pressed="false">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/></svg>
          </button>
          <button class="qr-detector-close" title="Close" aria-label="Close panel">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
          </button>
        </div>
      </div>
      <div class="qr-strict-banner qr-detector-hidden">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg>
        Strict Mode Active
      </div>
      <div class="qr-detector-panel-content">
        <div class="qr-detector-empty">No QR codes detected yet. Click 🔄 to scan.</div>
      </div>
    `;
    this.container.appendChild(this.panel);
  }

  // ─── Event Wiring ─────────────────────────────────────────────────────────

  _setupEventListeners() {
    this.floatingButton.addEventListener('click', () => this._togglePanel());
    this.panel.querySelector('.qr-detector-close').addEventListener('click', () => this._closePanel());
    this.panel.querySelector('.qr-detector-rescan').addEventListener('click', () => this._triggerRescan());
    this.panel.querySelector('.qr-detector-toggle-highlights').addEventListener('click', () => this._toggleHighlights());
    this.panel.querySelector('.qr-detector-strict-toggle').addEventListener('click', () => this._toggleStrictMode());

    window.addEventListener('qr-detected', (e) => this._onQRDetected(e.detail));
    window.addEventListener('qr-cleared',  () => this._onQRCleared());
    window.addEventListener('qr-enriched', (e) => this._onQREnriched(e.detail));

    // Listen for TOGGLE_UI from background.js (extension icon click)
    try {
      if (window.__qrContextValid && window.__qrContextValid()) {
        chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
          try {
            if (message.type === 'TOGGLE_UI') { this._togglePanel(); sendResponse({ success: true }); }
          } catch { }
          return true;
        });
      }
    } catch { }

    // Close panel on outside click
    document.addEventListener('click', (e) => {
      if (this.isPanelOpen && !this.panel.contains(e.target) && !this.floatingButton.contains(e.target)) {
        this._closePanel();
      }
    });
  }

  // ─── QR Event Handlers ────────────────────────────────────────────────────

  _onQRDetected(detection) {
    if (!detection) return;
    this._showFAB();
    this._updateBadge();
    this._addToPanel(detection);
    if (this.highlightsEnabled) this._highlightElement(detection);
  }

  _onQRCleared() {
    this._clearHighlights();
    this._clearPanel();
    this._hideFAB();
  }

  /**
   * Called when URLScan.io enrichment completes for an existing detection.
   * Finds the item in the panel and replaces it with the updated risk data.
   */
  _onQREnriched(detection) {
    if (!detection) return;
    // Update badge color in case risk level changed
    this._updateBadge();
    // Replace the panel item if panel is open
    const content = this.panel.querySelector('.qr-detector-panel-content');
    if (!content) return;
    const existing = content.querySelector('[data-id="' + detection.id + '"]');
    if (existing) {
      const updated = this._buildItem(detection);
      existing.replaceWith(updated);
    }
    // Update highlight border color
    const highlight = this.highlights.get(detection.id);
    if (highlight && detection.risk && window.QRRiskEngine) {
      const band = window.QRRiskEngine.getBand(detection.risk.riskScore);
      highlight.style.borderColor = band.color;
      const label = highlight.querySelector('.qr-highlight-label');
      if (label) {
        label.textContent = band.emoji + ' ' + band.label;
        label.style.background = band.color;
      }
    }
  }

  // ─── FAB ──────────────────────────────────────────────────────────────────

  _showFAB() {
    this.floatingButton.classList.remove('qr-detector-hidden');
    this.floatingButton.classList.add('qr-detector-visible');
  }

  _hideFAB() {
    this.floatingButton.classList.remove('qr-detector-visible');
    this.floatingButton.classList.add('qr-detector-hidden');
  }

  _updateBadge() {
    const scanner = window.QRScannerInstance;
    if (!scanner) return;
    const count = scanner.getDetectedCodes().length;
    const badge = this.floatingButton.querySelector('.qr-detector-badge');
    badge.textContent = count;
    badge.style.display = count > 0 ? 'flex' : 'none';

    // Color the FAB based on highest risk found
    const codes = scanner.getDetectedCodes();
    const maxScore = codes.reduce((m, c) => Math.max(m, c.risk?.riskScore || 0), 0);
    const band = window.QRRiskEngine ? window.QRRiskEngine.getBand(maxScore) : null;
    if (band) {
      this.floatingButton.style.background = this._riskGradient(band.label);
    }
  }

  _riskGradient(verdict) {
    if (verdict === 'HIGH RISK')  return 'linear-gradient(135deg,#ef4444,#b91c1c)';
    if (verdict === 'SUSPICIOUS') return 'linear-gradient(135deg,#f59e0b,#d97706)';
    return 'linear-gradient(135deg,#667eea,#764ba2)';
  }

  // ─── Panel ────────────────────────────────────────────────────────────────

  _togglePanel() { this.isPanelOpen ? this._closePanel() : this._openPanel(); }

  _openPanel() {
    this.panel.classList.remove('qr-detector-hidden');
    this.panel.classList.add('qr-detector-visible');
    this.isPanelOpen = true;
    this._refreshPanel();
  }

  _closePanel() {
    this.panel.classList.remove('qr-detector-visible');
    this.panel.classList.add('qr-detector-hidden');
    this.isPanelOpen = false;
  }

  _addToPanel(detection) {
    const content = this.panel.querySelector('.qr-detector-panel-content');
    if (!content) return;
    const empty = content.querySelector('.qr-detector-empty');
    if (empty) empty.remove();
    // Avoid duplicate entries
    if (content.querySelector(`[data-id="${detection.id}"]`)) return;
    content.appendChild(this._buildItem(detection));
  }

  _refreshPanel() {
    const scanner = window.QRScannerInstance;
    const content = this.panel.querySelector('.qr-detector-panel-content');
    content.innerHTML = '';
    if (!scanner) return;
    const codes = scanner.getDetectedCodes();
    if (codes.length === 0) {
      content.innerHTML = '<div class="qr-detector-empty">No QR codes detected yet</div>';
      return;
    }
    codes.forEach(d => content.appendChild(this._buildItem(d)));
  }

  _clearPanel() {
    const content = this.panel.querySelector('.qr-detector-panel-content');
    content.innerHTML = '<div class="qr-detector-empty">No QR codes detected yet. Click 🔄 to scan.</div>';
  }

  // ─── Panel Item Builder ───────────────────────────────────────────────────

  _buildItem(detection) {
    const risk  = detection.risk;
    const cls   = detection.classification;
    const score = risk?.riskScore ?? 0;
    const verdict = risk?.verdict ?? 'SAFE';
    const band  = window.QRRiskEngine ? window.QRRiskEngine.getBand(score) : { color: '#22c55e', emoji: '✅' };
    const isURL = cls?.type === 'URL';
    const typeLabel = this._typeLabel(cls);

    const item = document.createElement('div');
    item.className = `qr-detector-item qr-risk-${verdict.replace(' ', '-').toLowerCase()}`;
    item.dataset.id = detection.id;

    // ── Risk badge ──
    const riskBadge = document.createElement('div');
    riskBadge.className = 'qr-risk-badge';
    riskBadge.style.background = band.color;
    riskBadge.textContent = `${band.emoji} ${verdict} · ${score}`;

    // ── Type + source ──
    const typeEl = document.createElement('div');
    typeEl.className = 'qr-detector-item-type';
    typeEl.textContent = `${typeLabel}`;
    const srcSpan = document.createElement('span');
    srcSpan.className = 'qr-detector-item-source';
    srcSpan.textContent = ` (${detection.source})`;
    typeEl.appendChild(srcSpan);

    // ── Data preview (sanitized via textContent — never innerHTML) ──
    const dataEl = document.createElement('div');
    dataEl.className = 'qr-detector-item-data';
    dataEl.title = detection.data;
    dataEl.textContent = this._truncate(detection.data, 80);

    // ── Reasons accordion ──
    const reasons = risk?.reasons || [];
    const accordion = this._buildAccordion(reasons, risk?.recommendations || []);

    // ── Actions ──
    const actions = document.createElement('div');
    actions.className = 'qr-detector-item-actions';

    if (isURL) {
      const openBtn = this._btn('Open Safely', '#22c55e',
        `<path d="M19 19H5V5h7V3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/>`
      );
      openBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (verdict === 'HIGH RISK') {
          if (!confirm(`⚠️ This URL is rated HIGH RISK (score: ${score}).\n\nReasons:\n${reasons.join('\n')}\n\nOpen anyway?`)) return;
        }
        window.open(detection.data, '_blank', 'noopener,noreferrer');
      });
      actions.appendChild(openBtn);
    }

    const copyBtn = this._btn('Copy', '#2196F3',
      `<path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/>`
    );
    copyBtn.addEventListener('click', (e) => { e.stopPropagation(); this._copy(detection.data); });

    const locateBtn = this._btn('Locate', '#667eea',
      `<path d="M12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm8.94 3c-.46-4.17-3.77-7.48-7.94-7.94V1h-2v2.06C6.83 3.52 3.52 6.83 3.06 11H1v2h2.06c.46 4.17 3.77 7.48 7.94 7.94V23h2v-2.06c4.17-.46 7.48-3.77 7.94-7.94H23v-2h-2.06zM12 19c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z"/>`
    );
    locateBtn.addEventListener('click', (e) => { e.stopPropagation(); this._scrollTo(detection); });

    const reportBtn = this._btn('Report', '#ef4444',
      `<path d="M14.4 6L14 4H5v17h2v-7h5.6l.4 2h7V6z"/>`
    );
    reportBtn.addEventListener('click', (e) => { e.stopPropagation(); this._mockReport(detection); });

    actions.appendChild(copyBtn);
    actions.appendChild(locateBtn);
    actions.appendChild(reportBtn);

    // ── Assemble ──
    const content = document.createElement('div');
    content.className = 'qr-detector-item-content';
    content.appendChild(riskBadge);
    content.appendChild(typeEl);
    content.appendChild(dataEl);
    content.appendChild(accordion);

    // URLScan.io badge (shown after enrichment)
    if (detection.urlscan) {
      const usBadge = document.createElement('div');
      usBadge.className = 'qr-urlscan-badge';
      const usColor = detection.urlscan.verdict === 'malicious' ? '#ef4444'
                    : detection.urlscan.verdict === 'suspicious' ? '#f59e0b'
                    : '#22c55e';
      usBadge.style.color = usColor;
      usBadge.innerHTML = '<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor" style="vertical-align:middle;margin-right:3px"><path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z"/></svg>'
        + 'URLScan: ' + detection.urlscan.verdict.toUpperCase()
        + (detection.urlscan.scanUrl ? ' <a href="' + detection.urlscan.scanUrl + '" target="_blank" rel="noopener noreferrer" style="color:inherit;margin-left:4px">[report]</a>' : '');
      content.appendChild(usBadge);
    } else if (detection.classification && detection.classification.type === 'URL') {
      // Show pending indicator while urlscan is in flight
      const pending = document.createElement('div');
      pending.className = 'qr-urlscan-pending';
      pending.textContent = 'URLScan.io: analyzing...';
      content.appendChild(pending);
    }

    item.appendChild(content);
    item.appendChild(actions);
    return item;
  }

  _buildAccordion(reasons, recommendations) {
    const wrapper = document.createElement('div');
    wrapper.className = 'qr-accordion';

    const toggle = document.createElement('button');
    toggle.className = 'qr-accordion-toggle';
    toggle.textContent = `Why? (${reasons.length} factor${reasons.length !== 1 ? 's' : ''})`;
    toggle.setAttribute('aria-expanded', 'false');

    const body = document.createElement('div');
    body.className = 'qr-accordion-body qr-accordion-closed';

    if (reasons.length > 0) {
      const ul = document.createElement('ul');
      ul.className = 'qr-reasons-list';
      reasons.forEach(r => {
        const li = document.createElement('li');
        li.textContent = r; // textContent — safe
        ul.appendChild(li);
      });
      body.appendChild(ul);
    }

    if (recommendations.length > 0) {
      const recTitle = document.createElement('div');
      recTitle.className = 'qr-rec-title';
      recTitle.textContent = 'Recommendations:';
      body.appendChild(recTitle);
      const recUl = document.createElement('ul');
      recUl.className = 'qr-rec-list';
      recommendations.forEach(r => {
        const li = document.createElement('li');
        li.textContent = r;
        recUl.appendChild(li);
      });
      body.appendChild(recUl);
    }

    toggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = body.classList.toggle('qr-accordion-open');
      body.classList.toggle('qr-accordion-closed', !open);
      toggle.setAttribute('aria-expanded', String(open));
    });

    wrapper.appendChild(toggle);
    wrapper.appendChild(body);
    return wrapper;
  }

  // ─── Strict Mode ──────────────────────────────────────────────────────────

  _toggleStrictMode() {
    if (!window.QRRiskEngine) return;
    const next = !window.QRRiskEngine.isStrictMode();
    window.QRRiskEngine.setStrictMode(next);

    const btn = this.panel.querySelector('.qr-detector-strict-toggle');
    btn.classList.toggle('qr-detector-active', next);
    btn.setAttribute('aria-pressed', String(next));

    const banner = this.panel.querySelector('.qr-strict-banner');
    banner.classList.toggle('qr-detector-hidden', !next);

    this.showToast(next ? '🔒 Strict Mode ON — lower risk tolerance' : '🔓 Strict Mode OFF');
    this._refreshPanel();
  }

  // ─── Highlights ───────────────────────────────────────────────────────────

  _highlightElement(detection) {
    if (!detection.element || this.highlights.has(detection.id)) return;
    const risk = detection.risk;
    const band = risk && window.QRRiskEngine ? window.QRRiskEngine.getBand(risk.riskScore) : null;

    const h = document.createElement('div');
    h.className = 'qr-detector-highlight';
    h.dataset.id = detection.id;
    if (band) h.style.borderColor = band.color;

    const label = document.createElement('span');
    label.className = 'qr-highlight-label';
    label.textContent = band ? `${band.emoji} ${band.label}` : 'QR';
    if (band) label.style.background = band.color;
    h.appendChild(label);

    this._positionHighlight(h, detection.element);
    this.container.appendChild(h);
    this.highlights.set(detection.id, h);
  }

  _positionHighlight(el, target) {
    const rect = target.getBoundingClientRect();
    el.style.top    = `${rect.top  + window.scrollY}px`;
    el.style.left   = `${rect.left + window.scrollX}px`;
    el.style.width  = `${rect.width}px`;
    el.style.height = `${rect.height}px`;
  }

  _clearHighlights() {
    this.highlights.forEach(h => h.remove());
    this.highlights.clear();
  }

  _toggleHighlights() {
    this.highlightsEnabled = !this.highlightsEnabled;
    const btn = this.panel.querySelector('.qr-detector-toggle-highlights');
    btn.classList.toggle('qr-detector-active', this.highlightsEnabled);
    btn.setAttribute('aria-pressed', String(this.highlightsEnabled));

    if (this.highlightsEnabled) {
      const scanner = window.QRScannerInstance;
      if (scanner) scanner.getDetectedCodes().forEach(d => this._highlightElement(d));
    } else {
      this._clearHighlights();
    }
  }

  // ─── Actions ──────────────────────────────────────────────────────────────

  async _triggerRescan() {
    const btn = this.panel.querySelector('.qr-detector-rescan');
    btn.style.animation = 'qr-spin 0.8s linear infinite';
    this.showToast('Scanning page...');
    const scanner = window.QRScannerInstance;
    if (scanner) await scanner.rescan();
    btn.style.animation = '';
    this._refreshPanel();
    const count = scanner ? scanner.getDetectedCodes().length : 0;
    this.showToast(`Found ${count} QR code${count !== 1 ? 's' : ''}`);
  }

  _scrollTo(detection) {
    if (!detection.element || !document.contains(detection.element)) {
      this.showToast('Element no longer on page'); return;
    }
    detection.element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (this.highlightsEnabled) this._highlightElement(detection);
  }

  async _copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      this.showToast('Copied to clipboard');
    } catch {
      // Fallback for older browsers / restricted contexts
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      this.showToast('Copied to clipboard');
    }
  }

  _mockReport(detection) {
    // In production: send to a threat intelligence endpoint with user consent
    console.info('[QR Analyzer] Report submitted (mock):', {
      data: detection.data,
      risk: detection.risk,
      url: window.location.href,
      timestamp: new Date().toISOString(),
    });
    this.showToast('Reported — thank you for helping keep the web safe');
  }

  // ─── Toast ────────────────────────────────────────────────────────────────

  showToast(message) {
    const existing = this.container.querySelector('.qr-detector-toast');
    if (existing) existing.remove();
    const toast = document.createElement('div');
    toast.className = 'qr-detector-toast';
    toast.textContent = message; // textContent — safe
    this.container.appendChild(toast);
    requestAnimationFrame(() => {
      toast.classList.add('qr-detector-toast-visible');
      setTimeout(() => {
        toast.classList.remove('qr-detector-toast-visible');
        setTimeout(() => toast.remove(), 300);
      }, 2500);
    });
  }

  // ─── Utilities ────────────────────────────────────────────────────────────

  _typeLabel(cls) {
    if (!cls) return '❓ Unknown';
    const icons = {
      URL: '🔗', EMAIL: '📧', PHONE: '📞', SMS: '💬',
      WIFI: '📶', GEO: '📍', VCARD: '👤', VEVENT: '📅',
      CRYPTO: '₿', DATA_URI: '📦', TEXT: '📝', UNKNOWN: '❓',
    };
    const icon = icons[cls.type] || '❓';
    const sub  = cls.subtype ? ` · ${cls.subtype}` : '';
    return `${icon} ${cls.type}${sub}`;
  }

  _truncate(text, max) {
    return text.length <= max ? text : text.substring(0, max) + '…';
  }

  _btn(title, hoverColor, svgPath) {
    const btn = document.createElement('button');
    btn.className = 'qr-detector-btn';
    btn.title = title;
    btn.setAttribute('aria-label', title);
    btn.dataset.hoverColor = hoverColor;
    btn.innerHTML = `<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">${svgPath}</svg>`;
    btn.addEventListener('mouseenter', () => { btn.style.background = hoverColor; btn.style.color = '#fff'; });
    btn.addEventListener('mouseleave', () => { btn.style.background = ''; btn.style.color = ''; });
    return btn;
  }

  destroy() {
    this._clearHighlights();
    if (this.container) this.container.remove();
  }
}

window.QRUIInstance = new QRUI();

} // end guard