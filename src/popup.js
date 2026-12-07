const DEFAULTS = {
  enabled: true,
  incoming: true,
  outgoing: true,
  showPreview: true,
  sourceLang: 'pl',
  targetLang: 'en',
};

const FIELDS = ['enabled', 'incoming', 'outgoing', 'showPreview'];

// Kody zgodne z Google Translate. Lista jest celowo ograniczona do
// najczęstszych języków — kolejne można dopisać w tym miejscu.
const LANGUAGE_CODES = [
  'af', 'ar', 'az', 'be', 'bg', 'bn', 'bs', 'ca', 'cs', 'cy', 'da', 'de',
  'el', 'en', 'eo', 'es', 'et', 'eu', 'fa', 'fi', 'fil', 'fr', 'ga', 'gl',
  'gu', 'he', 'hi', 'hr', 'hu', 'hy', 'id', 'is', 'it', 'ja', 'ka', 'kk',
  'kn', 'ko', 'lt', 'lv', 'mk', 'ml', 'mn', 'mr', 'ms', 'mt', 'ne', 'nl',
  'no', 'pa', 'pl', 'pt', 'ro', 'ru', 'si', 'sk', 'sl', 'sq', 'sr', 'sv',
  'sw', 'ta', 'te', 'th', 'tr', 'uk', 'ur', 'uz', 'vi', 'zh-CN', 'zh-TW',
];

const SAMPLES = {
  pl: 'Cześć, jak się masz?',
  en: 'Hello, how are you?',
  de: 'Hallo, wie geht es dir?',
  es: 'Hola, ¿cómo estás?',
  fr: 'Salut, comment vas-tu ?',
  it: 'Ciao, come stai?',
  pt: 'Olá, como você está?',
  nl: 'Hallo, hoe gaat het?',
  ru: 'Привет, как дела?',
  uk: 'Привіт, як справи?',
  cs: 'Ahoj, jak se máš?',
  sk: 'Ahoj, ako sa máš?',
  sv: 'Hej, hur mår du?',
  no: 'Hei, hvordan har du det?',
  da: 'Hej, hvordan har du det?',
  fi: 'Hei, mitä kuuluu?',
  hu: 'Szia, hogy vagy?',
  ro: 'Salut, ce mai faci?',
  tr: 'Merhaba, nasılsın?',
  ja: 'こんにちは、元気ですか？',
  ko: '안녕하세요, 어떻게 지내세요?',
  'zh-CN': '你好，你好吗？',
  'zh-TW': '你好，你好嗎？',
};

const $ = (id) => document.getElementById(id);

let languageDisplay = null;
let lastSourceLang = DEFAULTS.sourceLang;
let lastTargetLang = DEFAULTS.targetLang;

