// Creates a DOM element. Strings are always inserted as text, never as HTML.
export function h(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
}

export const formatTime = (iso) =>
  new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

export const STATUS = {
  stopped: 'Stopped',
  success: 'Passed', failure: 'Failed', cancelled: 'Cancelled', aborted: 'Cancelled', unstable: 'Unstable',
  timed_out: 'Timed out', queued: 'Queued', in_progress: 'Running', running: 'Running',
  paused: 'Waiting for you to resolve a conflict', review: 'Waiting for your confirmation',
  checked: 'Check finished', unfinished: 'Unfinished',
};

export const runItem = (run, label) => h('li', {},
  h('a', { href: run.url, target: '_blank', rel: 'noreferrer' }, label),
  h('span', { className: `status ${run.status}` }, STATUS[run.status] ?? run.status),
  h('small', {}, formatTime(run.startedAt)));

// Calls load now, then again after getInterval() milliseconds. Pauses while the browser tab is hidden.
export function poll(load, getInterval, onError) {
  let timer;
  const now = async () => {
    clearTimeout(timer);
    try {
      if (!document.hidden) await load();
    } catch (err) {
      onError(err);
    }
    clearTimeout(timer);
    timer = setTimeout(now, getInterval());
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) now(); });
  now();
  return { now };
}

// Refresh quickly while something is running, and slowly otherwise.
export const pollSpeed = (isActive) => (isActive ? 5000 : 30_000);

// Placed above a form that has required fields. Their labels are bold with a *.
export const requiredNote = () => h('p', { className: 'required-note' }, h('b', {}, '*'), ' Required');

// A field with its label. help: explanation shown by the "?" button.
// Set ariaRequired instead of required when the browser itself must not block the form.
let fieldCount = 0;
// control.dataset.example: how to write the value. It is shown under the box, because text inside an empty box looks
// like a value that is already filled in.
export function labeled(text, control, help, ...after) {
  control.id ||= `field-${++fieldCount}`;
  if (control.dataset.example) {
    const example = h('small', { className: 'example', id: `${control.id}-example` }, 'Example: ', h('span', {}, control.dataset.example));
    control.setAttribute('aria-describedby', example.id);
    after.unshift(example);
  }
  const isRequired = control.required || control.ariaRequired === 'true';
  const label = h('label', { htmlFor: control.id, className: isRequired ? 'required' : '' }, text);
  if (!help) return h('div', { className: 'field' }, label, control, ...after);
  const hint = h('p', { className: 'hint', hidden: true }, help);
  const tip = h('button', { type: 'button', className: 'tip', ariaLabel: `Help: ${text}`, ariaExpanded: 'false' }, '?');
  tip.onclick = () => {
    hint.hidden = !hint.hidden;
    tip.ariaExpanded = String(!hint.hidden);
  };
  return h('div', { className: 'field' }, h('div', { className: 'label-row' }, label, tip), hint, control, ...after);
}
