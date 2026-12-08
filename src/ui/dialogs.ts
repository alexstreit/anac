/**
 * Modal dialog primitives. Every function returns a Promise that resolves when
 * the dialog closes; `null` always means "cancelled" (Esc in the original).
 *
 * Dialogs stack: a dialog opened while another is open sits on top of it.
 */
import { h, clear, pre } from './dom';

export interface DialogButton<T> {
  label: string;
  /** Called on click. Return a value to close with it; return `undefined` to stay open. */
  action: () => T | undefined;
  kind?: 'primary' | 'cancel' | 'normal';
  /** Extra keyboard shortcut (KeyboardEvent.key, case-insensitive). */
  key?: string;
}

export interface DialogOptions<T> {
  title: string;
  body: HTMLElement;
  buttons: DialogButton<T>[];
  /** CSS width, e.g. '40rem'. */
  width?: string;
  /** If false, Esc / clicking the backdrop does nothing. Default true. */
  cancelable?: boolean;
  /** Called for key presses not handled by a button or a text field. Return a value to close. */
  onKey?: (ev: KeyboardEvent) => T | undefined;
  /** Element to focus initially (default: first input, else the primary button). */
  focus?: HTMLElement;
  /** Extra class on the window. */
  class?: string;
}

export interface DialogHandle<T> {
  promise: Promise<T | null>;
  close(value: T | null): void;
  window: HTMLElement;
}

