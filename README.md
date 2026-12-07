# Discord Translator

**[Polski](README.pl.md) | English**

A Chrome extension (Manifest V3) that translates Discord Web chats **both ways**
between the languages you choose:

- **Incoming messages** are translated into **your language** and shown under
  the original.
- **Outgoing messages** are translated into **your conversation partner's
  language** and sent automatically.
- Default pair: **Polish ⇄ English** — both languages are configurable.
- **Enter** sends the translation, **Alt+Enter** sends the original message.

Works on **discord.com** in Chrome / Chromium (web version). The Discord desktop
app is not supported.

## Features

- Bidirectional translation with a configurable language pair.
- Translation preview above the message box.
- Per-direction toggles (incoming / outgoing / preview).
- Global on/off switch and **Alt + T** shortcut.
- Protection of mentions, links, custom emoji and code blocks during translation.
- Free Google Translate endpoint (no API key), with fallback providers.
- In-memory cache and request queue to reduce API usage.
- UI localized to the Chrome UI language (Polish and English included; other
  locales fall back to English).
- Works entirely in the browser — no account, no own server, no telemetry.

## Install from a release (recommended)

1. Open the [Releases](https://github.com/multicolor-rgb/discord-translator/releases/latest) page.
2. Download **`discord-translator-1.1.0.zip`** from the latest release.
3. Extract the ZIP. You should get a folder named `discord-translator-1.1.0`.
4. Open `chrome://extensions` in Chrome.
5. Enable **Developer mode** (toggle in the top-right corner).
6. Click **Load unpacked** and select the extracted `discord-translator-1.1.0`
   folder (the one containing `manifest.json`).
7. Open or refresh `https://discord.com/app`.
8. Pin the extension to the toolbar and open its popup to choose your languages.

> There is no Chrome Web Store release. The extension is installed as an
> unpacked extension, which is normal for GitHub-distributed Chrome extensions.

## Install from source

```bash
git clone https://github.com/multicolor-rgb/discord-translator.git
cd discord-translator
```

Then:

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the cloned `discord-translator` folder.
4. Open or refresh `https://discord.com/app`.

After updating the code, click **Reload** on the extension card in
`chrome://extensions` and refresh Discord (F5).

## Usage

### Incoming messages

Every message from another person that is not already in your language gets a
small line under the original with a language badge (e.g. **PL**) and the
translation. Click `×` to hide it and `+` to show it again.

Your own messages, system messages, search results and pinned-message popouts
are skipped.

### Outgoing messages

Type in your language in the Discord message box and press **Enter**:

1. the extension translates the text into your conversation partner's language,
2. replaces the text in the message box,
3. sends the message.

A preview bar appears above the message box after you stop typing for about
0.5 s. You can click **“send original”** if you do not want to translate a
specific message.

| Shortcut | Action |
|---|---|
| **Enter** | Sends the translation |
| **Alt + Enter** | Sends the original, without translation |
| **Shift + Enter** | New line |
| **Alt + T** | Enable/disable the extension |

Text starting with `/` is treated as a Discord command and is not translated.
If the translation fails, the message is **not** sent silently in the original
language — you get a notification and the text stays in the box.

## Settings

Open the extension popup (toolbar icon) to configure:

- **My language** — incoming messages are translated into it and your messages
  are translated from it,
- **Translate to** — your conversation partner's language; your messages are
  translated into it,
- global translation on/off (**Alt + T**),
- incoming and outgoing translation separately,
- preview before sending,
- a quick translation test in the selected direction.

Settings are stored in `chrome.storage.sync` and apply immediately, without
refreshing Discord. The shortcut can be changed at
`chrome://extensions/shortcuts`.

The **settings UI and in-page messages follow the Chrome UI language**.
Polish and English are included; other Chrome locales use English. Additional
languages can be added under `_locales/<code>/messages.json`.

## How it works

- **Content script** (`src/content.js`) observes the Discord DOM. New messages
  are detected with `MutationObserver`, and only visible messages are translated
  (`IntersectionObserver`) to avoid wasting the rate limit on the whole history.
- **Service worker** (`src/background.js`) performs translations so that CORS
  restrictions do not apply. It queues requests, caches results and provides
  fallbacks. The source language is auto-detected; target languages come from
  the selected pair.
- **Translation providers**, in order:
  1. `translate.googleapis.com` (free Google endpoint, no API key),
  2. `clients5.google.com/translate_a/t` (lighter Google endpoint),
  3. MyMemory (fallback, daily limit).
- **Syntax protection** (`src/lib/protect.js`): code blocks, inline code,
  mentions `<@id>`, channels `<#id>`, roles, emoji `<:name:id>`, timestamps and
  links are replaced with tokens before translation and restored afterwards.
  If the translator loses a token, the result is rejected — a broken mention or
  link is never sent.
- **Outgoing replacement** updates Discord's internal Slate editor state (paste
  and `beforeinput` events), not just the DOM, so Discord sends the translated
  text. The text is verified again immediately before sending.

