/*
 * 기념일 예보 (T05)
 * 최근 14일 조회수로 직선 추세(최소제곱)를 구해 목표 날짜의 조회수를 예상합니다.
 * 브라우저(window.HolidayForecast)와 Node(require) 양쪽에서 씁니다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HolidayForecast = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const WINDOW = 14;
  const MIN_POINTS = 7;

  // YYYY-MM-DD 형식과 실제 날짜가 모두 유효한지 검사
  function validDate(ymd) {
    if (typeof ymd !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
      return false;
    }

    const date = new Date(ymd + 'T00:00:00Z');

    return !Number.isNaN(date.getTime()) &&
      date.toISOString().slice(0, 10) === ymd;
  }

  // 날짜를 UTC 기준 일수로 변환
  function dayIndex(ymd) {
    return Math.round(
      Date.parse(ymd + 'T00:00:00Z') / 86400000
    );
  }

  function forecast(series, targetDate) {
    // 배열 형식 검사
    if (!Array.isArray(series)) {
      return { ok: false, reason: 'bad_data' };
    }

    // 데이터 형식 및 조회수 검사
    for (const p of series) {
      if (
        !p ||
        !validDate(p.d) ||
        typeof p.v !== 'number' ||
        !Number.isInteger(p.v) ||
        p.v < 0
      ) {
        return { ok: false, reason: 'bad_data' };
      }
    }

    // 최소 7일 데이터 필요
    if (series.length < MIN_POINTS) {
      return { ok: false, reason: 'not_enough_data' };
    }

    // 예보 날짜 검사
    if (!validDate(targetDate)) {
      return { ok: false, reason: 'bad_data' };
    }

    // 최근 14일만 사용
    const pts = series.slice(-WINDOW);
    const last = pts[pts.length - 1];

    // 마지막 데이터 날짜 이하라면 예보하지 않음
    if (dayIndex(targetDate) <= dayIndex(last.d)) {
      return { ok: false, reason: 'target_in_past' };
    }

    // 최소제곱 직선 y = a + b*x
    const xs = pts.map((p) => dayIndex(p.d));
    const n = pts.length;

    const mx = xs.reduce((s, x) => s + x, 0) / n;
    const my = pts.reduce((s, p) => s + p.v, 0) / n;

    let sxy = 0;
    let sxx = 0;

    for (let i = 0; i < n; i++) {
      sxy += (xs[i] - mx) * (pts[i].v - my);
      sxx += (xs[i] - mx) * (xs[i] - mx);
    }

    const b = sxx === 0 ? 0 : sxy / sxx;
    const a = my - b * mx;

    // 목표 날짜의 예상 조회수
    const raw = a + b * dayIndex(targetDate);

    // 반올림하고 0보다 작으면 0으로 처리
    const value = Math.max(0, Math.round(raw));

    return {
      ok: true,
      value,
      basedOn: n,
      slope: b
    };
  }

  // 화면에 표시할 예보 문장
  function forecastLabel(holiday, series, today) {
    // 이미 지난 기념일
    if (holiday && holiday.past) {
      return '지난 기념일이라 예보하지 않아요';
    }

    if (!holiday || !validDate(holiday.date)) {
      return '기념일 날짜를 확인할 수 없어 예보하지 못해요';
    }

    // 오늘보다 이전 날짜인지 확인
    if (
      validDate(today) &&
      dayIndex(holiday.date) < dayIndex(today)
    ) {
      return '지난 기념일이라 예보하지 않아요';
    }

    const result = forecast(series, holiday.date);

    if (!result.ok) {
      return '최근 14일 조회수 데이터가 부족해 예보하지 못해요';
    }

    const parts = holiday.date.split('-');
    const month = Number(parts[1]);
    const day = Number(parts[2]);

    return (
      '🔮 ' +
      month + '월 ' +
      day + '일 ' +
      holiday.name +
      ' 당일 예상 약 ' +
      result.value.toLocaleString('ko-KR') +
      '회'
    );
  }

  return {
    WINDOW,
    MIN_POINTS,
    forecast,
    forecastLabel
  };
});