function touchDevice(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

let keyboardTracked = false;
/**
 * Keep dialogs inside the part of the screen that is actually visible: when the
 * on-screen keyboard opens, the visual viewport shrinks, and the overlay follows
 * it (see .dlg-overlay), so a bottom sheet sits above the keyboard, not under it.
 */
function trackKeyboard(): void {
  if (keyboardTracked || !window.visualViewport) return;
  keyboardTracked = true;
  const vv = window.visualViewport;
  const apply = (): void => {
    const root = document.documentElement;
    root.style.setProperty('--vvh', `${vv.height}px`);
    root.style.setProperty('--vvtop', `${vv.offsetTop}px`);
    // iOS scrolls the whole page up to show a focused field and can leave it shifted after
    // the keyboard closes. Once the keyboard is gone, put the page back.
    const typing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;
    if (!typing && (window.scrollY !== 0 || window.scrollX !== 0)) window.scrollTo(0, 0);
  };
  document.addEventListener('focusout', () => window.setTimeout(apply, 120));
  vv.addEventListener('resize', apply);
  vv.addEventListener('scroll', apply);
  apply();
}

function modalRoot(): HTMLElement {
  let r = document.getElementById('modal-root');
  if (!r) {
    r = h('div', { id: 'modal-root' });
    document.body.appendChild(r);
  }
  return r;
}

/** True while any dialog is open (the game screen ignores its own shortcuts then). */
export function dialogOpen(): boolean {
  return modalRoot().childElementCount > 0;
}

/** Open a dialog and get a handle (for dialogs that update themselves or close programmatically). */
export function openDialogHandle<T>(opts: DialogOptions<T>): DialogHandle<T> {
  const root = modalRoot();
  const prevFocus = document.activeElement as HTMLElement | null;
  let resolve!: (v: T | null) => void;
  const promise = new Promise<T | null>((res) => (resolve = res));
  let closed = false;

  const btnRow = h('div', { class: 'dlg-buttons' });
  const win = h(
    'div',
    { class: 'dlg-window ' + (opts.class ?? ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.title, tabIndex: -1 },
    h('div', { class: 'dlg-title' }, opts.title),
    h('div', { class: 'dlg-body' }, opts.body),
    btnRow,
  );
  if (opts.width) win.style.width = opts.width;
  const overlay = h('div', { class: 'dlg-overlay' }, win);

  function close(value: T | null): void {
    if (closed) return;
    closed = true;
    overlay.remove();
    if (prevFocus && document.contains(prevFocus)) prevFocus.focus();
    resolve(value);
  }
  function run(b: DialogButton<T>): void {
    const v = b.action();
    if (v !== undefined) close(v);
  }

  let primary: HTMLButtonElement | null = null;
  for (const b of opts.buttons) {
    const el = h('button', { class: 'btn ' + (b.kind ?? 'normal'), type: 'button', onclick: () => run(b) }, b.label);
    if (b.kind === 'primary' && !primary) primary = el;
    btnRow.appendChild(el);
  }

  overlay.addEventListener('mousedown', (ev) => {
    if (ev.target === overlay && opts.cancelable !== false) close(null);
  });
  overlay.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    const target = ev.target as HTMLElement;
    const inText =
      target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLInputElement && !['checkbox', 'radio', 'button'].includes(target.type)) ||
      target instanceof HTMLSelectElement;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      const cancel = opts.buttons.find((b) => b.kind === 'cancel');
      if (cancel) run(cancel);
      else if (opts.cancelable !== false) close(null);
      return;
    }
    if (ev.key === 'Enter' && !(target instanceof HTMLTextAreaElement) && !(target instanceof HTMLButtonElement)) {
      const p = opts.buttons.find((b) => b.kind === 'primary');
      if (p) {
        ev.preventDefault();
        run(p);
        return;
      }
    }
    if (ev.key === 'Tab') {
      // keep focus inside the dialog
      const focusables = Array.from(
        win.querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex]:not([tabindex="-1"])'),
      ).filter((e) => !(e as HTMLButtonElement).disabled && e.offsetParent !== null);
      if (focusables.length) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (ev.shiftKey && document.activeElement === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
      return;
    }
    if (!inText && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      const b = opts.buttons.find((x) => x.key && x.key.toLowerCase() === ev.key.toLowerCase());
      if (b) {
        ev.preventDefault();
        run(b);
        return;
      }
      if (opts.onKey) {
        const v = opts.onKey(ev);
        if (v !== undefined) {
          ev.preventDefault();
          close(v);
        }
      }
    }
  });

  root.appendChild(overlay);
  trackKeyboard();
  const firstInput = win.querySelector<HTMLElement>('input:not([disabled]), select, textarea, [data-autofocus]');
  const typed = (firstInput instanceof HTMLInputElement && !['checkbox', 'radio'].includes(firstInput.type)) || firstInput instanceof HTMLTextAreaElement;
  if (!opts.focus && typed && touchDevice()) {
    // On a touch screen, focusing a text field opens the on-screen keyboard at once and
    // hides half the dialog. Let the player read first and tap the field when ready.
    win.focus();
  } else {
    (opts.focus ?? firstInput ?? primary ?? win).focus();
    if (!opts.focus && typed) (firstInput as HTMLInputElement).select();
  }
  // When a field does get focus, keep it in view above the keyboard.
  win.addEventListener('focusin', (ev) => {
    const t = ev.target as HTMLElement;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) {
      window.setTimeout(() => t.scrollIntoView({ block: 'center', behavior: 'smooth' }), 350);
    }
  });

  return { promise, close, window: win };
}

/** Open a dialog; resolves with the closing value, or null if cancelled. */
export function openDialog<T>(opts: DialogOptions<T>): Promise<T | null> {
  return openDialogHandle(opts).promise;
}

function linesBody(lines: string[] | string | HTMLElement): HTMLElement {
  if (lines instanceof HTMLElement) return lines;
  const arr = Array.isArray(lines) ? lines : [lines];
  return h('div', { class: 'dlg-text' }, arr.map((l) => h('p', null, l)));
}

/** A notice with a single OK button (the original's "press any key" attention window). */
export async function notice(lines: string[] | string | HTMLElement, title = 'Attention'): Promise<void> {
  await openDialog<true>({
    title,
    body: linesBody(lines),
    buttons: [{ label: 'OK', kind: 'primary', action: () => true }],
    onKey: (ev) => (ev.key === ' ' ? true : undefined),
  });
}

/**
 * A yes/no question (the original's AttentionWindow with <Esc> to abort).
 * Resolves true when confirmed, false when cancelled.
 */