## Privacy

Message text is sent to an external translation API (Google, with MyMemory as a
fallback). The extension has no own server, collects no telemetry and does not
store message content — only your settings are saved. The translation cache
lives in the service worker memory and disappears when the worker is suspended.

## Limitations

- Only **discord.com** in the browser. Discord desktop and mobile apps are not
  supported.
- Outgoing translation replaces text in Discord's editor. In rare cases, if
  Discord changes how the editor works, replacement may fail. You then get a
  notification and the text stays in the box.
- There is no automatic “undo translation” after sending. You can edit the
  message normally on Discord.
- Translations can contain minor errors, especially slang and proper names.
- Google may rate-limit requests (HTTP 429). The extension then switches to a
  fallback provider and retries.
- The free Google Translate endpoint is unofficial — use it for personal use,
  with no availability guarantee.
- Discord frequently changes CSS classes. Selectors rely mainly on stable
  attributes (`role`, `contenteditable`, `id="message-content-…"`), but a major
  Discord update may require a fix.

## Troubleshooting

**Translations do not appear**

- Check that the extension is enabled in the popup.
- Refresh Discord (F5) after installing or updating the extension.
- Open the console (F12) and look for messages prefixed with `[DPL]`.
- Use **Test translation** in the popup. If the test works, the problem is
  likely Discord DOM matching rather than the network.
- Make sure the correct language pair is selected in the popup.

**Enter sends the original instead of the translation**

- Make sure outgoing translation is enabled and the language pair is correct.
- Check that the preview bar appears above the message box.
- The extension replaces the text as if it were pasted, so Discord updates its
  internal editor state, not just the view.
- If replacement fails, the message is **not sent**; a notification appears and
  the original stays in the box. Click **“send original”** above the box to send
  without translation, or try again.
- To intentionally send the original, use **Alt + Enter**.
- In the console (F12), `[DPL] outgoing` entries show which replacement method
  was used and whether the message was sent.
- Try a longer sentence — very short texts (e.g. “ok”) may be detected as the
  target language and sent unchanged.

**“Refresh the Discord page (F5)” in the popup**

The content script has not been injected into this tab yet. Refresh the page.

## Project structure

```
manifest.json          MV3 manifest
_locales/              UI translations (pl, en)
src/background.js      translations, cache, queue, settings, shortcut
src/content.js         Discord DOM handling and sending
src/content.css        translation, preview and toast styles
src/lib/protect.js     mention/link/code protection
src/popup.html         settings panel
src/popup.css
src/popup.js
icons/                 extension icons
README.md              English README
README.pl.md           Polish README
LICENSE                MIT License
```

## Permissions

| Permission | Purpose |
|---|---|
| `storage` | Saving settings |
| `https://discord.com/*` | Reading the chat and message box |
| `https://translate.googleapis.com/*`, `https://clients5.google.com/*` | Translation |
| `https://api.mymemory.translated.net/*` | Fallback translation |

## Version

Current version: **1.1.0**

## License

Released under the [MIT License](LICENSE).
