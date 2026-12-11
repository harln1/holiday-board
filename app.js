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
  // 그래프용: 기념일 7개 모두 최근 60일 조회수 (보여 주기만, 저장 안 함)
  const series = {};
  async function loadSide() {
    const now = new Date();
    await Promise.all(HOLIDAYS.map(async (h) => {
      try {
        const raw = await C.fetchJson(C.pageviewsUrl(h.title, now, 62), { isOnline: () => navigator.onLine !== false });
        C.normalize(raw, { now, sourceUrl: '' }); // 형식 검사
        series[h.key] = raw.items
          .filter((it) => typeof it.views === 'number' && /^\d{10}$/.test(it.timestamp))
          .map((it) => ({ d: it.timestamp.slice(0, 4) + '-' + it.timestamp.slice(4, 6) + '-' + it.timestamp.slice(6, 8), v: it.views }));
        if (h.key !== 'christmas') sideViews[h.key] = series[h.key][series[h.key].length - 1].v;
      } catch (e) {
        series[h.key] = null;
        if (h.key !== 'christmas') sideViews[h.key] = null;
      }
    }));
    renderRank();
    renderDday();
  }

  /* ---------- D-day ---------- */
  const SEOLLAL = ['2026-02-17', '2027-02-06', '2028-01-26', '2029-02-13'];
  const MD = { christmas: '12-25', newyear: '01-01', valentine: '02-14', whiteday: '03-14', pepero: '11-11', halloween: '10-31' };
  function occurrences(key) {
    if (key === 'seollal') return SEOLLAL;
    const y = Number(C.kstDate(new Date()).slice(0, 4));
    return [y - 1, y, y + 1].map((yy) => yy + '-' + MD[key]);
  }
  function dayDiff(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }
  function ddayInfo(key) {
    const today = C.kstDate(new Date());
    const occ = occurrences(key);
    const next = occ.find((d) => d >= today);
    const prev = occ.filter((d) => d < today).pop();
    const h = HOLIDAYS.find((x) => x.key === key);
    if (h.when === 'past' && prev) return { text: t().dday_past(dayDiff(prev, today)), prev, next };
    return { text: t().dday_left(dayDiff(today, next)), prev, next };
  }

  let ddaySel = null;
  function renderDday() {
    const L = t();
    const sel = ddaySel || currentWinner || 'christmas';

    $('ddayPick').innerHTML = HOLIDAYS.map((h) =>
      '<button type="button" role="tab" data-k="' +
      h.key +
      '" aria-selected="' +
      (h.key === sel) +
      '">' +
      h.emoji +
      ' ' +
      esc(L.holidays[h.key]) +
      '</button>'
    ).join('');

    $('ddayPick').querySelectorAll('button').forEach((b) =>
      b.addEventListener('click', () => {
        ddaySel = b.dataset.k;
        applyHolidayTheme(ddaySel);
        renderDday();
      })
    );

    const info = ddayInfo(sel);

    $('ddayName').textContent =
      HOLIDAYS.find((h) => h.key === sel).emoji +
      ' ' +
      L.holidays[sel];

    $('ddayCount').textContent = info.text;

    const data = series[sel];

    if (data === undefined) {
      $('chart').innerHTML = '';
      $('ddayInsight').textContent = '';
      $('chartFoot').textContent = '…';
      return;
    }

    if (!data || data.length < 2) {
      $('chart').innerHTML = '';
      $('ddayInsight').textContent = '';
      $('chartFoot').textContent = L.chart_none;
      return;
    }

    const today = C.kstDate(new Date());
    const holidayInfo = HOLIDAYS.find((h) => h.key === sel);

    const holiday = {
      name: L.holidays[sel],
      date: info.next,
      past: holidayInfo.when === 'past'
    };

    const isPastHoliday = holidayInfo.when === 'past';

    const prediction = isPastHoliday
      ? { ok: false, reason: 'past_holiday' }
      : window.HolidayForecast.forecast(data, info.next);

    const forecastText = window.HolidayForecast.forecastLabel(
      holiday,
      data,
      today
    );

    $('ddayInsight').innerHTML =
      insight(data, info) +
      '<br>' +
      esc(forecastText);

    $('chart').innerHTML = drawChart(
      data,
      info,
      prediction,
      info.next
    );

    const peak = data.reduce(
      (m, p) => (p.v > m.v ? p : m),
      data[0]
    );

    $('chartFoot').textContent = L.chart_foot(
      data[0].d,
      data[data.length - 1].d,
      peak.d + ' (' + num(peak.v) + ')'
    );
  }

  function median(a) { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)] || 0; }
  function insight(data, info) {
    const L = t();
    const vals = data.map((p) => p.v);
    if (info.prev && data.some((p) => p.d === info.prev)) {
      const day = data.find((p) => p.d === info.prev).v;
      const base = median(vals) || 1;
      return L.ins_peak((Math.round((day / base) * 10) / 10).toLocaleString(), info.prev);
    }
    const last = vals.slice(-7).reduce((a, b) => a + b, 0);
    const before = vals.slice(-14, -7).reduce((a, b) => a + b, 0);
    if (!before) return '';
    const pct = Math.round(((last - before) / before) * 100);
    if (Math.abs(pct) < 3) return L.ins_flat;
    return pct > 0 ? L.ins_up(pct) : L.ins_down(Math.abs(pct));
  }

  function drawChart(data, info, prediction, targetDate) {
    const W = 700;
    const H = 220;
    const P = { l: 8, r: 8, t: 16, b: 26 };

    const lastDate = data[data.length - 1].d;

    const useForecast =
      prediction &&
      prediction.ok &&
      targetDate &&
      targetDate > lastDate;

    const startDay = Date.parse(
      data[0].d + 'T00:00:00Z'
    );

    const endDay = Date.parse(
      (useForecast ? targetDate : lastDate) + 'T00:00:00Z'
    );

    const span = Math.max(
      1,
      (endDay - startDay) / 86400000
    );

    const max = Math.max(
      ...data.map((p) => p.v),
      useForecast ? prediction.value : 0,
      1
    );

    // 날짜를 그래프 X 좌표로 변환
    const xDate = (d) =>
      P.l +
      (
        (
          Date.parse(d + 'T00:00:00Z') - startDay
        ) /
        86400000 /
        span
      ) *
      (W - P.l - P.r);

    const x = (i) => xDate(data[i].d);

    // 조회수를 그래프 Y 좌표로 변환
    const y = (v) =>
      P.t +
      (1 - v / max) *
      (H - P.t - P.b);

    // 실제 조회수 좌표
    const pts = data.map(
      (p, i) =>
        x(i).toFixed(1) +
        ',' +
        y(p.v).toFixed(1)
    );

    const line = 'M' + pts.join(' L');

    const area =
      line +
      ' L' +
      x(data.length - 1).toFixed(1) +
      ',' +
      (H - P.b) +
      ' L' +
      x(0).toFixed(1) +
      ',' +
      (H - P.b) +
      ' Z';

    // 지난 기념일 표시선
    let mark = '';

    const mi = info.prev
      ? data.findIndex((p) => p.d === info.prev)
      : -1;

    if (mi >= 0) {
      mark =
        '<line x1="' +
        x(mi) +
        '" x2="' +
        x(mi) +
        '" y1="' +
        P.t +
        '" y2="' +
        (H - P.b) +
        '" class="mark"/>' +
        '<text x="' +
        x(mi) +
        '" y="' +
        (H - 8) +
        '" text-anchor="middle" class="mark-t">' +
        info.prev.slice(5).replace('-', '/') +
        '</text>';
    }

    const lx = x(data.length - 1);
    const ly = y(data[data.length - 1].v);

    // 예측 점선
    let forecastLine = '';

    if (useForecast) {
      const fx = xDate(targetDate);
      const fy = y(prediction.value);

      forecastLine =
        '<path d="M' +
        lx.toFixed(1) +
        ',' +
        ly.toFixed(1) +
        ' L' +
        fx.toFixed(1) +
        ',' +
        fy.toFixed(1) +
        '" fill="none"' +
        ' stroke="var(--accent-2)"' +
        ' stroke-width="2.5"' +
        ' stroke-dasharray="6 5"' +
        ' stroke-linecap="round"/>' +

        '<circle cx="' +
        fx.toFixed(1) +
        '" cy="' +
        fy.toFixed(1) +
        '" r="5"' +
        ' fill="var(--bg)"' +
        ' stroke="var(--accent-2)"' +
        ' stroke-width="2.5"/>' +

        '<text x="' +
        fx.toFixed(1) +
        '" y="' +
        Math.max(12, fy - 10).toFixed(1) +
        '" text-anchor="end"' +
        ' fill="var(--accent-2)"' +
        ' font-size="12"' +
        ' font-weight="700">예상</text>';
    }

    return (
      '<svg viewBox="0 0 ' +
      W +
      ' ' +
      H +
      '" role="img">' +

      '<defs>' +
      '<linearGradient id="g" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="var(--accent)" stop-opacity=".28"/>' +
      '<stop offset="1" stop-color="var(--accent)" stop-opacity="0"/>' +
      '</linearGradient>' +
      '</defs>' +

      '<line x1="' +
      P.l +
      '" x2="' +
      (W - P.r) +
      '" y1="' +
      (H - P.b) +
      '" y2="' +
      (H - P.b) +
      '" class="axis"/>' +

      '<path d="' +
      area +
      '" fill="url(#g)"/>' +

      '<path d="' +
      line +
      '" class="line"/>' +

      mark +
      forecastLine +

      '<circle cx="' +
      lx +
      '" cy="' +
      ly +
      '" r="4" class="dot"/>' +

      '</svg>'
    );
  }

  function viewsOf(h) {
    if (h.key === 'christmas') return state.last_good ? state.last_good.normalized_value : (series.christmas ? series.christmas[series.christmas.length - 1].v : null);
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
    if (!ddaySel) { applyHolidayTheme(key); renderDday(); }
  }

  let themeKey = null;
  function applyHolidayTheme(key) {
    if (key === themeKey) return;
    themeKey = key;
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
    renderDday();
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
