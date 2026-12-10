/* 기념일 관심도 관측소 - 화면 */
(function () {
  'use strict';
  const C = window.HolidayCore;
  const F = window.HolidayFixtures;
  const I = window.HolidayI18n;
  const $ = (id) => document.getElementById(id);
  const LS_KEY = 'holiday-board:last-good:v1';
  const PREF_KEY = 'holiday-board:prefs:v1';

  // 기념일별 꾸밈 (1등이 되면 화면에 떨어지는 것)
  const DECOR = {
    christmas: { hero: '🎄', fall: ['❄', '❅', '❆', '❄'] },
    newyear: { hero: '🎍', fall: ['✨', '🎉', '✨'] },
    seollal: { hero: '🧧', fall: ['🧧', '✨', '🪙'] },
    valentine: { hero: '💝', fall: ['💗', '🍫', '💕', '💗'] },
    whiteday: { hero: '🍬', fall: ['🍬', '🍭', '🤍'] },
    pepero: { hero: '🥢', fall: ['🥢', '💗', '🍫'] },
    halloween: { hero: '🎃', fall: ['🍂', '🎃', '🦇', '🍁'] }
  };
  const HOLIDAYS = [{ key: 'christmas', title: C.MAIN_ARTICLE, emoji: '🎄', when: 'main' }]
    .concat(C.SIDE_ARTICLES.upcoming.map((a) => Object.assign({ when: 'upcoming' }, a)))
    .concat(C.SIDE_ARTICLES.past.map((a) => Object.assign({ when: 'past' }, a)));

  let state = C.emptyState();
  let busy = false;
  let lang = 'ko';
  let sideViews = {}; // key -> 숫자 | null
  let dailyRows = [];
  let lastTestLog = null;

  /* ---------- 설정 저장 ---------- */
  function readPrefs() { try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch (e) { return {}; } }
  function writePrefs(p) { try { localStorage.setItem(PREF_KEY, JSON.stringify(Object.assign(readPrefs(), p))); } catch (e) { /* 무시 */ } }
  function readLastGood() {
    try {
      const v = JSON.parse(localStorage.getItem(LS_KEY));
      if (v && typeof v.normalized_value === 'number' && v.signal_id === C.SIGNAL_ID) return v;
    } catch (e) { /* 무시 */ }
    return null;
  }
  function writeLastGood(r) { try { localStorage.setItem(LS_KEY, JSON.stringify(r)); } catch (e) { /* 무시 */ } }

  const t = () => I[lang];
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function fmtKst(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    return C.kstDate(d) + ' ' + C.kstIso(d).slice(11, 16) + ' KST';
  }
  const num = (n) => Number(n).toLocaleString(lang === 'ko' ? 'ko-KR' : lang === 'ja' ? 'ja-JP' : 'en-US');

  /* ---------- 언어 ---------- */
  function applyLang() {
    const L = t();
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-i18n]').forEach((el) => { const v = L[el.dataset.i18n]; if (typeof v === 'string') el.textContent = v; });
    document.querySelectorAll('[data-i18n-html]').forEach((el) => { el.innerHTML = L[el.dataset.i18nHtml]; });
    document.querySelectorAll('.lang button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
    document.title = L.eyebrow;
    $('ctxUnit').textContent = L.unit_label;
    document.querySelectorAll('#testButtons .btn').forEach((b) => { b.textContent = L.seq[b.dataset.seq]; });
    applyThemeLabel();
    renderAll();
  }

  /* ---------- 다크 모드 ---------- */
  function isDark() { return document.documentElement.classList.contains('dark'); }
  function applyThemeLabel() {
    const btn = $('themeBtn');
    btn.firstElementChild.textContent = isDark() ? '☀️' : '🌙';
    btn.setAttribute('aria-label', isDark() ? t().theme_light : t().theme_dark);
    btn.title = btn.getAttribute('aria-label');
    syncThemeColor();
  }
  function syncThemeColor() {
    const bg = getComputedStyle(document.body).getPropertyValue('--bg').trim();
    if (bg) document.querySelector('meta[name="theme-color"]').setAttribute('content', bg);
  }
  function toggleTheme() {
    document.documentElement.classList.toggle('dark');
    writePrefs({ theme: isDark() ? 'dark' : 'light' });
    applyThemeLabel();
  }

  /* ---------- 메인 카드 ---------- */
  function shownValue(r) {
    return { value_text: num(r.normalized_value), unit: C.UNIT, source: C.SOURCE_NAME, source_observed: t().observed(r.observed_day_utc), fetched: fmtKst(r.fetched_at), timezone: C.TIMEZONE };
  }

  function renderMain() {
    const L = t();
    const r = state.last_good;
    const st = state.status;
    $('signal').className = 'signal ' + (st === 'empty' ? '' : st);
    $('signalText').textContent = L.signal[st];
    const badge = $('badge');
    badge.className = 'badge ' + (st === 'empty' ? '' : st);
    badge.textContent = L.badge[st];
    $('mainCard').classList.toggle('is-stale', st === 'stale');
    $('staleChip').hidden = st !== 'stale';
    $('staleChip').textContent = L.badge.stale;

    if (r) {
      $('bigValue').textContent = num(r.normalized_value);
      $('mainSub').textContent = L.main_sub(r.observed_day_utc);
      $('ctxSource').innerHTML = '<a href="' + esc(C.articleUrl(C.MAIN_ARTICLE)) + '" target="_blank" rel="noopener">' + esc(L.source_wiki) + '</a> · <a href="' + esc(r.source_url) + '" target="_blank" rel="noopener">Wikimedia API</a>';
      $('ctxObserved').textContent = L.observed(r.observed_day_utc);
      $('ctxFetched').textContent = fmtKst(r.fetched_at) + (st === 'stale' ? L.last_success : '');
      $('cmpRaw').textContent = r.raw_item ? JSON.stringify(r.raw_item, null, 2) : '-';
      const stored = Object.assign({}, r); delete stored.raw_item;
      $('cmpStored').textContent = JSON.stringify(stored, null, 2);
      $('cmpShown').textContent = JSON.stringify(shownValue(r), null, 2);
    } else {
      $('bigValue').textContent = '-';
      $('mainSub').textContent = st === 'error' ? L.main_never : L.main_loading;
    }

    const alert = $('alert');
    if (state.error_code !== 'none') {
      const e = L.errors[state.error_code] || L.errors.http_error;
      alert.hidden = false;
      alert.className = 'alert' + (st === 'error' ? ' error' : '');
      $('alertTitle').textContent = '⚠ ' + e[0] + ' · ' + L.alert_code + ' ' + state.error_code;
      $('alertDesc').textContent = e[1] + (r ? L.alert_last(fmtKst(r.fetched_at)) : '');
      $('alertAction').textContent = L.todo + e[2];
    } else {
      alert.hidden = true;
    }
    const btn = $('retryBtn');
    btn.textContent = busy ? L.loading : L.retry;
    $('retryHint').textContent = state.checked_at ? L.last_check + fmtKst(state.checked_at) : '';
  }

  /* ---------- 실제 조회 ---------- */
  async function load() {
    if (busy) return;
    busy = true;
    $('retryBtn').disabled = true;
    renderMain();
    const now = new Date();
    const url = C.pageviewsUrl(C.MAIN_ARTICLE, now, 10);
    try {
      const raw = await C.fetchJson(url, { isOnline: () => navigator.onLine !== false });
      const reading = C.normalize(raw, { now, sourceUrl: url });
      state = C.applySuccess(state, reading);
      writeLastGood(reading);
    } catch (e) {
      state = C.applyFailure(state, e.code || 'http_error', now);
      console.warn('[holiday-board] fetch failed', e.code, e.detail);
    }
    busy = false;
    $('retryBtn').disabled = false;
    renderMain();
    renderRank();
  }

  /* ---------- 일별 기록 ---------- */
  async function loadDaily() {
    try {
      const res = await fetch('data/daily.json?t=' + Date.now(), { cache: 'no-store' });
      const db = await res.json();
      dailyRows = (db.records || []).slice().sort((a, b) => (a.record_date < b.record_date ? -1 : 1));
      if (!state.last_good && dailyRows.length) {
        state.last_good = dailyRows[dailyRows.length - 1];
        if (state.status === 'error') state.status = 'stale';
        renderMain();
      }
      renderDaily();
    } catch (e) {
      dailyRows = null;
      renderDaily();
    }
  }

  function renderDaily() {
    const L = t();
    const tbody = $('dailyRows');
    if (dailyRows === null) { tbody.innerHTML = '<tr><td colspan="5" class="muted">' + esc(L.daily_fail) + '</td></tr>'; $('change').innerHTML = ''; return; }
    if (!dailyRows.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="muted">' + esc(L.daily_empty) + '</td></tr>';
    } else {
      tbody.innerHTML = dailyRows.map((r) =>
        '<tr><td>' + esc(r.record_date) + '</td><td>' + esc(r.observed_day_utc) + '</td><td class="num">' + num(r.normalized_value) + ' ' + esc(L.unit) +
        '</td><td>' + esc(fmtKst(r.fetched_at)) + '</td><td><a href="' + esc(r.source_url) + '" target="_blank" rel="noopener">' + esc(L.api_link) + '</a></td></tr>').join('');
    }
    const box = $('change');
    const d = C.dayOverDay(dailyRows);
    if (!d) { box.innerHTML = '<p class="muted" style="margin:0">' + esc(L.change_wait(dailyRows.length)) + '</p>'; return; }
    const sign = d.diff > 0 ? '+' : d.diff < 0 ? '−' : '±';
    const cls = d.diff > 0 ? 'up' : d.diff < 0 ? 'down' : '';
    box.innerHTML = '<p style="margin:0">' + esc(L.change_title(d.prev.record_date, d.cur.record_date)) + '</p>' +
      '<strong class="' + cls + '">' + sign + num(Math.abs(d.diff)) + ' ' + esc(L.unit) + (d.pct === null ? '' : ' (' + sign + Math.abs(d.pct) + '%)') + '</strong>' +
      '<p class="formula">' + esc(L.calc) + num(d.cur.normalized_value) + ' − ' + num(d.prev.normalized_value) + ' = ' + (d.diff < 0 ? '−' : '') + num(Math.abs(d.diff)) + '</p>';
  }

  /* ---------- 순위 + 1등 꾸밈 ---------- */
  async function loadSide() {
    const now = new Date();
    const side = HOLIDAYS.filter((h) => h.when !== 'main');
    await Promise.all(side.map(async (h) => {
      try {
        const raw = await C.fetchJson(C.pageviewsUrl(h.title, now, 10), { isOnline: () => navigator.onLine !== false });
        sideViews[h.key] = C.normalize(raw, { now, sourceUrl: '' }).normalized_value;
      } catch (e) {
        sideViews[h.key] = null;
      }
    }));
    renderRank();
  }

  function viewsOf(h) {
    if (h.key === 'christmas') return state.last_good ? state.last_good.normalized_value : null;
    return sideViews[h.key] === undefined ? undefined : sideViews[h.key];
  }

  function renderRank() {
    const L = t();
    const list = HOLIDAYS.map((h) => ({ h, v: viewsOf(h) }));
    const known = list.filter((x) => typeof x.v === 'number');
    list.sort((a, b) => (typeof b.v === 'number' ? b.v : -1) - (typeof a.v === 'number' ? a.v : -1));
    const max = Math.max(1, ...known.map((x) => x.v));
    const topKey = known.length ? list[0].h.key : null;
    $('rank').innerHTML = list.map((x, i) => {
      const chip = x.h.when === 'main' ? L.tag_main : x.h.when === 'upcoming' ? L.tag_upcoming : L.tag_past;
      const val = typeof x.v === 'number' ? '<span class="v">' + num(x.v) + '</span>' : x.v === null ? '<span class="v na">' + esc(L.not_received) + '</span>' : '<span class="v na">…</span>';
      return '<li class="' + (x.h.key === topKey ? 'top' : '') + '"><span class="n">' + (i + 1) + '</span><span class="name">' + x.h.emoji + ' <a href="' + esc(C.articleUrl(x.h.title)) + '" target="_blank" rel="noopener">' + esc(L.holidays[x.h.key]) + '</a><span class="chip">' + esc(chip) + '</span>' +
        '<span class="bar"><i style="width:' + (typeof x.v === 'number' ? Math.max(3, (x.v / max) * 100) : 0) + '%"></i></span></span>' + val + '</li>';
    }).join('');
    setWinner(topKey);
  }

  let currentWinner = null;
  function setWinner(key) {
    const L = t();
    if (!key) { $('winnerText').textContent = L.winner_wait; return; }
    $('winnerEmoji').textContent = DECOR[key].hero;
    $('winnerText').innerHTML = L.winner_text(esc(L.holidays[key]));
    if (key === currentWinner) return;
    currentWinner = key;
    document.body.dataset.holiday = key;
    syncThemeColor();
    makeFx(DECOR[key].fall);
  }

  function makeFx(chars) {
    const fx = $('fx');
    fx.innerHTML = '';
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const count = innerWidth < 600 ? 10 : 18;
    for (let i = 0; i < count; i++) {
      const s = document.createElement('span');
      s.textContent = chars[i % chars.length];
      s.style.left = Math.random() * 100 + '%';
      s.style.fontSize = 12 + Math.random() * 16 + 'px';
      s.style.animationDuration = 9 + Math.random() * 10 + 's';
      s.style.animationDelay = -Math.random() * 18 + 's';
      s.style.setProperty('--drift', (Math.random() * 80 - 40) + 'px');
      s.style.setProperty('--spin', (Math.random() * 360 - 180) + 'deg');
      fx.appendChild(s);
    }
  }

  /* ---------- 합성 테스트 ---------- */
  let fixturesById = null;
  let pkgMeta = null;
  async function loadFixtures() {
    const res = await fetch('fixtures/fixtures.json', { cache: 'no-store' });
    const pkg = await res.json();
    fixturesById = {};
    pkg.fixtures.forEach((f) => { fixturesById[f.fixture_id] = f; });
    pkgMeta = (pkg.package_id || '-') + (pkg.note ? ' · ' + pkg.note : '');
    $('testMeta').textContent = t().pkg + pkgMeta;
  }

  function renderTest() {
    const L = t();
    if (pkgMeta) $('testMeta').textContent = L.pkg + pkgMeta;
    const log = lastTestLog;
    if (!log) return;
    $('testRows').innerHTML = log.map((s, i) =>
      '<tr><td>' + (i + 1) + '</td><td>' + esc(s.fixture_id) + '</td><td>' + esc(s.status) + '</td><td>' + esc(s.error_code) +
      '</td><td class="num">' + (s.last_good_value === null ? '-' : s.last_good_value) + '</td><td class="num">' + s.row_count + '</td></tr>').join('');
    const last = log[log.length - 1];
    const e = L.errors[last.error_code] || L.errors.http_error;
    $('testPreview').innerHTML =
      '<div class="p-head"><strong>' + esc(L.preview) + '</strong><span class="badge ' + esc(last.status) + '">' + esc(L.badge[last.status] || '-') + '</span></div>' +
      '<p class="p-val ' + (last.status === 'stale' ? 'stale' : '') + '">' + (last.last_good_value === null ? '-' : last.last_good_value) + ' <span class="big-unit">' + esc(L.unit) + '</span></p>' +
      (last.error_code === 'none'
        ? '<p>' + esc(L.test_ok(last.row_count)) + '</p>'
        : '<p><strong>⚠ ' + esc(e[0]) + '</strong> · ' + esc(L.alert_code) + ' ' + esc(last.error_code) + '</p><p class="muted" style="margin:4px 0 0">' + esc(e[1]) + '</p><p style="margin-top:4px">' + esc(L.todo + e[2]) + '</p><p style="margin-top:10px"><button type="button" class="btn primary" data-retry>' + esc(L.test_retry) + '</button></p>');
    const rb = $('testPreview').querySelector('[data-retry]');
    if (rb) rb.addEventListener('click', () => runSequence('recover', rb));
  }

  async function runSequence(key, btn) {
    if (!fixturesById) await loadFixtures();
    document.querySelectorAll('#testButtons .btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.seq === key)));
    if (btn) btn.disabled = true;
    lastTestLog = await F.play(F.SEQUENCES[key], fixturesById);
    if (btn) btn.disabled = false;
    renderTest();
  }

  function buildTestButtons() {
    Object.keys(F.SEQUENCES).forEach((k) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn';
      b.dataset.seq = k;
      b.addEventListener('click', () => runSequence(k, b));
      $('testButtons').appendChild(b);
    });
  }

  function renderAll() {
    renderMain();
    renderDaily();
    renderRank();
    renderTest();
  }

  /* ---------- 시작 ---------- */
  function init() {
    const prefs = readPrefs();
    const nav = (navigator.language || 'ko').slice(0, 2);
    lang = I[prefs.lang] ? prefs.lang : I[nav] ? nav : 'ko';
    const saved = readLastGood();
    if (saved) state.last_good = saved;
    buildTestButtons();
    document.querySelectorAll('.lang button').forEach((b) => b.addEventListener('click', () => { lang = b.dataset.lang; writePrefs({ lang }); applyLang(); }));
    $('themeBtn').addEventListener('click', toggleTheme);
    $('retryBtn').addEventListener('click', load);
    window.addEventListener('online', () => { if (state.error_code === 'offline') load(); });
    applyLang();
    setWinner('christmas');
    load();
    loadDaily();
    loadSide();
    loadFixtures().then(renderTest).catch(() => { $('testMeta').textContent = t().pkg_fail; });
  }
  init();
})();
