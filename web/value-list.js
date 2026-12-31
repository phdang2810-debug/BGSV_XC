import { h } from '/web/dom.js';
import { icon } from '/web/icons.js';
import { linkName } from '/web/ticket-text.js';

const GITHUB_LINK = /^https?:\/\/[^\s;]+\/(pull|commit)\/\w+\S*$/;

let isPressed = false;
document.addEventListener('pointerdown', () => { isPressed = true; }, true);
for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => { isPressed = false; }, true);

// A list with one box per value and an add button. It has no empty boxes: one that is left empty disappears.
// Enter opens the next box, and pasting several values fills several boxes.
// separator: what ends a value while typing or pasting. A PR or commit link is shown as "PR 2".
// Clicking it selects the whole link, ready to be replaced.
// value is everything joined with "; ". Changes are announced with a bubbling input event.
export function createValueList(label, { separator, addLabel }) {
  const split = (text) => text.split(separator).map((part) => part.trim()).filter(Boolean);
  const rows = h('div', { className: 'link-rows' });
  const add = h('button', { type: 'button', className: 'plain small add' }, `+ ${addLabel}`);
  const el = h('div', { role: 'group', ariaLabel: label }, rows, add);
  const inputs = () => [...rows.querySelectorAll('input')];
  const announce = () => el.dispatchEvent(new Event('input', { bubbles: true }));
  const refresh = () => inputs().forEach((input, i) => {
    input.ariaLabel = `${label} ${i + 1}`;
    input.parentElement.lastChild.ariaLabel = `Remove ${label} ${i + 1}`;
  });
  // Opens an empty box after this row, or at the end.
  const openNext = (row) => {
    const next = createRow();
    if (row) row.after(next);
    else rows.append(next);
    refresh();
    next.edit();
  };
  // Puts the links into this row and new rows after it.
  const spread = (row, links) => {
    row.firstChild.value = links[0];
    row.after(...links.slice(1).map((link) => createRow(link)));
    refresh();
    add.focus();
    row.show();
  };
  const removeRow = (row) => {
    row.remove();
    refresh();
    announce();
  };
  add.onclick = () => openNext();

  function createRow(value = '') {
    const input = h('input', { value, autocomplete: 'off', spellcheck: false });
    const remove = h('button', { type: 'button', className: 'plain small' }, '×');
    const summary = h('button', { type: 'button', className: 'link-summary', title: 'Click to change' });
    const open = h('a', { className: 'link-open', target: '_blank', rel: 'noreferrer' }, icon('open'));
    const row = h('div', { className: 'link-row' }, input, summary, open, remove);
    row.show = () => {
      const link = input.value.trim();
      const isLink = GITHUB_LINK.test(link);
      input.hidden = isLink;
      summary.hidden = open.hidden = !isLink;
      if (!isLink) return;
      const repo = link.split('/').slice(3, 5).join('/');
      summary.replaceChildren(h('strong', {}, linkName(link)), h('small', {}, repo));
      open.href = link;
      open.title = open.ariaLabel = `Open ${linkName(link)}`;
    };
    row.edit = () => {
      input.hidden = false;
      summary.hidden = open.hidden = true;
      input.focus();
      input.select();
    };
    const removeIfEmpty = () => {
      if (row.isConnected && document.activeElement !== input && !input.value.trim()) removeRow(row);
    };
    summary.onclick = row.edit;
    input.onblur = () => {
      row.show();
      // During a click, wait until it is over: moving the page would make the click miss its button.
      if (isPressed) document.addEventListener('pointerup', () => setTimeout(removeIfEmpty), { once: true });
      else setTimeout(removeIfEmpty);
    };
    remove.onclick = () => {
      removeRow(row);
      add.focus();
    };
    input.oninput = () => {
      input.ariaInvalid = 'false';
      if (!separator.test(input.value)) return;
      const links = split(input.value);
      if (!links.length) input.value = '';
      else if (links.length > 1) spread(row, links);
      else {
        [input.value] = links;
        openNext(row);
      }
    };
    // A text box drops line breaks on paste, so read the clipboard text directly.
    input.onpaste = (event) => {
      const links = split(event.clipboardData.getData('text'));
      const isAllSelected = input.selectionEnd - input.selectionStart === input.value.length;
      if (links.length < 2 && !(isAllSelected && GITHUB_LINK.test(links[0]))) return; // the browser pastes it
      event.preventDefault();
      input.ariaInvalid = 'false';
      spread(row, isAllSelected ? links : [input.value.trim(), ...links]);
      announce();
    };
    input.onkeydown = (event) => {
      if (event.isComposing) return;
      if (event.key === 'Enter') {
        event.preventDefault(); // do not submit the form
        if (input.value.trim()) openNext(row);
      } else if (event.key === 'Backspace' && !input.value) {
        event.preventDefault();
        const previous = row.previousSibling;
        if (previous) previous.edit();
        else add.focus();
      }
    };
    row.show();
    return row;
  }

  return {
    el,
    get value() { return inputs().map((i) => i.value.trim()).filter(Boolean).join('; '); },
    set value(text) {
      rows.replaceChildren(...split(text).map((link) => createRow(link)));
      refresh();
    },
    // Marks the box whose link is quoted in the message, or clears every mark.
    setError(message) {
      const wrong = message ? inputs().find((i) => i.value.trim() && message.includes(`"${i.value.trim()}"`)) ?? inputs()[0] : null;
      inputs().forEach((i) => { i.ariaInvalid = String(i === wrong); });
      wrong?.parentElement.edit();
    },
  };
}
