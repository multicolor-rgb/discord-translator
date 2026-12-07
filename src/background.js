import { protect, restore, splitText } from './lib/protect.js';

const DEFAULTS = {
  enabled: true,
  incoming: true,
  outgoing: true,
  showPreview: true,
  sourceLang: 'pl',
  targetLang: 'en',
};

const LANG_CODE_RE = /^[a-z]{2,3}(?:-[a-z]{2,4})?$/i;

const GOOGLE_ENDPOINT = 'https://translate.googleapis.com/translate_a/single';
const GOOGLE_LITE_ENDPOINT = 'https://clients5.google.com/translate_a/t';
const MYMEMORY_ENDPOINT = 'https://api.mymemory.translated.net/get';

const MAX_CHUNK = 1600;
const MAX_FALLBACK_CHUNK = 450;
const FETCH_TIMEOUT_MS = 6000;
const MIN_REQUEST_INTERVAL_MS = 220;
const CACHE_MAX = 800;

/** @type {Map<string, any>} */
const cache = new Map();

// Prosta kolejka: jedno zapytanie naraz, minimalny odstęp między requestami.
let chain = Promise.resolve();
let lastRequestAt = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function schedule(task) {
  const run = chain.then(async () => {
    const wait = MIN_REQUEST_INTERVAL_MS - (Date.now() - lastRequestAt);
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    return task();
  });
  chain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function normalize(value) {
  return String(value ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchText(url, timeout = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
      headers: { Accept: 'application/json, text/plain, */*' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

function parseGoogleResponse(raw) {
  const data = JSON.parse(raw);
  const segments = Array.isArray(data?.[0]) ? data[0] : [];
  const text = segments
    .map((segment) => (Array.isArray(segment) ? segment[0] || '' : ''))
    .join('');
  const detected = typeof data?.[2] === 'string' ? data[2] : '';
  return { text, detected };
}

async function googleTranslate(chunk, target, source = 'auto') {
  const url =
    `${GOOGLE_ENDPOINT}?client=gtx&dt=t` +
    `&sl=${encodeURIComponent(source)}` +
    `&tl=${encodeURIComponent(target)}` +
    `&q=${encodeURIComponent(chunk)}`;

  const raw = await fetchText(url);
  const parsed = parseGoogleResponse(raw);
  if (!parsed.text) throw new Error('Puste tłumaczenie (Google)');
  return parsed;
}

/**
 * Alternatywny, lżejszy endpoint Google (używany m.in. przez słownik Chrome).
 * Format: [["tłumaczenie", "wykryty_język"]]
 */
async function googleTranslateLite(chunk, target) {
  const url =
    `${GOOGLE_LITE_ENDPOINT}?client=dict-chrome-ex` +
    `&sl=auto&tl=${encodeURIComponent(target)}` +
    `&q=${encodeURIComponent(chunk)}`;

  const raw = await fetchText(url);
  const data = JSON.parse(raw);

  let text = '';
  let detected = '';

  if (typeof data?.[0] === 'string') {
    text = data[0];
    detected = typeof data[1] === 'string' ? data[1] : '';
  } else if (Array.isArray(data?.[0])) {
    if (Array.isArray(data[0][0])) {
      // Wiele zapytań: [["t1","en"],["t2","en"]]
      text = data.map((entry) => entry?.[0] || '').join('');
      detected = data[0]?.[1] || '';
    } else {
      // Jedno zapytanie: [["tłumaczenie","en"]]
      text = data[0][0] || '';
      detected = data[0][1] || '';
    }
  }

  if (!text) throw new Error('Puste tłumaczenie (Google lite)');
  return { text, detected };
}

function decodeEntities(value) {
  return String(value ?? '')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

async function myMemoryTranslate(chunk, target, sourceHint) {
  const source = sourceHint === 'auto' ? 'en' : sourceHint;
  const url =
    `${MYMEMORY_ENDPOINT}?q=${encodeURIComponent(chunk)}` +
    `&langpair=${encodeURIComponent(source)}|${encodeURIComponent(target)}`;

  const raw = await fetchText(url, 6000);
  const data = JSON.parse(raw);
  const translated = data?.responseData?.translatedText;

  if (!translated || /MYMEMORY WARNING/i.test(translated)) {
    throw new Error('Puste tłumaczenie (MyMemory)');
  }
  if (Number(data?.responseStatus) >= 400) {
    throw new Error(`MyMemory: ${data.responseStatus}`);
  }

  return { text: decodeEntities(translated), detected: source };
}

function remember(key, value) {
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
  cache.set(key, value);
}

/**
 * Tłumaczy tekst z automatyczną detekcją języka źródłowego.
 *
 * @param {string} text
 * @param {string} target kod języka docelowego (np. 'en', 'de', 'zh-CN')
 * @param {string} fallbackSource język, którego użyjemy, gdy Google zawiedzie
 */
async function translateText(text, target, fallbackSource) {
  const sourceText = String(text ?? '');
  if (!sourceText.trim()) {
    return { ok: true, text: sourceText, detected: '', changed: false };
  }

  const cacheKey = `${target}\u0000${fallbackSource}\u0000${sourceText}`;
  const cached = cache.get(cacheKey);
  if (cached) return { ...cached, cached: true };

  const { text: protectedText, tokens } = protect(sourceText);
  const chunks = splitText(protectedText, MAX_CHUNK);

  let detected = '';
  let fallbackUsed = false;
  let primaryDown = false;
  let liteDown = false;
  const parts = [];

  for (const chunk of chunks) {
    let piece = null;

    if (!primaryDown) {
      try {
        piece = await schedule(() => googleTranslate(chunk, target, 'auto'));
      } catch {
        primaryDown = true;
        piece = null;
      }
    }

    if (!piece && !liteDown) {
      try {
        piece = await schedule(() => googleTranslateLite(chunk, target));
      } catch {
        liteDown = true;
        piece = null;
      }
    }

    if (piece && !detected && piece.detected) detected = piece.detected;

    if (!piece) {
      try {
        piece = await schedule(async () => {
          const subChunks = splitText(chunk, MAX_FALLBACK_CHUNK);
          const subParts = [];
          let subDetected = '';
          for (const subChunk of subChunks) {
            const sub = await myMemoryTranslate(subChunk, target, fallbackSource);
            if (!subDetected) subDetected = sub.detected;
            subParts.push(sub.text);
            await sleep(80);
          }
          return { text: subParts.join(' '), detected: subDetected };
        });
        fallbackUsed = true;
      } catch (fallbackError) {
        return {
          ok: false,
          error: `${fallbackError?.message || fallbackError}`,
          text: sourceText,
          detected,
        };
      }
    }

    parts.push(piece.text);
  }

  const restored = restore(parts.join(' '), tokens);
  if (!restored.complete) {
    // Translator zgubił fragment, którego nie wolno ruszać.
    // Lepiej nie pokazywać / nie wysyłać zniekształconego tekstu.
    return {
      ok: false,
      error: 'protection-lost',
      text: sourceText,
      detected,
    };
  }

  const result = {
    ok: true,
    text: restored.text,
    detected,
    changed: normalize(restored.text) !== normalize(sourceText),
    fallback: fallbackUsed,
  };

  remember(cacheKey, result);
  return result;
}

async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULTS);
  return { ...DEFAULTS, ...stored };
}

async function updateBadge() {
  const settings = await getSettings();
  await chrome.action.setBadgeText({ text: settings.enabled ? '' : 'OFF' });
  if (!settings.enabled) {
    await chrome.action.setBadgeBackgroundColor({ color: '#ed4245' });
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.sync.get(DEFAULTS);
  await chrome.storage.sync.set({ ...DEFAULTS, ...existing });
  await updateBadge();
});

chrome.runtime.onStartup.addListener(updateBadge);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.enabled) updateBadge();
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-translation') return;
  const settings = await getSettings();
  await chrome.storage.sync.set({ enabled: !settings.enabled });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;

  if (message.type === 'translate') {
    const target =
      typeof message.to === 'string' && LANG_CODE_RE.test(message.to)
        ? message.to
        : DEFAULTS.targetLang;
    const fallbackSource =
      typeof message.from === 'string' && LANG_CODE_RE.test(message.from)
        ? message.from
        : DEFAULTS.sourceLang;
    translateText(String(message.text ?? ''), target, fallbackSource)
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }

  if (message.type === 'getSettings') {
    getSettings()
      .then(sendResponse)
      .catch((error) => sendResponse({ ...DEFAULTS, error: String(error) }));
    return true;
  }

  return false;
});
