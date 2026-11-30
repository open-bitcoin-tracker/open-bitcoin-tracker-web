import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DAY_MS, parseHistory, type HistoryPoint } from '../src/lib/bitcoin-chart.ts';
import { cycleChart, cycleChartMarkup, cycleDate, cycleProjections, cycleTop, dateTicks, projectionBand, projectionRange, cycleDomain, cyclePath, cyclePointAt, halvingCycles, logTicks } from '../src/lib/halving-cycles.ts';

const day = (date: string) => Date.parse(`${date}T00:00:00Z`);
const series = (start: string, prices: (number | undefined)[]): HistoryPoint[] =>
  prices.flatMap((price, i) => price === undefined ? [] : [{ time: day(start) + i * DAY_MS, price }]);

const halvings = [{ year: 2001, date: '2001-01-10' }, { year: 2002, date: '2001-01-20' }];

test('each cycle runs from its halving to the day before the next and is scaled to the latest halving', () => {
  const history = series('2001-01-08', Array.from({ length: 20 }, (_, i) => (i + 1) * 10));
  const [first, latest] = halvingCycles(history, halvings);
  assert.equal(first.points[0].day, 0);
  assert.equal(first.points.at(-1)!.day, 9);
  assert.equal(first.startPrice, 30);
  assert.equal(latest.startPrice, 130);
  assert.equal(latest.current, true);
  assert.equal(first.current, false);
  // The first cycle starts at the latest halving's price and keeps its own proportions.
  assert.equal(first.points[0].scaled, 130);
  assert.equal(first.points[3].scaled, 60 * 130 / 30);
  assert.equal(latest.points[2].scaled, latest.points[2].price);
});

test('a cycle without its halving day’s price is left out instead of guessed', () => {
  const history = series('2001-01-08', [1, 2, undefined, 4, 5, ...Array.from({ length: 15 }, () => 6)]);
  const cycles = halvingCycles(history, halvings);
  assert.deepEqual(cycles.map((cycle) => cycle.year), [2002]);
});

test('missing days break the line and have no value', () => {
  const history = series('2001-01-20', [10, 11, undefined, 13]);
  const [cycle] = halvingCycles(history, [{ year: 2002, date: '2001-01-20' }]);
  const domain = cycleDomain([cycle]);
  assert.equal((cyclePath(cycle.points, domain, 100, 100).match(/M/g) ?? []).length, 2);
  assert.equal(cyclePointAt(cycle.points, 2), undefined);
  assert.equal(cyclePointAt(cycle.points, 3)?.price, 13);
});

test('log ticks stay round and inside the domain', () => {
  const ticks = logTicks({ days: 100, low: Math.log10(40_000), high: Math.log10(8_000_000) });
  assert.deepEqual(ticks.map((tick) => tick.value), [50_000, 100_000, 200_000, 500_000, 1_000_000, 2_000_000, 5_000_000]);
  assert.deepEqual(logTicks({ days: 100, low: 0, high: 5 }).map((tick) => tick.value), [1, 10, 100, 1_000, 10_000, 100_000]);
});

test('the bundled history yields all four halving cycles', () => {
  const history = parseHistory(readFileSync(new URL('../public/data/btc-history.csv', import.meta.url), 'utf8'));
  const chart = cycleChart(history)!;
  assert.deepEqual(chart.cycles.map((cycle) => cycle.year), [2012, 2016, 2020, 2024]);
  assert.equal(chart.reference.year, 2024);
  assert.equal(chart.cycles[0].points.at(-1)!.day, 1318);
  assert.ok(chart.cycles.every((cycle) => cycle.points[0].scaled === chart.reference.startPrice));
});

test('converted history scales each cycle in that currency and labels the axis with it', () => {
  // Dollar prices double each day while the rate halves, so the converted price stays flat.
  const eur = series('2001-01-20', [10, 20, 40]).map((point, i) => ({ ...point, price: point.price * 0.5 ** i }));
  const [cycle] = halvingCycles(eur, [{ year: 2002, date: '2001-01-20' }]);
  assert.deepEqual(cycle.points.map((point) => point.scaled), [10, 10, 10]);
  const chart = cycleChart(parseHistory(readFileSync(new URL('../public/data/btc-history.csv', import.meta.url), 'utf8')))!;
  const labels = cycleChartMarkup(chart, 'en', { currency: 'EUR' }).yLabels;
  assert.match(labels, /€/);
  assert.doesNotMatch(labels, /\$/);
});

