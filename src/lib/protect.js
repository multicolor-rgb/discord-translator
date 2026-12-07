/**
 * Ochrona składni Discorda przed tłumaczeniem.
 *
 * Zanim tekst trafi do translatora, fragmenty, których nie wolno ruszać
 * (bloki kodu, inline code, wzmianki, linki, emoji, znaczniki czasu)
 * są podmieniane na tokeny [[DPL0]], [[DPL1]] itd., a po tłumaczeniu
 * przywracane w oryginalnej formie.
 */

const PATTERNS = [
  // Bloki kodu (także niedomknięte)
  /```[\s\S]*?(?:```|$)/g,
  // Inline code
  /`[^`\n]+`/g,
  // Niestandardowe emoji <:nazwa:id> oraz animowane <a:nazwa:id>
  /<a?:[A-Za-z0-9_~]+:\d+>/g,
  // Wzmianki użytkownika / roli
  /<@[!&]?\d+>/g,
  // Wzmianki kanału
  /<#\d+>/g,
  // Znaczniki czasu <t:123:R>
  /<t:\d+(?::[tTdDfFR])?>/g,
  // Linki
  /https?:\/\/[^\s<>()]+/g,
];

const TOKEN_RE = /\[\[DPL(\d+)\]\]/g;
const TOKEN_LOOSE_RE = /\[\[\s*DPL\s*(\d+)\s*\]\]/gi;

/** @param {string} text */
export function protect(text) {
  const tokens = [];
  let out = String(text ?? '');

  for (const re of PATTERNS) {
    out = out.replace(re, (match) => {
      const index = tokens.length;
      tokens.push(match);
      return `[[DPL${index}]]`;
    });
  }

  return { text: out, tokens };
}

/**
 * @param {string} text
 * @param {string[]} tokens
 * @returns {{ text: string, complete: boolean }}
 */
export function restore(text, tokens) {
  const source = String(text ?? '');
  const seen = new Set();

  TOKEN_LOOSE_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_LOOSE_RE.exec(source)) !== null) {
    seen.add(Number(m[1]));
  }

  // Token mógł zniknąć (translator go usunął) albo się rozjechać.
  // Brak choćby jednego tokenu oznacza, że wyniku nie można bezpiecznie użyć.
  let complete = true;
  for (let i = 0; i < tokens.length; i += 1) {
    if (!seen.has(i)) {
      complete = false;
      break;
    }
  }

  const out = source.replace(TOKEN_LOOSE_RE, (match, index) => {
    const token = tokens[Number(index)];
    return token === undefined ? match : token;
  });

  return { text: out, complete };
}

/**
 * Dzieli tekst na fragmenty nie dłuższe niż `max`, nie przecinając tokenów
 * i preferując granice zdań / akapitów. Sklejenie fragmentów daje oryginał.
 *
 * @param {string} text
 * @param {number} max
 * @returns {string[]}
 */
export function splitText(text, max) {
  const source = String(text ?? '');
  if (source.length <= max) return [source];

  const chunks = [];
  let rest = source;

  while (rest.length > max) {
    let cut = -1;

    const newline = rest.lastIndexOf('\n', max);
    const space = rest.lastIndexOf(' ', max);

    if (newline > max * 0.5) {
      cut = newline + 1;
    } else if (space > max * 0.5) {
      cut = space + 1;
    } else {
      cut = max;
    }

    // Nie przecinaj tokenu w połowie.
    const lastOpen = rest.lastIndexOf('[[', cut);
    const lastClose = rest.lastIndexOf(']]', cut);
    if (lastOpen > lastClose && lastOpen > max * 0.3) {
      cut = lastOpen;
    }

    if (cut <= 0) cut = max;

    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }

  if (rest) chunks.push(rest);
  return chunks;
}

/** Zwraca indeksy tokenów występujących w tekście (do testów / debugowania). */
export function tokenIndexes(text) {
  return [...String(text ?? '').matchAll(TOKEN_RE)].map((m) => Number(m[1]));
}