export async function confirm(
  lines: string[] | string | HTMLElement,
  opts: { title?: string; ok?: string; cancel?: string; danger?: boolean } = {},
): Promise<boolean> {
  const r = await openDialog<boolean>({
    title: opts.title ?? 'Attention',
    body: linesBody(lines),
    buttons: [
      { label: opts.ok ?? 'Yes', kind: 'primary', key: 'y', action: () => true },
      { label: opts.cancel ?? 'No', kind: 'cancel', key: 'n', action: () => false },
    ],
    class: opts.danger ? 'danger' : '',
  });
  return r === true;
}

export interface ChoiceItem {
  label: string;
  /** Secondary text shown dimmed to the right. */
  detail?: string;
  disabled?: boolean;
  /** Tooltip. */
  hint?: string;
}

/**
 * A list menu (the original's popup menus). Arrow keys / Enter / click / typing the
 * first letter. Resolves with the chosen index, or null if cancelled.
 */
export function choose(
  title: string,
  items: (string | ChoiceItem)[],
  opts: { initial?: number; intro?: string[] | string; width?: string; cancelable?: boolean } = {},
): Promise<number | null> {
  const list = items.map((i) => (typeof i === 'string' ? { label: i } : i));
  let sel = Math.max(0, Math.min(opts.initial ?? 0, list.length - 1));
  if (list[sel]?.disabled) sel = Math.max(0, list.findIndex((i) => !i.disabled));
  const ul = h('ul', { class: 'menu-list', role: 'listbox', tabIndex: 0 });
  const rows: HTMLElement[] = [];
  let handle: DialogHandle<number> | null = null;
  const paint = (): void => {
    rows.forEach((r, i) => {
      r.classList.toggle('sel', i === sel);
      r.setAttribute('aria-selected', String(i === sel));
    });
    rows[sel]?.scrollIntoView({ block: 'nearest' });
  };
  list.forEach((it, i) => {
    const li = h(
      'li',
      {
        class: it.disabled ? 'disabled' : '',
        role: 'option',
        title: it.hint ?? '',
        onclick: () => {
          if (it.disabled) return;
          handle?.close(i);
        },
        onmousemove: () => {
          if (!it.disabled && sel !== i) {
            sel = i;
            paint();
          }
        },
      },
      h('span', { class: 'menu-label' }, it.label),
      it.detail ? h('span', { class: 'menu-detail' }, it.detail) : null,
    );
    rows.push(li);
    ul.appendChild(li);
  });
  const move = (d: number): void => {
    if (!list.some((i) => !i.disabled)) return;
    let n = sel;
    do n = (n + d + list.length) % list.length;
    while (list[n].disabled);
    sel = n;
    paint();
  };
  const body = h('div', null, opts.intro ? linesBody(opts.intro) : null, ul);
  handle = openDialogHandle<number>({
    title,
    body,
    width: opts.width,
    cancelable: opts.cancelable,
    focus: ul,
    buttons: [
      { label: 'Select', kind: 'primary', action: () => (list[sel] && !list[sel].disabled ? sel : undefined) },
      ...(opts.cancelable === false ? [] : [{ label: 'Cancel', kind: 'cancel' as const, action: () => -1 }]),
    ],
    onKey: (ev) => {
      if (ev.key === 'ArrowDown') { ev.preventDefault(); move(1); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); move(-1); }
      else if (ev.key === 'Home') { sel = list.findIndex((i) => !i.disabled); paint(); }
      else if (ev.key === 'End') { for (let i = list.length - 1; i >= 0; i--) if (!list[i].disabled) { sel = i; break; } paint(); }
      else if (ev.key.length === 1) {
        const k = ev.key.toLowerCase();
        for (let step = 1; step <= list.length; step++) {
          const i = (sel + step) % list.length;
          if (!list[i].disabled && list[i].label.trim().toLowerCase().startsWith(k)) { sel = i; paint(); break; }
        }
      }
      return undefined;
    },
  });
  paint();
  return handle.promise.then((v) => (v === null || v < 0 ? null : v));
}

