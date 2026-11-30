import { DAY_MS, mergeHistory, parseHistory, type HistoryPoint } from '../lib/bitcoin-chart';
import { parseCandles } from '../lib/bitcoin-range';
import { cycleAge, cycleChart, cycleChartMarkup, cycleDate, cyclePointAt, formatCompactMoney, formatMultiple, projectionRange, PROJECTION_MODES, xFraction, yFraction, HALVINGS, PLOT_SIZE, type CycleChart, type ProjectionMode } from '../lib/halving-cycles';
import { CurrencyRates, type Currency } from '../lib/bitcoin-currency';
import { bindCurrencySelect, readDisplayPreferences } from '../lib/bitcoin-display-preferences';
import { createCurrencyPicker, createOptionPicker } from '../lib/currency-picker';
import { createGuideDrawer } from '../lib/guide-drawer';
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
  const chips = root.querySelector<HTMLElement>('[data-chips]')!;
  const cursorDay = root.querySelector<HTMLElement>('[data-cursor-day]')!;
  const yLabels = root.querySelector<HTMLElement>('[data-y-labels]')!;
  const xLabels = root.querySelector<HTMLElement>('[data-x-labels]')!;
  const note = root.querySelector<HTMLElement>('[data-note]')!;
  const projectionCaveat = root.querySelector<HTMLElement>('[data-projection-caveat]')!;
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  const announcer = root.querySelector<HTMLElement>('[data-announce]')!;
  const toggles = [...root.querySelectorAll<HTMLButtonElement>('[data-cycle-toggle]')];

  let chart: CycleChart | undefined;
  let day: number | undefined;
  /** A finger inspects with price chips beside the dots, since the readout would cover half a phone's chart. */
  let touchMode = false;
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

  // The projection is chosen from a menu: off (the default), past cycles, or scaled to this cycle. Whether it is on and
  // which basis it uses are kept between visits; earlier versions stored the basis in the on/off key, which still reads as on.
  const projectionKey = 'halving-cycles-projection';
  const basisKey = 'halving-cycles-projection-basis';
  const projectionPicker = root.querySelector<HTMLElement>('[data-projection-picker]')!;
  const projectionTrigger = projectionPicker.querySelector<HTMLButtonElement>('[data-projection-trigger]')!;
  const projectionSelect = projectionPicker.querySelector<HTMLSelectElement>('[data-projection-select]')!;
  let projectionOn = false;
  let basis: ProjectionMode = 'repeat';
  try {
    const saved = localStorage.getItem(projectionKey);
    projectionOn = saved === 'on' || saved === 'repeat' || saved === 'scaled';
    basis = PROJECTION_MODES.find((mode) => mode === localStorage.getItem(basisKey)) ?? PROJECTION_MODES.find((mode) => mode === saved) ?? 'repeat';
  } catch { /* Off by default. */ }
  const projection = () => projectionOn ? basis : undefined;
  const optionName = (value: string) => projectionSelect.querySelector<HTMLOptionElement>(`option[value="${value}"]`)!.textContent!.trim();
  /** The button always reads "Projection", so the top bar keeps its width; the accent line shows it is on, the menu shows
   *  the basis, and screen readers hear both. */
  function showProjectionState() {
    const value = projection() ?? 'off';
    projectionSelect.value = value;
    projectionTrigger.toggleAttribute('data-on', projectionOn);
    projectionTrigger.setAttribute('aria-label', `${copy.projection}: ${optionName(value)}`);
  }
  // Fade the band in after a projection choice, but not on the redraws that follow loading or currency changes.
  let enteringTimer: ReturnType<typeof setTimeout> | undefined;
  function projectionEntering() {
    clearTimeout(enteringTimer);
    root.setAttribute('data-projection-entering', '');
    enteringTimer = setTimeout(() => root.removeAttribute('data-projection-entering'), 600);
  }
  showProjectionState();
  const projectionMenu = createOptionPicker(projectionPicker, projectionSelect, {
    wrapper: projectionPicker,
    selectors: { trigger: '[data-projection-trigger]', value: '[data-projection-value]', list: '[data-projection-list]', option: '[data-projection-option]', optionKey: 'projectionOption' },
    openAttribute: 'data-projection-open',
    toggleEvent: 'projectiontoggle',
  });
  projectionSelect.addEventListener('change', () => {
    const mode = PROJECTION_MODES.find((item) => item === projectionSelect.value);
    projectionOn = mode !== undefined;
    if (mode) basis = mode;
    try {
      localStorage.setItem(projectionKey, projectionOn ? 'on' : 'off');
      localStorage.setItem(basisKey, basis);
    } catch { /* Keep the choice for this visit. */ }
    showProjectionState();
    // The price range can grow to fit the projection, so the whole chart is redrawn.
    if (projectionOn) projectionEntering();
    draw();
  });

  const fullDate = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const monthYear = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', timeZone: 'UTC' });
  const number = new Intl.NumberFormat(locale);
  const money = (value: number) => formatCompactMoney(value, locale, shown);
  const lastDay = () => Math.max(...(chart?.cycles.map((cycle) => cycle.points.at(-1)!.day) ?? [0]),
    ...(chart?.projection ? chart.projections[chart.projection].map((item) => item.points.at(-1)!.day) : []));

  function draw() {
    if (!cycleHistory.length) return;
    const converted = rates.convert(cycleHistory, currency);
    // Rates that arrived but do not cover every drawn day (or later do) settle the history status here.
    if (currency !== 'USD' && fxStatus !== 'loading' && fxStatus !== 'unavailable') fxStatus = converted ? undefined : 'history';
    // Keep the US dollar drawing hidden while the saved currency's rates load.
    root.toggleAttribute('data-converting', fxStatus === 'loading');
    shown = converted ? currency : 'USD';
    const next = cycleChart(converted ?? cycleHistory, { projection: projection() });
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
  bindCurrencySelect(currencySelect, (next) => {
    currency = next;
    void refreshRates();
  }, currency);
  createCurrencyPicker(currencyPicker, currencySelect, { wrapper: currencyPicker });

  function render(next: CycleChart) {
    chart = next;
    projectionSelect.disabled = !next.projections.repeat.length;
    projectionMenu.sync();
    const markup = cycleChartMarkup(next, locale, { currency: shown, hidden });
    grid.innerHTML = markup.grid;
    lines.innerHTML = markup.lines;
    ends.innerHTML = markup.endLabels;
    yLabels.innerHTML = markup.yLabels;
    xLabels.innerHTML = markup.xLabels;
    const year = String(next.reference.year);
    const price = new Intl.NumberFormat(locale, { style: 'currency', currency: shown, maximumFractionDigits: 0 });
    note.textContent = interpolate(copy.note, { year, price: price.format(next.reference.startPrice) });
    // The help drawer explains both projections, with today's numbers, whichever is drawn.
    let described = false;
    for (const mode of PROJECTION_MODES) {
      const paragraph = root.querySelector<HTMLElement>(`[data-projection-note="${mode}"]`)!;
      const range = projectionRange(next.projections[mode].filter((item) => !hidden.has(item.source.year)));
      paragraph.hidden = !range;
      if (!range) continue;
      described = true;
      const template = mode === 'repeat' ? copy.projectionRepeatNote : copy.projectionScaledNote;
      paragraph.querySelector('[data-projection-text]')!.textContent = interpolate(template, { year, low: money(range.low), high: money(range.high), median: money(range.median) });
    }
    projectionCaveat.hidden = !described;
    plot.setAttribute('aria-label', interpolate(copy.chartLabel, { year }));
    applyVisibility();
    if (day !== undefined) inspect(day);
  }

  function applyVisibility() {
    // A hidden cycle also hides the projection that follows it.
    root.querySelectorAll<SVGElement | HTMLElement>('[data-cycle-line], [data-projection], [data-projection-end]').forEach((element) => {
      element.toggleAttribute('hidden', hidden.has(cycleYear(element)));
    });
  }

  const cycleYear = (element: HTMLElement | SVGElement) => Number(element.dataset.cycleLine ?? element.dataset.projection ?? element.dataset.projectionEnd);

  /** Rows for the readout: each visible cycle with a price that day, then each visible projection. */
  function visibleRows(at: number) {
    if (!chart) return [];
    const reference = chart.reference;
    const actual = chart.cycles.flatMap((cycle) => {
      const point = hidden.has(cycle.year) ? undefined : cyclePointAt(cycle.points, at);
      return point ? [{ cycle, point, age: cycleAge(chart!, cycle), projection: false, label: String(cycle.year), multiple: point.price / cycle.startPrice, date: cycleDate(cycle, point.day) }] : [];
    });
    const projected = (chart.projection ? chart.projections[chart.projection] : []).flatMap(({ source, points }) => {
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
    if (touchMode) {
      readout.hidden = true;
      placeChips(rows, x);
      return rows;
    }
    chips.hidden = true;
    readoutDay.textContent = dayLabel(day);
    // Each cycle also shows the date it reached this day.
    // Projections show the earlier cycle's matching month, and their multiple of the current halving's price.
    readoutRows.innerHTML = rows.map(({ point, age, projection, label, multiple, date }) =>
      `<dt data-age="${age}"${projection ? ' data-projection' : ''}>${label}</dt><dd class="readout-price">${money(point.scaled)}</dd><dd class="readout-multiple">${formatMultiple(multiple, locale)}</dd><dd class="readout-date">${monthYear.format(date)}</dd>`,
    ).join('');
    readout.hidden = !rows.length;
    // The readout sits right of the cursor when it fits there, otherwise left of it.
    const plotWidth = plot.clientWidth;
    const width = readout.offsetWidth;
    const cursor = x * plotWidth;
    const gap = 16;
    const fitsRight = cursor + gap + width <= plotWidth;
    const fitsLeft = cursor - gap - width >= 0;
    // When neither side fits (narrow phones), take the wider side.
    const right = fitsRight || (!fitsLeft && x < 0.5);
    // It never leaves the screen: a box past the edge widens the page, and phones then pan or zoom it mid-drag,
    // which loses the readout and the taps that follow.
    const plotLeft = plot.getBoundingClientRect().left;
    const margin = 8;
    const min = margin - plotLeft;
    const max = document.documentElement.clientWidth - plotLeft - margin - width;
    const left = Math.max(min, Math.min(max, right ? cursor + gap : cursor - gap - width));
    readout.style.left = `${left}px`;
    readout.style.right = '';
    return rows;
  }

  /** Each visible cycle's price beside its dot, on the roomier side of the cursor, nudged apart so none overlap. */
  function placeChips(rows: ReturnType<typeof visibleRows>, x: number) {
    chips.querySelectorAll('.price-chip').forEach((chip) => chip.remove());
    chips.hidden = !rows.length;
    if (!rows.length) return;
    const width = plot.clientWidth;
    const height = plot.clientHeight;
    const cursor = x * width;
    const gap = 10;
    // The day tops the cursor line, centred on it but kept inside the plot.
    cursorDay.textContent = dayLabel(day!);
    const dayWidth = cursorDay.offsetWidth;
    cursorDay.style.left = `${Math.max(0, Math.min(width - dayWidth, cursor - dayWidth / 2))}px`;
    const top = cursorDay.offsetHeight + 6;
    const right = x < 0.5;
    const elements = rows.map(({ cycle, point, age, projection }) => {
      const chip = document.createElement('span');
      chip.className = 'price-chip';
      chip.dataset.age = String(age);
      chip.dataset.cycleChip = String(cycle.year);
      if (projection) chip.dataset.projection = '';
      chip.textContent = money(point.scaled);
      if (right) chip.style.left = `${cursor + gap}px`;
      else chip.style.right = `${width - cursor + gap}px`;
      chips.append(chip);
      return { chip, center: yFraction(point.scaled, chart!.domain) * height };
    });
    // Rows come highest price first, so top to bottom. Each chip starts centred on its dot, is pushed below the one
    // above it, then the stack is pushed back up if it ran past the bottom.
    const spacing = 3;
    const sizes = elements.map(({ chip }) => chip.offsetHeight);
    const tops = elements.map(({ center }, index) => center - sizes[index] / 2);
    for (let index = 0; index < tops.length; index++) {
      const floor = index ? tops[index - 1] + sizes[index - 1] + spacing : top;
      tops[index] = Math.max(tops[index], floor);
    }
    for (let index = tops.length - 1; index >= 0; index--) {
      const ceiling = index < tops.length - 1 ? tops[index + 1] - sizes[index] - spacing : height - sizes[index];
      tops[index] = Math.min(tops[index], ceiling);
    }
    elements.forEach(({ chip }, index) => { chip.style.top = `${tops[index]}px`; });
  }

  /** The current cycle's date for that day, then its day count: "4 Mar 2026 · Day 683". */
  function dayLabel(at: number) {
    const label = interpolate(copy.day, { day: number.format(at) });
    return chart ? `${fullDate.format(cycleDate(chart.reference, at))} · ${label}` : label;
  }

  function clear() {
    day = undefined;
    cursorLine.setAttribute('visibility', 'hidden');
    dots.innerHTML = '';
    readout.hidden = true;
    chips.hidden = true;
  }

  function dayFromPointer(event: PointerEvent) {
    const rect = plot.getBoundingClientRect();
    return Math.round((event.clientX - rect.left) / rect.width * (chart?.domain.days ?? 0));
  }

  // As on the price chart: the plot keeps the browser's own touch gestures off it and captures the pressed pointer,
  // so a finger dragging across it is never taken over by a scroll or long press part way through.
  let activePointer: number | undefined;
  const hovers = (event: PointerEvent) => event.pointerType === 'mouse' || event.pointerType === 'pen';
  plot.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    activePointer = event.pointerId;
    touchMode = event.pointerType === 'touch';
    try { plot.setPointerCapture(event.pointerId); } catch { /* Moves over the plot still inspect. */ }
    inspect(dayFromPointer(event));
  });
  // Mice and pens inspect on hover; touch inspects while pressed.
  plot.addEventListener('pointermove', (event) => {
    if (activePointer === undefined && event.isPrimary && hovers(event)) touchMode = false;
    if (event.pointerId === activePointer || (activePointer === undefined && event.isPrimary && hovers(event))) inspect(dayFromPointer(event));
  });
  plot.addEventListener('pointerup', (event) => {
    if (event.pointerId !== activePointer) return;
    activePointer = undefined;
    if (plot.hasPointerCapture(event.pointerId)) plot.releasePointerCapture(event.pointerId);
    // A hovering pointer is still over the chart, so keep showing the day beneath it.
    if (!hovers(event)) clear();
  });
  plot.addEventListener('lostpointercapture', () => {
    if (activePointer !== undefined) { activePointer = undefined; clear(); }
  });
  plot.addEventListener('pointercancel', () => { activePointer = undefined; clear(); });
  plot.addEventListener('contextmenu', (event) => { if (activePointer !== undefined) event.preventDefault(); });
  plot.addEventListener('pointerleave', () => { if (activePointer === undefined && document.activeElement !== plot) clear(); });
  plot.addEventListener('blur', clear);
  // The readout is placed in pixels, so a resize or rotation places it again.
  window.addEventListener('resize', () => { if (day !== undefined) inspect(day); });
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
    touchMode = false;
    const rows = inspect(next) ?? [];
    announcer.textContent = [
      dayLabel(day!),
      ...rows.map(({ point, label, multiple }) => interpolate(copy.announce, { year: label, price: money(point.scaled), multiple: formatMultiple(multiple, locale) })),
    ].join('. ');
  });

  // The cycles menu: a button that opens the cycle toggles, which stay open while you pick. Arrow keys move between them,
  // Escape or Tab out closes it, and pointing at one brings its line forward, as the toggles did on the top bar.
  const cyclePicker = root.querySelector<HTMLElement>('[data-cycle-picker]')!;
  const cycleTrigger = cyclePicker.querySelector<HTMLButtonElement>('[data-cycle-trigger]')!;
  const cycleList = cyclePicker.querySelector<HTMLElement>('[data-cycle-list]')!;
  function setCyclesOpen(open: boolean, restoreFocus = false) {
    if (open === !cycleList.hidden) return;
    cycleList.hidden = !open;
    cycleTrigger.setAttribute('aria-expanded', String(open));
    if (!open) {
      highlight(undefined);
      if (restoreFocus) cycleTrigger.focus();
    }
  }
  cycleTrigger.disabled = false;
  cycleTrigger.addEventListener('click', () => setCyclesOpen(cycleList.hidden));
  cyclePicker.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !cycleList.hidden) {
      event.preventDefault();
      event.stopPropagation();
      setCyclesOpen(false, true);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    setCyclesOpen(true);
    const current = toggles.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'Home' ? 0
      : event.key === 'End' ? toggles.length - 1
      : current < 0 ? (event.key === 'ArrowUp' ? toggles.length - 1 : 0)
      : (current + (event.key === 'ArrowDown' ? 1 : -1) + toggles.length) % toggles.length;
    toggles[next].focus();
  });
  cyclePicker.addEventListener('focusout', (event) => {
    if (!cyclePicker.contains(event.relatedTarget as Node | null)) setCyclesOpen(false);
  });
  document.addEventListener('pointerdown', (event) => {
    if (!cyclePicker.contains(event.target as Node | null)) setCyclesOpen(false);
  });

  for (const toggle of toggles) {
    const year = Number(toggle.dataset.cycleToggle);
    const dot = cycleTrigger.querySelector<HTMLElement>(`[data-cycle-dot-for="${year}"]`)!;
    toggle.addEventListener('click', () => {
      const show = hidden.has(year);
      if (show) hidden.delete(year); else hidden.add(year);
      toggle.setAttribute('aria-pressed', String(show));
      dot.toggleAttribute('data-off', !show);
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
    root.querySelectorAll<HTMLElement | SVGElement>('[data-cycle-line], [data-projection], [data-projection-end]').forEach((element) => {
      element.toggleAttribute('data-highlighted', cycleYear(element) === year);
    });
  }

  // How the chart is built lives in a drawer opened from the help button beside the menu, as on Global Wealth.
  const helpTrigger = root.querySelector<HTMLButtonElement>('[data-help-trigger]')!;
  const helpDialog = root.querySelector<HTMLDialogElement>('[data-help-dialog]')!;
  if (typeof helpDialog.showModal === 'function') {
    helpTrigger.hidden = false;
    const drawer = createGuideDrawer({
      dialog: helpDialog,
      overview: root.querySelector<HTMLElement>('[data-help-overview]')!,
      heading: root.querySelector<HTMLElement>('[data-help-title]'),
      overviewBody: root.querySelector<HTMLElement>('[data-help-body]'),
      closeButtons: [...root.querySelectorAll<HTMLButtonElement>('[data-help-close]')],
      trigger: helpTrigger,
      onClose: () => document.documentElement.classList.remove('halving-help-open'),
    });
    helpTrigger.addEventListener('click', () => {
      // The tooltip stays hidden after a click until the pointer or focus leaves.
      helpTrigger.toggleAttribute('data-tooltip-dismissed', true);
      document.documentElement.classList.add('halving-help-open');
      drawer.open();
    });
    for (const type of ['mouseleave', 'blur']) helpTrigger.addEventListener(type, () => {
      if (!helpDialog.open) helpTrigger.removeAttribute('data-tooltip-dismissed');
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
