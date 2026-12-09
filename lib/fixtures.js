/*
 * 합성 테스트(fixture) 재생기
 * 가짜 데이터를 '가짜 제공처'로 만들어서, 실제 조회와 똑같은 코드(core.fetchJson → core.normalize
 * → applySuccess/applyFailure)를 통과시킵니다. 실제 기록(data/daily.json)과는 완전히 분리된 상태를 씁니다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.HolidayFixtures = factory(root.HolidayCore);
})(typeof self !== 'undefined' ? self : this, function (core) {
  'use strict';

  const SIGNAL = 'synthetic.t04.signal';

  /* 공개 패키지 fixture 한 개 → 가짜 제공처 설정
     패키지 파일의 실제 필드 이름은 normalizeFixture 에서 맞춥니다. */
  function normalizeFixture(fx) {
    return fx;
  }

  // 가짜 fetch: fixture 가 정한 대로 응답하거나 실패합니다.
  function fakeFetch(up) {
    return function () {
      if (up.kind === 'timeout') return new Promise(function () {});
      if (up.kind === 'offline') return Promise.reject(new TypeError('Failed to fetch (synthetic offline)'));
      return Promise.resolve({
        ok: up.status >= 200 && up.status < 300,
        status: up.status,
        json: function () { return Promise.resolve(up.body); }
      });
    };
  }

  async function step(state, rawFx) {
    const fx = normalizeFixture(rawFx);
    const now = new Date(fx.clock);
    const offline = fx.upstream.kind === 'offline';
    try {
      const body = await core.fetchJson('synthetic://' + fx.fixture_id, {
        fetch: fakeFetch(fx.upstream),
        timeoutMs: 300,
        isOnline: function () { return !offline; }
      });
      const reading = core.normalize(body, { now: now, sourceUrl: 'synthetic://' + fx.fixture_id, signalId: SIGNAL });
      return core.applySuccess(state, reading);
    } catch (e) {
      return core.applyFailure(state, e.code || 'http_error', now);
    }
  }

  async function play(sequence, fixturesById) {
    let state = core.emptyState(); // reset: 합성 평가 상태만 비움
    const log = [];
    for (const id of sequence) {
      state = await step(state, fixturesById[id]);
      log.push({
        fixture_id: id,
        status: state.status,
        error_code: state.error_code,
        last_good_value: state.last_good ? state.last_good.normalized_value : null,
        row_count: state.rows.length,
        state: state
      });
    }
    return log;
  }

  const SEQUENCES = {
    normal: ['T04-NORMAL-D1-A', 'T04-NORMAL-D1-B', 'T04-NORMAL-D2'],
    timeout: ['T04-NORMAL-D1-A', 'T04-NORMAL-D1-B', 'T04-TIMEOUT'],
    auth: ['T04-NORMAL-D1-A', 'T04-NORMAL-D1-B', 'T04-AUTH-401'],
    rate: ['T04-NORMAL-D1-A', 'T04-NORMAL-D1-B', 'T04-RATE-429'],
    offline: ['T04-NORMAL-D1-A', 'T04-NORMAL-D1-B', 'T04-OFFLINE'],
    schema: ['T04-NORMAL-D1-A', 'T04-NORMAL-D1-B', 'T04-SCHEMA-BREAK'],
    recover: ['T04-NORMAL-D1-A', 'T04-NORMAL-D1-B', 'T04-TIMEOUT', 'T04-RECOVER-D2']
  };

  const LABELS = {
    normal: '정상 (같은 날 2번 → 다음 날)',
    timeout: '응답 지연',
    auth: '접근 거부 401',
    rate: '호출 제한 429',
    offline: '오프라인',
    schema: '응답 형식 변경',
    recover: '지연 뒤 복구'
  };

  return { SIGNAL, SEQUENCES, LABELS, normalizeFixture, step, play };
});