/** Ask for a line of text. */
export function promptText(
  question: string,
  opts: { title?: string; value?: string; maxLength?: number; password?: boolean; validate?: (s: string) => string | null; allowEmpty?: boolean } = {},
): Promise<string | null> {
  const input = h('input', {
    type: opts.password ? 'password' : 'text',
    value: opts.value ?? '',
    maxLength: opts.maxLength ?? 80,
    class: 'text-input',
    autocomplete: 'off',
    spellcheck: false,
  });
  const err = h('div', { class: 'dlg-error', role: 'alert' });
  return openDialog<string>({
    title: opts.title ?? 'Input',
    body: h('div', null, h('label', { class: 'dlg-question' }, question, input), err),
    buttons: [
      {
        label: 'OK',
        kind: 'primary',
        action: () => {
          const v = input.value;
          if (!opts.allowEmpty && v.trim() === '') return undefined;
          const e = opts.validate?.(v) ?? null;
          if (e) {
            err.textContent = e;
            input.select();
            return undefined;
          }
          return v;
        },
      },
      { label: 'Cancel', kind: 'cancel', action: () => '\u0000' },
    ],
  }).then((v) => (v === '\u0000' ? null : v));
}

/** Ask for a whole number in [min,max]. */
export function promptNumber(
  question: string,
  opts: { title?: string; value?: number; min?: number; max?: number } = {},
): Promise<number | null> {
  const min = opts.min ?? 0;
  const max = opts.max ?? Number.MAX_SAFE_INTEGER;
  return promptText(question + (opts.max !== undefined ? ` (${min}–${max})` : ''), {
    title: opts.title,
    value: opts.value !== undefined ? String(opts.value) : '',
    maxLength: 12,
    validate: (s) => {
      const n = Number(s.trim());
      if (!/^-?\d+$/.test(s.trim()) || !Number.isFinite(n)) return 'Please enter a whole number.';
      if (n < min || n > max) return `Please enter a number from ${min} to ${max}.`;
      return null;
    },
  }).then((s) => (s === null ? null : Number(s.trim())));
}

export type FormField =
  | { key: string; label: string; type: 'number'; value?: number; min?: number; max?: number; hint?: string; disabled?: boolean }
  | { key: string; label: string; type: 'text'; value?: string; maxLength?: number; hint?: string; disabled?: boolean }
  | { key: string; label: string; type: 'select'; value?: number; options: string[]; hint?: string; disabled?: boolean }
  | { key: string; label: string; type: 'check'; value?: boolean; hint?: string; disabled?: boolean }
  | { key: string; label: string; type: 'static'; value: string; hint?: string };

export type FormValues = Record<string, number | string | boolean>;

/**
 * A form with labelled fields. Number fields get "max" / "0" quick buttons when `max` is set.
 * `info(values)` may return lines shown live under the fields (e.g. cargo space left);
 * `validate(values)` returns an error message to block OK, or null.
 * `select` fields yield the selected option index.
 */
