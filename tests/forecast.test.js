/*
 * T05 고정 검사 10개 — 기념일 예보
 * 작업 시작 전에 고정함. 검사 삭제·조건 완화·기대값 변경 금지.
 * 실행: node tests/forecast.test.js
 *
 * 만들어야 할 것: lib/forecast.js
 *   forecast(series, targetDate) -> { ok: true, value, basedOn } 또는 { ok: false, reason }
 *     series     : [{ d: 'YYYY-MM-DD', v: 하루 조회수(0 이상의 정수) }, ...] 날짜순
 *     targetDate : 'YYYY-MM-DD' 예보할 날짜
 *     규칙       : 마지막 14일(14개보다 적으면 있는 만큼)로 직선 추세(최소제곱)를 구해 targetDate 값을 예상,
 *                  반올림한 정수, 0보다 작으면 0. 데이터가 7개 미만이면 not_enough_data,
 *                  targetDate가 마지막 데이터 날짜 이하이면 target_in_past,
 *                  v가 0 이상의 정수가 아닌 항목이 있으면 bad_data.
 *   forecastLabel(holiday, series, today) -> 화면에 보여 줄 한 줄 문장
 *     holiday : { name: '크리스마스', date: 'YYYY-MM-DD'(이번에 돌아오는 날), past: true/false }
 */
'use strict';
const path = require('path');

let F = {};
try { F = require(path.join(__dirname, '..', 'lib', 'forecast.js')); } catch (e) { /* 아직 없음 */ }

// 시작일부터 n일 동안 f(i) 값으로 이어지는 조회수 데이터
function days(start, n, f) {
  const out = [];
  const t0 = Date.parse(start + 'T00:00:00Z');
  for (let i = 0; i < n; i++) {
    out.push({ d: new Date(t0 + i * 86400000).toISOString().slice(0, 10), v: f(i) });
  }
  return out;
}

const CHECKS = [
  {
    id: 'F01', name: '늘어나는 추세를 그대로 이어 예상',
    input: '12/1~12/14 조회수 100,110,...,230 / 예보 날짜 12/25',
    expect: '{ ok: true, value: 340, basedOn: 14 }',
    run: () => F.forecast(days('2026-12-01', 14, (i) => 100 + 10 * i), '2026-12-25'),
    pass: (r) => r && r.ok === true && r.value === 340 && r.basedOn === 14
  },
  {
    id: 'F02', name: '변화가 없으면 같은 값',
    input: '12/1~12/14 조회수 모두 200 / 예보 날짜 12/24',
    expect: '{ ok: true, value: 200 }',
    run: () => F.forecast(days('2026-12-01', 14, () => 200), '2026-12-24'),
    pass: (r) => r && r.ok === true && r.value === 200
  },
  {
    id: 'F03', name: '마지막 14일만 사용',
    input: '30일치: 앞 16일은 1000, 뒤 14일은 100 / 예보 날짜 마지막 날 +5일',
    expect: '{ ok: true, value: 100, basedOn: 14 }',
    run: () => {
      const s = days('2026-11-01', 30, (i) => (i < 16 ? 1000 : 100));
      return F.forecast(s, '2026-12-05');
    },
    pass: (r) => r && r.ok === true && r.value === 100 && r.basedOn === 14
  },
  {
    id: 'F04', name: '줄어드는 추세여도 0 아래로 내려가지 않음',
    input: '12/1~12/14 조회수 130,120,...,0 / 예보 날짜 12/31',
    expect: '{ ok: true, value: 0 }',
    run: () => F.forecast(days('2026-12-01', 14, (i) => 130 - 10 * i), '2026-12-31'),
    pass: (r) => r && r.ok === true && r.value === 0
  },
  {
    id: 'F05', name: '데이터가 6개면 예보하지 않음 (경계값)',
    input: '조회수 6일치 모두 50 / 예보 날짜 12/25',
    expect: '{ ok: false, reason: "not_enough_data" }',
    run: () => F.forecast(days('2026-12-01', 6, () => 50), '2026-12-25'),
    pass: (r) => r && r.ok === false && r.reason === 'not_enough_data'
  },
  {
    id: 'F06', name: '데이터가 7개면 예보함 (경계값)',
    input: '조회수 7일치 모두 50 / 예보 날짜 12/25',
    expect: '{ ok: true, value: 50, basedOn: 7 }',
    run: () => F.forecast(days('2026-12-01', 7, () => 50), '2026-12-25'),
    pass: (r) => r && r.ok === true && r.value === 50 && r.basedOn === 7
  },
  {
    id: 'F07', name: '이미 지난 날짜는 예보하지 않음',
    input: '12/1~12/14 조회수 / 예보 날짜 12/14 (마지막 데이터 날짜와 같음)',
    expect: '{ ok: false, reason: "target_in_past" }',
    run: () => F.forecast(days('2026-12-01', 14, (i) => 100 + i), '2026-12-14'),
    pass: (r) => r && r.ok === false && r.reason === 'target_in_past'
  },
  {
    id: 'F08', name: '예상값은 반올림한 정수',
    input: '12/1~12/14 조회수 100,100,101,101,...,106,106 / 예보 날짜 12/15',
    expect: '{ ok: true, value: 107 } (정수)',
    run: () => F.forecast(days('2026-12-01', 14, (i) => 100 + Math.floor(i / 2)), '2026-12-15'),
    pass: (r) => r && r.ok === true && Number.isInteger(r.value) && r.value === 107
  },
  {
    id: 'F09', name: '이상한 값이 섞이면 예보하지 않음',
    input: '14일치 중 하나가 문자열 "12"',
    expect: '{ ok: false, reason: "bad_data" }',
    run: () => {
      const s = days('2026-12-01', 14, () => 100);
      s[5].v = '12';
      return F.forecast(s, '2026-12-25');
    },
    pass: (r) => r && r.ok === false && r.reason === 'bad_data'
  },
  {
    id: 'F10', name: '화면 문장: 다가오는 기념일은 예상값, 지난 기념일은 안내',
    input: '크리스마스(12/25, 다가옴) + F01 데이터 / 핼러윈(지남) + 같은 데이터',
    expect: '"🔮 12월 25일 크리스마스 당일 예상 약 340회" / "지난 기념일이라 예보하지 않아요"',
    run: () => {
      const s = days('2026-12-01', 14, (i) => 100 + 10 * i);
      return [
        F.forecastLabel({ name: '크리스마스', date: '2026-12-25', past: false }, s, '2026-12-15'),
        F.forecastLabel({ name: '핼러윈', date: '2026-10-31', past: true }, s, '2026-12-15')
      ];
    },
    pass: (r) => Array.isArray(r) && r[0] === '🔮 12월 25일 크리스마스 당일 예상 약 340회' && r[1] === '지난 기념일이라 예보하지 않아요'
  }
];

let passed = 0;
for (const c of CHECKS) {
  let r, ok = false, err = '';
  try { r = c.run(); ok = !!c.pass(r); } catch (e) { err = e.message; }
  if (ok) passed++;
  console.log((ok ? 'PASS ' : 'FAIL ') + c.id + ' ' + c.name + (ok ? '' : '\n     기대: ' + c.expect + '\n     실제: ' + (err || JSON.stringify(r))));
}
console.log('\n' + passed + '/' + CHECKS.length + ' 통과');
process.exitCode = passed === CHECKS.length ? 0 : 1;
