/* 자동 검사: node tests/test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../lib/core.js');
const F = require('../lib/fixtures.js');

let pass = 0;
const results = [];
async function t(name, fn) {
  try { await fn(); pass++; results.push('PASS ' + name); }
  catch (e) { results.push('FAIL ' + name + '\n     ' + e.message); process.exitCode = 1; }
}

const body = (ts, v) => ({ items: [{ project: 'ko.wikipedia', article: '크리스마스', granularity: 'daily', timestamp: ts, access: 'all-access', agent: 'user', views: v }] });
const okFetch = (b) => () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(b) });

(async () => {
  /* 카드 1: 값과 맥락 */
  await t('C10 원본 응답 → 저장값이 같은 숫자', () => {
    const raw = body('2026120800', 4812);
    const r = C.normalize(raw, { now: new Date('2026-12-09T07:00:00Z'), sourceUrl: 'https://example' });
    assert.strictEqual(r.normalized_value, raw.items[0].views);
    assert.strictEqual(r.unit, '회');
    assert.strictEqual(r.source_observed_at, '2026-12-08T00:00:00Z');
    assert.strictEqual(r.record_date, '2026-12-09');
    assert.strictEqual(r.fetched_at, '2026-12-09T16:00:00+09:00');
    assert.strictEqual(r.timezone, 'Asia/Seoul');
  });

  /* 카드 4: 서울 날짜 기준, 자정 전후 */
  await t('KST 날짜: UTC 14:59 는 같은 날, 15:00 은 다음 날', () => {
    assert.strictEqual(C.kstDate(new Date('2026-12-09T14:59:59Z')), '2026-12-09');
    assert.strictEqual(C.kstDate(new Date('2026-12-09T15:00:00Z')), '2026-12-10');
  });

  await t('C20/C21 합성 시계: 같은 날 3번 → 1줄, 다음 날 1번 → 2줄', () => {
    let rows = [];
    const counts = [];
    const runs = [
      ['2026-12-09T00:30:00+09:00', 100],
      ['2026-12-09T12:00:00+09:00', 103],
      ['2026-12-09T23:59:00+09:00', 105],
      ['2026-12-10T00:01:00+09:00', 120]
    ];
    for (const [clock, v] of runs) {
      const r = C.normalize(body('2026120800', v), { now: new Date(clock), sourceUrl: 'x' });
      rows = C.upsertDaily(rows, r);
      counts.push(rows.length);
    }
    assert.deepStrictEqual(counts, [1, 1, 1, 2]);
    assert.strictEqual(rows[0].normalized_value, 105, '같은 날은 마지막 성공 값으로 갱신');
    assert.strictEqual(rows[0].first_fetched_at, '2026-12-09T00:30:00+09:00');
    const d = C.dayOverDay(rows);
    assert.strictEqual(d.diff, 15);
  });

  /* 카드 3: 실패 구분 */
  await t('실패 구분: 401/403/429/오프라인/지연/형식', async () => {
    const res = (s) => () => Promise.resolve({ ok: false, status: s, json: () => Promise.resolve({}) });
    const codeOf = async (opts) => { try { await C.fetchJson('x', opts); return 'none'; } catch (e) { return e.code; } };
    assert.strictEqual(await codeOf({ fetch: res(401) }), 'upstream_auth');
    assert.strictEqual(await codeOf({ fetch: res(403) }), 'upstream_auth');
    assert.strictEqual(await codeOf({ fetch: res(429) }), 'rate_limited');
    assert.strictEqual(await codeOf({ fetch: res(500) }), 'http_error');
    assert.strictEqual(await codeOf({ fetch: () => Promise.reject(new TypeError('Failed to fetch')) }), 'offline');
    assert.strictEqual(await codeOf({ fetch: okFetch({}), isOnline: () => false }), 'offline');
    assert.strictEqual(await codeOf({ fetch: () => new Promise(() => {}), timeoutMs: 50 }), 'timeout');
    const bad = [{}, { items: [] }, { items: [{ timestamp: '2026-12-08', views: 1 }] }, { items: [{ timestamp: '2026120800', views: '12' }] }];
    for (const b of bad) {
      assert.throws(() => C.normalize(b, { now: new Date(), sourceUrl: 'x' }), (e) => e.code === 'schema_changed');
    }
  });

  /* 카드 3: 합성 fixture 재생 */
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'fixtures.json'), 'utf8'));
  const byId = {};
  pkg.fixtures.forEach((f) => { byId[f.fixture_id] = f; });

  await t('정상 재생 D1-A → D1-B → D2: 1줄, 1줄, 2줄 / 변화 +15', async () => {
    const log = await F.play(F.SEQUENCES.normal, byId);
    assert.deepStrictEqual(log.map((s) => s.row_count), [1, 1, 2]);
    assert.deepStrictEqual(log.map((s) => s.last_good_value), [100, 105, 120]);
    assert.strictEqual(C.dayOverDay(log[2].state.rows).diff, 15);
  });

  const failures = { timeout: 'timeout', auth: 'upstream_auth', rate: 'rate_limited', offline: 'offline', schema: 'schema_changed' };
  for (const [k, code] of Object.entries(failures)) {
    await t('C12~C18 실패 재생 ' + k + ': stale / ' + code + ' / 마지막 정상값 105 유지 / 1줄', async () => {
      const log = await F.play(F.SEQUENCES[k], byId);
      const last = log[log.length - 1];
      assert.strictEqual(last.status, 'stale');
      assert.strictEqual(last.error_code, code);
      assert.strictEqual(last.last_good_value, 105);
      assert.strictEqual(last.row_count, 1);
    });
  }

  await t('C19 복구: stale/timeout 1줄 → fresh/none 2줄, 저장값 120', async () => {
    const log = await F.play(F.SEQUENCES.recover, byId);
    const before = log[2];
    const after = log[3];
    assert.deepStrictEqual([before.status, before.error_code, before.row_count], ['stale', 'timeout', 1]);
    assert.deepStrictEqual([after.status, after.error_code, after.row_count, after.last_good_value], ['fresh', 'none', 2, 120]);
    assert.strictEqual(after.state.rows[1].record_date, '2026-08-25');
  });

  /* 카드 2: 비밀값 */
  await t('C11 저장소 파일에 비밀키처럼 보이는 문자열 없음', () => {
    const root = path.join(__dirname, '..');
    const files = [];
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
      if (e.name === '.git' || e.name === 'node_modules') return;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else if (/\.(js|json|html|css|md|yml)$/.test(e.name)) files.push(p);
    });
    walk(root);
    const pat = /(api[_-]?key|secret|token|password|bearer)\s*[:=]\s*['"][^'"]{8,}/i;
    const hits = files.filter((f) => pat.test(fs.readFileSync(f, 'utf8')));
    assert.deepStrictEqual(hits, []);
  });

  console.log(results.join('\n'));
  console.log('\n' + pass + '/' + results.length + ' 통과');
})();
