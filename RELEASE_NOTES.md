# Discord Translator 1.1.0

A Chrome extension that translates Discord Web chats both ways between the
languages you choose. Default pair: **Polish ⇄ English**.

## What's new in 1.1.0

- Configurable language pair: **My language** and **Translate to**.
- Incoming messages are translated into your language; outgoing messages are
  translated into your conversation partner's language.
- **Alt+Enter** sends the original message; **Enter** sends the translation.
- The “send original” button above the message box now sends immediately.
- The settings UI and in-page messages follow the Chrome UI language
  (Polish and English included; other locales fall back to English).
- Safer outgoing replacement: the extension updates Discord's Slate editor
  state (paste / `beforeinput`) and verifies the text before sending. If the
  replacement fails, nothing is sent silently.

## Installation (English)

1. Download **`discord-translator-1.1.0.zip`** from the Assets section below.
2. Extract the ZIP. You should get a folder named `discord-translator-1.1.0`.
3. Open `chrome://extensions` in Chrome.
4. Enable **Developer mode** (top-right corner).
5. Click **Load unpacked** and select the extracted `discord-translator-1.1.0`
   folder (the one containing `manifest.json`).
6. Open or refresh `https://discord.com/app`.
7. Pin the extension to the toolbar and open its popup to choose your languages.

> The extension is not in the Chrome Web Store. Installing it as an unpacked
> extension is normal for GitHub-distributed Chrome extensions.

## Instalacja (Polski)

1. Pobierz **`discord-translator-1.1.0.zip`** z sekcji Assets poniżej.
2. Rozpakuj ZIP. Powinien powstać folder `discord-translator-1.1.0`.
3. Otwórz `chrome://extensions` w Chrome.
4. Włącz **Tryb deweloperski** (prawy górny róg).
5. Kliknij **Załaduj rozpakowane** i wskaż rozpakowany folder
   `discord-translator-1.1.0` (ten, który zawiera `manifest.json`).
6. Otwórz lub odśwież `https://discord.com/app`.
7. Przypnij rozszerzenie do paska i otwórz popup, żeby wybrać języki.

> Rozszerzenie nie jest w Chrome Web Store. Instalacja przez „Załaduj
> rozpakowane” jest normalna dla rozszerzeń dystrybuowanych przez GitHub.

## Requirements

- Chrome / Chromium **116 or newer**.
- Discord **Web** at `https://discord.com` (the desktop app is not supported).

## Documentation

- [English README](https://github.com/multicolor-rgb/discord-translator/blob/main/README.md)
- [Polski README](https://github.com/multicolor-rgb/discord-translator/blob/main/README.pl.md)

## Usage

- **Enter** — sends the translated message.
- **Alt+Enter** — sends the original message.
- **Shift+Enter** — new line.
- **Alt+T** — enable/disable the extension.
- Messages starting with `/` are Discord commands and are not translated.

## License

Released under the [MIT License](https://github.com/multicolor-rgb/discord-translator/blob/main/LICENSE).