function uiLocale() {
  try {
    const ui = String(chrome.i18n.getUILanguage() || 'en');
    // Obsługiwane języki interfejsu; inne locale korzystają z angielskiego.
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

function displayNames() {
  if (languageDisplay) return languageDisplay;
  try {
    languageDisplay = new Intl.DisplayNames([uiLocale()], {
      type: 'language',
      fallback: 'code',
    });
  } catch {
    languageDisplay = { of: (code) => code };
  }
  return languageDisplay;
}

function languageName(code) {
  try {
    return displayNames().of(code) || code;
  } catch {
    return code;
  }
}

function languageBadge(code) {
  return String(code || '').split('-')[0].toUpperCase();
}

function setStatus(kind, text) {
  const box = $('status');
  const dot = box.querySelector('.dot');
  dot.className = `dot dot--${kind}`;
  $('statusText').textContent = text;
}

function setStatsVisibility(visible) {
  $('stats').hidden = !visible;
}

function renderStats(stats) {
  if (!stats) return;
  $('statIncoming').textContent = String(stats.incoming ?? 0);
  $('statOutgoing').textContent = String(stats.outgoing ?? 0);
  $('statFailed').textContent = String(stats.failed ?? 0);
  setStatsVisibility(true);
}

function updateDependentState() {
  const enabled = $('enabled').checked;
  $('directions').classList.toggle('is-disabled', !enabled);
}

function applyStaticText() {
  document.title = t('popupTitle');
  document.documentElement.lang = uiLocale();
  document.querySelectorAll('[data-i18n]').forEach((element) => {
    element.textContent = t(element.dataset.i18n);
  });
}

function buildLanguageSelect(select, selected) {
  const sorted = [...LANGUAGE_CODES].sort((a, b) =>
    languageName(a).localeCompare(languageName(b), uiLocale())
  );
  select.replaceChildren(
    ...sorted.map((code) => {
      const option = document.createElement('option');
      option.value = code;
      option.textContent = `${languageName(code)} (${languageBadge(code)})`;
      return option;
    })
  );
  if (sorted.includes(selected)) select.value = selected;
}

function sanitizeStoredLanguages(stored) {
  const source = LANGUAGE_CODES.includes(stored.sourceLang)
    ? stored.sourceLang
    : DEFAULTS.sourceLang;
  let target = LANGUAGE_CODES.includes(stored.targetLang)
    ? stored.targetLang
    : DEFAULTS.targetLang;
  if (source === target) {
    target = source === 'en' ? 'pl' : 'en';
  }
  return { source, target };
}

function updateDirectionLabels() {
  const source = $('sourceLang').value;
  const target = $('targetLang').value;
  $('incomingLabel').textContent = t('incomingDirection', [
    languageBadge(target),
    languageBadge(source),
  ]);
  $('outgoingLabel').textContent = t('outgoingDirection', [
    languageBadge(source),
    languageBadge(target),
  ]);
  $('testButton').textContent = t('testTranslateTo', [languageName(target)]);
}

function updateTestSample(previousSource, nextSource) {
  const input = $('testInput');
  const current = input.value.trim();
  const knownSamples = new Set(Object.values(SAMPLES));
  if (!current || knownSamples.has(current) || current === SAMPLES[previousSource]) {
    input.value = SAMPLES[nextSource] || current;
  }
}

async function saveLanguages() {
  await chrome.storage.sync.set({
    sourceLang: $('sourceLang').value,
    targetLang: $('targetLang').value,
  });
}

function bindLanguageSelects() {
  const source = $('sourceLang');
  const target = $('targetLang');

  source.addEventListener('change', async () => {
    if (source.value === target.value) {
      // Ta sama para języków nie ma sensu — zamieniamy drugą listę.
      target.value = lastSourceLang;
    }
    const previousSource = lastSourceLang;
    lastSourceLang = source.value;
    lastTargetLang = target.value;
    updateTestSample(previousSource, source.value);
    updateDirectionLabels();
    await saveLanguages();
    void refreshStatus();
  });

  target.addEventListener('change', async () => {
    if (target.value === source.value) {
      source.value = lastTargetLang;
    }
    const previousSource = lastSourceLang;
    lastSourceLang = source.value;
    lastTargetLang = target.value;
    updateTestSample(previousSource, source.value);
    updateDirectionLabels();
    await saveLanguages();
    void refreshStatus();
  });
}

async function refreshStatus() {
  let tab;
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  } catch {
    setStatus('warn', t('statusNoTabAccess'));
    return;
  }

  if (!tab?.id) {
    setStatus('off', t('statusNoActiveTab'));
    setStatsVisibility(false);
    return;
  }

  const isDiscord = /^https:\/\/discord\.com\//.test(tab.url || '');
  if (!isDiscord) {
    setStatus('off', t('statusOpenDiscord'));
    setStatsVisibility(false);
    return;
  }

  try {
    const response = await chrome.tabs.sendMessage(tab.id, { type: 'ping' });
    if (response?.ok) {
      setStatus('on', t('statusActive'));
      renderStats(response.stats);
    } else {
      setStatus('warn', t('statusRefresh'));
    }
  } catch {
    setStatus('warn', t('statusRefreshF5'));
    setStatsVisibility(false);
  }
}

async function init() {
  applyStaticText();
  const stored = await chrome.storage.sync.get(DEFAULTS);
  for (const field of FIELDS) {
    $(field).checked = Boolean(stored[field]);
    $(field).addEventListener('change', async () => {
      await chrome.storage.sync.set({ [field]: $(field).checked });
      updateDependentState();
      void refreshStatus();
    });
  }

  ({ source: lastSourceLang, target: lastTargetLang } = sanitizeStoredLanguages(stored));
  if (stored.sourceLang !== lastSourceLang || stored.targetLang !== lastTargetLang) {
    await chrome.storage.sync.set({
      sourceLang: lastSourceLang,
      targetLang: lastTargetLang,
    });
  }

  buildLanguageSelect($('sourceLang'), lastSourceLang);
  buildLanguageSelect($('targetLang'), lastTargetLang);
  $('testInput').value = SAMPLES[lastSourceLang] || $('testInput').value;

  bindLanguageSelects();
  updateDependentState();
  updateDirectionLabels();
  await refreshStatus();

  // Statystyki odświeżają się, dopóki popup jest otwarty.
  setInterval(() => void refreshStatus(), 1500);

  $('testButton').addEventListener('click', async () => {
    const input = $('testInput');
    const output = $('testOutput');
    const sourceLang = $('sourceLang').value;
    const targetLang = $('targetLang').value;
    const text = input.value.trim() || SAMPLES[sourceLang] || '';

    if (!text) {
      output.textContent = t('testEmpty');
      return;
    }

    output.textContent = t('testTranslating');
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'translate',
        text,
        to: targetLang,
        from: sourceLang,
      });
      if (response?.ok) {
        output.textContent = response.text;
        if (response.fallback) output.textContent += '  ' + t('fallbackMyMemory');
      } else {
        output.textContent = t('testError', [response?.error || t('unknownError')]);
      }
    } catch (error) {
      output.textContent = t('testError', [error?.message || String(error)]);
    }
  });

  $('testInput').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      $('testButton').click();
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  void init();
});
