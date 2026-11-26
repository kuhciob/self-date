# CLAUDE.md — Self Date · Project Me Club

Окремий сайт «Self Date — побачення із собою» для учасників Project Me Club: 40 запитань у 4 колодах.
Відкривається для користувачів пізніше; до запуску посилання ніде не публікуємо.
Споріднений проєкт — новорічний сайт клубу (репозиторій `kuhciob/Advent`, живий сайт https://kuhciob.github.io/Advent/). Бренд і підходи спільні, код — незалежний.

Користувач спілкується українською — відповідай українською.

## Стек і принципи

- Чистий HTML + CSS + JS (ES5-стиль, IIFE, `'use strict'`), **без збірки, фреймворків і npm**.
- **Жодного бекенду.** Відповіді — особисті: лише `localStorage` (ключ `pmc2027:selfdate:v1`) + експорт/імпорт файлом. Нічого не надсилати на сервери, не додавати аналітику.
- Запитання — у `data/self-date.json`; нумерація карток 01–40 рахується за порядком.
- Mobile-first; перевіряти 320, 390 і 1440 px, без горизонтального скролу.
- Поважати `prefers-reduced-motion` (на машині користувача анімації Windows вимкнені — це не баг).
- `localStorage` — тільки в `try/catch`; текст користувача — тільки через `textContent`.
- Обкладинка картки: `touch-action: pan-y` (горизонтальний жест — відкриття, вертикальний — прокручування). Тап не відкриває (лише підказка), Enter/пробіл — відкривають.

## Структура

```
index.html           екрани: #sdIntro (вступ), #sdDecks (колоди + «Мої відповіді»), #sdDeck (сітка карток), #sdSheet (вікно відповіді)
css/base.css         токени бренду й базові компоненти (.btn, .card, .link-btn, .game-head, .back-btn, .foot, .toast)
css/self-date.css    усе специфічне для Self Date; теми колод: .sd-theme-navy|burgundy|sage|gold (--deck-a/b/c)
js/effects.js        canvas-небо; window.Sky.burst(x, y, {count, power})
js/self-date.js      маршрути по hash (#decks, #deck-N, #q-N), відкривання, автозбереження, експорт .txt/.json, імпорт, скидання
data/self-date.json  decks[]: id, code, title, subtitle, icon, theme, description, questions[]
```

## Бренд і тексти

- Кольори: темно-синій `#09346f` + білий; акценти золото `#d6ba8b`/`#f1dcae`, бордо `#6b1e40`, крем `#f5eee1`. Шрифти Roboto Slab + Manrope.
- Звертання на **«ти»**, **гендерно-нейтрально** (без «ти зробив/зробила», «готовий», «сам/сама»; у запитаннях від першої особи — «мені хотілося б», «за що я дякую собі»).
- Спокійний, теплий тон; без продуктивності, KPI, тиску. Апостроф `’`, лапки «ялинки».

## Кеш і версії

Після будь-якої зміни CSS/JS — підняти `?v=…` в усіх посиланнях у `index.html` (GitHub Pages кешує до 10 хв).

## Перевірка

- Локально: `python -m http.server 8765 --bind 127.0.0.1` (або `start-local.cmd`); `file://` не працює.
- Браузерні тести — headless Edge (`C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe --headless=new --remote-debugging-port=…`) через CDP з Node; для анімацій — `Emulation.setEmulatedMedia` з `prefers-reduced-motion: no-preference`. Для клавіатури в `Input.dispatchKeyEvent` передавати `text` (`'\r'`, `' '`), інакше кнопка не «натиснеться». Скрипти тестів — у scratchpad, не в репозиторії.
- Python 3.12 + Pillow доступні (напр. для `assets/og-image.png`).

## Git

- Комітити й пушити **лише на прохання користувача**; повідомлення англійською з трейлером `Co-Authored-By`.
- GitHub Pages вмикає користувач, коли настане час відкрити сайт.
