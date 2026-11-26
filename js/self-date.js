/* Self Date — побачення із собою.
   40 карток у 4 колодах; обкладинку відсувають убік, щоб відкрити запитання.
   Відповіді зберігаються ЛИШЕ в localStorage цього браузера (+ експорт/імпорт файлом). */
(function () {
  'use strict';

  var DATA_URL = 'data/self-date.json';
  var STORE_KEY = 'pmc2027:selfdate:v1';
  var HINT_KEY = 'pmc2027:selfdate:hint';
  var SWIPE_RATIO = 0.33;      // яку частку ширини картки треба відсунути, щоб вона відкрилася

  function $(id) { return document.getElementById(id); }

  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  var views = { intro: $('sdIntro'), decks: $('sdDecks'), deck: $('sdDeck') };
  var sheet = $('sdSheet');
  var answerEl = $('sdAnswer');
  var savedEl = $('sdSaved');
  var toastEl = $('toast');

  var decks = [];               // [{id, code, title, subtitle, icon, theme, description, cards:[{n, q}]}]
  var cardsByN = {};            // n → {n, q, deck}
  var state = { opened: {}, answers: {}, updated: null };
  var storageOk = true;
  var memState = null;
  var currentDeck = null;
  var sheetN = null;
  var saveTimer = null;
  var cameFromDeck = false;     // картку відкрили кнопкою з колоди (у history є запис колоди)

  /* ---------- Збереження ---------- */

  function load() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      if (raw) {
        var s = JSON.parse(raw);
        if (s && typeof s === 'object') {
          return { opened: s.opened || {}, answers: s.answers || {}, updated: s.updated || null };
        }
      }
      return { opened: {}, answers: {}, updated: null };
    } catch (e) {
      storageOk = false;
      return memState || { opened: {}, answers: {}, updated: null };
    }
  }

  function save() {
    state.updated = new Date().toISOString();
    memState = state;
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(state));
      storageOk = true;
    } catch (e) {
      if (storageOk) toast('Браузер не дозволяє зберігати дані — відповіді зникнуть після закриття сторінки. Збережи копію файлом.');
      storageOk = false;
    }
  }

  // Просимо браузер не видаляти дані сайту автоматично (де це підтримується)
  var persistAsked = false;
  function askPersist() {
    if (persistAsked) return;
    persistAsked = true;
    try {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
    } catch (e) { /* не критично */ }
  }

  function readFlag(key) {
    try { return window.localStorage.getItem(key) === '1'; } catch (e) { return false; }
  }
  function setFlag(key) {
    try { window.localStorage.setItem(key, '1'); } catch (e) { /* ігноруємо */ }
  }

  /* ---------- Утиліти ---------- */

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function plural(n, one, few, many) {
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { toastEl.classList.remove('is-visible'); }, 3600);
  }

  function burstAt(el, count) {
    if (!window.Sky || !el || reduceMotion) return;
    var r = el.getBoundingClientRect();
    window.Sky.burst(r.left + r.width / 2, r.top + r.height / 2, { count: count || 14, power: 3.2 });
  }

  function focusEl(el) {
    if (!el) return;
    try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
  }

  function hasAnswer(n) { return !!(state.answers[n] && state.answers[n].trim()); }

  function deckStats(d) {
    var opened = 0, answered = 0;
    d.cards.forEach(function (c) {
      if (state.opened[c.n]) opened++;
      if (hasAnswer(c.n)) answered++;
    });
    return { opened: opened, answered: answered, total: d.cards.length };
  }

  /* ---------- Екрани ---------- */

  function showView(name) {
    Object.keys(views).forEach(function (key) {
      var v = views[key];
      var active = key === name;
      v.hidden = !active;
      v.classList.remove('is-entering');
      if (active && !reduceMotion) {
        void v.offsetWidth;
        v.classList.add('is-entering');
      }
    });
  }

  /* Маршрути: ''/#  — вступ;  #decks — колоди;  #deck-N — колода;  #q-N — картка N з відповіддю */
  function route() {
    var h = (window.location.hash || '').replace('#', '');
    var m;
    if (h === 'decks') {
      closeSheetUI();
      renderDecks();
      showView('decks');
      window.scrollTo(0, 0);
      focusEl($('sdDecksTitle'));
    } else if ((m = /^deck-(\d+)$/.exec(h)) && deckById(+m[1])) {
      var d = deckById(+m[1]);
      var sameDeck = currentDeck === d && !views.deck.hidden;
      closeSheetUI();
      if (!sameDeck) openDeck(d); // після закриття картки — без перемальовування і стрибка нагору
    } else if ((m = /^q-(\d+)$/.exec(h)) && cardsByN[+m[1]]) {
      var c = cardsByN[+m[1]];
      if (!state.opened[c.n]) markOpened(c.n);
      if (currentDeck !== c.deck || views.deck.hidden) openDeck(c.deck, true);
      openSheetUI(c.n);
    } else {
      closeSheetUI();
      showView('intro');
      updateStartLabel();
      window.scrollTo(0, 0);
    }
  }

  function deckById(id) {
    for (var i = 0; i < decks.length; i++) if (decks[i].id === id) return decks[i];
    return null;
  }

  function updateStartLabel() {
    var any = Object.keys(state.opened).length > 0;
    $('sdStartLabel').textContent = any ? 'Продовжити побачення ♡' : 'Почати побачення ♡';
  }

  /* ---------- Колоди ---------- */

  function renderDecks() {
    var list = $('sdDeckList');
    list.innerHTML = '';
    var totalOpened = 0, totalAnswered = 0;
    decks.forEach(function (d) {
      var s = deckStats(d);
      totalOpened += s.opened;
      totalAnswered += s.answered;

      var a = document.createElement('a');
      a.className = 'sd-deck-tile sd-theme-' + d.theme;
      a.href = '#deck-' + d.id;

      var stack = document.createElement('span');
      stack.className = 'sd-tile-stack';
      stack.setAttribute('aria-hidden', 'true');
      var num = document.createElement('span');
      num.className = 'sd-tile-num';
      num.textContent = d.code;
      stack.appendChild(num);
      a.appendChild(stack);

      var body = document.createElement('span');
      body.className = 'sd-tile-body';
      var title = document.createElement('span');
      title.className = 'sd-tile-title';
      title.textContent = d.icon + ' ' + d.title;
      var sub = document.createElement('span');
      sub.className = 'sd-tile-sub';
      sub.textContent = d.subtitle;
      var desc = document.createElement('span');
      desc.className = 'sd-tile-desc';
      desc.textContent = d.description;
      var prog = document.createElement('span');
      prog.className = 'sd-tile-progress';
      var bar = document.createElement('span');
      bar.className = 'sd-tile-bar';
      var fill = document.createElement('i');
      fill.style.width = Math.round(s.opened / s.total * 100) + '%';
      bar.appendChild(fill);
      var meta = document.createElement('span');
      meta.className = 'sd-tile-meta';
      meta.textContent = 'Відкрито ' + s.opened + '/' + s.total +
        (s.answered ? ' · ' + s.answered + ' ' + plural(s.answered, 'відповідь', 'відповіді', 'відповідей') : '');
      prog.appendChild(bar);
      prog.appendChild(meta);

      body.appendChild(title);
      body.appendChild(sub);
      body.appendChild(desc);
      body.appendChild(prog);
      a.appendChild(body);
      list.appendChild(a);
    });

    $('sdMineSummary').textContent = totalOpened
      ? 'Відкрито ' + totalOpened + ' з 40 карток · ' + totalAnswered + ' ' + plural(totalAnswered, 'відповідь', 'відповіді', 'відповідей')
      : 'Поки що жодної відкритої картки. Усе попереду ♡';
    $('sdExportTxt').disabled = !totalAnswered;
  }

  /* ---------- Картки в колоді ---------- */

  function openDeck(d, keepScroll) {
    currentDeck = d;
    $('sdDeckTitle').textContent = d.icon + ' ' + d.title;
    $('sdDeckDesc').textContent = d.subtitle.charAt(0).toUpperCase() + d.subtitle.slice(1) + '. ' + d.description;
    views.deck.className = 'view view-game sd-deck sd-theme-' + d.theme;
    $('sdHint').hidden = readFlag(HINT_KEY);

    var grid = $('sdGrid');
    grid.innerHTML = '';
    d.cards.forEach(function (c) { grid.appendChild(buildCard(c)); });

    var idx = decks.indexOf(d);
    var prev = decks[(idx + decks.length - 1) % decks.length];
    var next = decks[(idx + 1) % decks.length];
    $('sdPrevDeck').href = '#deck-' + prev.id;
    $('sdPrevDeck').textContent = '← ' + prev.subtitle;
    $('sdNextDeck').href = '#deck-' + next.id;
    $('sdNextDeck').textContent = next.subtitle + ' →';

    showView('deck');
    if (!keepScroll) {
      window.scrollTo(0, 0);
      focusEl($('sdDeckTitle'));
    }
  }

  function buildCard(c) {
    var wrap = document.createElement('div');
    wrap.className = 'sd-card';
    wrap.id = 'sd-card-' + c.n;

    var face = document.createElement('div');
    face.className = 'sd-face';

    var num = document.createElement('span');
    num.className = 'sd-face-num';
    num.textContent = pad(c.n);
    face.appendChild(num);

    var q = document.createElement('p');
    q.className = 'sd-face-q';
    q.textContent = c.q;
    face.appendChild(q);

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sd-face-btn';
    btn.addEventListener('click', function () {
      cameFromDeck = true;
      window.location.hash = 'q-' + c.n;
    });
    face.appendChild(btn);

    wrap.appendChild(face);

    if (!state.opened[c.n]) {
      face.setAttribute('aria-hidden', 'true');
      btn.tabIndex = -1;
      wrap.appendChild(buildCover(c, wrap));
    } else {
      wrap.classList.add('is-open');
    }
    updateCardFace(wrap, c.n);
    return wrap;
  }

  function updateCardFace(wrap, n) {
    var btn = wrap.querySelector('.sd-face-btn');
    var answered = hasAnswer(n);
    wrap.classList.toggle('has-answer', answered);
    btn.textContent = answered ? '✓ Моя відповідь' : '✍️ Відповісти';
    btn.setAttribute('aria-label', (answered ? 'Переглянути відповідь на запитання ' : 'Відповісти на запитання ') + pad(n));
  }

  /* Обкладинка: тягнемо вбік — відкривається. Вертикальний свайп лишається прокручуванням сторінки. */
  function buildCover(c, wrap) {
    var cover = document.createElement('button');
    cover.type = 'button';
    cover.className = 'sd-cover';
    cover.setAttribute('aria-label', 'Картка ' + pad(c.n) + '. Відсунь обкладинку вбік або натисни Enter, щоб відкрити запитання');

    var num = document.createElement('span');
    num.className = 'sd-cover-num';
    num.textContent = pad(c.n);
    var label = document.createElement('span');
    label.className = 'sd-cover-label';
    label.textContent = c.deck.subtitle;
    var hint = document.createElement('span');
    hint.className = 'sd-cover-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.textContent = '⟷';
    cover.appendChild(num);
    cover.appendChild(label);
    cover.appendChild(hint);

    var start = null;      // {x, y, id}
    var dragging = false;
    var dx = 0;
    var suppressClick = false;

    cover.addEventListener('pointerdown', function (e) {
      if (e.button > 0) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId };
      dragging = false;
      dx = 0;
    });

    cover.addEventListener('pointermove', function (e) {
      if (!start || e.pointerId !== start.id) return;
      var mx = e.clientX - start.x, my = e.clientY - start.y;
      if (!dragging) {
        if (Math.abs(mx) > 8 && Math.abs(mx) > Math.abs(my)) {
          dragging = true;
          cover.classList.add('is-dragging');
          try { cover.setPointerCapture(e.pointerId); } catch (err) { /* не критично */ }
        } else if (Math.abs(my) > 12) {
          start = null; // це прокручування сторінки
          return;
        } else {
          return;
        }
      }
      e.preventDefault();
      dx = mx;
      cover.style.transform = 'translateX(' + dx + 'px) rotate(' + (dx / 18) + 'deg)';
    });

    function endDrag() {
      if (!start) return;
      start = null;
      if (!dragging) return;
      dragging = false;
      suppressClick = true;
      window.setTimeout(function () { suppressClick = false; }, 50);
      cover.classList.remove('is-dragging');
      if (Math.abs(dx) > wrap.offsetWidth * SWIPE_RATIO) {
        flyAway(cover, wrap, c.n, dx > 0 ? 1 : -1);
      } else {
        cover.style.transform = '';
      }
    }
    cover.addEventListener('pointerup', endDrag);
    cover.addEventListener('pointercancel', function () {
      if (dragging) { dragging = false; cover.classList.remove('is-dragging'); cover.style.transform = ''; }
      start = null;
    });

    cover.addEventListener('click', function (e) {
      if (suppressClick) return;
      if (e.detail === 0) {
        // клавіатура (Enter/Space) — відкриваємо одразу
        flyAway(cover, wrap, c.n, 1);
      } else {
        // тап/клік без руху — підказуємо механіку легким «поштовхом»
        cover.classList.remove('is-nudge');
        void cover.offsetWidth;
        cover.classList.add('is-nudge');
        if (!readFlag(HINT_KEY)) toast('Відсунь обкладинку пальцем або мишкою вбік ⟷');
      }
    });

    return cover;
  }

  function flyAway(cover, wrap, n, dir) {
    cover.classList.add('is-leaving');
    cover.style.transform = 'translateX(' + (dir * 130) + '%) rotate(' + (dir * 14) + 'deg)';
    cover.style.opacity = '0';
    markOpened(n, true);
    var face = wrap.querySelector('.sd-face');
    face.removeAttribute('aria-hidden');
    var btn = wrap.querySelector('.sd-face-btn');
    btn.tabIndex = 0;
    wrap.classList.add('is-open');
    window.setTimeout(function () {
      if (cover.parentNode) cover.parentNode.removeChild(cover);
      focusEl(btn);
    }, reduceMotion ? 0 : 420);
    burstAt(wrap, 14);
    if (!readFlag(HINT_KEY)) {
      setFlag(HINT_KEY);
      $('sdHint').hidden = true;
    }
  }

  function markOpened(n) {
    state.opened[n] = true;
    save();
    askPersist();
  }

  /* ---------- Картка з відповіддю ---------- */

  function openSheetUI(n) {
    var c = cardsByN[n];
    if (!c) return;
    flushAnswer();
    sheetN = n;
    sheet.className = 'sd-sheet sd-theme-' + c.deck.theme;
    $('sdSheetKicker').textContent = pad(n) + ' · ' + c.deck.title + ' — ' + c.deck.subtitle;
    $('sdSheetQ').textContent = c.q;
    answerEl.value = state.answers[n] || '';
    savedEl.textContent = hasAnswer(n) ? 'Збережено на цьому пристрої ✓' : '';
    var nextC = nextCard(n);
    $('sdNext').querySelector('span').textContent = nextC ? 'Наступна картка →' : 'Колоду завершено ♡';
    sheet.hidden = false;
    document.body.classList.add('sd-sheet-open');
    if (!reduceMotion) {
      sheet.classList.remove('is-entering');
      void sheet.offsetWidth;
      sheet.classList.add('is-entering');
    }
    focusEl($('sdSheetQ'));
  }

  function closeSheetUI() {
    if (sheet.hidden) return;
    flushAnswer();
    cameFromDeck = false;
    sheet.hidden = true;
    document.body.classList.remove('sd-sheet-open');
    var n = sheetN;
    sheetN = null;
    var wrap = n && $('sd-card-' + n);
    if (wrap) {
      updateCardFace(wrap, n);
      focusEl(wrap.querySelector('.sd-face-btn'));
    }
  }

  // Закрити картку — повертаємося до колоди (крок назад в історії, якщо ми прийшли з неї,
  // щоб кнопка «назад» у браузері не вимагала двох натискань)
  function closeSheet() {
    var c = sheetN && cardsByN[sheetN];
    if (!c) return;
    if (cameFromDeck) {
      cameFromDeck = false;
      window.history.back();
    } else {
      window.location.replace('#deck-' + c.deck.id);
    }
  }

  function nextCard(n) {
    var c = cardsByN[n];
    var list = c.deck.cards;
    var i = list.indexOf(c);
    return list[i + 1] || null;
  }

  function goNext() {
    var c = cardsByN[sheetN];
    if (!c) return;
    var nc = nextCard(sheetN);
    if (!nc) {
      closeSheet();
      toast('Колоду «' + c.deck.subtitle + '» завершено. Дякуємо, що знайшли цей час для себе ♡');
      return;
    }
    if (state.opened[nc.n]) {
      window.location.replace('#q-' + nc.n);
    } else {
      // наступна картка ще закрита — повертаємося до колоди й підсвічуємо її, щоб відкрити самостійно
      window.location.replace('#deck-' + c.deck.id);
      window.setTimeout(function () {
        var w = $('sd-card-' + nc.n);
        if (!w) return;
        w.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
        w.classList.remove('is-highlight');
        void w.offsetWidth;
        w.classList.add('is-highlight');
        var cover = w.querySelector('.sd-cover');
        if (cover) focusEl(cover);
      }, 60);
    }
  }

  function flushAnswer() {
    if (saveTimer) {
      window.clearTimeout(saveTimer);
      saveTimer = null;
      storeAnswer();
    }
  }

  function storeAnswer() {
    if (!sheetN) return;
    var v = answerEl.value;
    if (v.trim()) state.answers[sheetN] = v; else delete state.answers[sheetN];
    save();
    askPersist();
    savedEl.textContent = v.trim()
      ? (storageOk ? 'Збережено на цьому пристрої ✓' : 'Не вдалося зберегти — збережи копію файлом')
      : '';
  }

  answerEl.addEventListener('input', function () {
    savedEl.textContent = 'Зберігаю…';
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(function () { saveTimer = null; storeAnswer(); }, 500);
  });

  Array.prototype.forEach.call(sheet.querySelectorAll('[data-close]'), function (el) {
    el.addEventListener('click', closeSheet);
  });
  $('sdNext').addEventListener('click', goNext);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !sheet.hidden) { e.preventDefault(); closeSheet(); }
  });

  /* ---------- Мої відповіді: експорт / імпорт ---------- */

  function download(filename, text, type) {
    var blob = new Blob([text], { type: type + ';charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  function dateStamp() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  $('sdExportTxt').addEventListener('click', function () {
    flushAnswer();
    var lines = ['Self Date — побачення із собою', 'Project Me Club · 2027', 'Збережено: ' + new Date().toLocaleDateString('uk-UA'), ''];
    var count = 0;
    decks.forEach(function (d) {
      var answered = d.cards.filter(function (c) { return hasAnswer(c.n); });
      if (!answered.length) return;
      lines.push('', d.code + ' · ' + d.title + ' — ' + d.subtitle, '────────────────────────');
      answered.forEach(function (c) {
        lines.push('', pad(c.n) + '. ' + c.q, state.answers[c.n].trim());
        count++;
      });
    });
    if (!count) { toast('Поки що немає відповідей для збереження ♡'); return; }
    lines.push('', '', 'Нехай цей час буде тільки твоїм ♡');
    download('self-date-' + dateStamp() + '.txt', lines.join('\n'), 'text/plain');
  });

  $('sdBackup').addEventListener('click', function () {
    flushAnswer();
    var data = {
      app: 'pmc-self-date',
      version: 1,
      exported: new Date().toISOString(),
      opened: Object.keys(state.opened).map(Number),
      answers: state.answers
    };
    download('self-date-backup-' + dateStamp() + '.json', JSON.stringify(data, null, 2), 'application/json');
    toast('Копію збережено. Щоб відновити — «Відновити з копії» на будь-якому пристрої ♡');
  });

  $('sdRestore').addEventListener('click', function () { $('sdRestoreFile').click(); });

  $('sdRestoreFile').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var data;
      try { data = JSON.parse(reader.result); } catch (err) { data = null; }
      if (!data || data.app !== 'pmc-self-date' || typeof data.answers !== 'object') {
        toast('Це не схоже на копію Self Date. Обери файл self-date-backup-….json');
        return;
      }
      var hasCurrent = Object.keys(state.opened).length || Object.keys(state.answers).length;
      if (hasCurrent && !window.confirm('Замінити поточні картки й відповіді даними з копії?')) return;
      var opened = {};
      (data.opened || []).forEach(function (n) { if (cardsByN[n]) opened[n] = true; });
      var answers = {};
      Object.keys(data.answers || {}).forEach(function (n) {
        if (cardsByN[n] && typeof data.answers[n] === 'string') {
          answers[n] = data.answers[n].slice(0, 5000);
          opened[n] = true;
        }
      });
      state = { opened: opened, answers: answers, updated: null };
      save();
      renderDecks();
      toast('Відповіді відновлено ♡');
    };
    reader.readAsText(file);
  });

  $('sdReset').addEventListener('click', function () {
    if (!window.confirm('Закрити всі картки й видалити всі відповіді на цьому пристрої? Цю дію не можна скасувати.')) return;
    state = { opened: {}, answers: {}, updated: null };
    save();
    renderDecks();
    toast('Готово. Можна почати побачення наново ♡');
  });

  /* ---------- Старт ---------- */

  state = load();
  updateStartLabel();

  fetch(DATA_URL, { cache: 'no-cache' })
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function (data) {
      var n = 1;
      decks = (data.decks || []).map(function (d) {
        var deck = { id: d.id, code: d.code, title: d.title, subtitle: d.subtitle, icon: d.icon, theme: d.theme, description: d.description, cards: [] };
        (d.questions || []).forEach(function (q) {
          var c = { n: n++, q: q, deck: deck };
          deck.cards.push(c);
          cardsByN[c.n] = c;
        });
        return deck;
      });
      window.addEventListener('hashchange', route);
      route();
    })
    .catch(function (err) {
      console.error('[self-date]', err);
      toast('Не вдалося завантажити картки. Онови сторінку, будь ласка 🙏');
    });
})();
