import { DAY_MS, mergeHistory, parseHistory, type HistoryPoint } from '../lib/bitcoin-chart';
import { parseCandles } from '../lib/bitcoin-range';
import { cycleAge, cycleChart, cycleChartMarkup, cycleDate, cyclePointAt, formatCompactMoney, formatMultiple, projectionRange, xFraction, yFraction, HALVINGS, PLOT_SIZE, type CycleChart, type DayAxis } from '../lib/halving-cycles';
import { CurrencyRates, isCurrency, type Currency } from '../lib/bitcoin-currency';
import { readDisplayPreferences, saveDisplayPreferences, subscribeCurrencyPreference } from '../lib/bitcoin-display-preferences';
import { createCurrencyPicker } from '../lib/currency-picker';
import { formatDate, interpolate } from '../features/supply/model';
import type { HalvingCopy } from '../i18n/halving';
import type { ChartSettingsCopy } from '../i18n/chart-settings';

export function initHalvingChart(root: HTMLElement) {
  const copy = JSON.parse(root.dataset.copy!) as HalvingCopy;
  const fxCopy = JSON.parse(root.dataset.fxCopy!) as Pick<ChartSettingsCopy, 'fxLoading' | 'fxUnavailable' | 'fxHistoryUnavailable'>;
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
  const note = root.querySelector<HTMLElement>('[data-note]')!;
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  const announcer = root.querySelector<HTMLElement>('[data-announce]')!;
  const toggles = [...root.querySelectorAll<HTMLButtonElement>('[data-cycle-toggle]')];

  let chart: CycleChart | undefined;
  let day: number | undefined;
  const hidden = new Set<number>();
  /** USD history: the bundle plus Kraken's recent closes. Other currencies convert each day at that day's ECB rate. */
  let history: HistoryPoint[] = [];
  let currency: Currency = readDisplayPreferences().currency;
  /** The currency the chart is drawn in: the saved one once its rates arrive, US dollars until then or if they fail. */
  let shown = 'USD';
  const rates = new CurrencyRates();
  const ratesStart = Date.parse(`${HALVINGS[0].date}T00:00:00Z`);
  // Only days from the first halving are drawn, so only they need exchange rates.
  let cycleHistory: HistoryPoint[] = [];
  const setHistory = (points: HistoryPoint[]) => { history = points; cycleHistory = points.filter((point) => point.time >= ratesStart); };
  let fxStatus: 'loading' | 'unavailable' | 'history' | undefined;
  let recentStatus = '';

  // The axis choice is this page's own setting, kept between visits.
  const axisKey = 'halving-cycles-axis';
  const axisChoice = root.querySelector<HTMLFieldSetElement>('[data-axis-choice]')!;
  let axis: DayAxis = 'days';
  try { if (localStorage.getItem(axisKey) === 'dates') axis = 'dates'; } catch { /* Storage can be blocked; days stay the default. */ }
  axisChoice.querySelectorAll<HTMLInputElement>('input').forEach((input) => {
    input.checked = input.value === axis;
    input.addEventListener('change', () => {
      if (!input.checked) return;
      axis = input.value === 'dates' ? 'dates' : 'days';
      try { localStorage.setItem(axisKey, axis); } catch { /* Keep the choice for this visit. */ }
      if (chart) render(chart);
    });
  });
  // Projections are opt-in and also kept between visits.
  const projectionKey = 'halving-cycles-projection';
  const projectionToggle = root.querySelector<HTMLButtonElement>('[data-projection-toggle]')!;
  let projected = false;
  try { projected = localStorage.getItem(projectionKey) === 'on'; } catch { /* Off by default. */ }
  projectionToggle.setAttribute('aria-pressed', String(projected));
  projectionToggle.addEventListener('click', () => {
    projected = !projected;
    projectionToggle.setAttribute('aria-pressed', String(projected));
    try { localStorage.setItem(projectionKey, projected ? 'on' : 'off'); } catch { /* Keep the choice for this visit. */ }
    // The price range can grow to fit the projections, so the whole chart is redrawn.
    draw();
  });
  const fullDate = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const monthYear = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', timeZone: 'UTC' });
  const number = new Intl.NumberFormat(locale);
  const money = (value: number) => formatCompactMoney(value, locale, shown);
  const lastDay = () => Math.max(...(chart?.cycles.map((cycle) => cycle.points.at(-1)!.day) ?? [0]),
    ...(chart?.projected ? chart.projections.map((projection) => projection.points.at(-1)!.day) : []));

  function draw() {
    if (!cycleHistory.length) return;
    const converted = rates.convert(cycleHistory, currency);
    // Rates that arrived but do not cover every drawn day (or later do) settle the history status here.
    if (currency !== 'USD' && fxStatus !== 'loading' && fxStatus !== 'unavailable') fxStatus = converted ? undefined : 'history';
    // Keep the US dollar drawing hidden while the saved currency's rates load.
    root.toggleAttribute('data-converting', fxStatus === 'loading');
    shown = converted ? currency : 'USD';
    const next = cycleChart(converted ?? cycleHistory, { projected });
    if (next) render(next);
    status.textContent = [
      fxStatus === 'loading' ? fxCopy.fxLoading : '',
      fxStatus === 'unavailable' || fxStatus === 'history' ? `${fxStatus === 'unavailable' ? fxCopy.fxUnavailable : fxCopy.fxHistoryUnavailable} ${copy.showingUsd}` : '',
      recentStatus,
    ].filter(Boolean).join(' ');
  }

  async function refreshRates() {
    if (currency === 'USD') { fxStatus = undefined; draw(); return; }
    const target = currency;
    fxStatus = 'loading';
    draw();
    try {
      await rates.refreshHistory(target, ratesStart);
      if (target !== currency) return;
      fxStatus = undefined;
    } catch {
      if (target !== currency) return;
      fxStatus = 'unavailable';
    }
    draw();
  }

  // The picker and the shared setting stay in step: a choice here saves the setting, and a change elsewhere moves the picker.
  const currencySelect = root.querySelector<HTMLSelectElement>('[data-currency]')!;
  const currencyPicker = root.querySelector<HTMLElement>('[data-currency-picker]')!;
  currencySelect.value = currency;
  currencySelect.disabled = false;
  const picker = createCurrencyPicker(currencyPicker, currencySelect, { wrapper: currencyPicker });
  function applyCurrency(next: Currency) {
    if (next === currency) return;
    currency = next;
    currencySelect.value = next;
    picker.sync();
    void refreshRates();
  }
  currencySelect.addEventListener('change', () => {
    if (!isCurrency(currencySelect.value) || currencySelect.value === currency) return;
    applyCurrency(currencySelect.value);
    saveDisplayPreferences({ ...readDisplayPreferences(), currency });
  });
  subscribeCurrencyPreference(applyCurrency);

  function render(next: CycleChart) {
    chart = next;
    axisChoice.disabled = false;
    projectionToggle.disabled = !next.projections.length;
    const markup = cycleChartMarkup(next, locale, { currency: shown, axis, hidden });
    grid.innerHTML = markup.grid;
    lines.innerHTML = markup.lines;
    ends.innerHTML = markup.endLabels;
    yLabels.innerHTML = markup.yLabels;
    xLabels.innerHTML = markup.xLabels;
    const year = String(next.reference.year);
    const price = new Intl.NumberFormat(locale, { style: 'currency', currency: shown, maximumFractionDigits: 0 });
    const range = next.projected ? projectionRange(next.projections.filter((projection) => !hidden.has(projection.source.year))) : undefined;
    note.textContent = [
      interpolate(copy.note, { year, price: price.format(next.reference.startPrice) }),
      range ? interpolate(copy.projectionNote, { year, low: money(range.low), high: money(range.high), median: money(range.median) }) : '',
    ].filter(Boolean).join(' ');
    plot.setAttribute('aria-label', interpolate(copy.chartLabel, { year }));
    applyVisibility();
    if (day !== undefined) inspect(day);
  }

  function applyVisibility() {
    // A hidden cycle also hides the projection that follows it.
    root.querySelectorAll<SVGElement | HTMLElement>('[data-cycle-line], [data-cycle-end], [data-projection], [data-projection-end]').forEach((element) => {
      element.toggleAttribute('hidden', hidden.has(cycleYear(element)));
    });
  }

  const cycleYear = (element: HTMLElement | SVGElement) => Number(element.dataset.cycleLine ?? element.dataset.cycleEnd ?? element.dataset.projection ?? element.dataset.projectionEnd);

  /** Rows for the readout: each visible cycle with a price that day, then each visible projection. */
  function visibleRows(at: number) {
    if (!chart) return [];
    const reference = chart.reference;
    const actual = chart.cycles.flatMap((cycle) => {
      const point = hidden.has(cycle.year) ? undefined : cyclePointAt(cycle.points, at);
      return point ? [{ cycle, point, age: cycleAge(chart!, cycle), projection: false, label: String(cycle.year), multiple: point.price / cycle.startPrice, date: cycleDate(cycle, point.day) }] : [];
    });
    const projected = (chart.projected ? chart.projections : []).flatMap(({ source, points }) => {
      // The projection's own first day repeats today's real price, so it only shows after today.
      const point = hidden.has(source.year) || at <= points[0].day ? undefined : cyclePointAt(points, at);
      return point ? [{ cycle: source, point, age: cycleAge(chart!, source), projection: true, label: interpolate(copy.projectionRow, { year: String(source.year) }), multiple: point.price / reference.startPrice, date: cycleDate(source, point.sourceDay) }] : [];
    });
    return [...actual, ...projected].sort((a, b) => b.point.scaled - a.point.scaled);
  }

  function inspect(at: number) {
    if (!chart) return;
    day = Math.max(0, Math.min(lastDay(), at));
    const x = xFraction(day, chart.domain);
    cursorLine.setAttribute('x1', String(x * PLOT_SIZE));
    cursorLine.setAttribute('x2', String(x * PLOT_SIZE));
    cursorLine.setAttribute('visibility', 'visible');
    const rows = visibleRows(day);
    dots.innerHTML = rows.map(({ cycle, point, age, projection }) =>
      `<span class="cursor-dot" data-age="${age}" data-cycle-dot="${cycle.year}"${projection ? ' data-projection' : ''} style="left:${(x * 100).toFixed(3)}%;top:${(yFraction(point.scaled, chart!.domain) * 100).toFixed(3)}%"></span>`,
    ).join('');
    readoutDay.textContent = dayLabel(day);
    readoutRows.toggleAttribute('data-dates', axis === 'dates');
    // With dates on the axis, each cycle also shows the date it reached this day.
    // Projections show the earlier cycle's matching month, and their multiple of the current halving's price.
    readoutRows.innerHTML = rows.map(({ point, age, projection, label, multiple, date }) =>
      `<dt data-age="${age}"${projection ? ' data-projection' : ''}>${label}</dt><dd class="readout-price">${money(point.scaled)}</dd><dd class="readout-multiple">${formatMultiple(multiple, locale)}</dd>${axis === 'dates' ? `<dd class="readout-date">${monthYear.format(date)}</dd>` : ''}`,
    ).join('');
    readout.hidden = !rows.length;
    // The readout sits right of the cursor when it fits there, otherwise left of it.
    const plotWidth = plot.clientWidth;
    const gap = 16;
    const fitsRight = x * plotWidth + gap + readout.offsetWidth <= plotWidth;
    const fitsLeft = x * plotWidth - gap - readout.offsetWidth >= 0;
    // When neither side fits (narrow phones), take the wider side.
    const right = fitsRight || (!fitsLeft && x < 0.5);
    readout.style.left = right ? `calc(${(x * 100).toFixed(3)}% + ${gap}px)` : '';
    readout.style.right = right ? '' : `calc(${((1 - x) * 100).toFixed(3)}% + ${gap}px)`;
    return rows;
  }

  /** "Day 683", led by the current cycle's date for that day when the axis shows dates. */
  function dayLabel(at: number) {
    const label = interpolate(copy.day, { day: number.format(at) });
    return axis === 'dates' && chart ? `${fullDate.format(cycleDate(chart.reference, at))} · ${label}` : label;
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
      dayLabel(day!),
      ...rows.map(({ point, label, multiple }) => interpolate(copy.announce, { year: label, price: money(point.scaled), multiple: formatMultiple(multiple, locale) })),
    ].join('. ');
  });

  for (const toggle of toggles) {
    const year = Number(toggle.dataset.cycleToggle);
    toggle.addEventListener('click', () => {
      const show = hidden.has(year);
      if (show) hidden.delete(year); else hidden.add(year);
      toggle.setAttribute('aria-pressed', String(show));
      // Redraw so the projection band and its range leave out hidden cycles.
      if (chart) render(chart); else applyVisibility();
      highlight(show ? year : undefined);
      if (day !== undefined) inspect(day);
    });
    toggle.addEventListener('pointerenter', () => highlight(hidden.has(year) ? undefined : year));
    toggle.addEventListener('pointerleave', () => highlight(undefined));
    toggle.addEventListener('focus', () => { if (toggle.matches(':focus-visible')) highlight(hidden.has(year) ? undefined : year); });
    toggle.addEventListener('blur', () => highlight(undefined));
  }

  function highlight(year: number | undefined) {
    root.toggleAttribute('data-highlight', year !== undefined);
    root.querySelectorAll<HTMLElement | SVGElement>('[data-cycle-line], [data-cycle-end], [data-projection], [data-projection-end]').forEach((element) => {
      element.toggleAttribute('data-highlighted', cycleYear(element) === year);
    });
  }

  // The build draws the bundled history in US dollars. The browser converts it to the saved currency and adds
  // Kraken's recent daily closes so the current cycle reaches today.
  void (async () => {
    try {
      const response = await fetch('/data/btc-history.csv');
      if (!response.ok) throw new Error('History unavailable');
      setHistory(parseHistory(await response.text()));
      if (!cycleChart(history)) throw new Error('No halving cycles');
    } catch {
      setHistory([]);
      root.removeAttribute('data-converting');
      status.textContent = copy.historyUnavailable;
      return;
    }
    const bundled = history;
    void refreshRates();
    try {
      const response = await fetch('https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1440', { signal: AbortSignal.timeout(12_000), cache: 'no-store' });
      if (!response.ok) throw new Error(`Price API: ${response.status}`);
      const body = await response.json();
      if (!Array.isArray(body.error) || body.error.length || !body.result) throw new Error('Invalid price response');
      const recent = parseCandles(body.result);
      // Never connect an outdated bundle to recent prices with an invented line.
      if (recent[0].time > bundled.at(-1)!.time + DAY_MS) throw new Error('Historical data needs updating');
      setHistory(mergeHistory(bundled, recent));
    } catch {
      recentStatus = interpolate(copy.recentUnavailable, { date: formatDate(new Date(bundled.at(-1)!.time).toISOString().slice(0, 10), locale) });
    }
    draw();
  })();
}
