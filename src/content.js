/**
 * Discord Translator — content script.
 *
 * 1. Przychodzące wiadomości: wykrywa nowe wiadomości na czacie, tłumaczy
 *    je na język użytkownika (sourceLang) i dokleja tłumaczenie pod oryginałem.
 * 2. Wychodzące wiadomości: przechwytuje Enter w polu wiadomości, tłumaczy
 *    tekst na język rozmówcy (targetLang), podmienia go i wysyła.
 * 3. Pasek podglądu nad polem tekstowym pokazuje, co faktycznie zostanie wysłane.
 * 4. Alt+Enter wysyła oryginał bez tłumaczenia.
 */
(() => {
  'use strict';

  if (window.__discordTranslatorInjected) return;
  window.__discordTranslatorInjected = true;

  const DEFAULTS = {
    enabled: true,
    incoming: true,
    outgoing: true,
    showPreview: true,
    sourceLang: 'pl',
    targetLang: 'en',
  };

  const LANGUAGE_ALIASES = {
    iw: 'he',
    ji: 'yi',
    in: 'id',
    jw: 'jv',
    mo: 'ro',
    tl: 'fil',
    nb: 'no',
  };

  function normalizeLang(code) {
    const value = String(code ?? '')
      .trim()
      .toLowerCase()
      .replace(/_/g, '-');
    return LANGUAGE_ALIASES[value] || value;
  }

  function sameLang(left, right) {
    const a = normalizeLang(left);
    const b = normalizeLang(right);
    if (!a || !b) return false;
    if (a === b) return true;
    const [aBase] = a.split('-');
    const [bBase] = b.split('-');
    if (aBase !== bBase) return false;
    // Uproszczony i tradycyjny chiński to różne języki docelowe.
    if (aBase === 'zh') return false;
    return true;
  }

  function langBadge(code) {
    return normalizeLang(code).split('-')[0].toUpperCase() || '?';
  }

  let languageDisplay = null;

  function uiLocale() {
    try {
      const ui = String(chrome.i18n.getUILanguage() || 'en');
      return ui.toLowerCase().startsWith('pl') ? 'pl' : 'en';
    } catch {
      return 'en';
    }
  }

  function t(key, substitutions) {
    try {
      return chrome.i18n.getMessage(key, substitutions) || key;
    } catch {
      return key;
    }
  }

  function langName(code) {
    try {
      if (!languageDisplay) {
        languageDisplay = new Intl.DisplayNames([uiLocale()], {
          type: 'language',
          fallback: 'code',
        });
      }
      return languageDisplay.of(code) || String(code ?? '');
    } catch {
      return String(code ?? '');
    }
  }

  let settings = { ...DEFAULTS };
  let lastIncomingActive = null;
  let lastSourceLang = null;
  let lastTargetLang = null;

  const stats = { incoming: 0, outgoing: 0, failed: 0 };

  // ---------------------------------------------------------------------------
  // Pomocnicze
  // ---------------------------------------------------------------------------

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const HAS_LETTERS_RE = /\p{L}/u;
  const hasLetters = (text) => HAS_LETTERS_RE.test(String(text ?? ''));

  const collapse = (text) =>
    String(text ?? '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  function getEditorText(editor) {
    if (!editor) return '';
    return String(editor.innerText || editor.textContent || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\r/g, '')
      .replace(/\u200b/g, '')
      .replace(/\ufeff/g, '');
  }

  function sendToBackground(message, timeoutMs = 25000) {
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        resolve({ ok: false, error: 'timeout' });
      }, timeoutMs);

      try {
        chrome.runtime.sendMessage(message, (response) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(response || { ok: false, error: 'empty-response' });
          }
        });
      } catch (error) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ ok: false, error: String(error) });
      }
    });
  }

  function isComposer(editor) {
    if (!editor) return false;
    if (editor.closest('[class*="channelTextArea"]')) return true;
    if (!editor.closest('[class*="textArea"]') && !editor.closest('form')) return false;
    // Edytor poza typowym kontenerem kompozytora uznajemy tylko wtedy, gdy
    // znajduje się w dolnej części okna (tam Discord trzyma pole wiadomości).
    const rect = editor.getBoundingClientRect();
    return rect.height > 0 && rect.top > window.innerHeight * 0.5;
  }

  function isNearViewport(element) {
    const rect = element.getBoundingClientRect();
    return rect.bottom > -300 && rect.top < window.innerHeight + 300;
  }

  // ---------------------------------------------------------------------------
  // Ustawienia
  // ---------------------------------------------------------------------------

  function applySettings(next) {
    settings = { ...DEFAULTS, ...next };

    const languagesChanged =
      lastSourceLang !== null &&
      (lastSourceLang !== settings.sourceLang || lastTargetLang !== settings.targetLang);
    lastSourceLang = settings.sourceLang;
    lastTargetLang = settings.targetLang;

    if (languagesChanged) {
      // Stare tłumaczenia są w poprzednim języku — usuwamy je i tłumaczymy od nowa.
      document.querySelectorAll('.dpl-translation').forEach((node) => node.remove());
      document.querySelectorAll('[id^="message-content-"]').forEach((element) => {
        state.delete(element);
      });
      hidePreview();
    }

    if (!settings.enabled || !settings.incoming) {
      document.querySelectorAll('.dpl-translation').forEach((node) => node.remove());
      document.querySelectorAll('[id^="message-content-"]').forEach((element) => {
        state.delete(element);
      });
    }
    if (!settings.enabled || !settings.outgoing || !settings.showPreview) {
      hidePreview();
    }

    updatePreviewLabel();

    if (editorElement && settings.enabled && settings.outgoing && settings.showPreview) {
      schedulePreview();
    }

    const incomingActive = settings.enabled && settings.incoming;
    if (incomingActive !== lastIncomingActive || (languagesChanged && incomingActive)) {
      lastIncomingActive = incomingActive;
      scanDocument(true);
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    const next = { ...settings };
    let touched = false;
    for (const key of Object.keys(DEFAULTS)) {
      if (changes[key]) {
        next[key] = changes[key].newValue;
        touched = true;
      }
    }
    if (touched) applySettings(next);
  });

  // ---------------------------------------------------------------------------
  // Wykrywanie autora wiadomości (żeby nie tłumaczyć własnych)
  // ---------------------------------------------------------------------------

  let currentUserId = null;

  function getCurrentUserId() {
    if (currentUserId) return currentUserId;
    const panels =
      document.querySelector('[class*="panels"]') ||
      document.querySelector('[class*="sidebar"]') ||
      null;
    if (!panels) return null;
    const image = panels.querySelector('img[src*="/avatars/"]');
    if (!image) return null;
    const match = image.src.match(/\/avatars\/(\d+)\//);
    if (match) currentUserId = match[1];
    return currentUserId;
  }

  function getMessageAuthorId(messageElement) {
    const findAvatar = (node) => {
      const images = node.querySelectorAll?.('img[src*="/avatars/"]') || [];
      for (const image of images) {
        // Pomijamy awatary w podglądzie odpowiedzi i embedach — liczy się
        // tylko awatar autora wiadomości.
        if (
          image.closest(
            '[class*="repliedMessage"], [class*="repliedTextContent"], [class*="reply"], [class*="embed"]'
          )
        ) {
          continue;
        }
        const match = image.src.match(/\/avatars\/(\d+)\//);
        if (match) return match[1];
      }
      return null;
    };

    let node = messageElement;
    for (let i = 0; i < 12 && node; i += 1) {
      const authorId = findAvatar(node);
      if (authorId) return authorId;
      node = node.previousElementSibling;
      if (!node || !node.matches || !node.matches('[id^="chat-messages-"]')) break;
    }
    return null;
  }

  function isOwnMessage(contentElement) {
    const message = contentElement.closest('[id^="chat-messages-"]');
    if (!message) return false;
    const me = getCurrentUserId();
    if (!me) return false;
    return getMessageAuthorId(message) === me;
  }

  function isSystemMessage(message) {
    if (!message) return false;
    return Boolean(
      message.querySelector(
        '[class*="systemMessage"], [class*="systemMessageContent"]'
      )
    );
  }

  function isSkippedContainer(contentElement) {
    return Boolean(
      contentElement.closest(
        [
          '[class*="searchResults"]',
          '[class*="searchResult"]',
          '[class*="pinnedMessages"]',
          '[class*="messagesPopout"]',
          '[class*="recentMentions"]',
          '[class*="channelTextArea"]',
          '[class*="quickswitcher"]',
        ].join(',')
      )
    );
  }

  // ---------------------------------------------------------------------------
  // Kolejka tłumaczeń przychodzących
  // ---------------------------------------------------------------------------

  const state = new WeakMap(); // element treści -> { text, reqId, node, attempts }
  const observed = new WeakSet();
  const queued = new Set();
  const queue = [];
  let queueRunning = false;

  function enqueue(element) {
    if (!(element instanceof HTMLElement) || !element.isConnected) return;
    if (queued.has(element)) return;
    queued.add(element);
    queue.push(element);
    pumpQueue();
  }

  async function pumpQueue() {
    if (queueRunning) return;
    queueRunning = true;
    try {
      while (queue.length > 0) {
        const element = queue.shift();
        queued.delete(element);
        try {
          await processIncoming(element);
        } catch (error) {
          console.warn('[DPL] Błąd tłumaczenia wiadomości:', error);
        }
        await sleep(80);
      }
    } finally {
      queueRunning = false;
    }
  }

  async function processIncoming(contentElement, force = false) {
    if (!settings.enabled || !settings.incoming) return;
    if (!contentElement.isConnected) return;
    if (isSkippedContainer(contentElement)) return;

    const message = contentElement.closest('[id^="chat-messages-"]');
    if (!message || isSystemMessage(message)) return;
    if (isOwnMessage(contentElement)) return;

    const text = getEditorText(contentElement).trim();
    if (!text || !hasLetters(text)) return;

    const previous = state.get(contentElement);
    if (!force && previous && previous.text === text) return;

    const reqId = (previous?.reqId || 0) + 1;
    state.set(contentElement, {
      text,
      reqId,
      node: previous?.node || null,
      attempts: previous?.attempts || 0,
    });

    const response = await sendToBackground({
      type: 'translate',
      text,
      to: settings.sourceLang,
      from: settings.targetLang,
    });

    const current = state.get(contentElement);
    if (!current || current.reqId !== reqId || !contentElement.isConnected) return;

    if (!response.ok) {
      // Dwie ciche próby ponowne dla błędów sieciowych.
      const attempts = (current.attempts || 0) + 1;
      if (attempts <= 2 && response.error !== 'protection-lost') {
        state.set(contentElement, { ...current, attempts });
        await sleep(attempts * 1500);
        const latest = state.get(contentElement);
        if (latest && latest.reqId === reqId && contentElement.isConnected) {
          await processIncoming(contentElement, true);
        }
      }
      stats.failed += 1;
      return;
    }

    const translated = String(response.text || '').trim();
    const isSource = sameLang(response.detected, settings.sourceLang);
    const unchanged = collapse(translated) === collapse(text);

    if (!translated || isSource || unchanged) {
      removeTranslation(contentElement);
      return;
    }

    renderTranslation(contentElement, translated, reqId);
    stats.incoming += 1;
  }

  function removeTranslation(contentElement) {
    const existing = state.get(contentElement);
    if (existing?.node) {
      existing.node.remove();
      state.set(contentElement, { ...existing, node: null });
    }
  }

  function renderTranslation(contentElement, translated, reqId) {
    const existingState = state.get(contentElement);
    if (existingState?.node?.isConnected) existingState.node.remove();

    const wrapper = document.createElement('div');
    wrapper.className = 'dpl-translation';
    wrapper.dataset.dplReq = String(reqId);

    const badge = document.createElement('span');
    badge.className = 'dpl-badge';
    badge.textContent = langBadge(settings.sourceLang);
    badge.title = t('incomingBadgeTitle', [langName(settings.sourceLang)]);

    const textNode = document.createElement('span');
    textNode.className = 'dpl-text';
    textNode.textContent = translated;
    textNode.dir = 'auto';

    const hideButton = document.createElement('button');
    hideButton.type = 'button';
    hideButton.className = 'dpl-hide';
    hideButton.title = t('hideTranslation');
    hideButton.setAttribute('aria-label', t('hideTranslation'));
    hideButton.textContent = '×';
    hideButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const hidden = textNode.classList.toggle('dpl-text--hidden');
      hideButton.textContent = hidden ? '+' : '×';
      hideButton.title = hidden ? t('showTranslation') : t('hideTranslation');
      hideButton.setAttribute(
        'aria-label',
        hidden ? t('showTranslation') : t('hideTranslation')
      );
    });

    wrapper.append(badge, textNode, hideButton);
    contentElement.insertAdjacentElement('afterend', wrapper);

    // Po edycji wiadomości Discord może zostawić stary węzeł tłumaczenia.
    const parent = contentElement.parentElement;
    if (parent) {
      parent.querySelectorAll(':scope > .dpl-translation').forEach((node) => {
        if (node !== wrapper) node.remove();
      });
    }

    const nextState = state.get(contentElement) || { text: '', reqId };
    state.set(contentElement, { ...nextState, node: wrapper, attempts: 0 });
  }

  // ---------------------------------------------------------------------------
  // Obserwacja DOM
  // ---------------------------------------------------------------------------

  const intersectionObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          enqueue(entry.target);
        }
      }
    },
    { rootMargin: '400px 0px' }
  );

  function discover(element) {
    if (!(element instanceof HTMLElement)) return;
    if (!observed.has(element)) {
      observed.add(element);
      intersectionObserver.observe(element);
    }
    if (isNearViewport(element)) enqueue(element);
  }

  const dirty = new Set();
  let dirtyTimer = 0;

  function markDirty(element) {
    dirty.add(element);
    clearTimeout(dirtyTimer);
    dirtyTimer = setTimeout(() => {
      const elements = [...dirty];
      dirty.clear();
      for (const element of elements) {
        state.delete(element);
        discover(element);
      }
    }, 400);
  }

  function collectFromNode(node) {
    if (!(node instanceof Element)) return;
    if (node.matches('[id^="message-content-"]')) discover(node);
    node
      .querySelectorAll?.('[id^="message-content-"]')
      .forEach((element) => discover(element));
  }

  const mutationObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'childList') {
        for (const added of mutation.addedNodes) {
          collectFromNode(added);
        }
        const target = mutation.target;
        if (target instanceof Element) {
          const content = target.closest('[id^="message-content-"]');
          if (content) markDirty(content);
        }
      } else if (mutation.type === 'characterData') {
        const parent = mutation.target.parentElement;
        const content = parent?.closest?.('[id^="message-content-"]');
        if (content) markDirty(content);
      }
    }
  });

  function scanDocument(force = false) {
    getCurrentUserId();
    const elements = document.querySelectorAll('[id^="message-content-"]');
    for (const element of elements) {
      if (force) state.delete(element);
      discover(element);
    }
  }

  function startObserving() {
    scanDocument();
    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    // Bezpiecznik na wypadek, gdyby Discord podmienił treść bez mutacji DOM.
    setInterval(() => scanDocument(false), 5000);
  }

  // ---------------------------------------------------------------------------
  // Pasek podglądu nad polem tekstowym
  // ---------------------------------------------------------------------------

  let editorElement = null;
  let previewElement = null;
  let previewLabelElement = null;
  let previewTextElement = null;
  let previewStatusElement = null;
  let previewButton = null;
  let previewTimer = 0;
  let previewSeq = 0;
  let previewVisible = false;

  function ensurePreviewElement() {
    if (previewElement) return previewElement;

    previewElement = document.createElement('div');
    previewElement.className = 'dpl-preview';
    previewElement.hidden = true;

    previewLabelElement = document.createElement('span');
    previewLabelElement.className = 'dpl-preview-label';
    previewLabelElement.textContent = `→ ${langBadge(settings.targetLang)}`;
    previewLabelElement.title = t('previewTranslationTo', [
      langName(settings.targetLang),
    ]);

    previewTextElement = document.createElement('span');
    previewTextElement.className = 'dpl-preview-text';
    previewTextElement.dir = 'auto';

    previewStatusElement = document.createElement('span');
    previewStatusElement.className = 'dpl-preview-status';

    previewButton = document.createElement('button');
    previewButton.type = 'button';
    previewButton.className = 'dpl-preview-original';
    previewButton.textContent = t('previewSendOriginal');
    previewButton.title = t('previewSendOriginalTitle');
    previewButton.addEventListener('mousedown', (event) => event.preventDefault());
    previewButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!editorElement) return;
      const text = getEditorText(editorElement).trim();
      if (!text) return;
      void sendOriginalNow(editorElement, text);
    });

    previewElement.append(previewLabelElement, previewTextElement, previewStatusElement, previewButton);
    document.body.appendChild(previewElement);
    return previewElement;
  }

  function updatePreviewLabel() {
    if (!previewLabelElement) return;
    previewLabelElement.textContent = `→ ${langBadge(settings.targetLang)}`;
    previewLabelElement.title = t('previewTranslationTo', [
      langName(settings.targetLang),
    ]);
  }

  function positionPreview() {
    if (!previewVisible || !previewElement || !editorElement?.isConnected) return;
    const rect = editorElement.getBoundingClientRect();
    const width = Math.min(Math.max(rect.width, 260), 900);
    previewElement.style.left = `${Math.max(8, rect.left)}px`;
    previewElement.style.width = `${width}px`;
    const top = rect.top - previewElement.offsetHeight - 10;
    previewElement.style.top = `${Math.max(8, top)}px`;
  }

  function showPreview() {
    if (!previewElement) return;
    previewVisible = true;
    previewElement.hidden = false;
    positionPreview();
  }

  function hidePreview() {
    previewVisible = false;
    previewSeq += 1;
    if (previewElement) previewElement.hidden = true;
    clearTimeout(previewTimer);
  }

  function setPreviewLoading() {
    ensurePreviewElement();
    previewTextElement.textContent = '';
    previewStatusElement.textContent = t('previewTranslating');
    previewStatusElement.classList.remove('dpl-preview-status--error');
    showPreview();
  }

  function setPreviewText(text) {
    ensurePreviewElement();
    updatePreviewLabel();
    previewStatusElement.textContent = '';
    previewStatusElement.classList.remove('dpl-preview-status--error');
    previewTextElement.textContent = text;
    previewTextElement.dir = 'auto';
    showPreview();
    positionPreview();
  }

  function setPreviewError(message) {
    ensurePreviewElement();
    previewStatusElement.textContent = message;
    previewStatusElement.classList.add('dpl-preview-status--error');
    showPreview();
  }

  function schedulePreview() {
    clearTimeout(previewTimer);

    // W trakcie wysyłki nie odświeżamy podglądu — podmiana tekstu i tak go schowa.
    if (sending) return;

    if (!settings.enabled || !settings.outgoing || !settings.showPreview) {
      hidePreview();
      return;
    }
    if (!editorElement || !editorElement.isConnected) {
      hidePreview();
      return;
    }

    const text = getEditorText(editorElement).trim();
    if (!text || text.startsWith('/') || !hasLetters(text)) {
      hidePreview();
      return;
    }

    setPreviewLoading();
    const seq = (previewSeq += 1);

    previewTimer = setTimeout(async () => {
      const response = await sendToBackground({
        type: 'translate',
        text,
        to: settings.targetLang,
        from: settings.sourceLang,
      });
      if (seq !== previewSeq) return;

      if (!response.ok) {
        setPreviewError(t('previewNoTranslation'));
        return;
      }
      const translated = String(response.text || '').trim();
      if (!translated || collapse(translated) === collapse(text)) {
        hidePreview();
        return;
      }
      setPreviewText(translated);
    }, 500);
  }

  document.addEventListener(
    'input',
    (event) => {
      const target = event.target;
      if (!target?.closest) return;
      const editor = target.closest(
        '[role="textbox"][contenteditable="true"], [data-slate-editor="true"]'
      );
      if (!editor || !isComposer(editor)) return;
      editorElement = editor;
      schedulePreview();
    },
    true
  );

  document.addEventListener(
    'focusin',
    (event) => {
      const target = event.target;
      if (!target?.closest) return;
      const editor = target.closest(
        '[role="textbox"][contenteditable="true"], [data-slate-editor="true"]'
      );
      if (!editor || !isComposer(editor)) return;
      editorElement = editor;
      schedulePreview();
    },
    true
  );

  document.addEventListener(
    'focusout',
    () => {
      setTimeout(() => {
        if (document.activeElement && isComposer(document.activeElement)) return;
        hidePreview();
      }, 150);
    },
    true
  );

  document.addEventListener(
    'scroll',
    () => {
      if (previewVisible) positionPreview();
    },
    true
  );

  window.addEventListener('resize', () => {
    if (previewVisible) positionPreview();
  });

  // ---------------------------------------------------------------------------
  // Wysyłanie (mój język → język rozmówcy)
  // ---------------------------------------------------------------------------

  let sending = false;

  const outgoingDebug = { last: null };

  try {
    window.__dplDebug = outgoingDebug;
  } catch {
    /* ignorujemy */
  }

  function recordOutgoingDebug(entry) {
    outgoingDebug.last = { at: new Date().toISOString(), ...entry };
    console.debug('[DPL] wychodzące', outgoingDebug.last);
  }

  function isAutocompleteOpen(editor = editorElement) {
    if (!editor) return false;
    // Discord ustawia te atrybuty tylko, gdy podpowiedzi są faktycznie otwarte.
    if (editor.getAttribute('aria-expanded') === 'true') return true;
    const activeId = editor.getAttribute('aria-activedescendant');
    if (activeId) {
      const activeOption = document.getElementById(activeId);
      if (activeOption && activeOption.getClientRects().length) return true;
    }
    const form = editor.closest('form');
    const list = form ? form.querySelector('[role="listbox"]') : null;
    if (list && list.getClientRects().length && list.querySelector('[aria-selected="true"]')) {
      return true;
    }
    return false;
  }

  function makeEnterEvent(type) {
    const event = new KeyboardEvent(type, {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true,
      composed: true,
    });
    for (const property of ['keyCode', 'which']) {
      if (event[property] === 13) continue;
      try {
        Object.defineProperty(event, property, { get: () => 13 });
      } catch {
        /* ignorujemy */
      }
    }
    return event;
  }

  async function selectEditorContents(editor) {
    // Po fokusie Slate asynchronicznie przywraca WŁASNE zaznaczenie, więc
    // zaznaczamy ponownie i dajemy mu chwilę na synchronizację (selectionchange).
    for (let attempt = 0; attempt < 3; attempt += 1) {
      editor.focus();
      await sleep(30);
      const selection = window.getSelection();
      if (!selection) return false;
      const range = document.createRange();
      range.selectNodeContents(editor);
      selection.removeAllRanges();
      selection.addRange(range);
      await sleep(40);
      const active = document.activeElement;
      if (!active || (active !== editor && !editor.contains(active))) continue;
      if (
        selection.rangeCount &&
        editor.contains(selection.anchorNode) &&
        editor.contains(selection.focusNode)
      ) {
        return true;
      }
    }
    return false;
  }

  function buildPasteEvent(text, useBeforeInput) {
    const dataTransfer = new DataTransfer();
    dataTransfer.setData('text/plain', text);

    if (useBeforeInput) {
      const event = new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        composed: true,
        inputType: 'insertFromPaste',
        data: text,
        dataTransfer,
      });
      if (!event.dataTransfer) {
        try {
          Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
        } catch {
          /* Slate użyje event.data */
        }
      }
      return event;
    }

    return new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      composed: true,
      clipboardData: dataTransfer,
    });
  }

  function waitForPaint() {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      requestAnimationFrame(() => requestAnimationFrame(finish));
      setTimeout(finish, 120);
    });
  }

  function composerTextMatches(editor, text) {
    return collapse(getEditorText(editor)) === collapse(text);
  }

  // Podmienia treść pola tak, żeby zaktualizował się MODEL Slate, a nie tylko
  // DOM. `execCommand('insertText')` zmieniał wyłącznie DOM, więc Discord
  // wysyłał oryginał ze swojego stanu.
  async function replaceComposerText(editor, text) {
    // 1) paste (Slate obsługuje wklejenie czystego tekstu przez insertData),
    // 2) beforeinput insertFromPaste (droga, której Chrome używa przy wklejaniu).
    for (const useBeforeInput of [false, true]) {
      if (!editor.isConnected) return { ok: false, method: 'disconnected' };
      if (!(await selectEditorContents(editor))) continue;
      editor.dispatchEvent(buildPasteEvent(text, useBeforeInput));
      await sleep(100);
      await waitForPaint();
      await sleep(40);
      if (!editor.isConnected) return { ok: false, method: 'disconnected' };
      if (composerTextMatches(editor, text)) {
        return { ok: true, method: useBeforeInput ? 'beforeinput' : 'paste' };
      }
    }
    return { ok: false, method: 'none' };
  }

  function findSendButton(editor) {
    const form = editor.closest('form');
    if (form) {
      const submit = form.querySelector('button[type="submit"]');
      if (submit) return submit;
      const byClass = form.querySelector('button[class*="sendButton"]');
      if (byClass) return byClass;
    }
    return (
      document.querySelector('button[class*="sendButton"]') ||
      [...document.querySelectorAll('button')].find((button) =>
        /^(send message|wyślij wiadomość)$/i.test(
          (button.getAttribute('aria-label') || '').trim()
        )
      ) ||
      null
    );
  }

  async function trySend(editor, expectedText) {
    // Nie wysyłamy, dopóki w polu nie ma dokładnie tego, co chcemy wysłać —
    // inaczej przy rozjechanym stanie Slate poszedłby oryginał.
    if (expectedText != null && !composerTextMatches(editor, expectedText)) {
      return false;
    }

    editor.focus();
    await sleep(30);

    if (expectedText != null && !composerTextMatches(editor, expectedText)) {
      // Fokus potrafi wywołać przerysowanie z modelu Slate.
      return false;
    }

    editor.dispatchEvent(makeEnterEvent('keydown'));
    editor.dispatchEvent(makeEnterEvent('keypress'));
    editor.dispatchEvent(makeEnterEvent('keyup'));

    await sleep(120);

    if (!editor.isConnected) return true;
    if (!getEditorText(editor).trim()) return true;

    const sendButton = findSendButton(editor);

    if (sendButton && !sendButton.disabled) {
      if (expectedText != null && !composerTextMatches(editor, expectedText)) {
        return false;
      }
      sendButton.click();
      await sleep(150);
    }

    if (!editor.isConnected) return true;
    return !getEditorText(editor).trim();
  }

  let toastTimer = 0;

  function showToast(message, isError = false) {
    let toast = document.querySelector('.dpl-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.className = 'dpl-toast';
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.toggle('dpl-toast--error', Boolean(isError));
    toast.classList.add('dpl-toast--visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove('dpl-toast--visible');
    }, 4500);
  }

  async function sendOriginalNow(editor, text) {
    if (sending) return;
    sending = true;
    try {
      const sent = await trySend(editor, text);
      if (sent) {
        hidePreview();
      } else {
        showToast(t('toastSendFailed'), true);
      }
    } finally {
      sending = false;
    }
  }

  async function handleOutgoing(editor, originalText) {
    if (sending) return;
    sending = true;

    try {
      setPreviewLoading();
      const response = await sendToBackground({
        type: 'translate',
        text: originalText,
        to: settings.targetLang,
        from: settings.sourceLang,
      });

      if (!editor.isConnected) {
        hidePreview();
        return;
      }

      if (!response.ok) {
        stats.failed += 1;
        setPreviewError(t('previewTranslationFailed'));
        showToast(t('toastTranslateFailedRetry'), true);
        return;
      }

      let outgoing = String(response.text || '').trim();
      const noChange =
        !response.changed || collapse(outgoing) === collapse(originalText);

      if (!outgoing) {
        setPreviewError(t('previewEmptyTranslation'));
        showToast(t('toastTranslateFailedSendOriginal'), true);
        return;
      }

      if (noChange && sameLang(response.detected, settings.targetLang)) {
        // Wiadomość już jest w języku docelowym — wysyłamy bez zmian.
        outgoing = originalText;
      } else if (noChange) {
        // Wynik się nie zmienił, a to nie język docelowy — to błąd,
        // nie wysyłamy po cichu oryginału.
        setPreviewError(t('previewTranslationFailed'));
        showToast(t('toastTranslateFailedEdit'), true);
        return;
      }

      if (collapse(getEditorText(editor)) !== collapse(originalText)) {
        // Ktoś dopisał coś w trakcie tłumaczenia — nie nadpisujemy tego.
        hidePreview();
        showToast(t('toastEditorChanged'), true);
        return;
      }

      const needsReplace = collapse(outgoing) !== collapse(originalText);
      let method = 'none';

      if (needsReplace) {
        let replacement = await replaceComposerText(editor, outgoing);
        if (!replacement.ok) {
          // Jedna spokojniejsza próba — React mógł właśnie przerysować pole.
          replacement = await replaceComposerText(editor, outgoing);
        }
        method = replacement.method;
        if (!replacement.ok) {
          recordOutgoingDebug({
            action: 'replace-failed',
            method,
            detected: response.detected,
            originalText,
            outgoing,
          });
          setPreviewError(t('previewReplaceFailed'));
          showToast(t('toastReplaceFailed'), true);
          return;
        }
      }

      const sent = await trySend(editor, outgoing);
      if (sent) {
        if (needsReplace) stats.outgoing += 1;
        hidePreview();
        recordOutgoingDebug({
          action: 'sent',
          method,
          detected: response.detected,
          source: settings.sourceLang,
          target: settings.targetLang,
          originalText,
          outgoing,
        });
      } else if (composerTextMatches(editor, outgoing)) {
        recordOutgoingDebug({
          action: 'not-sent',
          method,
          detected: response.detected,
          originalText,
          outgoing,
        });
        setPreviewText(outgoing);
        showToast(t('toastTranslationInField'));
      } else {
        // Pole wróciło do oryginału — nie wysyłamy go po cichu.
        recordOutgoingDebug({
          action: 'reverted',
          method,
          detected: response.detected,
          originalText,
          outgoing,
          actual: getEditorText(editor).trim(),
        });
        hidePreview();
        showToast(t('toastReverted'), true);
      }
    } finally {
      sending = false;
    }
  }

  document.addEventListener(
    'keydown',
    (event) => {
      // Ignorujemy zdarzenia syntetyczne (m.in. własne Enter wysyłające wiadomość).
      if (!event.isTrusted) return;
      if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;

      const target = event.target;
      if (!target?.closest) return;
      const editor = target.closest(
        '[role="textbox"][contenteditable="true"], [data-slate-editor="true"]'
      );
      if (!editor || !isComposer(editor)) return;

      if (event.shiftKey || event.ctrlKey || event.metaKey) return;
      if (!settings.enabled || !settings.outgoing) return;

      const text = getEditorText(editor).trim();
      if (!text || text.startsWith('/')) return;

      // Alt+Enter — wyślij oryginał bez tłumaczenia.
      if (event.altKey) {
        event.preventDefault();
        event.stopImmediatePropagation();
        event.stopPropagation();
        editorElement = editor;
        void sendOriginalNow(editor, text);
        return;
      }

      if (isAutocompleteOpen(editor)) return;
      if (!hasLetters(text)) return;

      event.preventDefault();
      event.stopImmediatePropagation();
      event.stopPropagation();

      editorElement = editor;
      void handleOutgoing(editor, text);
    },
    true
  );

  // ---------------------------------------------------------------------------
  // Komunikacja z popupem
  // ---------------------------------------------------------------------------

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'ping') {
      sendResponse({ ok: true, settings, stats });
      return true;
    }
    return false;
  });

  // ---------------------------------------------------------------------------
  // Start
  // ---------------------------------------------------------------------------

  function boot() {
    let started = false;

    const start = (stored) => {
      if (started) return;
      started = true;
      applySettings(stored && typeof stored === 'object' ? stored : {});
      startObserving();
    };

    try {
      chrome.storage.sync.get(DEFAULTS, (stored) => start(stored || {}));
    } catch {
      start({});
    }

    // Bezpiecznik: gdyby callback storage nigdy nie przyszedł.
    setTimeout(() => start(settings), 1500);
  }

  if (document.body) {
    boot();
  } else {
    window.addEventListener('DOMContentLoaded', boot, { once: true });
  }
})();