export function form(
  title: string,
  fields: FormField[],
  opts: {
    intro?: string[] | string;
    ok?: string;
    info?: (v: FormValues) => string[] | string;
    validate?: (v: FormValues) => string | null;
    width?: string;
    columns?: number;
  } = {},
): Promise<FormValues | null> {
  const inputs = new Map<string, HTMLInputElement | HTMLSelectElement>();
  const grid = h('div', { class: 'form-grid' });
  if (opts.columns && opts.columns > 1) grid.style.setProperty('--form-cols', String(opts.columns));
  const infoEl = pre('', 'form-info');
  const err = h('div', { class: 'dlg-error', role: 'alert' });

  const read = (): FormValues => {
    const v: FormValues = {};
    for (const f of fields) {
      const el = inputs.get(f.key);
      if (f.type === 'static' || !el) continue;
      if (f.type === 'number') {
        let n = Math.trunc(Number((el as HTMLInputElement).value));
        if (!Number.isFinite(n)) n = 0;
        v[f.key] = n;
      } else if (f.type === 'check') v[f.key] = (el as HTMLInputElement).checked;
      else if (f.type === 'select') v[f.key] = Number((el as HTMLSelectElement).value);
      else v[f.key] = (el as HTMLInputElement).value;
    }
    return v;
  };
  const update = (): void => {
    if (opts.info) {
      const t = opts.info(read());
      infoEl.textContent = Array.isArray(t) ? t.join('\n') : t;
    }
    err.textContent = '';
  };

  for (const f of fields) {
    const idAttr = 'f-' + f.key.replace(/[^a-z0-9]/gi, '-') + '-' + Math.random().toString(36).slice(2, 7);
    const cell = h('div', { class: 'form-field', title: f.hint ?? '' });
    cell.appendChild(h('label', { for: idAttr }, f.label));
    if (f.type === 'static') {
      cell.appendChild(h('span', { class: 'form-static' }, f.value));
    } else if (f.type === 'number') {
      const inp = h('input', {
        id: idAttr, type: 'number', class: 'num-input', value: String(f.value ?? 0),
        min: f.min ?? 0, max: f.max, step: 1, disabled: !!f.disabled, oninput: update,
      });
      inputs.set(f.key, inp);
      cell.appendChild(inp);
      if (f.max !== undefined && !f.disabled) {
        const max = f.max;
        cell.appendChild(
          h('span', { class: 'num-quick' },
            h('button', { type: 'button', class: 'mini', tabIndex: -1, title: 'None', onclick: () => { inp.value = String(f.min ?? 0); update(); } }, '0'),
            h('button', { type: 'button', class: 'mini', tabIndex: -1, title: 'Half', onclick: () => { inp.value = String(Math.trunc(max / 2)); update(); } }, '½'),
            h('button', { type: 'button', class: 'mini', tabIndex: -1, title: `All (${max})`, onclick: () => { inp.value = String(max); update(); } }, 'all'),
            h('span', { class: 'num-max' }, `/ ${max}`),
          ),
        );
      }
    } else if (f.type === 'text') {
      const inp = h('input', {
        id: idAttr, type: 'text', class: 'text-input', value: f.value ?? '', maxLength: f.maxLength ?? 80,
        disabled: !!f.disabled, oninput: update, autocomplete: 'off', spellcheck: false,
      });
      inputs.set(f.key, inp);
      cell.appendChild(inp);
    } else if (f.type === 'select') {
      const sel = h('select', { id: idAttr, disabled: !!f.disabled, onchange: update },
        f.options.map((o, i) => h('option', { value: String(i) }, o)));
      sel.value = String(f.value ?? 0);
      inputs.set(f.key, sel);
      cell.appendChild(sel);
    } else {
      const inp = h('input', { id: idAttr, type: 'checkbox', checked: !!f.value, disabled: !!f.disabled, onchange: update });
      inputs.set(f.key, inp);
      cell.appendChild(inp);
    }
    grid.appendChild(cell);
  }

  const body = h('div', null, opts.intro ? linesBody(opts.intro) : null, grid, opts.info ? infoEl : null, err);
  const p = openDialog<FormValues | 'cancel'>({
    title,
    body,
    width: opts.width,
    buttons: [
      {
        label: opts.ok ?? 'OK',
        kind: 'primary',
        action: () => {
          const v = read();
          for (const f of fields) {
            if (f.type !== 'number' || f.disabled) continue;
            const n = v[f.key] as number;
            if (n < (f.min ?? 0) || (f.max !== undefined && n > f.max)) {
              err.textContent = `${f.label.trim()}: enter a number from ${f.min ?? 0}${f.max !== undefined ? ' to ' + f.max : ''}.`;
              inputs.get(f.key)?.focus();
              return undefined;
            }
          }
          const e = opts.validate?.(v) ?? null;
          if (e) {
            err.textContent = e;
            return undefined;
          }
          return v;
        },
      },
      { label: 'Cancel', kind: 'cancel', action: () => 'cancel' },
    ],
  });
  update();
  return p.then((v) => (v === null || v === 'cancel' ? null : v));
}

