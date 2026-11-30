import { DAY_MS, mergeHistory, parseHistory, type HistoryPoint } from '../lib/bitcoin-chart';
import { parseCandles } from '../lib/bitcoin-range';
import { cycleAge, cycleChart, cycleChartMarkup, cyclePointAt, formatCompactUsd, formatMultiple, xFraction, yFraction, PLOT_SIZE, type CycleChart } from '../lib/halving-cycles';
import { formatDate, interpolate } from '../features/supply/model';
import type { HalvingCopy } from '../i18n/halving';

export function initHalvingChart(root: HTMLElement) {
  const copy = JSON.parse(root.dataset.copy!) as HalvingCopy;
  const locale = root.dataset.locale ?? 'en';
  const plot = root.querySelector<HTMLElement>('[data-plot]')!;
  const grid = root.querySelector<SVGGElement>('[data-grid]')!;
  const lines = root.querySelector<SVGGElement>('[data-lines]')!;
  const cursorLine = root.querySelector<SVGLineElement>('[data-cursor-line]')!;
  const ends = root.querySelector<HTMLElement>('[data-ends]')!;
  const dots = root.querySelector<HTMLElement>('[data-dots]')!;
  const readout = root.querySelector<HTMLElement>('[data-readout]')!;
  const readoutDay = root.querySelector<HTMLElement>('[data-readout-day]')!;
  const readoutRows = root.querySelector<HTMLElement>('[data-readout-rows]')!;
  const yLabels = root.querySelector<HTMLElement>('[data-y-labels]')!;
  const xLabels = root.querySelector<HTMLElement>('[data-x-labels]')!;
  const yTitle = root.querySelector<HTMLElement>('[data-y-title]')!;
  const note = root.querySelector<HTMLElement>('[data-note]')!;
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  const announcer = root.querySelector<HTMLElement>('[data-announce]')!;
  const toggles = [...root.querySelectorAll<HTMLButtonElement>('[data-cycle-toggle]')];

  let chart: CycleChart | undefined;
  let day: number | undefined;
  const hidden = new Set<number>();

  const number = new Intl.NumberFormat(locale);
  const price = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  const lastDay = () => Math.max(...(chart?.cycles.map((cycle) => cycle.points.at(-1)!.day) ?? [0]));

  function render(next: CycleChart) {
    chart = next;
    const markup = cycleChartMarkup(next, locale);
    grid.innerHTML = markup.grid;
    lines.innerHTML = markup.lines;
    ends.innerHTML = markup.endLabels;
    yLabels.innerHTML = markup.yLabels;
    xLabels.innerHTML = markup.xLabels;
    const year = String(next.reference.year);
    yTitle.textContent = interpolate(copy.yAxis, { year });
    note.textContent = interpolate(copy.note, { year, price: price.format(next.reference.startPrice) });
    plot.setAttribute('aria-label', interpolate(copy.chartLabel, { year }));
    applyVisibility();
    if (day !== undefined) inspect(day);
  }

  function applyVisibility() {
    root.querySelectorAll<SVGElement | HTMLElement>('[data-cycle-line], [data-cycle-end]').forEach((element) => {
      const year = Number(element.dataset.cycleLine ?? element.dataset.cycleEnd);
      element.toggleAttribute('hidden', hidden.has(year));
    });
  }

  function visibleRows(at: number) {
    if (!chart) return [];
    return chart.cycles.flatMap((cycle) => {
      const point = hidden.has(cycle.year) ? undefined : cyclePointAt(cycle.points, at);
      return point ? [{ cycle, point, age: cycleAge(chart!, cycle) }] : [];
    }).sort((a, b) => b.point.scaled - a.point.scaled);
  }

  function inspect(at: number) {
    if (!chart) return;
    day = Math.max(0, Math.min(lastDay(), at));
    const x = xFraction(day, chart.domain);
    cursorLine.setAttribute('x1', String(x * PLOT_SIZE));
    cursorLine.setAttribute('x2', String(x * PLOT_SIZE));
    cursorLine.setAttribute('visibility', 'visible');
    const rows = visibleRows(day);
    dots.innerHTML = rows.map(({ cycle, point, age }) =>
      `<span class="cursor-dot" data-age="${age}" data-cycle-dot="${cycle.year}" style="left:${(x * 100).toFixed(3)}%;top:${(yFraction(point.scaled, chart!.domain) * 100).toFixed(3)}%"></span>`,
    ).join('');
    readoutDay.textContent = interpolate(copy.day, { day: number.format(day) });
    readoutRows.innerHTML = rows.map(({ cycle, point, age }) =>
      `<dt data-age="${age}">${cycle.year}</dt><dd class="readout-price">${formatCompactUsd(point.scaled, locale)}</dd><dd class="readout-multiple">${formatMultiple(point.price / cycle.startPrice, locale)}</dd>`,
    ).join('');
    readout.hidden = !rows.length;
    // The readout sits on whichever side of the cursor has more room.
    const right = x < 0.55;
    readout.style.left = right ? `calc(${(x * 100).toFixed(3)}% + 1rem)` : '';
    readout.style.right = right ? '' : `calc(${((1 - x) * 100).toFixed(3)}% + 1rem)`;
    return rows;
  }

  function clear() {
    day = undefined;
    cursorLine.setAttribute('visibility', 'hidden');
    dots.innerHTML = '';
    readout.hidden = true;
  }

  function dayFromPointer(event: PointerEvent) {
    const rect = plot.getBoundingClientRect();
    return Math.round((event.clientX - rect.left) / rect.width * (chart?.domain.days ?? 0));
  }

  plot.addEventListener('pointermove', (event) => inspect(dayFromPointer(event)));
  plot.addEventListener('pointerdown', (event) => inspect(dayFromPointer(event)));
  plot.addEventListener('pointerleave', () => { if (document.activeElement !== plot) clear(); });
  plot.addEventListener('blur', clear);
  plot.addEventListener('keydown', (event) => {
    if (!chart) return;
    const step = event.shiftKey ? 30 : 1;
    const current = day ?? lastDay();
    const next = event.key === 'ArrowRight' ? current + step
      : event.key === 'ArrowLeft' ? current - step
      : event.key === 'Home' ? 0
      : event.key === 'End' ? lastDay()
      : undefined;
    if (event.key === 'Escape') { clear(); return; }
    if (next === undefined) return;
    event.preventDefault();
    const rows = inspect(next) ?? [];
    announcer.textContent = [
      interpolate(copy.day, { day: number.format(day!) }),
      ...rows.map(({ cycle, point }) => interpolate(copy.announce, { year: String(cycle.year), price: formatCompactUsd(point.scaled, locale), multiple: formatMultiple(point.price / cycle.startPrice, locale) })),
    ].join('. ');
  });

  for (const toggle of toggles) {
    const year = Number(toggle.dataset.cycleToggle);
    toggle.addEventListener('click', () => {
      const show = hidden.has(year);
      if (show) hidden.delete(year); else hidden.add(year);
      toggle.setAttribute('aria-pressed', String(show));
      highlight(show ? year : undefined);
      applyVisibility();
      if (day !== undefined) inspect(day);
    });
    toggle.addEventListener('pointerenter', () => highlight(hidden.has(year) ? undefined : year));
    toggle.addEventListener('pointerleave', () => highlight(undefined));
    toggle.addEventListener('focus', () => { if (toggle.matches(':focus-visible')) highlight(hidden.has(year) ? undefined : year); });
    toggle.addEventListener('blur', () => highlight(undefined));
  }

  function highlight(year: number | undefined) {
    root.toggleAttribute('data-highlight', year !== undefined);
    root.querySelectorAll<HTMLElement | SVGElement>('[data-cycle-line], [data-cycle-end]').forEach((element) => {
      element.toggleAttribute('data-highlighted', Number(element.dataset.cycleLine ?? element.dataset.cycleEnd) === year);
    });
  }

  // The build draws the bundled history; the browser adds Kraken's recent daily closes so the current cycle reaches today.
  void (async () => {
    let history: HistoryPoint[];
    try {
      const response = await fetch('/data/btc-history.csv');
      if (!response.ok) throw new Error('History unavailable');
      history = parseHistory(await response.text());
      const next = cycleChart(history);
      if (!next) throw new Error('No halving cycles');
      render(next);
    } catch {
      status.textContent = copy.historyUnavailable;
      return;
    }
    try {
      const response = await fetch('https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1440', { signal: AbortSignal.timeout(12_000), cache: 'no-store' });
      if (!response.ok) throw new Error(`Price API: ${response.status}`);
      const body = await response.json();
      if (!Array.isArray(body.error) || body.error.length || !body.result) throw new Error('Invalid price response');
      const recent = parseCandles(body.result);
      // Never connect an outdated bundle to recent prices with an invented line.
      if (recent[0].time > history.at(-1)!.time + DAY_MS) throw new Error('Historical data needs updating');
      render(cycleChart(mergeHistory(history, recent))!);
    } catch {
      status.textContent = interpolate(copy.recentUnavailable, { date: formatDate(new Date(history.at(-1)!.time).toISOString().slice(0, 10), locale) });
    }
  })();
}
