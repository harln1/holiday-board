/* 기념일 관심도 관측소 - 화면 */
(function () {
  'use strict';
  const C = window.HolidayCore;
  const F = window.HolidayFixtures;
  const $ = (id) => document.getElementById(id);
  const LS_KEY = 'holiday-board:last-good:v1';

  let state = C.emptyState();
  let busy = false;

  /* ---------- 저장 (브라우저에서 마지막 정상값 보관) ---------- */
  function readLastGood() {
    try {
      const v = JSON.parse(localStorage.getItem(LS_KEY));
      if (v && typeof v.normalized_value === 'number' && v.signal_id === C.SIGNAL_ID) return v;
    } catch (e) { /* 저장소를 못 쓰는 환경이면 그냥 넘어감 */ }
    return null;
  }
  function writeLastGood(r) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(r)); } catch (e) { /* 무시 */ }
  }

  /* ---------- 표시 도우미 ---------- */
  function fmtKst(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    return C.kstDate(d) + ' ' + C.kstIso(d).slice(11, 16) + ' KST';
  }
  function observedText(r) {
    return r.observed_day_utc + ' 하루 (UTC 00:00~24:00 집계)';
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function shownValue(r) {
    return { value_text: C.formatNumber(r.normalized_value), unit: C.UNIT, source: C.SOURCE_NAME, source_observed: observedText(r), fetched: fmtKst(r.fetched_at), timezone: C.TIMEZONE };
  }

  /* ---------- 메인 카드 그리기 ---------- */
  function renderMain() {
    const card = $('mainCard');
    const r = state.last_good;
    const st = state.status;
    const sig = $('signal');
    sig.className = 'signal ' + (st === 'fresh' ? 'fresh' : st === 'stale' ? 'stale' : st === 'error' ? 'error' : '');
    const badge = $('badge');
    badge.className = 'badge ' + (st === 'empty' ? '' : st);
    badge.textContent = { fresh: '최신', stale: '오래된 값', error: '오류', empty: '확인 중' }[st];
    $('signalText').textContent = {
      fresh: '데이터 정상',
      stale: '연결 문제 · 마지막 값 표시 중',
      error: '데이터를 받지 못함',
      empty: '확인 중'
    }[st];
    card.classList.toggle('is-stale', st === 'stale');

    if (r) {
      $('bigValue').textContent = C.formatNumber(r.normalized_value);
      $('mainSub').textContent = r.observed_day_utc + ' 하루 동안 한국어 위키백과 「크리스마스」 문서가 읽힌 횟수예요.';
      $('ctxSource').innerHTML = '<a href="' + esc(C.articleUrl(C.MAIN_ARTICLE)) + '" target="_blank" rel="noopener">한국어 위키백과 「크리스마스」</a> · <a href="' + esc(r.source_url) + '" target="_blank" rel="noopener">Wikimedia API</a>';
      $('ctxObserved').textContent = observedText(r);
      $('ctxFetched').textContent = fmtKst(r.fetched_at) + (st === 'stale' ? ' (마지막 성공)' : '');
      $('cmpRaw').textContent = JSON.stringify(r.raw_item, null, 2);
      const stored = Object.assign({}, r); delete stored.raw_item;
      $('cmpStored').textContent = JSON.stringify(stored, null, 2);
      $('cmpShown').textContent = JSON.stringify(shownValue(r), null, 2);
    } else {
      $('bigValue').textContent = '-';
      $('mainSub').textContent = st === 'error' ? '아직 한 번도 값을 받지 못했어요.' : '하루 조회수를 불러오는 중이에요.';
    }

    const alert = $('alert');
    if (state.error_code !== 'none') {
      const e = C.ERRORS[state.error_code] || C.ERRORS.http_error;
      alert.hidden = false;
      alert.className = 'alert' + (st === 'error' ? ' error' : '');
      $('alertTitle').textContent = '⚠ ' + e.title + ' · 오류 코드 ' + state.error_code;
      $('alertDesc').textContent = e.desc + (r ? ' 위 숫자는 ' + fmtKst(r.fetched_at) + '에 받은 마지막 정상값이에요.' : '');
      $('alertAction').textContent = '할 일: ' + e.action;
    } else {
      alert.hidden = true;
    }
    $('retryHint').textContent = state.checked_at ? '마지막 확인: ' + fmtKst(state.checked_at) : '';
  }

  /* ---------- 실제 조회 ---------- */
  async function load() {
    if (busy) return;
    busy = true;
    const btn = $('retryBtn');
    btn.disabled = true;
    btn.textContent = '불러오는 중…';
    const now = new Date();
    const url = C.pageviewsUrl(C.MAIN_ARTICLE, now, 10);
    try {
      const raw = await C.fetchJson(url, { isOnline: () => navigator.onLine !== false });
      const reading = C.normalize(raw, { now, sourceUrl: url });
      state = C.applySuccess(state, reading);
      writeLastGood(reading);
    } catch (e) {
      state = C.applyFailure(state, e.code || 'http_error', now);
      console.warn('[holiday-board] 조회 실패', e.code, e.detail);
    }
    busy = false;
    btn.disabled = false;
    btn.textContent = '다시 불러오기';
    renderMain();
  }

  /* ---------- 일별 기록 ---------- */
  async function loadDaily() {
    const tbody = $('dailyRows');
    try {
      const res = await fetch('data/daily.json?t=' + Date.now(), { cache: 'no-store' });
      const db = await res.json();
      const rows = (db.records || []).slice().sort((a, b) => (a.record_date < b.record_date ? -1 : 1));
      if (!state.last_good && rows.length) {
        // 브라우저에 보관된 값이 없으면 저장된 마지막 기록을 마지막 정상값으로 씀
        state.last_good = rows[rows.length - 1];
        if (state.status === 'error') state.status = 'stale';
        renderMain();
      }
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="5" class="muted">아직 기록이 없어요. 첫 기록을 기다리는 중이에요.</td></tr>';
      } else {
        tbody.innerHTML = rows.map((r) =>
          '<tr><td>' + esc(r.record_date) + '</td><td>' + esc(r.observed_day_utc) + '</td><td class="num">' +
          C.formatNumber(r.normalized_value) + ' ' + esc(r.unit) + '</td><td>' + esc(fmtKst(r.fetched_at)) +
          '</td><td><a href="' + esc(r.source_url) + '" target="_blank" rel="noopener">API 주소</a></td></tr>').join('');
      }
      renderChange(rows);
    } catch (e) {
      tbody.innerHTML = '<tr><td colspan="5" class="muted">기록 파일을 불러오지 못했어요. 새로고침해 주세요.</td></tr>';
    }
  }

  function renderChange(rows) {
    const box = $('change');
    const d = C.dayOverDay(rows);
    if (!d) {
      box.innerHTML = '<p class="muted" style="margin:0">전일 대비 변화는 서로 다른 날짜의 기록이 2건 모이면 보여 드려요. (지금 ' + rows.length + '건)</p>';
      return;
    }
    const sign = d.diff > 0 ? '+' : d.diff < 0 ? '−' : '±';
    const cls = d.diff > 0 ? 'up' : d.diff < 0 ? 'down' : '';
    box.innerHTML = '<p style="margin:0">전일 대비 (' + esc(d.prev.record_date) + ' → ' + esc(d.cur.record_date) + ')</p>' +
      '<strong class="' + cls + '">' + sign + C.formatNumber(Math.abs(d.diff)) + '회' +
      (d.pct === null ? '' : ' (' + sign + Math.abs(d.pct) + '%)') + '</strong>' +
      '<p class="formula">계산: ' + C.formatNumber(d.cur.normalized_value) + ' − ' + C.formatNumber(d.prev.normalized_value) +
      ' = ' + (d.diff >= 0 ? '' : '−') + C.formatNumber(Math.abs(d.diff)) + '회</p>';
  }

  /* ---------- 옆 칸 기념일 ---------- */
  async function loadSide() {
    const now = new Date();
    const all = C.SIDE_ARTICLES.upcoming.concat(C.SIDE_ARTICLES.past);
    const results = await Promise.all(all.map(async (a) => {
      try {
        const raw = await C.fetchJson(C.pageviewsUrl(a.title, now, 10), { isOnline: () => navigator.onLine !== false });
        const r = C.normalize(raw, { now, sourceUrl: '' });
        return { a, v: r.normalized_value };
      } catch (e) {
        return { a, v: null, code: e.code };
      }
    }));
    const max = Math.max(1, ...results.map((x) => x.v || 0));
    const li = (x) => '<li><span>' + x.a.emoji + ' <a href="' + esc(C.articleUrl(x.a.title)) + '" target="_blank" rel="noopener">' + esc(x.a.label) + '</a></span>' +
      '<span class="bar"><span style="width:' + (x.v ? Math.max(2, (x.v / max) * 100) : 0) + '%"></span></span>' +
      (x.v === null ? '<span class="v na">못 받음</span>' : '<span class="v">' + C.formatNumber(x.v) + '회</span>') + '</li>';
    const n = C.SIDE_ARTICLES.upcoming.length;
    $('upcoming').innerHTML = results.slice(0, n).map(li).join('');
    $('past').innerHTML = results.slice(n).map(li).join('');
  }

  /* ---------- 합성 테스트 ---------- */
  let fixturesById = null;
  async function loadFixtures() {
    const res = await fetch('fixtures/fixtures.json', { cache: 'no-store' });
    const pkg = await res.json();
    fixturesById = {};
    pkg.fixtures.forEach((f) => { fixturesById[f.fixture_id] = f; });
    $('testMeta').textContent = '테스트 패키지: ' + (pkg.package_id || '-') + (pkg.note ? ' · ' + pkg.note : '');
  }

  function renderTest(log) {
    $('testRows').innerHTML = log.map((s, i) =>
      '<tr><td>' + (i + 1) + '</td><td>' + esc(s.fixture_id) + '</td><td>' + esc(s.status) + '</td><td>' + esc(s.error_code) +
      '</td><td class="num">' + (s.last_good_value === null ? '-' : s.last_good_value) + '</td><td class="num">' + s.row_count + '</td></tr>').join('');
    const last = log[log.length - 1];
    const e = C.ERRORS[last.error_code] || C.ERRORS.http_error;
    const stTxt = { fresh: '최신', stale: '오래된 값', error: '오류', empty: '-' }[last.status];
    $('testPreview').innerHTML =
      '<div class="p-head"><strong>화면 미리보기</strong><span class="badge ' + esc(last.status) + '">' + stTxt + '</span></div>' +
      '<p class="p-val ' + (last.status === 'stale' ? 'stale' : '') + '">' + (last.last_good_value === null ? '-' : last.last_good_value) + '<span class="big-unit">회</span></p>' +
      (last.error_code === 'none'
        ? '<p>정상이에요. 기록 ' + last.row_count + '줄.</p>'
        : '<p><strong>⚠ ' + esc(e.title) + '</strong> · 오류 코드 ' + esc(last.error_code) + '</p><p class="muted" style="margin:4px 0 0">' + esc(e.desc) + '</p><p style="margin-top:4px">할 일: ' + esc(e.action) + '</p><p style="margin-top:8px"><button type="button" class="btn" data-retry>다시 시도 (T04-RECOVER-D2 재생)</button></p>');
    const rb = $('testPreview').querySelector('[data-retry]');
    if (rb) rb.addEventListener('click', () => runSequence('recover', rb));
  }

  async function runSequence(key, btn) {
    if (!fixturesById) await loadFixtures();
    document.querySelectorAll('#testButtons .btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.seq === key)));
    if (btn) btn.disabled = true;
    const log = await F.play(F.SEQUENCES[key], fixturesById);
    if (btn) btn.disabled = false;
    renderTest(log);
  }

  function buildTestButtons() {
    const wrap = $('testButtons');
    Object.keys(F.SEQUENCES).forEach((k) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn';
      b.dataset.seq = k;
      b.textContent = F.LABELS[k];
      b.addEventListener('click', () => runSequence(k, b));
      wrap.appendChild(b);
    });
  }

  /* ---------- 시작 ---------- */
  function init() {
    const saved = readLastGood();
    if (saved) state.last_good = saved;
    renderMain();
    $('retryBtn').addEventListener('click', load);
    window.addEventListener('online', () => { if (state.error_code === 'offline') load(); });
    buildTestButtons();
    load();
    loadDaily();
    loadSide();
    loadFixtures().catch(() => { $('testMeta').textContent = '테스트 패키지를 불러오지 못했어요.'; });
  }
  init();
})();
