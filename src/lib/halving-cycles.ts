import { DAY_MS, type HistoryPoint } from './bitcoin-chart.ts';

/** UTC days of the halvings at blocks 210,000, 420,000, 630,000 and 840,000. */
export const HALVINGS = [
  { year: 2012, date: '2012-11-28', block: 210_000 },
  { year: 2016, date: '2016-07-09', block: 420_000 },
  { year: 2020, date: '2020-05-11', block: 630_000 },
  { year: 2024, date: '2024-04-20', block: 840_000 },
] as const;

export interface CyclePoint {
  day: number;
  price: number;
  /** The price multiplied so that every cycle starts at the latest halving's price. */
  scaled: number;
}

export interface HalvingCycle {
  year: number;
  /** UTC midnight of the halving day, in milliseconds; day N of the cycle is this plus N days. */
  start: number;
  startPrice: number;
  points: CyclePoint[];
  /** True while no later halving has ended the cycle. */
  current: boolean;
}

export interface CycleDomain {
  days: number;
  /** log10 of the lowest and highest scaled prices, padded by 5% like the price chart. */
  low: number;
  high: number;
}

export interface CycleChart {
  cycles: HalvingCycle[];
  reference: HalvingCycle;
  domain: CycleDomain;
  yTicks: { value: number; major: boolean }[];
  xTicks: number[];
}

const utcDay = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;

/**
 * Split daily history into one series per halving, each running until the day before the next halving.
 * A cycle needs its halving day's own price as a baseline; without it the cycle is left out rather than guessed.
 */
export function halvingCycles(history: HistoryPoint[], halvings: readonly { year: number; date: string }[] = HALVINGS): HalvingCycle[] {
  const cycles: HalvingCycle[] = [];
  halvings.forEach((halving, index) => {
    const start = utcDay(halving.date);
    const next = halvings[index + 1];
    const end = next ? utcDay(next.date) : Infinity;
    const points: CyclePoint[] = [];
    for (const point of history) {
      const day = Math.floor(point.time / DAY_MS) - start;
      if (day < 0 || day + start >= end || !(point.price > 0)) continue;
      if (points.length && points.at(-1)!.day === day) points[points.length - 1] = { day, price: point.price, scaled: point.price };
      else points.push({ day, price: point.price, scaled: point.price });
    }
    if (points[0]?.day !== 0) return;
    cycles.push({ year: halving.year, start: start * DAY_MS, startPrice: points[0].price, points, current: !next });
  });
  const reference = cycles.at(-1);
  if (reference) {
    for (const cycle of cycles) {
      const factor = reference.startPrice / cycle.startPrice;
      for (const point of cycle.points) point.scaled = point.price * factor;
    }
  }
  return cycles;
}

export function cycleDomain(cycles: HalvingCycle[]): CycleDomain {
  let low = Infinity;
  let high = -Infinity;
  let lastDay = 0;
  for (const cycle of cycles) {
    for (const point of cycle.points) {
      const value = Math.log10(point.scaled);
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    lastDay = Math.max(lastDay, cycle.points.at(-1)?.day ?? 0);
  }
  const range = Math.max(high - low, 1e-6);
  return { days: Math.max(50, Math.ceil(lastDay / 50) * 50), low: low - range * 0.05, high: low + range * 1.05 };
}

/** Round prices (1, 2 and 5 of each power of ten) inside the domain; powers of ten are major. */
export function logTicks(domain: CycleDomain): { value: number; major: boolean }[] {
  const ticks: { value: number; major: boolean }[] = [];
  for (let power = Math.floor(domain.low); power <= Math.ceil(domain.high); power++) {
    for (const step of [1, 2, 5]) {
      const value = step * 10 ** power;
      const log = Math.log10(value);
      if (log >= domain.low && log <= domain.high) ticks.push({ value, major: step === 1 });
    }
  }
  // Over about three decades the 2s and 5s crowd the axis; keep only powers of ten.
  return domain.high - domain.low > 3.2 ? ticks.filter((tick) => tick.major) : ticks;
}

export function dayTicks(domain: CycleDomain): number[] {
  const step = domain.days > 600 ? 100 : 50;
  return Array.from({ length: Math.floor(domain.days / step) + 1 }, (_, i) => i * step);
}

export function cycleChart(history: HistoryPoint[]): CycleChart | undefined {
  const cycles = halvingCycles(history);
  if (!cycles.length) return undefined;
  const domain = cycleDomain(cycles);
  return { cycles, reference: cycles.at(-1)!, domain, yTicks: logTicks(domain), xTicks: dayTicks(domain) };
}

export type DayAxis = 'days' | 'dates';

/** The calendar date of a cycle's day, in milliseconds. */
export const cycleDate = (cycle: HalvingCycle, day: number) => cycle.start + day * DAY_MS;

/**
 * Ticks for the date axis, on the latest cycle's calendar: each 1 January (major, labelled with the year)
 * and each 1 July in between. Older cycles share the same day positions, so the dates read as "the current cycle's day".
 */
export function dateTicks(chart: CycleChart): { day: number; time: number; major: boolean }[] {
  const { start } = chart.reference;
  const end = start + chart.domain.days * DAY_MS;
  const ticks: { day: number; time: number; major: boolean }[] = [];
  for (let year = new Date(start).getUTCFullYear(); year <= new Date(end).getUTCFullYear(); year++) {
    for (const month of [0, 6]) {
      const time = Date.UTC(year, month, 1);
      if (time >= start && time <= end) ticks.push({ day: Math.round((time - start) / DAY_MS), time, major: month === 0 });
    }
  }
  return ticks;
}

export const xFraction = (day: number, domain: CycleDomain) => day / domain.days;
export const yFraction = (value: number, domain: CycleDomain) => (domain.high - Math.log10(value)) / (domain.high - domain.low);

/** An SVG path that starts a new segment after any missing day, so gaps stay visible. */
export function cyclePath(points: CyclePoint[], domain: CycleDomain, width: number, height: number): string {
  let path = '';
  points.forEach((point, index) => {
    const command = index === 0 || point.day !== points[index - 1].day + 1 ? 'M' : 'L';
    path += `${command}${(xFraction(point.day, domain) * width).toFixed(2)},${(yFraction(point.scaled, domain) * height).toFixed(2)}`;
  });
  return path;
}

/** The cycle's own sample for a day, or undefined where that day has no price. */
export function cyclePointAt(points: CyclePoint[], day: number): CyclePoint | undefined {
  let low = 0;
  let high = points.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (points[middle].day === day) return points[middle];
    if (points[middle].day < day) low = middle + 1;
    else high = middle - 1;
  }
  return undefined;
}