/** A scrollable window of fixed-width text (reports, close-ups, help). */
export async function showLines(
  title: string,
  lines: string[] | string | HTMLElement,
  opts: { width?: string; ok?: string } = {},
): Promise<void> {
  const body = lines instanceof HTMLElement ? lines : pre(lines, 'report');
  await openDialog<true>({
    title,
    body: h('div', { class: 'scroll-body' }, body),
    width: opts.width ?? 'min(92vw, 56rem)',
    buttons: [{ label: opts.ok ?? 'Close', kind: 'primary', action: () => true }],
    onKey: (ev) => (ev.key === ' ' ? true : undefined),
  });
}

/** Several pages of text with Next/Back (scenario introductions). Resolves false if cancelled. */
/**
 * Turn hard-wrapped fixed-width text into paragraphs: consecutive lines are joined,
 * blank lines separate paragraphs, and deeply indented short lines (attributions,
 * signatures) are kept as their own right-aligned lines.
 */
export function prose(lines: string[]): HTMLElement {
  const box = h('div', { class: 'prose' });
  let cur: string[] = [];
  const flush = (): void => {
    if (cur.length) box.appendChild(h('p', null, cur.join(' ').replace(/(\w)- (\w)/g, '$1$2').replace(/\s+/g, ' ').trim()));
    cur = [];
  };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    const indent = line.length - line.trimStart().length;
    if (line.trim() === '') flush();
    else if (indent >= 20) {
      flush();
      box.appendChild(h('p', { class: 'prose-right' }, line.trim()));
    } else {
      if (indent >= 5 && cur.length) flush();
      cur.push(line.trim());
    }
  }
  flush();
  return box;
}

export async function showPages(title: string, pages: string[][], opts: { last?: string; prose?: boolean } = {}): Promise<boolean> {
  if (pages.length === 0) return true;
  let i = 0;
  const body = h('div', { class: 'scroll-body' });
  const counter = h('span', { class: 'page-counter' });
  const paint = (): void => {
    clear(body);
    body.appendChild(opts.prose ? prose(pages[i]) : pre(pages[i], 'report'));
    counter.textContent = pages.length > 1 ? `Page ${i + 1} of ${pages.length}` : '';
    body.scrollTop = 0;
  };
  const p = openDialog<boolean>({
    title,
    body: h('div', null, body, counter),
    width: 'min(94vw, 58rem)',
    buttons: [
      {
        label: opts.last ?? 'Continue',
        kind: 'primary',
        action: () => {
          if (i < pages.length - 1) { i++; paint(); return undefined; }
          return true;
        },
      },
      { label: 'Back', action: () => { if (i > 0) { i--; paint(); } return undefined; } },
      { label: 'Cancel', kind: 'cancel', action: () => false },
    ],
  });
  paint();
  return (await p) === true;
}

/** A multi-line text editor (fleet orders, messages). Resolves with the lines, or null if cancelled. */
export function editLines(
  title: string,
  lines: string[],
  opts: { intro?: string[] | string | HTMLElement; rows?: number; cols?: number; ok?: string; validate?: (lines: string[]) => string | null } = {},
): Promise<string[] | null> {
  const ta = h('textarea', {
    class: 'editor', rows: opts.rows ?? 12, cols: opts.cols ?? 60, spellcheck: false, value: lines.join('\n'),
  });
  const err = h('div', { class: 'dlg-error', role: 'alert' });
  return openDialog<string[] | 'cancel'>({
    title,
    body: h('div', null, opts.intro ? linesBody(opts.intro) : null, ta, err),
    width: 'min(94vw, 48rem)',
    buttons: [
      {
        label: opts.ok ?? 'OK',
        kind: 'primary',
        action: () => {
          const out = ta.value.replace(/\r/g, '').split('\n');
          while (out.length && out[out.length - 1].trim() === '') out.pop();
          const e = opts.validate?.(out) ?? null;
          if (e) {
            err.textContent = e;
            return undefined;
          }
          return out;
        },
      },
      { label: 'Cancel', kind: 'cancel', action: () => 'cancel' },
    ],
  }).then((v) => (v === null || v === 'cancel' ? null : v));
}
