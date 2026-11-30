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

/** A day of the current cycle projected from an earlier cycle; `sourceDay` is the earlier cycle's matching day. */
export interface ProjectionPoint extends CyclePoint {
  sourceDay: number;
}

export interface Projection {
  source: HalvingCycle;
  points: ProjectionPoint[];
}

/**
 * How earlier cycles continue the current one. `repeat` replays each one's moves at full size; `scaled` shrinks them by
 * how the current cycle's rise to its top compares with theirs, since each cycle has moved less than the last.
 */
export type ProjectionMode = 'repeat' | 'scaled';
export const PROJECTION_MODES: readonly ProjectionMode[] = ['repeat', 'scaled'];

export interface CycleChart {
  cycles: HalvingCycle[];
  reference: HalvingCycle;
  /** Both kinds of projection, always computed so the help can describe them; only `projection` is drawn. */
  projections: Record<ProjectionMode, Projection[]>;
  projection: ProjectionMode | undefined;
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

export function cycleDomain(cycles: HalvingCycle[], extra: CyclePoint[][] = []): CycleDomain {
  let low = Infinity;
  let high = -Infinity;
  let lastDay = 0;
  for (const points of [...cycles.map((cycle) => cycle.points), ...extra]) {
    for (const point of points) {
      const value = Math.log10(point.scaled);
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    lastDay = Math.max(lastDay, points.at(-1)?.day ?? 0);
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

/** The cycle's highest close up to `untilDay`; the earliest one if several are equal. */
export function cycleTop(cycle: HalvingCycle, untilDay = Infinity): CyclePoint {
  return cycle.points.reduce((top, point) => point.day <= untilDay && point.price > top.price ? point : top, cycle.points[0]);
}

/** Every cycle top so far came 367–547 days after its halving; a cycle's peak is its highest close within this window. */
export const PEAK_WINDOW_DAYS = 730;

/**
 * The cycle's peak: its highest close within two years of its halving. A late rally near the next halving
 * (as in March 2024) is not mistaken for the cycle's top, and the peak does not move as the current cycle goes on.
 */
export const cyclePeak = (cycle: HalvingCycle) => cycleTop(cycle, PEAK_WINDOW_DAYS);

/**
 * Continue the current cycle from today the way each earlier cycle moved over the rest of its own cycle.
 * Timing is matched by distance from the top: today sits N days after the current top, so each earlier cycle is read
 * from N days after its own top. Tops are each cycle's peak (see `cyclePeak`).
 * Price starts at today's close and follows the earlier cycle's own ratio from that point, so every projection
 * continues the real line without a jump. Projections run to `endDay` or until the earlier cycle's data ends.
 * In `scaled` mode each ratio is raised to the power k: the current cycle's rise from halving to top divided by the
 * earlier cycle's, both on the log scale. A cycle that rose a fifth as much (in log terms) moves a fifth as much from here.
 */
export function cycleProjections(cycles: HalvingCycle[], endDay: number, mode: ProjectionMode = 'repeat'): Projection[] {
  const reference = cycles.at(-1);
  if (!reference?.current || reference.points.length < 2) return [];
  const top = cyclePeak(reference);
  if (top.day === 0) return [];
  const today = reference.points.at(-1)!;
  const rise = Math.log(top.price / reference.startPrice);
  return cycles.slice(0, -1).flatMap((source) => {
    const sourceTop = cyclePeak(source);
    const sourceRise = Math.log(sourceTop.price / source.startPrice);
    // Without a rise to compare, a scaled projection has nothing to scale by.
    if (mode === 'scaled' && !(sourceRise > 0)) return [];
    const strength = mode === 'scaled' ? rise / sourceRise : 1;
    const offset = sourceTop.day - top.day;
    const anchor = cyclePointAt(source.points, today.day + offset);
    // Without the earlier cycle's price for the matching day there is no honest starting ratio.
    if (!anchor) return [];
    const points: ProjectionPoint[] = [];
    for (let day = today.day; day <= endDay; day++) {
      // A day the earlier cycle has no price for stays a gap in the projection too.
      const point = cyclePointAt(source.points, day + offset);
      if (!point) continue;
      const ratio = (point.price / anchor.price) ** strength;
      points.push({ day, price: today.price * ratio, scaled: today.scaled * ratio, sourceDay: point.day });
    }
    return points.length > 1 ? [{ source, points }] : [];
  });
}

export interface BandPoint {
  day: number;
  low: number;
  median: number;
  high: number;
}

/**
 * The projections summed up day by day: lowest, median and highest scaled price. It covers only days every projection
 * has, so it ends with the shortest one and leaves a gap wherever one of them has no price.
 */
export function projectionBand(projections: Projection[]): BandPoint[] {
  if (!projections.length) return [];
  const start = Math.max(...projections.map((projection) => projection.points[0].day));
  const end = Math.min(...projections.map((projection) => projection.points.at(-1)!.day));
  const band: BandPoint[] = [];
  for (let day = start; day <= end; day++) {
    const values = projections.map((projection) => cyclePointAt(projection.points, day)?.scaled);
    if (values.some((value) => value === undefined)) continue;
    const sorted = (values as number[]).sort((a, b) => a - b);
    const middle = sorted.length >> 1;
    band.push({ day, low: sorted[0], high: sorted.at(-1)!, median: sorted.length % 2 ? sorted[middle] : Math.sqrt(sorted[middle - 1] * sorted[middle]) });
  }
  return band;
}

/** Where the band ends: the range and median of the projections on their last shared day, for the note and label. */
export function projectionRange(projections: Projection[]): BandPoint | undefined {
  return projectionBand(projections).at(-1);
}

export function cycleChart(history: HistoryPoint[], { projection }: { projection?: ProjectionMode } = {}): CycleChart | undefined {
  const cycles = halvingCycles(history);
  if (!cycles.length) return undefined;
  // Projections reach the length of the longest finished cycle, about when the next halving is due.
  const endDay = Math.max(...cycles.filter((cycle) => !cycle.current).map((cycle) => cycle.points.at(-1)!.day), 0);
  const projections = { repeat: cycleProjections(cycles, endDay, 'repeat'), scaled: cycleProjections(cycles, endDay, 'scaled') };
  const drawn = projection && projections[projection].length ? projection : undefined;
  const domain = cycleDomain(cycles, drawn ? projections[drawn].map((item) => item.points) : []);
  return { cycles, reference: cycles.at(-1)!, projections, projection: drawn, domain, yTicks: logTicks(domain), xTicks: dayTicks(domain) };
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
export function cyclePointAt<T extends CyclePoint>(points: T[], day: number): T | undefined {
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
export interface MarkupOptions {
  currency?: string;
  axis?: DayAxis;
  /** Cycles toggled off: their lines are hidden by the page, and their projections leave the band. */
  hidden?: ReadonlySet<number>;
  /** The first day label, naming the unit so the numbers after it read as days; `{day}` is the number. */
  dayLabel?: string;
}

export function cycleChartMarkup(chart: CycleChart, locale: string, { currency = 'USD', axis = 'days', hidden = new Set(), dayLabel = '{day}' }: MarkupOptions = {}) {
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
  const projections = chart.projection ? chart.projections[chart.projection].filter((projection) => !hidden.has(projection.source.year)) : [];
  const band = projectionBand(projections);
  // The band is drawn in unbroken runs of days, so a missing day stays a gap rather than being bridged.
  const runs: BandPoint[][] = [];
  band.forEach((point, index) => {
    if (index === 0 || point.day !== band[index - 1].day + 1) runs.push([]);
    runs.at(-1)!.push(point);
  });
  const xy = (day: number, value: number) => `${(xFraction(day, domain) * PLOT_SIZE).toFixed(2)},${(yFraction(value, domain) * PLOT_SIZE).toFixed(2)}`;
  const bandPath = runs.filter((run) => run.length > 1).map((run) =>
    `M${run.map((point) => xy(point.day, point.high)).join(' L')} L${run.toReversed().map((point) => xy(point.day, point.low)).join(' L')} Z`,
  ).join(' ');
  const medianPath = cyclePath(band.map((point) => ({ day: point.day, price: point.median, scaled: point.median })), domain, PLOT_SIZE, PLOT_SIZE);
  const lines = chart.cycles.map((cycle) =>
    `<path class="cycle-line" data-cycle-line="${cycle.year}" data-age="${cycleAge(chart, cycle)}" d="${cyclePath(cycle.points, domain, PLOT_SIZE, PLOT_SIZE)}" />`,
  ).join('') + (band.length > 1 ? `<path class="projection-band" d="${bandPath}" /><path class="projection-line" d="${medianPath}" />` : '');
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
    // Days: only the first label names the unit ("Day 0"), so the bare numbers after it read as days without crowding the axis.
    : chart.xTicks.map((day, index) => {
      const number = new Intl.NumberFormat(locale).format(day);
      return `<span class="x-label${index % 2 ? ' x-label--minor' : index % 4 ? ' x-label--mid' : ''}" style="left:${percent(xFraction(day, domain))}">${index === 0 ? dayLabel.replace('{day}', number) : number}</span>`;
    }
    ).join('');
  // The median with its range where the projection band ends.
  const end = band.at(-1);
  const money = (value: number) => formatCompactMoney(value, locale, currency);
  const projectionLabels = band.length > 1 && end
    ? `<span class="projection-end" style="left:${percent(xFraction(end.day, domain))};top:${percent(yFraction(end.high, domain))}">${money(end.median)}<small>${money(end.low)}–${money(end.high)}</small></span>`
    : '';
  return { grid, lines, yLabels, xLabels, endLabels: projectionLabels };
}
