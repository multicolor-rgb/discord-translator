# Discord Translator

**Polski | [English](README.md)**

Rozszerzenie do Chrome (Manifest V3), które tłumaczy czat Discord Web **w obie
strony**, w wybranej parze języków:

- **Wiadomości przychodzące** są tłumaczone na **Twój język** i pokazywane pod
  oryginałem.
- **Wiadomości wychodzące** są tłumaczone na **język rozmówcy** i wysyłane
  automatycznie.
- Domyślna para: **polski ⇄ angielski** — oba języki wybierasz w popupie.
- **Enter** wysyła tłumaczenie, **Alt+Enter** wysyła oryginał.

Działa na **discord.com** w Chrome / Chromium (wersja web). Aplikacja desktopowa
Discorda nie jest obsługiwana.

## Funkcje

- Tłumaczenie w obie strony z wybieraną parą języków.
- Podgląd tłumaczenia nad polem wiadomości.
- Osobne przełączniki dla wiadomości przychodzących, wychodzących i podglądu.
- Globalny włącznik i skrót **Alt + T**.
- Ochrona wzmianek, linków, emoji i bloków kodu przed tłumaczeniem.
- Darmowy endpoint Google Translate (bez klucza API) z awaryjnymi dostawcami.
- Cache tłumaczeń w pamięci i kolejka zapytań.
- Interfejs w języku Chrome (polski i angielski; inne locale używają
  angielskiego).
- Wszystko działa w przeglądarce — bez konta, własnego serwera i telemetrii.

## Instalacja z release (zalecana)

