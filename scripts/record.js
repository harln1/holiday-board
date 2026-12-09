#!/usr/bin/env node
/*
 * 실제 기록 남기기 (GitHub Actions 에서 버튼으로 실행)
 * 1) 위키백과 '크리스마스' 조회수를 받아 오고
 * 2) 서울 날짜 기준으로 하루 한 줄만 data/daily.json 에 저장합니다.
 *    같은 날 다시 실행하면 줄이 늘지 않고 그날 줄만 새 값으로 바뀝니다.
 * 3) 받은 원본 응답은 data/raw/<날짜>.json 에 그대로 남겨 대조할 수 있게 합니다.
 * 비밀키는 쓰지 않습니다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const core = require('../lib/core.js');

const DATA = path.join(__dirname, '..', 'data');
const DAILY = path.join(DATA, 'daily.json');

function load() {
  if (!fs.existsSync(DAILY)) return { signal_id: core.SIGNAL_ID, timezone: core.TIMEZONE, records: [] };
  return JSON.parse(fs.readFileSync(DAILY, 'utf8'));
}

async function main() {
  const now = process.env.MOCK_NOW ? new Date(process.env.MOCK_NOW) : new Date();
  const url = core.pageviewsUrl(core.MAIN_ARTICLE, now, 10);
  const raw = await core.fetchJson(url, {
    headers: { 'User-Agent': 'holiday-board/1.0 (https://github.com/harln1/holiday-board; student project)' }
  });
  const reading = core.normalize(raw, { now, sourceUrl: url });

  const db = load();
  const before = db.records.length;
  db.records = core.upsertDaily(db.records, reading);
  db.updated_at = reading.fetched_at;

  fs.mkdirSync(path.join(DATA, 'raw'), { recursive: true });
  fs.writeFileSync(path.join(DATA, 'raw', reading.record_date + '.json'), JSON.stringify(raw, null, 2) + '\n');
  fs.writeFileSync(DAILY, JSON.stringify(db, null, 2) + '\n');

  console.log('서울 날짜:', reading.record_date);
  console.log('집계 날짜(UTC):', reading.observed_day_utc, '/ 조회수:', reading.normalized_value, reading.unit);
  console.log('기록 줄 수:', before, '->', db.records.length);
}

main().catch((e) => {
  console.error('기록 실패:', e.code || '', e.message);
  process.exit(1);
});
