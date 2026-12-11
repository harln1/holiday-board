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

  const WINDOW = 14;   // 최근 며칠로 추세를 볼지
  const MIN_POINTS = 7; // 이보다 적으면 예보하지 않음

  function dayIndex(ymd) {
    return Math.round(Date.parse(ymd + 'T00:00:00Z') / 86400000);
  }

  function forecast(series, targetDate) {
    if (!Array.isArray(series)) return { ok: false, reason: 'bad_data' };
    for (const p of series) {
      if (!p || typeof p.d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.d) ||
          typeof p.v !== 'number' || !Number.isInteger(p.v) || p.v < 0) {
        return { ok: false, reason: 'bad_data' };
      }
    }
    if (series.length < MIN_POINTS) return { ok: false, reason: 'not_enough_data' };

    const pts = series.slice(-WINDOW);
    const last = pts[pts.length - 1];
    if (typeof targetDate !== 'string' || dayIndex(targetDate) <= dayIndex(last.d)) {
      return { ok: false, reason: 'target_in_past' };
    }

    // 최소제곱 직선 y = a + b*x (x = 날짜 순번)
    const xs = pts.map((p) => dayIndex(p.d));
    const n = pts.length;
    const mx = xs.reduce((s, x) => s + x, 0) / n;
    const my = pts.reduce((s, p) => s + p.v, 0) / n;
    let sxy = 0, sxx = 0;
    for (let i = 0; i < n; i++) {
      sxy += (xs[i] - mx) * (pts[i].v - my);
      sxx += (xs[i] - mx) * (xs[i] - mx);
    }
    const b = sxx === 0 ? 0 : sxy / sxx;
    const a = my - b * mx;
    const raw = a + b * dayIndex(targetDate);
    const value = Math.max(0, Math.round(raw));
    return { ok: true, value, basedOn: n, slope: b };
  }

  // TODO(AI B): forecastLabel(holiday, series, today) — 검사 F10 참고
  //   다가오는 기념일: '🔮 12월 25일 크리스마스 당일 예상 약 340회'
  //   지난 기념일   : '지난 기념일이라 예보하지 않아요'

  return { WINDOW, MIN_POINTS, forecast };
});