1. Otwórz stronę [Releases](https://github.com/multicolor-rgb/discord-translator/releases/latest).
2. Pobierz **`discord-translator-1.1.0.zip`** z najnowszego release.
3. Rozpakuj ZIP. Powinien powstać folder `discord-translator-1.1.0`.
4. Otwórz `chrome://extensions` w Chrome.
5. Włącz **Tryb deweloperski** (przełącznik w prawym górnym rogu).
6. Kliknij **Załaduj rozpakowane** i wskaż rozpakowany folder
   `discord-translator-1.1.0` (ten, który zawiera `manifest.json`).
7. Otwórz lub odśwież `https://discord.com/app`.
8. Przypnij rozszerzenie do paska i otwórz popup, żeby wybrać języki.

> Rozszerzenie nie jest w Chrome Web Store. Instalacja odbywa się przez
> „Załaduj rozpakowane”, co jest normalne dla rozszerzeń dystrybuowanych przez
> GitHub.

## Instalacja ze źródeł

```bash
git clone https://github.com/multicolor-rgb/discord-translator.git
cd discord-translator
```

Następnie:

1. Otwórz `chrome://extensions`.
2. Włącz **Tryb deweloperski**.
3. Kliknij **Załaduj rozpakowane** i wskaż sklonowany folder
   `discord-translator`.
4. Otwórz lub odśwież `https://discord.com/app`.

Po zmianie kodu kliknij **Odśwież** na karcie rozszerzenia w
`chrome://extensions` i odśwież Discorda (F5).

## Jak używać

### Wiadomości przychodzące

Każda wiadomość od innej osoby, która nie jest już w Twoim języku, dostaje pod
treścią małą linię z plakietką języka (np. **PL**) i tłumaczeniem. Kliknięcie
`×` chowa tłumaczenie, `+` pokazuje je z powrotem.

Wiadomości własne, systemowe, wyszukiwanie i podglądy są pomijane.

### Wiadomości wychodzące

Piszesz w swoim języku w polu wiadomości i naciskasz **Enter**:

1. rozszerzenie tłumaczy tekst na język rozmówcy,
2. podmienia go w polu,
3. wysyła wiadomość.

Nad polem pojawia się pasek z podglądem tłumaczenia (po ok. 0,5 s od przestania
pisania). Możesz kliknąć **„wyślij oryginał”**, jeśli danej wiadomości nie
chcesz tłumaczyć.

| Skrót | Działanie |
|---|---|
| **Enter** | Wysyła tłumaczenie |
| **Alt + Enter** | Wysyła oryginał, bez tłumaczenia |
| **Shift + Enter** | Nowa linia |
| **Alt + T** | Włącz/wyłącz rozszerzenie |

Tekst zaczynający się od `/` jest traktowany jako komenda Discorda i nie jest
tłumaczony. Jeśli tłumaczenie się nie powiedzie, wiadomość **nie zostanie
wysłana** po cichu w oryginale — dostaniesz komunikat, a tekst zostanie w polu.

## Ustawienia

Popup rozszerzenia (ikona na pasku) pozwala wybrać:

- **Mój język** — na niego tłumaczone są wiadomości przychodzące i z niego
  tłumaczone są Twoje wiadomości,
- **Tłumacz na** — język rozmówcy; na niego tłumaczone są Twoje wiadomości,
- całe tłumaczenie (skrót **Alt + T**),
- przychodzące i wychodzące osobno,
- podgląd przed wysłaniem,
- szybki test tłumaczenia w wybranym kierunku.

Ustawienia zapisują się w `chrome.storage.sync` i działają od razu, bez
odświeżania Discorda. Skrót można zmienić w `chrome://extensions/shortcuts`.

**Język interfejsu i komunikatów dopasowuje się do języka Chrome.** Dostępne są
polski i angielski; przy innym języku Chrome interfejs użyje angielskiego.
Kolejne języki można dodać w `_locales/<kod>/messages.json`.

## Jak to działa

- **Content script** (`src/content.js`) obserwuje DOM Discorda. Nowe wiadomości
  wykrywa przez `MutationObserver`, a tłumaczy tylko widoczne
  (`IntersectionObserver`) — dzięki temu nie zużywa limitu na całą historię.
- **Service worker** (`src/background.js`) wykonuje tłumaczenia, żeby nie
  dotykały go ograniczenia CORS. Kolejkuje zapytania, cache'uje wyniki i ma
  fallback. Język źródłowy jest wykrywany automatycznie, a języki docelowe
  wynikają z wybranej pary.
- **Kolejność źródeł tłumaczenia**:
  1. `translate.googleapis.com` (darmowy endpoint Google, bez klucza),
  2. `clients5.google.com/translate_a/t` (lżejszy endpoint Google),
  3. MyMemory (awaryjnie, dzienny limit).
- **Ochrona składni** (`src/lib/protect.js`): bloki kodu, `` `inline code` ``,
  wzmianki `<@id>`, kanały `<#id>`, role, emoji `<:nazwa:id>`, znaczniki czasu
  i linki są zastępowane tokenami przed tłumaczeniem i przywracane po nim.
  Jeśli translator zgubi token, wynik jest odrzucany — nigdy nie wyślemy
  zniekształconej wzmianki ani linku.
- **Podmiana tekstu wychodzącego** aktualizuje wewnętrzny stan edytora Slate
  (zdarzenia paste i `beforeinput`), a nie tylko DOM, więc Discord wysyła
  przetłumaczony tekst. Tekst jest ponownie weryfikowany bezpośrednio przed
  wysłaniem.

## Prywatność

Treść wiadomości jest wysyłana do zewnętrznego API tłumaczeniowego (Google,
awaryjnie MyMemory). Rozszerzenie nie ma własnego serwera, nie zbiera telemetrii
i nie przechowuje treści wiadomości — trzyma tylko ustawienia. Cache tłumaczeń
żyje wyłącznie w pamięci service workera i znika po jego uśpieniu.

## Ograniczenia

- Tylko **discord.com** w przeglądarce. Discord desktop / aplikacja mobilna —
  nie.
- Tłumaczenie wychodzące podmienia tekst w edytorze Discorda; w rzadkich
  przypadkach, jeśli Discord zmieni sposób obsługi edytora, może się nie udać.
  Wtedy dostajesz komunikat, a tekst zostaje w polu.
- Po wysłaniu nie ma automatycznego „cofnij tłumaczenie”. Wiadomość można
  edytować normalnie na Discordzie.
- Tłumaczenia mogą mieć drobne błędy (szczególnie slangu i nazw własnych).
- Google może ograniczać ruch (HTTP 429). Rozszerzenie wtedy przełącza się na
  zapasowe źródło i ponawia próby.
- Darmowy endpoint Google Translate jest nieoficjalny — to rozwiązanie do
  użytku osobistego, bez gwarancji dostępności.
- Discord często zmienia klasy CSS. Selektory opierają się głównie na
  stabilnych atrybutach (`role`, `contenteditable`, `id="message-content-…"`),
  ale po dużej aktualizacji Discorda może być potrzebna poprawka.

## Rozwiązywanie problemów

**Tłumaczenia się nie pojawiają**

- Sprawdź, czy rozszerzenie jest włączone w popupie.
- Odśwież Discorda (F5) po instalacji / aktualizacji rozszerzenia.
- Otwórz konsolę (F12) i sprawdź, czy nie ma błędów z prefiksem `[DPL]`.
- W popupie użyj „Sprawdź tłumaczenie” — jeśli test działa, problem dotyczy
  raczej dopasowania do DOM Discorda.
- Sprawdź, czy w popupie wybrana jest właściwa para języków.

**Enter wysyła oryginał zamiast tłumaczenia**

- Upewnij się, że tłumaczenie wychodzące jest włączone i para języków jest
  ustawiona poprawnie.
- Sprawdź, czy nad polem pojawia się pasek podglądu.
- Rozszerzenie podmienia tekst w polu tak, jakby został wklejony — dzięki temu
  Discord aktualizuje swój wewnętrzny stan edytora, a nie tylko widok.
- Jeśli podmiana się nie uda, wiadomość **nie zostanie wysłana** — pojawi się
  komunikat, a oryginał zostanie w polu. Kliknij wtedy „wyślij oryginał” nad
  polem, aby wysłać bez tłumaczenia, albo spróbuj ponownie.
- Jeśli chcesz wysłać oryginał świadomie, użyj **Alt + Enter**.
- W konsoli (F12) wpisy z prefiksem `[DPL] wychodzące` pokazują, którą metodą
  udało się podmienić tekst i czy wiadomość została wysłana.
- Spróbuj wpisać dłuższe zdanie — bardzo krótkie teksty (np. „ok”) mogą być
  nierozpoznane i wysłane bez zmian.

**„Odśwież stronę Discorda (F5)” w popupie**

Content script nie został jeszcze wstrzyknięty na tej karcie. Odśwież stronę.

## Struktura projektu

```
manifest.json          manifest MV3
_locales/              tłumaczenia interfejsu (pl, en)
src/background.js      tłumaczenia, cache, kolejka, ustawienia, skrót
src/content.js         obsługa DOM Discorda i wysyłania
src/content.css        style tłumaczeń, podglądu i komunikatów
src/lib/protect.js     ochrona wzmianek, linków i kodu
src/popup.html         panel ustawień
src/popup.css
src/popup.js
icons/                 ikony rozszerzenia
README.md              README po angielsku
README.pl.md           README po polsku
LICENSE                licencja MIT
```

## Uprawnienia

| Uprawnienie | Po co |
|---|---|
| `storage` | zapamiętanie ustawień |
| `https://discord.com/*` | odczyt czatu i pole wiadomości |
| `https://translate.googleapis.com/*`, `https://clients5.google.com/*` | tłumaczenie |
| `https://api.mymemory.translated.net/*` | awaryjne tłumaczenie |

## Wersja

Aktualna wersja: **1.1.0**

## Licencja

Projekt udostępniony na [licencji MIT](LICENSE).
