import type { RangeUnit } from '../lib/bitcoin-range';

// Like the app's slot picker: tapping the selected slot lists every length that slot can hold.
export function createRangeMenu(controls: HTMLElement, onPick: (unit: RangeUnit, count: number) => void) {
  const panel = controls.querySelector<HTMLElement>('[data-range-menu]')!;
  const lists = [...panel.querySelectorAll<HTMLElement>('[data-range-options]')];
  const events = new AbortController();
  let trigger: HTMLButtonElement | undefined;
  let list: HTMLElement | undefined;

  const options = () => [...list!.querySelectorAll<HTMLButtonElement>('[data-range-option]')];

  function place() {
    if (!trigger) return;
    const bounds = controls.getBoundingClientRect();
    const slot = trigger.getBoundingClientRect();
    const width = panel.offsetWidth;
    const left = slot.left + slot.width / 2 - bounds.left - width / 2;
    panel.style.left = `${Math.max(0, Math.min(bounds.width - width, left))}px`;
  }

  function focusOption(option: HTMLButtonElement) {
    options().forEach((item) => { item.tabIndex = item === option ? 0 : -1; });
    option.focus({ preventScroll: true });
    option.scrollIntoView({ block: 'nearest' });
  }

  // Only the selected slot advertises the menu; a held slot's flag goes away with the menu.
  function collapse(button: HTMLButtonElement | undefined) {
    if (button?.hasAttribute('aria-haspopup')) button.setAttribute('aria-expanded', 'false');
    else button?.removeAttribute('aria-expanded');
  }

  function open(button: HTMLButtonElement, unit: RangeUnit, count: number) {
    if (trigger !== button) collapse(trigger);
    trigger = button;
    list = lists.find((item) => item.dataset.rangeOptions === unit)!;
    lists.forEach((item) => { item.hidden = item !== list; });
    for (const option of options()) option.setAttribute('aria-selected', String(Number(option.dataset.rangeOption) === count));
    panel.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    place();
    focusOption(options()[count - 1]);
  }

  function close(restoreFocus = false) {
    if (panel.hidden) return;
    panel.hidden = true;
    collapse(trigger);
    if (restoreFocus) trigger?.focus({ preventScroll: true });
    trigger = list = undefined;
  }

  panel.addEventListener('click', (event) => {
    const option = (event.target as Element).closest<HTMLButtonElement>('[data-range-option]');
    if (!option || !list) return;
    const unit = list.dataset.rangeOptions as RangeUnit;
    close(true);
    onPick(unit, Number(option.dataset.rangeOption));
  }, { signal: events.signal });

  panel.addEventListener('keydown', (event) => {
    if (!list) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    const items = options();
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (event.key === 'ArrowDown') next = Math.min(items.length - 1, index + 1);
    else if (event.key === 'ArrowUp') next = Math.max(0, index - 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    if (next < 0) return;
    event.preventDefault();
    focusOption(items[next]);
  }, { signal: events.signal });

  const outside = (target: EventTarget | null) => !panel.contains(target as Node) && !trigger?.contains(target as Node);
  document.addEventListener('click', (event) => { if (outside(event.target)) close(); }, { signal: events.signal });
  document.addEventListener('focusin', (event) => { if (outside(event.target)) close(); }, { signal: events.signal });
  window.addEventListener('resize', place, { signal: events.signal });

  return {
    get isOpen() { return !panel.hidden; },
    open,
    toggle(button: HTMLButtonElement, unit: RangeUnit, count: number) {
      if (!panel.hidden && trigger === button) close(true);
      else open(button, unit, count);
    },
    close,
    destroy() { close(); events.abort(); },
  };
}