test('the date axis follows the latest cycle’s calendar, with years at 1 January and months at 1 July', () => {
  const chart = cycleChart(parseHistory(readFileSync(new URL('../public/data/btc-history.csv', import.meta.url), 'utf8')))!;
  const ticks = dateTicks(chart);
  assert.equal(new Date(ticks[0].time).toISOString().slice(0, 10), '2024-07-01');
  assert.equal(ticks[0].day, 72);
  assert.equal(ticks[0].major, false);
  const january = ticks.find((tick) => tick.major)!;
  assert.equal(new Date(january.time).toISOString().slice(0, 10), '2025-01-01');
  assert.equal(january.day, 256);
  assert.ok(ticks.every((tick) => tick.day >= 0 && tick.day <= chart.domain.days));
  // Every cycle's day maps to its own calendar date.
  assert.equal(new Date(cycleDate(chart.cycles[1], 365)).toISOString().slice(0, 10), '2017-07-09');
  const labels = cycleChartMarkup(chart, 'en', { axis: 'dates' }).xLabels;
  assert.match(labels, />2025</);
  assert.match(labels, />Jul</);
  assert.doesNotMatch(labels, />1,000</);
});

test('projections start at today’s price and follow each earlier cycle from the same distance after its top', () => {
  // Earlier cycle: rises to a top on day 2, falls, then recovers. Current cycle: top on day 3, today is day 5.
  const earlier = series('2001-01-01', [10, 20, 40, 20, 10, 20, 30, 15]);
  const current = series('2001-01-09', [100, 120, 150, 200, 160, 120]);
  const cycles = halvingCycles([...earlier, ...current], [{ year: 2001, date: '2001-01-01' }, { year: 2002, date: '2001-01-09' }]);
  const [projection] = cycleProjections(cycles, 7);
  assert.equal(projection.source.year, 2001);
  // Today (day 5) is two days past the current top, matching the earlier cycle's day 4 (two days past its top).
  assert.equal(projection.points[0].day, 5);
  assert.equal(projection.points[0].sourceDay, 4);
  assert.equal(projection.points[0].price, 120);
  // Then it follows the earlier cycle's ratios: day 5 doubles, day 6 triples, and its data ends at day 7.
  assert.deepEqual(projection.points.map((point) => point.price), [120, 240, 360]);
  assert.equal(projection.points.at(-1)!.day, 7);
});

test('an earlier cycle’s top only counts days the current cycle has reached', () => {
  const late = series('2001-01-01', [10, 50, 20, 15, 90]);
  const [cycle] = halvingCycles(late, [{ year: 2001, date: '2001-01-01' }]);
  assert.equal(cycleTop(cycle).day, 4);
  assert.equal(cycleTop(cycle, 3).day, 1);
});

test('the bundled history projects the current cycle from all three earlier cycles, without a jump at today', () => {
  const chart = cycleChart(parseHistory(readFileSync(new URL('../public/data/btc-history.csv', import.meta.url), 'utf8')), { projected: true })!;
  assert.deepEqual(chart.projections.map((projection) => projection.source.year), [2012, 2016, 2020]);
  const today = chart.reference.points.at(-1)!;
  for (const projection of chart.projections) assert.equal(projection.points[0].price, today.price);
  const range = projectionRange(chart.projections)!;
  assert.ok(range.low <= range.median && range.median <= range.high);
  // Projections are only drawn, and only widen the price range, when asked for.
  assert.equal(cycleChart(parseHistory(readFileSync(new URL('../public/data/btc-history.csv', import.meta.url), 'utf8')))!.projected, false);
  assert.match(cycleChartMarkup(chart, 'en').lines, /projection-line/);
});

test('the projection band spans the projections’ lowest to highest price each shared day, around their median', () => {
  const source = (year: number) => ({ year, start: 0, startPrice: 1, points: [], current: false });
  const projection = (year: number, prices: number[]) => ({ source: source(year), points: prices.map((price, i) => ({ day: 10 + i, price, scaled: price, sourceDay: i })) });
  const band = projectionBand([projection(1, [100, 110, 120, 130]), projection(2, [100, 90, 80]), projection(3, [100, 200, 300])]);
  // It ends with the shortest projection.
  assert.deepEqual(band.map((point) => point.day), [10, 11, 12]);
  assert.deepEqual(band[2], { day: 12, low: 80, median: 120, high: 300 });
  assert.deepEqual(projectionRange([projection(1, [100, 110, 120, 130]), projection(2, [100, 90, 80]), projection(3, [100, 200, 300])]), band[2]);
  // Hidden cycles leave the band.
  const chart = cycleChart(parseHistory(readFileSync(new URL('../public/data/btc-history.csv', import.meta.url), 'utf8')), { projected: true })!;
  assert.match(cycleChartMarkup(chart, 'en').lines, /projection-band/);
  assert.doesNotMatch(cycleChartMarkup(chart, 'en', { hidden: new Set([2012, 2016, 2020]) }).lines, /projection-band/);
});