export function formatCompactMoney(value: number, locale: string, currency = 'USD'): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency, notation: 'compact', maximumSignificantDigits: 3 }).format(value);
}

export function formatMultiple(value: number, locale: string): string {
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `×${new Intl.NumberFormat(locale, { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(value)}`;
}

/** How many halvings ago a cycle began: 0 for the current one. Older cycles draw fainter. */
export const cycleAge = (chart: CycleChart, cycle: HalvingCycle) => Math.min(3, chart.cycles.length - 1 - chart.cycles.indexOf(cycle));

const percent = (fraction: number) => `${(fraction * 100).toFixed(3)}%`;

export const PLOT_SIZE = 1000;

/**
 * The plot's grid, lines and labels as markup, shared by the static build and the browser so both draw the same chart.
 * The SVG stretches to the plot; text sits in HTML at matching percentages so it never distorts.
 */
export function cycleChartMarkup(chart: CycleChart, locale: string, currency = 'USD', axis: DayAxis = 'days') {
  const { domain } = chart;
  const dates = axis === 'dates' ? dateTicks(chart) : [];
  const gridDays = axis === 'dates' ? dates.map((tick) => tick.day).filter((day) => day > 0) : chart.xTicks.slice(1);
  const grid = [
    ...chart.yTicks.map(({ value, major }) => {
      const y = (yFraction(value, domain) * PLOT_SIZE).toFixed(2);
      return `<line class="grid-line${major ? ' grid-line--major' : ''}" x1="0" x2="${PLOT_SIZE}" y1="${y}" y2="${y}" />`;
    }),
    ...gridDays.map((day) => {
      const x = (xFraction(day, domain) * PLOT_SIZE).toFixed(2);
      return `<line class="grid-line grid-line--day" x1="${x}" x2="${x}" y1="0" y2="${PLOT_SIZE}" />`;
    }),
  ].join('');
  const lines = chart.cycles.map((cycle) =>
    `<path class="cycle-line" data-cycle-line="${cycle.year}" data-age="${cycleAge(chart, cycle)}" d="${cyclePath(cycle.points, domain, PLOT_SIZE, PLOT_SIZE)}" />`,
  ).join('');
  const yTexts = chart.yTicks.map(({ value }) => formatCompactMoney(value, locale, currency));
  // An invisible copy of the longest label gives the axis its width in every language.
  const widest = yTexts.reduce((longest, text) => text.length > longest.length ? text : longest, '');
  const yLabels = `<span class="y-sizer">${widest}</span>` + chart.yTicks.map(({ value, major }, index) =>
    `<span class="y-label${major ? ' y-label--major' : ''}" style="top:${percent(yFraction(value, domain))}">${yTexts[index]}</span>`,
  ).join('');
  const year = new Intl.DateTimeFormat(locale, { year: 'numeric', timeZone: 'UTC' });
  const month = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
  // Dates: the year at each 1 January and the month at each 1 July, which phones leave out.
  const xLabels = axis === 'dates'
    ? dates.map(({ day, time, major }) =>
      `<span class="x-label${major ? ' x-label--year' : ' x-label--minor'}" style="left:${percent(xFraction(day, domain))}">${(major ? year : month).format(time)}</span>`,
    ).join('')
    : chart.xTicks.map((day, index) =>
      `<span class="x-label${index % 2 ? ' x-label--minor' : index % 4 ? ' x-label--mid' : ''}" style="left:${percent(xFraction(day, domain))}">${new Intl.NumberFormat(locale).format(day)}</span>`,
    ).join('');
  const endLabels = chart.cycles.map((cycle) => {
    const last = cycle.points.at(-1)!;
    return `<span class="cycle-end" data-cycle-end="${cycle.year}" data-age="${cycleAge(chart, cycle)}" style="left:${percent(xFraction(last.day, domain))};top:${percent(yFraction(last.scaled, domain))}">${cycle.year}</span>`;
  }).join('');
  return { grid, lines, yLabels, xLabels, endLabels };
}
