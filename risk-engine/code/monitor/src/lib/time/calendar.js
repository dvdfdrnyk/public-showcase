// Calendar / tick-to-time helpers. Beta 6 source: lines 9234-9295.
//
// The simulation runs in trading days (5 days per week), but for display
// + CSV export we map back to real calendar dates anchored at the current
// week's Monday. Backtest mode pulls actual historical dates from
// sim.btDates instead.

const PAD2 = (n) => String(n).padStart(2, '0');
const TRADING_DAYS_PER_WEEK = 5;

/** Monday of the current real-world week, normalised to midnight. */
export function getMondayOfCurrentWeek() {
  const now = new Date();
  const dow = now.getDay();              // 0 = Sun, 1 = Mon, … 6 = Sat
  const diff = dow === 0 ? -6 : 1 - dow;  // shift back to Monday
  const mon = new Date(now);
  mon.setDate(now.getDate() + diff);
  mon.setHours(0, 0, 0, 0);
  return mon;
}

/**
 * Map a (week, dayInWeek) trading-day pair to a real Date.
 * Trading days 1-5 of week 1 = Mon-Fri of the current week, week 2 = next
 * week's Mon-Fri, etc. Beta 6 line 9244.
 */
export function tradingDayToCalendarDate(week, dayInWeek) {
  const N             = (week - 1) * TRADING_DAYS_PER_WEEK + dayInWeek;
  const calWeekOffset = Math.floor((N - 1) / TRADING_DAYS_PER_WEEK);
  const calDayOffset  = (N - 1) % TRADING_DAYS_PER_WEEK;
  const mon = getMondayOfCurrentWeek();
  const d   = new Date(mon);
  d.setDate(mon.getDate() + calWeekOffset * 7 + calDayOffset);
  return d;
}

/**
 * Full timestamp string for a given sim time. minuteTick is 1-based
 * within the trading day (1 = 09:30, 390 = 16:00). Beta 6 line 9254.
 */
export function simTickToISO(week, dayInWeek, minuteTick) {
  const d         = tradingDayToCalendarDate(week, dayInWeek);
  const minOffset = minuteTick - 1;
  const total     = 9 * 60 + 30 + minOffset;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${d.getFullYear()}-${PAD2(d.getMonth() + 1)}-${PAD2(d.getDate())} ${PAD2(h)}:${PAD2(m)}:00`;
}

/** YYYY-MM-DD for forward-sim mode. Beta 6 line 9264. */
export function calDateStrForward(week, dayInWeek) {
  const d = tradingDayToCalendarDate(week, dayInWeek);
  return `${d.getFullYear()}-${PAD2(d.getMonth() + 1)}-${PAD2(d.getDate())}`;
}

/**
 * Backtest-aware calendar date. In forward mode, returns a synthetic date
 * anchored at the current week. In backtest mode, returns the actual
 * historical date from sim.btDates[]. Beta 6 line 9271.
 *
 * Signature differs from Beta 6: caller passes `simMode` + `btDates`
 * explicitly so the helper stays free of the global S object.
 */
export function calDateStr(week, dayInWeek, { simMode, btDates } = {}) {
  if (simMode === 'backtest' && Array.isArray(btDates) && btDates.length > 0) {
    const idx = (week - 1) * TRADING_DAYS_PER_WEEK + dayInWeek - 1;
    return btDates[idx] ?? calDateStrForward(week, dayInWeek);
  }
  return calDateStrForward(week, dayInWeek);
}

/**
 * 4-digit `HHMM` for a 1-based minute tick within a trading day. 09:30 = 0930.
 * Caps at 1600 once the day completes. Beta 6 line 9279.
 */
export function tickToHHMM(minuteTick) {
  if (minuteTick >= 390) return '1600';
  const total = 9 * 60 + 30 + (minuteTick - 1);
  return PAD2(Math.floor(total / 60)) + PAD2(total % 60);
}

/**
 * Display-friendly time string `HH:MM`. tickSize controls per-tick duration
 * (1 = minute, 5 = 5-second). Replaces the inline tickToTime in
 * components/dashboard/MetricCards.
 */
export function tickToClockDisplay(tick, tickSize) {
  const seconds  = tickSize === 5 ? tick * 5 : tick * 60;
  const baseSec  = 9 * 3600 + 30 * 60;     // 09:30 open
  const total    = baseSec + seconds;
  const h = Math.floor(total / 3600) % 24;
  const m = Math.floor((total % 3600) / 60);
  return `${PAD2(h)}:${PAD2(m)}`;
}

/** YYYY-MM-DD for today, used by export filenames. Beta 6 line 9291. */
export function todayDateStr() {
  const d = new Date();
  return `${d.getFullYear()}-${PAD2(d.getMonth() + 1)}-${PAD2(d.getDate())}`;
}
