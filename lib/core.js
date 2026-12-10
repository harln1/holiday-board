/*
 * 기념일 관심도 관측소 - 공통 로직
 * 브라우저(window.HolidayCore)와 Node(require) 양쪽에서 같은 코드를 씁니다.
 * 화면, 기록 스크립트, 테스트가 모두 이 파일 하나의 규칙을 따릅니다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HolidayCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TIMEZONE = 'Asia/Seoul';
  const MAIN_ARTICLE = '크리스마스';
  const SIGNAL_ID = 'kowiki.pageviews.' + MAIN_ARTICLE;
  const UNIT = '회';
  const UNIT_LABEL = '회 (하루 조회수)';
  const SOURCE_NAME = 'Wikimedia Pageviews API (한국어 위키백과)';
  const TIMEOUT_MS = 8000;

  // 화면 옆 칸에 보여 주기만 하는 기념일 (저장하지 않음)
  const SIDE_ARTICLES = {
    upcoming: [
      { key: 'newyear', title: '새해', label: '새해', emoji: '🎍' },
      { key: 'seollal', title: '설날', label: '설날', emoji: '🧧' },
      { key: 'valentine', title: '밸런타인데이', label: '밸런타인데이', emoji: '💝' },
      { key: 'whiteday', title: '화이트데이', label: '화이트데이', emoji: '🍬' }
    ],
    past: [
      { key: 'pepero', title: '빼빼로_데이', label: '빼빼로데이', emoji: '🥢' },
      { key: 'halloween', title: '할로윈', label: '핼러윈', emoji: '🎃' }
    ]
  };

  /* 오류 종류: 화면에 보여 줄 설명과 사용자가 할 일 */
  const ERRORS = {
    none: { title: '정상', desc: '최신 값을 받아 왔어요.', action: '' },
    timeout: {
      title: '응답 지연',
      desc: '위키백과 서버가 ' + TIMEOUT_MS / 1000 + '초 안에 답하지 않았어요.',
      action: '잠시 뒤 다시 시도해 주세요. 그동안은 마지막 정상값을 보여 드려요.'
    },
    upstream_auth: {
      title: '접근 거부 (401/403)',
      desc: '데이터 제공처가 요청을 거절했어요. 이 사이트의 로그인 문제가 아니라 제공처 쪽 권한 문제예요.',
      action: '제공처 정책이 바뀌었을 수 있어요. 나중에 다시 시도하거나 관리자에게 알려 주세요.'
    },
    rate_limited: {
      title: '호출 제한 (429)',
      desc: '짧은 시간에 너무 많이 요청해서 제공처가 잠시 막았어요.',
      action: '1~2분 기다린 뒤 다시 시도해 주세요.'
    },
    offline: {
      title: '오프라인',
      desc: '인터넷에 연결되어 있지 않아 데이터를 받을 수 없어요.',
      action: '와이파이나 데이터 연결을 확인한 뒤 다시 시도해 주세요.'
    },
    schema_changed: {
      title: '응답 형식 변경',
      desc: '받은 데이터의 모양이 예상과 달라서 값을 믿을 수 없어요. 잘못된 숫자를 보여 주지 않으려고 반영하지 않았어요.',
      action: '제공처 형식이 바뀐 것 같아요. 관리자 확인이 필요해요.'
    },
    http_error: {
      title: '서버 오류',
      desc: '데이터 제공처에서 알 수 없는 오류가 났어요.',
      action: '잠시 뒤 다시 시도해 주세요.'
    }
  };

  class FetchError extends Error {
    constructor(code, detail) {
      super(code + (detail ? ': ' + detail : ''));
      this.code = code;
      this.detail = detail || '';
    }
  }

  /* ---------- 날짜 ---------- */
  function pad(n) { return String(n).padStart(2, '0'); }

  // 어떤 순간이 서울 기준으로 몇 월 며칠인지 (YYYY-MM-DD)
  function kstDate(date) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(date);
    const get = (t) => parts.find((p) => p.type === t).value;
    return get('year') + '-' + get('month') + '-' + get('day');
  }

  // 서울 시각을 오프셋 포함 문자열로 (예: 2026-12-09T16:50:12+09:00)
  function kstIso(date) {
    const k = new Date(date.getTime() + 9 * 3600 * 1000);
    return k.getUTCFullYear() + '-' + pad(k.getUTCMonth() + 1) + '-' + pad(k.getUTCDate()) +
      'T' + pad(k.getUTCHours()) + ':' + pad(k.getUTCMinutes()) + ':' + pad(k.getUTCSeconds()) + '+09:00';
  }

  function ymd(date) {
    return date.getUTCFullYear() + pad(date.getUTCMonth() + 1) + pad(date.getUTCDate());
  }

  /* ---------- 주소 ---------- */
  function pageviewsUrl(title, now, days) {
    const end = new Date(now.getTime());
    const start = new Date(now.getTime() - (days || 10) * 86400000);
    return 'https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/ko.wikipedia.org/all-access/user/' +
      encodeURIComponent(title) + '/daily/' + ymd(start) + '00/' + ymd(end) + '00';
  }

  function articleUrl(title) {
    return 'https://ko.wikipedia.org/wiki/' + encodeURIComponent(title);
  }

  /* ---------- 원본 응답 → 저장할 값 ---------- */
  // 형식이 조금이라도 다르면 값을 만들지 않고 schema_changed 로 거절합니다.
  function normalize(raw, ctx) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) {
      throw new FetchError('schema_changed', 'items 배열이 없음');
    }
    if (raw.items.length === 0) throw new FetchError('schema_changed', 'items 가 비어 있음');
    const item = raw.items[raw.items.length - 1];
    if (!item || typeof item.timestamp !== 'string' || !/^\d{10}$/.test(item.timestamp)) {
      throw new FetchError('schema_changed', 'timestamp 형식이 다름');
    }
    if (typeof item.views !== 'number' || !Number.isInteger(item.views) || item.views < 0) {
      throw new FetchError('schema_changed', 'views 가 0 이상의 정수가 아님');
    }
    const t = item.timestamp;
    const observedDay = t.slice(0, 4) + '-' + t.slice(4, 6) + '-' + t.slice(6, 8);
    const now = ctx.now;
    return {
      signal_id: ctx.signalId || SIGNAL_ID,
      record_date: kstDate(now),
      source_url: ctx.sourceUrl,
      source_name: SOURCE_NAME,
      source_observed_at: observedDay + 'T00:00:00Z',
      observed_day_utc: observedDay,
      normalized_value: item.views,
      unit: UNIT,
      fetched_at: kstIso(now),
      timezone: TIMEZONE,
      raw_item: item
    };
  }

  /* ---------- 실제 조회 (실패 종류 구분) ---------- */
  async function fetchJson(url, opts) {
    const o = opts || {};
    const fetchImpl = o.fetch || fetch;
    const timeoutMs = o.timeoutMs || TIMEOUT_MS;
    if (o.isOnline && !o.isOnline()) throw new FetchError('offline');
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        if (ctrl) ctrl.abort();
        reject(new FetchError('timeout', timeoutMs + 'ms 초과'));
      }, timeoutMs);
    });
    let res;
    try {
      res = await Promise.race([
        fetchImpl(url, { signal: ctrl ? ctrl.signal : undefined, headers: o.headers || {} }),
        timeout
      ]);
    } catch (e) {
      clearTimeout(timer);
      if (e instanceof FetchError) throw e;
      if (o.isOnline && !o.isOnline()) throw new FetchError('offline');
      // fetch 자체가 실패(TypeError) = 네트워크에 닿지 못함
      throw new FetchError('offline', e && e.message);
    }
    clearTimeout(timer);
    if (res.status === 401 || res.status === 403) throw new FetchError('upstream_auth', 'HTTP ' + res.status);
    if (res.status === 429) throw new FetchError('rate_limited', 'HTTP 429');
    if (!res.ok) throw new FetchError('http_error', 'HTTP ' + res.status);
    let body;
    try { body = await res.json(); } catch (e) {
      throw new FetchError('schema_changed', 'JSON 이 아님');
    }
    return body;
  }

  /* ---------- 일별 기록: 서울 날짜 하나당 한 줄 ---------- */
  // 같은 signal_id + record_date 가 있으면 그 줄을 바꾸고, 없으면 새 줄을 추가합니다.
  function upsertDaily(rows, reading) {
    const out = rows.map((r) => Object.assign({}, r));
    const i = out.findIndex((r) => r.signal_id === reading.signal_id && r.record_date === reading.record_date);
    if (i >= 0) out[i] = Object.assign({}, reading, { first_fetched_at: out[i].first_fetched_at || out[i].fetched_at });
    else out.push(Object.assign({}, reading, { first_fetched_at: reading.fetched_at }));
    out.sort((a, b) => (a.record_date < b.record_date ? -1 : a.record_date > b.record_date ? 1 : 0));
    return out;
  }

  // 전일 대비: 날짜순으로 놓고 (나중 값 - 이전 값)
  function dayOverDay(rows) {
    const sorted = rows.slice().sort((a, b) => (a.record_date < b.record_date ? -1 : 1));
    if (sorted.length < 2) return null;
    const prev = sorted[sorted.length - 2];
    const cur = sorted[sorted.length - 1];
    const diff = cur.normalized_value - prev.normalized_value;
    const pct = prev.normalized_value === 0 ? null : Math.round((diff / prev.normalized_value) * 1000) / 10;
    return { prev, cur, diff, pct };
  }

  /* ---------- 상태: 실패해도 마지막 정상값은 지우지 않음 ---------- */
  function emptyState() {
    return { status: 'empty', error_code: 'none', last_good: null, rows: [], checked_at: null };
  }

  function applySuccess(state, reading) {
    return {
      status: 'fresh',
      error_code: 'none',
      last_good: reading,
      rows: upsertDaily(state.rows, reading),
      checked_at: reading.fetched_at
    };
  }

  function applyFailure(state, code, now) {
    return {
      status: state.last_good ? 'stale' : 'error',
      error_code: code,
      last_good: state.last_good,
      rows: state.rows.slice(),
      checked_at: now ? kstIso(now) : state.checked_at
    };
  }

  function formatNumber(n) {
    return Number(n).toLocaleString('ko-KR');
  }

  return {
    TIMEZONE, MAIN_ARTICLE, SIGNAL_ID, UNIT, UNIT_LABEL, SOURCE_NAME, TIMEOUT_MS,
    SIDE_ARTICLES, ERRORS, FetchError,
    kstDate, kstIso, pageviewsUrl, articleUrl, normalize, fetchJson,
    upsertDaily, dayOverDay, emptyState, applySuccess, applyFailure, formatNumber
  };
});
