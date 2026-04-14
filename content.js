/* ToneCraft AI — Content Script */
(function () {
  if (window.__tonecraft_injected) return;
  window.__tonecraft_injected = true;

  /* ─── State ─────────────────────────────────────── */
  let activeEl = null;
  let triggerBtn = null;
  let panel = null;
  let overlay = null;
  let currentMode = "email";
  let extensionEnabled = false;
  let lastDocsCapturedText = "";
  let lastAnalysisUsedManualInput = false;
  let latestManualInputText = "";
  let manualHistorySaveTimer = null;
  let translateMenuCloser = null;
  let docsIframeListenersBound = false;
  let docsCaptureTimer = null;
  const MANUAL_HISTORY_KEY = "tc_manual_input_history";
  const MANUAL_HISTORY_TTL_MS = 1000 * 60 * 45;
  const TRIGGER_POSITION_KEY = "tc_trigger_position_v1";
  const TRIGGER_SIZE = 32;
  const TRIGGER_MARGIN = 8;
  const isGoogleDocs =
    location.hostname === "docs.google.com" &&
    location.pathname.startsWith("/document");
  let triggerCustomPosition = null;
  let triggerDragState = null;
  let triggerDragListenersBound = false;

  chrome.storage.sync.get(["defaultMode", "extensionEnabled"], (d) => {
    if (d.defaultMode) currentMode = d.defaultMode;
    if (typeof d.extensionEnabled === "boolean") {
      extensionEnabled = d.extensionEnabled;
    } else {
      extensionEnabled = false;
      chrome.storage.sync.set({ extensionEnabled: false });
    }

    if (!extensionEnabled) {
      hideTrigger();
      closePanel();
    }
  });

  function getStorageSync(keys) {
    return new Promise((resolve) => {
      try {
        chrome.storage.sync.get(keys, (data) => resolve(data || {}));
      } catch {
        resolve({});
      }
    });
  }

  function getStorageLocal(keys) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(keys, (data) => resolve(data || {}));
      } catch {
        resolve({});
      }
    });
  }

  function setStorageLocal(obj) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.set(obj || {}, () => resolve());
      } catch {
        resolve();
      }
    });
  }

  function removeStorageLocal(keys) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.remove(keys, () => resolve());
      } catch {
        resolve();
      }
    });
  }

  function clampTriggerPosition(left = 0, top = 0) {
    const maxLeft = Math.max(
      TRIGGER_MARGIN,
      window.innerWidth - TRIGGER_SIZE - TRIGGER_MARGIN,
    );
    const maxTop = Math.max(
      TRIGGER_MARGIN,
      window.innerHeight - TRIGGER_SIZE - TRIGGER_MARGIN,
    );
    return {
      left: Math.min(Math.max(Number(left) || 0, TRIGGER_MARGIN), maxLeft),
      top: Math.min(Math.max(Number(top) || 0, TRIGGER_MARGIN), maxTop),
    };
  }

  function applyTriggerPosition(pos) {
    if (!triggerBtn || !pos) return;
    const clamped = clampTriggerPosition(pos.left, pos.top);
    triggerBtn.style.display = "flex";
    triggerBtn.style.position = "fixed";
    triggerBtn.style.left = `${clamped.left}px`;
    triggerBtn.style.top = `${clamped.top}px`;
    triggerBtn.style.right = "auto";
    triggerBtn.style.bottom = "auto";
    return clamped;
  }

  async function loadTriggerPosition() {
    const data = await getStorageLocal([TRIGGER_POSITION_KEY]);
    const stored = data?.[TRIGGER_POSITION_KEY];
    if (!stored || typeof stored !== "object") return null;
    if (stored.host !== location.hostname) return null;

    const left = Number(stored.left);
    const top = Number(stored.top);
    if (!Number.isFinite(left) || !Number.isFinite(top)) {
      return null;
    }

    return clampTriggerPosition(left, top);
  }

  function saveTriggerPosition(pos) {
    const clamped = clampTriggerPosition(pos?.left, pos?.top);
    triggerCustomPosition = clamped;
    setStorageLocal({
      [TRIGGER_POSITION_KEY]: {
        host: location.hostname,
        left: clamped.left,
        top: clamped.top,
        timestamp: Date.now(),
      },
    });
  }

  function handleTriggerPointerMove(e) {
    if (!triggerDragState || triggerDragState.pointerId !== e.pointerId) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    const dx = e.clientX - triggerDragState.startX;
    const dy = e.clientY - triggerDragState.startY;
    if (!triggerDragState.moved && Math.hypot(dx, dy) >= 3) {
      triggerDragState.moved = true;
    }

    if (!triggerDragState.moved) return;

    const nextPos = applyTriggerPosition({
      left: triggerDragState.originLeft + dx,
      top: triggerDragState.originTop + dy,
    });

    if (nextPos) {
      triggerDragState.currentLeft = nextPos.left;
      triggerDragState.currentTop = nextPos.top;
    }
  }

  function stopTriggerDrag(e) {
    if (!triggerDragState || triggerDragState.pointerId !== e.pointerId) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    const wasDragged = triggerDragState.moved;
    const finalPos = {
      left: triggerDragState.currentLeft,
      top: triggerDragState.currentTop,
    };

    try {
      triggerBtn?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture release failures.
    }

    triggerDragState = null;

    if (wasDragged) {
      saveTriggerPosition(finalPos);
      return;
    }

    openPanel();
  }

  function bindTriggerDragListeners() {
    if (triggerDragListenersBound) return;
    triggerDragListenersBound = true;

    document.addEventListener("pointermove", handleTriggerPointerMove, true);
    document.addEventListener("pointerup", stopTriggerDrag, true);
    document.addEventListener("pointercancel", stopTriggerDrag, true);
  }

  /* ─── Helpers ────────────────────────────────────── */
  function isEditable(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    const type = (el.type || "").toLowerCase();
    return (
      tag === "TEXTAREA" ||
      (tag === "INPUT" && ["text", "email", "search", "url"].includes(type))
    );
  }

  function getText(el) {
    if (!el) return "";
    return (el.isContentEditable ? el.innerText : el.value) || "";
  }

  function replaceText(el, newText) {
    if (!el) return;
    if (el.isContentEditable) {
      el.innerText = newText;
    } else {
      el.value = newText;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }

  /* ─── Trigger Button ─────────────────────────────── */
  function ensureTrigger() {
    if (triggerBtn) return triggerBtn;
    triggerBtn = document.createElement("div");
    triggerBtn.id = "tc-trigger";
    triggerBtn.setAttribute("aria-label", "Open ToneCraft AI");
    triggerBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none">
      <path d="M7 16.6c1.5-3 4-5.9 7.2-8l1.9 1.9c-2.1 2.9-4.9 5.4-8 7l-1.5.5z" fill="#e0f2fe" stroke="#bae6fd" stroke-width="0.9" stroke-linejoin="round"/>
      <path d="M14.4 7.6l2.2-1.6 2 2-1.6 2.2z" fill="#f59e0b" stroke="#fbbf24" stroke-width="0.8"/>
      <path d="M5.5 18.5c1.2-1.4 2.7-1.7 4.1-.8.7.4 1.4.4 2-.1l1.3-1.2" stroke="#f8fafc" stroke-width="1.3" stroke-linecap="round"/>
    </svg>`;
    document.body.appendChild(triggerBtn);

    loadTriggerPosition().then((savedPos) => {
      if (!savedPos) return;
      triggerCustomPosition = savedPos;
      if (!panel && extensionEnabled) {
        applyTriggerPosition(savedPos);
      }
    });

    triggerBtn.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const rect = triggerBtn.getBoundingClientRect();
      triggerDragState = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originLeft: rect.left,
        originTop: rect.top,
        currentLeft: rect.left,
        currentTop: rect.top,
        moved: false,
      };

      bindTriggerDragListeners();

      try {
        triggerBtn.setPointerCapture(e.pointerId);
      } catch {
        // Some pages can block pointer capture; drag still works without capture.
      }
    });

    triggerBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    return triggerBtn;
  }

  function positionTrigger(el) {
    if (!extensionEnabled || panel) {
      hideTrigger();
      return;
    }

    const btn = ensureTrigger();

    if (triggerCustomPosition) {
      const clamped = applyTriggerPosition(triggerCustomPosition);
      triggerCustomPosition = clamped;
      return;
    }

    if (isGoogleDocs) {
      applyTriggerPosition({
        left: window.innerWidth - TRIGGER_SIZE - 20,
        top: window.innerHeight - TRIGGER_SIZE - 20,
      });
      return;
    }

    if (!el) {
      btn.style.display = "none";
      return;
    }

    const rect = el.getBoundingClientRect();
    applyTriggerPosition({
      left: rect.right - 42,
      top: rect.bottom - 38,
    });
  }

  function hideTrigger() {
    if (triggerBtn) triggerBtn.style.display = "none";
  }

  function setPageScrollLock(locked) {
    const method = locked ? "add" : "remove";
    document.documentElement.classList[method]("tc-scroll-lock");
    document.body?.classList[method]("tc-scroll-lock");
  }

  /* ─── Panel HTML ─────────────────────────────────── */
  function buildPanelShell() {
    const modes = ["Email", "Report", "Chat", "Academic", "Business", "Prompt"];
    const modeBtns = modes
      .map(
        (m) =>
          `<button class="tc-mode-btn${currentMode === m.toLowerCase() ? " tc-active" : ""}" data-mode="${m.toLowerCase()}">${m}</button>`,
      )
      .join("");

    const docsNote = isGoogleDocs
      ? `<div id="tc-docs-note">Google Docs mode: analyze selected text, or place cursor in a paragraph to analyze nearby text. Rewrites can be copied and pasted back.</div>`
      : "";

    return `
      <div id="tc-header">
        <div id="tc-logo">
          <span id="tc-logo-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" role="img">
              <path d="M7 16.6c1.5-3 4-5.9 7.2-8l1.9 1.9c-2.1 2.9-4.9 5.4-8 7l-1.5.5z" fill="#e0f2fe" stroke="#7dd3fc" stroke-width="0.95" stroke-linejoin="round"/>
              <path d="M14.4 7.6l2.2-1.6 2 2-1.6 2.2z" fill="#f59e0b" stroke="#fbbf24" stroke-width="0.8"/>
              <path d="M5.5 18.5c1.2-1.4 2.7-1.7 4.1-.8.7.4 1.4.4 2-.1l1.3-1.2" stroke="#f8fafc" stroke-width="1.3" stroke-linecap="round"/>
            </svg>
          </span>
          <span id="tc-logo-text">ToneCraft <em>AI</em></span>
        </div>
        <button id="tc-close" aria-label="Close">✕</button>
      </div>

      <div id="tc-mode-row">
        <span class="tc-section-label">Context Mode</span>
        <div id="tc-modes">${modeBtns}</div>
      </div>

      <div id="tc-preview-row">
        <span class="tc-section-label">Analyzing</span>
        <div id="tc-preview"></div>
      </div>

      <div id="tc-manual-row">
        <span class="tc-section-label">Manual Input (Fallback)</span>
        <textarea id="tc-manual-input" rows="4" placeholder="If this page blocks text detection, paste or type here (max 500 words)."></textarea>
        <div id="tc-manual-meta">
          <span id="tc-manual-hint">Used only when this box has text.</span>
          <div id="tc-manual-right">
            <span id="tc-manual-count">0/500 words</span>
            <button id="tc-history-clear" type="button" aria-label="Delete saved manual history" title="Delete saved manual history">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>
              </svg>
            </button>
          </div>
        </div>
      </div>

      ${docsNote}

      <div id="tc-action-row">
        <button id="tc-analyze-btn">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
          </svg>
          Analyze Writing
        </button>
        <div id="tc-translate-wrap">
          <button id="tc-translate-menu-btn" type="button" aria-label="Translation options" title="Translation options">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1">
              <path d="M5 7h12M11 7c0 7-3 10-6 12M11 7c1.2 4.5 3.7 8 7 10M17 15l2 5 2-5"/>
            </svg>
            <svg width="10" height="10" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M5 7l5 6 5-6"/>
            </svg>
          </button>
          <div id="tc-translate-menu" hidden>
            <button class="tc-translate-option" data-source="tamil" data-target="english" title="Tamil to English">Tamil -> English</button>
            <button class="tc-translate-option" data-source="english" data-target="tamil" title="English to Tamil">English -> Tamil</button>
            <button class="tc-translate-option" data-source="english" data-target="sinhala" title="English to Sinhala">English -> Sinhala</button>
            <button class="tc-translate-option" data-source="sinhala" data-target="english" title="Sinhala to English">Sinhala -> English</button>
          </div>
        </div>
      </div>

      <div id="tc-body">
        <div id="tc-empty">
          <div id="tc-empty-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="24" height="24" role="img">
              <path d="M7 16.6c1.5-3 4-5.9 7.2-8l1.9 1.9c-2.1 2.9-4.9 5.4-8 7l-1.5.5z" fill="#e0f2fe" stroke="#7dd3fc" stroke-width="0.95" stroke-linejoin="round"/>
              <path d="M14.4 7.6l2.2-1.6 2 2-1.6 2.2z" fill="#f59e0b" stroke="#fbbf24" stroke-width="0.8"/>
              <path d="M5.5 18.5c1.2-1.4 2.7-1.7 4.1-.8.7.4 1.4.4 2-.1l1.3-1.2" stroke="#f8fafc" stroke-width="1.3" stroke-linecap="round"/>
            </svg>
          </div>
          <p>Click <strong>Analyze Writing</strong> to get<br>intent-aware suggestions</p>
        </div>
      </div>
    `;
  }

  function clampToWordLimit(text = "", limit = 500) {
    const raw = String(text || "");
    const words = raw.trim().match(/\S+/g) || [];

    if (words.length <= limit) {
      return {
        text: raw,
        count: words.length,
        truncated: false,
      };
    }

    return {
      text: words.slice(0, limit).join(" "),
      count: limit,
      truncated: true,
    };
  }

  function sanitizeInputText(text = "") {
    return String(text || "")
      .replace(/[\u200B-\u200D\uFEFF]/g, "")
      .replace(/\r\n?/g, "\n")
      .trim();
  }

  async function loadManualHistoryText() {
    const data = await getStorageLocal([MANUAL_HISTORY_KEY]);
    const item = data?.[MANUAL_HISTORY_KEY];

    if (!item || typeof item !== "object") {
      return "";
    }

    const text = sanitizeInputText(item.text || "");
    const timestamp = Number(item.timestamp || 0);

    if (!text || !Number.isFinite(timestamp)) {
      await removeStorageLocal([MANUAL_HISTORY_KEY]);
      return "";
    }

    if (Date.now() - timestamp > MANUAL_HISTORY_TTL_MS) {
      await removeStorageLocal([MANUAL_HISTORY_KEY]);
      return "";
    }

    return text;
  }

  async function saveManualHistoryText(text = "") {
    const cleaned = sanitizeInputText(text);
    if (!cleaned) {
      await removeStorageLocal([MANUAL_HISTORY_KEY]);
      return;
    }

    await setStorageLocal({
      [MANUAL_HISTORY_KEY]: {
        text: cleaned,
        timestamp: Date.now(),
      },
    });
  }

  function queueManualHistorySave(text = "") {
    if (manualHistorySaveTimer) {
      clearTimeout(manualHistorySaveTimer);
      manualHistorySaveTimer = null;
    }

    const cleaned = sanitizeInputText(text);
    manualHistorySaveTimer = setTimeout(() => {
      saveManualHistoryText(cleaned);
    }, 220);
  }

  function getManualPanelText() {
    const manualEl = panel?.querySelector("#tc-manual-input");
    if (!manualEl) return "";
    return sanitizeInputText(manualEl.value || "");
  }

  function setPreviewText(text = "") {
    const previewEl = panel?.querySelector("#tc-preview");
    if (!previewEl) return;
    const clean = String(text || "").trim();
    previewEl.textContent =
      clean.length > 70 ? clean.slice(0, 70) + "…" : clean || "(no text yet)";
  }

  function buildResultsHTML(data, originalText) {
    const { intent, scores, issues, rewrites, overallFeedback } = data;
    const highlightedOriginal = buildHighlightedText(originalText, issues);
    const intentType = String(intent?.type || "other").toLowerCase();
    const intentLabel =
      intentType.charAt(0).toUpperCase() + intentType.slice(1);
    const betterPhrasing = String(intent?.betterPhrasing || "").trim();

    const scoreRing = (val, label) => {
      const color = val >= 80 ? "#4ade80" : val >= 60 ? "#fbbf24" : "#f87171";
      const dash = 2 * Math.PI * 22; // circumference for r=22
      const offset = dash * (1 - val / 100);
      return `
        <div class="tc-score-card">
          <svg viewBox="0 0 56 56" class="tc-ring-svg">
            <circle cx="28" cy="28" r="22" class="tc-ring-bg"/>
            <circle cx="28" cy="28" r="22" class="tc-ring-fill"
              stroke="${color}"
              stroke-dasharray="${dash.toFixed(1)}"
              stroke-dashoffset="${offset.toFixed(1)}"/>
            <text x="28" y="33" class="tc-ring-num">${val}</text>
          </svg>
          <div class="tc-score-label">${label}</div>
        </div>`;
    };

    const issueRows =
      issues.length === 0
        ? `<div class="tc-no-issues">✓ No issues found — great writing!</div>`
        : issues
            .map(
              (issue, i) => `
          <div class="tc-issue">
            <div class="tc-issue-top">
              <span class="tc-badge tc-badge-${issue.type}">${issue.type}</span>
              <span class="tc-issue-orig">"${escHtml(issue.text)}"</span>
            </div>
            <div class="tc-issue-sugg-row">
              <div class="tc-issue-sugg">→ ${escHtml(issue.suggestion)}</div>
              <button class="tc-copy-btn tc-copy-inline" data-text="${escAttr(issue.suggestion)}">Copy</button>
            </div>
            <details class="tc-explain">
              <summary>Why? ↓</summary>
              <div class="tc-explain-body">💡 ${escHtml(issue.explanation)}</div>
            </details>
          </div>`,
            )
            .join("");

    const rewriteCards = [
      { emoji: "🎩", key: "formal", label: "Formal" },
      { emoji: "⚡", key: "short", label: "Short" },
      { emoji: "😊", key: "friendly", label: "Friendly" },
    ]
      .map(
        ({ emoji, key, label }) => `
      <div class="tc-rewrite-card">
        <div class="tc-rewrite-header">
          <span>${emoji} ${label}</span>
          <button class="tc-copy-btn" data-text="${escAttr(rewrites[key])}">Copy</button>
        </div>
        <div class="tc-rewrite-body">${escHtml(rewrites[key])}</div>
        <button class="tc-apply-btn" data-text="${escAttr(rewrites[key])}">Apply to field ↗</button>
      </div>`,
      )
      .join("");

    return `
      <div id="tc-feedback-row">
        <div id="tc-feedback">${escHtml(overallFeedback)}</div>
        <button class="tc-copy-btn tc-copy-inline" data-text="${escAttr(overallFeedback)}">Copy</button>
      </div>

      <div id="tc-intent-row">
        <div id="tc-intent-card">
          <div id="tc-intent-top">
            <span class="tc-section-label">Intent Detection</span>
            <span class="tc-intent-pill tc-intent-${escHtml(intentType)}">${escHtml(intentLabel)}</span>
          </div>
          <div id="tc-intent-better">${escHtml(betterPhrasing || originalText)}</div>
        </div>
        <button class="tc-copy-btn tc-copy-inline" data-text="${escAttr(betterPhrasing || originalText)}">Copy</button>
      </div>

      <div id="tc-highlight-wrap">
        <div class="tc-section-label">Highlighted Issues</div>
        <div id="tc-highlighted-original">${highlightedOriginal}</div>
      </div>

      <div id="tc-scores">
        ${scoreRing(scores.grammar, "Grammar")}
        ${scoreRing(scores.clarity, "Clarity")}
        ${scoreRing(scores.professional, "Professional")}
      </div>

      <div id="tc-tabs">
        <button class="tc-tab tc-active" data-tab="issues">Issues (${issues.length})</button>
        <button class="tc-tab" data-tab="rewrites">Rewrites</button>
      </div>

      <div id="tc-issues-pane" class="tc-pane tc-pane-active">${issueRows}</div>
      <div id="tc-rewrites-pane" class="tc-pane">${rewriteCards}</div>
    `;
  }

  /* ─── Panel Logic ────────────────────────────────── */
  function openPanel() {
    if (!extensionEnabled) return;
    if (panel) return;
    if (!isGoogleDocs && (!activeEl || !isEditable(activeEl))) {
      showToast("Click inside a text field first");
      return;
    }

    const text = getActiveText().trim();

    overlay = document.createElement("div");
    overlay.id = "tc-overlay";
    document.body.appendChild(overlay);

    panel = document.createElement("div");
    panel.id = "tc-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "ToneCraft AI writing assistant");
    panel.innerHTML = buildPanelShell();
    document.body.appendChild(panel);
    setPageScrollLock(true);

    if (triggerBtn) {
      triggerBtn.style.display = "none";
    }

    panel.addEventListener("mousedown", (e) => e.stopPropagation());
    panel.addEventListener("click", (e) => e.stopPropagation());

    setPreviewText(text);

    const manualInputEl = panel.querySelector("#tc-manual-input");
    const manualCountEl = panel.querySelector("#tc-manual-count");
    const manualHintEl = panel.querySelector("#tc-manual-hint");
    const manualHistoryClearEl = panel.querySelector("#tc-history-clear");

    const syncManualInputState = (
      notifyOnTrim = false,
      shouldPersistHistory = true,
    ) => {
      if (!manualInputEl) return;

      const limited = clampToWordLimit(
        sanitizeInputText(manualInputEl.value),
        500,
      );
      if (manualInputEl.value !== limited.text) {
        manualInputEl.value = limited.text;
      }

      if (limited.truncated) {
        manualInputEl.value = limited.text;
        if (notifyOnTrim) {
          showToast("Manual input is limited to 500 words");
        }
      }

      if (manualCountEl) {
        manualCountEl.textContent = `${limited.count}/500 words`;
      }

      if (limited.text.trim()) {
        setPreviewText(limited.text);
        latestManualInputText = limited.text;
        if (shouldPersistHistory) {
          queueManualHistorySave(limited.text);
        }
      } else {
        setPreviewText(getActiveText());
        latestManualInputText = "";
        if (shouldPersistHistory) {
          queueManualHistorySave("");
        }
      }
    };

    if (manualInputEl) {
      manualInputEl.addEventListener("input", () => syncManualInputState(true));
      manualInputEl.addEventListener("paste", () => {
        setTimeout(() => syncManualInputState(true), 0);
      });
      syncManualInputState(false, false);

      loadManualHistoryText().then((savedText) => {
        if (!savedText) return;
        if (sanitizeInputText(manualInputEl.value)) return;

        manualInputEl.value = savedText;
        syncManualInputState(false, false);
        if (manualHintEl) {
          manualHintEl.textContent = "Restored recent text (temporary).";
        }
      });
    }

    manualHistoryClearEl?.addEventListener("click", async () => {
      await removeStorageLocal([MANUAL_HISTORY_KEY]);

      if (manualHistorySaveTimer) {
        clearTimeout(manualHistorySaveTimer);
        manualHistorySaveTimer = null;
      }

      if (manualInputEl) {
        manualInputEl.value = "";
      }
      syncManualInputState(false, false);
      if (manualHintEl) {
        manualHintEl.textContent = "History cleared for privacy.";
      }
      showToast("Manual text history deleted");
    });

    panel.classList.add("tc-open");
    requestAnimationFrame(() => panel?.classList.add("tc-open"));

    panel.querySelector("#tc-close").addEventListener("click", closePanel);

    panel.querySelectorAll(".tc-mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        panel
          .querySelectorAll(".tc-mode-btn")
          .forEach((b) => b.classList.remove("tc-active"));
        btn.classList.add("tc-active");
        currentMode = btn.dataset.mode;
        chrome.storage.sync.set({ defaultMode: currentMode });
      });
    });

    panel.querySelector("#tc-analyze-btn").addEventListener("click", () => {
      panel.classList.add("tc-results-mode");
      const manualText = getManualPanelText();
      const t = manualText || sanitizeInputText(getActiveText());
      lastAnalysisUsedManualInput = Boolean(manualText);

      if (!t || t.length < 5) {
        showToast(
          isGoogleDocs
            ? "Select at least 5 characters in Google Docs first"
            : "Type at least 5 characters first",
        );
        return;
      }

      // Manual fallback in Docs should be as reliable as possible.
      // Skip spell-check pre-step to avoid extra failure points.
      if (lastAnalysisUsedManualInput) {
        runAnalysis(t);
        return;
      }

      runSpellCheckThenAnalyze(t);
    });

    const translateWrapEl = panel.querySelector("#tc-translate-wrap");
    const translateMenuBtnEl = panel.querySelector("#tc-translate-menu-btn");
    const translateMenuEl = panel.querySelector("#tc-translate-menu");

    const closeTranslateMenu = () => {
      if (!translateMenuEl || !translateMenuBtnEl) return;
      translateMenuEl.hidden = true;
      translateMenuBtnEl.setAttribute("aria-expanded", "false");
    };

    const openTranslateMenu = () => {
      if (!translateMenuEl || !translateMenuBtnEl) return;
      translateMenuEl.hidden = false;
      translateMenuBtnEl.setAttribute("aria-expanded", "true");
    };

    translateMenuCloser = closeTranslateMenu;
    closeTranslateMenu();

    translateMenuBtnEl?.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (translateMenuEl?.hidden) {
        openTranslateMenu();
      } else {
        closeTranslateMenu();
      }
    });

    translateMenuEl?.querySelectorAll(".tc-translate-option").forEach((opt) => {
      opt.addEventListener("click", () => {
        panel.classList.add("tc-results-mode");

        const sourceLanguage = String(opt.dataset.source || "");
        const targetLanguage = String(opt.dataset.target || "");
        const manualText = getManualPanelText();
        const t = manualText || sanitizeInputText(getActiveText());
        lastAnalysisUsedManualInput = Boolean(manualText);

        if (!t || t.length < 2) {
          showToast(
            isGoogleDocs
              ? "Select or paste text first"
              : "Type at least 2 characters first",
          );
          return;
        }

        closeTranslateMenu();
        runTranslation(t, sourceLanguage, targetLanguage);
      });
    });

    panel.addEventListener("click", (e) => {
      if (!translateWrapEl?.contains(e.target)) {
        closeTranslateMenu();
      }
    });
  }

  function getActiveText() {
    if (activeEl && isEditable(activeEl)) {
      return getText(activeEl);
    }

    if (isGoogleDocs) {
      const selectedText = getGoogleDocsSelectedText();
      if (selectedText) return selectedText;

      const fallbackText = getGoogleDocsFallbackText();
      if (fallbackText) return fallbackText;

      return lastDocsCapturedText;
    }

    return "";
  }

  function getGoogleDocsFallbackText() {
    // 1) Try focused textbox node first (best chance of current paragraph context).
    const focusedTextbox = document.querySelector(
      '[role="textbox"]:focus, [role="textbox"][aria-label]',
    );
    if (focusedTextbox) {
      const text = String(
        focusedTextbox.innerText || focusedTextbox.textContent || "",
      )
        .replace(/\s+/g, " ")
        .trim();
      if (text.length >= 5) return text.slice(0, 1200);
    }

    // 2) Read directly from Docs iframe body when available.
    const docsIframe = document.querySelector(".docs-texteventtarget-iframe");
    if (docsIframe?.contentDocument?.body) {
      const iframeBodyText = String(
        docsIframe.contentDocument.body.innerText ||
          docsIframe.contentDocument.body.textContent ||
          "",
      )
        .replace(/\s+/g, " ")
        .trim();

      if (iframeBodyText.length >= 5) {
        return iframeBodyText.slice(0, 1200);
      }
    }

    // 3) Final fallback to editor container text on parent document.
    const editor =
      document.querySelector(".kix-appview-editor") || document.body;
    const editorText = String(editor?.innerText || editor?.textContent || "")
      .replace(/\s+/g, " ")
      .trim();

    if (editorText.length >= 5) {
      return editorText.slice(0, 1200);
    }

    return "";
  }

  function getGoogleDocsSelectedText() {
    const topSelection = String(
      window.getSelection?.().toString() || "",
    ).trim();
    if (topSelection.length >= 3) {
      lastDocsCapturedText = topSelection;
      return topSelection;
    }

    // Google Docs often keeps real selection inside this iframe.
    const docsIframe = document.querySelector(".docs-texteventtarget-iframe");
    if (docsIframe?.contentWindow) {
      try {
        const iframeSelection = String(
          docsIframe.contentWindow.getSelection?.().toString() || "",
        ).trim();
        if (iframeSelection.length >= 3) {
          lastDocsCapturedText = iframeSelection;
          return iframeSelection;
        }
      } catch {
        // Ignore iframe access errors and continue with other fallbacks.
      }
    }

    return "";
  }

  function bindGoogleDocsIframeSelectionCapture() {
    if (!isGoogleDocs || docsIframeListenersBound) return;

    const docsIframe = document.querySelector(".docs-texteventtarget-iframe");
    const iframeDoc = docsIframe?.contentDocument;
    if (!iframeDoc) return;

    const updateFromIframe = () => {
      const selected = getGoogleDocsSelectedText();
      if (selected) {
        lastDocsCapturedText = selected;
      }
    };

    iframeDoc.addEventListener("selectionchange", updateFromIframe, true);
    iframeDoc.addEventListener("mouseup", updateFromIframe, true);
    iframeDoc.addEventListener("keyup", updateFromIframe, true);
    docsIframeListenersBound = true;
  }

  function closePanel() {
    if (!panel) return;

    translateMenuCloser?.();
    translateMenuCloser = null;

    const manualInputEl = panel.querySelector("#tc-manual-input");
    if (manualInputEl) {
      latestManualInputText = sanitizeInputText(manualInputEl.value || "");
    }

    if (manualHistorySaveTimer) {
      clearTimeout(manualHistorySaveTimer);
      manualHistorySaveTimer = null;
    }
    saveManualHistoryText(latestManualInputText);

    panel.classList.remove("tc-open");
    overlay?.classList.remove("tc-overlay-open");
    setTimeout(() => {
      panel?.remove();
      overlay?.remove();
      setPageScrollLock(false);
      panel = null;
      overlay = null;
      if (activeEl && triggerBtn) {
        positionTrigger(activeEl);
      } else if (triggerBtn) {
        triggerBtn.style.display = "flex";
      }
    }, 280);
  }

  function getRuntimeSendMessageFn() {
    const runtime = globalThis?.chrome?.runtime;
    if (!runtime || typeof runtime.sendMessage !== "function") return null;
    return runtime.sendMessage.bind(runtime);
  }

  async function safeRuntimeSendMessage(payload) {
    const sendMessage = getRuntimeSendMessageFn();
    if (!sendMessage) {
      throw new Error(
        "Extension context invalidated. Reload extension and refresh this tab.",
      );
    }

    try {
      return await sendMessage(payload);
    } catch (err) {
      const msg = String(err?.message || "");
      if (
        msg.includes("context invalidated") ||
        msg.includes("Receiving end does not exist") ||
        msg.includes("Cannot read properties of undefined") ||
        msg.includes("sendMessage") ||
        msg.includes("chrome is not defined")
      ) {
        throw new Error(
          "Extension context invalidated. Reload extension and refresh this tab.",
        );
      }
      throw err;
    }
  }

  function normalizeRuntimeError(err) {
    const msg = String(err?.message || err || "");
    const isRuntimeBridgeError =
      msg.includes("context invalidated") ||
      msg.includes("Receiving end does not exist") ||
      msg.includes("Cannot read properties of undefined") ||
      msg.includes("sendMessage") ||
      msg.includes("chrome is not defined");

    if (!isRuntimeBridgeError) {
      return { message: msg || "Unknown error", isRuntimeBridgeError: false };
    }

    return {
      message:
        "Extension context invalidated. Reload extension and refresh this tab.",
      isRuntimeBridgeError: true,
    };
  }

  async function runAnalysis(text) {
    const safeText = sanitizeInputText(text);

    panel.querySelector("#tc-body").innerHTML = `
      <div id="tc-loading">
        <div class="tc-spinner"></div>
        <p>Analyzing intent &amp; tone…</p>
      </div>`;

    try {
      const { apiKey } = await getStorageSync(["apiKey"]);

      const resp = await safeRuntimeSendMessage({
        type: "ANALYZE_TEXT",
        text: safeText,
        mode: currentMode,
        apiKey,
      });

      if (!resp || !resp.success || !resp.data) {
        throw new Error(resp?.error || "Analysis failed. Please try again.");
      }

      panel.querySelector("#tc-body").innerHTML = buildResultsHTML(
        resp.data,
        safeText,
      );

      /* Tab switching */
      panel.querySelectorAll(".tc-tab").forEach((tab) => {
        tab.addEventListener("click", () => {
          panel
            .querySelectorAll(".tc-tab")
            .forEach((t) => t.classList.remove("tc-active"));
          panel
            .querySelectorAll(".tc-pane")
            .forEach((p) => p.classList.remove("tc-pane-active"));
          tab.classList.add("tc-active");
          panel
            .querySelector(`#tc-${tab.dataset.tab}-pane`)
            .classList.add("tc-pane-active");
        });
      });

      /* Copy buttons */
      panel.querySelectorAll(".tc-copy-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(btn.dataset.text || "");
            btn.textContent = "Copied!";
          } catch {
            btn.textContent = "Copy failed";
          }
          setTimeout(() => (btn.textContent = "Copy"), 2000);
        });
      });

      /* Apply buttons */
      panel.querySelectorAll(".tc-apply-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
          if (
            !lastAnalysisUsedManualInput &&
            activeEl &&
            isEditable(activeEl)
          ) {
            replaceText(activeEl, btn.dataset.text);
            showToast("Applied to text field ✓");
          } else {
            try {
              await navigator.clipboard.writeText(btn.dataset.text || "");
              showToast("Copied rewrite. Paste into Google Docs ✓");
            } catch {
              showToast("Could not apply directly. Copy and paste manually.");
            }
          }
          closePanel();
        });
      });
    } catch (err) {
      const normalized = normalizeRuntimeError(err);
      panel.querySelector("#tc-body").innerHTML =
        `<div class="tc-error">❌ ${escHtml(normalized.message)}</div>`;
    }
  }

  async function runSpellCheckThenAnalyze(text) {
    const safeText = sanitizeInputText(text);

    panel.querySelector("#tc-body").innerHTML = `
      <div id="tc-loading">
        <div class="tc-spinner"></div>
        <p>Checking spelling first…</p>
      </div>`;

    try {
      const { apiKey } = await getStorageSync(["apiKey"]);

      const spellResp = await safeRuntimeSendMessage({
        type: "SPELL_CHECK_TEXT",
        text: safeText,
        mode: currentMode,
        apiKey,
      });

      if (!spellResp || !spellResp.success || !spellResp.data) {
        await runAnalysis(safeText);
        return;
      }

      const correctedText = sanitizeInputText(
        spellResp.data.correctedText || safeText,
      );
      const corrections = Array.isArray(spellResp.data.corrections)
        ? spellResp.data.corrections
        : [];

      const changed =
        correctedText && correctedText.toLowerCase() !== safeText.toLowerCase();

      if (lastAnalysisUsedManualInput && isGoogleDocs) {
        await runAnalysis(correctedText || safeText);
        return;
      }

      if (!changed && corrections.length === 0) {
        await runAnalysis(safeText);
        return;
      }

      panel.querySelector("#tc-body").innerHTML = buildSpellPreviewHTML(
        safeText,
        correctedText,
        corrections,
      );

      panel
        .querySelector("#tc-spell-analyze-corrected")
        ?.addEventListener("click", () => {
          if (
            !lastAnalysisUsedManualInput &&
            activeEl &&
            isEditable(activeEl)
          ) {
            replaceText(activeEl, correctedText);
          } else {
            navigator.clipboard
              .writeText(correctedText)
              .then(() =>
                showToast("Copied corrected text. Paste into Google Docs ✓"),
              )
              .catch(() =>
                showToast("Could not auto-apply. Copy and paste manually."),
              );
          }
          runAnalysis(correctedText);
        });

      panel
        .querySelector("#tc-spell-analyze-original")
        ?.addEventListener("click", () => {
          runAnalysis(safeText);
        });

      panel
        .querySelector("#tc-spell-copy")
        ?.addEventListener("click", async (e) => {
          const btn = e.currentTarget;
          try {
            await navigator.clipboard.writeText(correctedText);
            btn.textContent = "Copied!";
          } catch {
            btn.textContent = "Copy failed";
          }
          setTimeout(() => {
            btn.textContent = "Copy corrected";
          }, 1800);
        });
    } catch (err) {
      const normalized = normalizeRuntimeError(err);
      if (normalized.isRuntimeBridgeError) {
        panel.querySelector("#tc-body").innerHTML =
          `<div class="tc-error">❌ ${escHtml(normalized.message)}</div>`;
        return;
      }

      await runAnalysis(safeText);
    }
  }

  function toTitleCaseLanguage(language) {
    const val = String(language || "").toLowerCase();
    if (!val) return "Unknown";
    return val.charAt(0).toUpperCase() + val.slice(1);
  }

  async function runTranslation(text, sourceLanguage, targetLanguage) {
    const safeText = sanitizeInputText(text);
    const sourceLabel = toTitleCaseLanguage(sourceLanguage);
    const targetLabel = toTitleCaseLanguage(targetLanguage);

    panel.querySelector("#tc-body").innerHTML = `
      <div id="tc-loading">
        <div class="tc-spinner"></div>
        <p>Translating ${escHtml(sourceLabel)} to ${escHtml(targetLabel)}…</p>
      </div>`;

    try {
      const { apiKey } = await getStorageSync(["apiKey"]);

      const resp = await safeRuntimeSendMessage({
        type: "TRANSLATE_TEXT",
        text: safeText,
        sourceLanguage,
        targetLanguage,
        apiKey,
      });

      if (!resp || !resp.success || !resp.data) {
        throw new Error(resp?.error || "Translation failed. Please try again.");
      }

      const translatedText = String(resp.data.translatedText || "").trim();
      const sourceDetected = Boolean(resp.data.sourceDetected);
      panel.querySelector("#tc-body").innerHTML = buildTranslationHTML(
        safeText,
        translatedText,
        sourceDetected,
        sourceLabel,
        targetLabel,
      );

      panel
        .querySelector("#tc-translation-copy")
        ?.addEventListener("click", async (e) => {
          const btn = e.currentTarget;
          try {
            await navigator.clipboard.writeText(translatedText || text);
            btn.textContent = "Copied!";
          } catch {
            btn.textContent = "Copy failed";
          }
          setTimeout(() => {
            btn.textContent = "Copy translation";
          }, 1800);
        });

      panel
        .querySelector("#tc-translation-apply")
        ?.addEventListener("click", async () => {
          const applyText = translatedText || text;
          if (
            !lastAnalysisUsedManualInput &&
            activeEl &&
            isEditable(activeEl)
          ) {
            replaceText(activeEl, applyText);
            showToast("Applied translated text ✓");
          } else {
            try {
              await navigator.clipboard.writeText(applyText);
              showToast("Copied translation. Paste into Google Docs ✓");
            } catch {
              showToast("Could not apply directly. Copy and paste manually.");
            }
          }
        });

      panel
        .querySelector("#tc-translation-analyze")
        ?.addEventListener("click", () => {
          runSpellCheckThenAnalyze(translatedText || text);
        });
    } catch (err) {
      const normalized = normalizeRuntimeError(err);
      panel.querySelector("#tc-body").innerHTML =
        `<div class="tc-error">❌ ${escHtml(normalized.message)}</div>`;
    }
  }

  function buildTranslationHTML(
    originalText,
    translatedText,
    sourceDetected,
    sourceLabel,
    targetLabel,
  ) {
    const statusText = sourceDetected
      ? `${sourceLabel} text detected and translated to ${targetLabel}.`
      : `Could not strongly detect ${sourceLabel}. Showing best-effort ${targetLabel} output.`;

    return `
      <div class="tc-spell-wrap">
        <div class="tc-section-label">${escHtml(sourceLabel)} -> ${escHtml(targetLabel)} Translation</div>
        <div class="tc-spell-box">
          <div class="tc-spell-title">Status</div>
          <div class="tc-spell-text">${escHtml(statusText)}</div>
        </div>
        <div class="tc-spell-box">
          <div class="tc-spell-title">Original</div>
          <div class="tc-spell-text">${escHtml(originalText)}</div>
        </div>
        <div class="tc-spell-box">
          <div class="tc-spell-title">${escHtml(targetLabel)} Translation</div>
          <div class="tc-spell-text tc-translation-output">${escHtml(translatedText || originalText)}</div>
          <div class="tc-spell-actions">
            <button id="tc-translation-copy" class="tc-copy-btn">Copy translation</button>
            <button id="tc-translation-apply" class="tc-apply-btn">Apply to field</button>
            <button id="tc-translation-analyze" class="tc-primary-btn">Analyze translation</button>
          </div>
        </div>
      </div>`;
  }

  function buildSpellPreviewHTML(originalText, correctedText, corrections) {
    const rows = corrections.length
      ? corrections
          .map(
            (c) => `
        <div class="tc-spell-row">
          <span class="tc-spell-old">${escHtml(c.original)}</span>
          <span class="tc-spell-arrow">→</span>
          <span class="tc-spell-new">${escHtml(c.corrected)}</span>
        </div>`,
          )
          .join("")
      : `<div class="tc-spell-row tc-muted">No typo-level corrections found.</div>`;

    return `
      <div class="tc-spell-wrap">
        <div class="tc-section-label">Spell Check Suggestions</div>
        <div class="tc-spell-box">
          <div class="tc-spell-title">Corrected sentence</div>
          <div class="tc-spell-text">${escHtml(correctedText || originalText)}</div>
          <div class="tc-spell-actions">
            <button id="tc-spell-copy" class="tc-copy-btn">Copy corrected</button>
            <button id="tc-spell-analyze-original" class="tc-apply-btn">Analyze original</button>
            <button id="tc-spell-analyze-corrected" class="tc-primary-btn">Use corrected and analyze</button>
          </div>
        </div>
        <div class="tc-spell-list">${rows}</div>
      </div>`;
  }

  /* ─── Toast ──────────────────────────────────────── */
  function showToast(msg) {
    document.getElementById("tc-toast")?.remove();
    const t = document.createElement("div");
    t.id = "tc-toast";
    t.textContent = msg;
    document.body.appendChild(t);
    requestAnimationFrame(() => t.classList.add("tc-toast-show"));
    setTimeout(() => {
      t.classList.remove("tc-toast-show");
      setTimeout(() => t.remove(), 300);
    }, 2500);
  }

  /* ─── Escape helpers ─────────────────────────────── */
  function escHtml(s = "") {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function escAttr(s = "") {
    return String(s).replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function escRegex(s = "") {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function buildHighlightedText(originalText, issues) {
    let html = escHtml(originalText || "");
    const snippets = (issues || [])
      .map((i) => String(i?.text || "").trim())
      .filter((t) => t.length >= 3)
      .sort((a, b) => b.length - a.length)
      .slice(0, 8);

    for (const snippet of snippets) {
      const pattern = new RegExp(escRegex(escHtml(snippet)), "gi");
      html = html.replace(
        pattern,
        (m) => `<mark class="tc-mark-issue">${m}</mark>`,
      );
    }

    return html || '<span class="tc-muted">No text available</span>';
  }

  /* ─── DOM event listeners ────────────────────────── */
  document.addEventListener(
    "focusin",
    (e) => {
      if (!extensionEnabled) {
        hideTrigger();
        return;
      }

      if (isGoogleDocs) {
        positionTrigger();
        return;
      }

      if (isEditable(e.target)) {
        activeEl = e.target;
        positionTrigger(activeEl);
      }
    },
    true,
  );

  document.addEventListener(
    "focusout",
    () => {
      setTimeout(() => {
        if (extensionEnabled && !panel && triggerBtn) {
          if (isGoogleDocs) {
            positionTrigger();
          } else {
            triggerBtn.style.display = "flex";
          }
        } else if (!extensionEnabled) {
          hideTrigger();
        }
      }, 150);
    },
    true,
  );

  document.addEventListener(
    "scroll",
    () => {
      if (!extensionEnabled) {
        hideTrigger();
        return;
      }

      if (isGoogleDocs) {
        if (!panel) {
          positionTrigger();
        }
        return;
      }

      if (activeEl && triggerBtn && triggerBtn.style.display !== "none") {
        positionTrigger(activeEl);
      }
    },
    { passive: true, capture: true },
  );

  document.addEventListener(
    "click",
    (e) => {
      if (!panel) return;

      if (!panel.contains(e.target)) {
        translateMenuCloser?.();
      }

      if (panel.contains(e.target) || e.target?.id === "tc-trigger") {
        return;
      }
    },
    true,
  );

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      translateMenuCloser?.();
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;

    if (changes.defaultMode) {
      currentMode = changes.defaultMode.newValue || currentMode;
    }

    if (changes.extensionEnabled) {
      extensionEnabled = Boolean(changes.extensionEnabled.newValue);

      if (!extensionEnabled) {
        closePanel();
        hideTrigger();
        return;
      }

      if (isGoogleDocs && !panel) {
        positionTrigger();
      } else if (activeEl && isEditable(activeEl) && !panel) {
        positionTrigger(activeEl);
      }
    }
  });

  if (isGoogleDocs) {
    bindGoogleDocsIframeSelectionCapture();

    docsCaptureTimer = window.setInterval(() => {
      bindGoogleDocsIframeSelectionCapture();
      getGoogleDocsSelectedText();
    }, 1200);

    document.addEventListener("selectionchange", () => {
      getGoogleDocsSelectedText();
      if (extensionEnabled && !panel) {
        positionTrigger();
      }
    });

    document.addEventListener("mouseup", () => {
      getGoogleDocsSelectedText();
    });

    document.addEventListener("keyup", () => {
      getGoogleDocsSelectedText();
    });

    if (extensionEnabled) {
      positionTrigger();
    }

    window.addEventListener("beforeunload", () => {
      if (docsCaptureTimer) {
        clearInterval(docsCaptureTimer);
        docsCaptureTimer = null;
      }
    });
  }

  window.addEventListener(
    "resize",
    () => {
      if (!extensionEnabled || panel) return;

      if (triggerCustomPosition) {
        const clamped = applyTriggerPosition(triggerCustomPosition);
        triggerCustomPosition = clamped;
        saveTriggerPosition(clamped);
        return;
      }

      if (isGoogleDocs) {
        positionTrigger();
      } else if (activeEl && isEditable(activeEl)) {
        positionTrigger(activeEl);
      }
    },
    { passive: true },
  );
})();
