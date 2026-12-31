import { h, labeled } from '/web/dom.js';

const link = (href, text) => h('a', { href, target: '_blank', rel: 'noreferrer' }, text);
const code = (text) => h('pre', { className: 'code', tabIndex: 0 }, text || '(empty)');
const userField = () => {
  const input = h('input', { value: localStorage.getItem('user') ?? '', autocomplete: 'name', ariaRequired: 'true' });
  input.onchange = () => localStorage.setItem('user', input.value.trim());
  return input;
};
const relatedHint = (action) => (action === 'revert'
  ? 'Later changes to the same files that may need reverting first:'
  : 'Earlier changes to the same files that the release branch does not have and may need first:');

// Result of the Check button. form: what was checked. onAdd(action, link, before) adds a suggested link to the form.
export function reportPanel({ items, problems }, form, onAdd) {
  const LABEL = { applied: '✓ Applies cleanly', empty: '● Already there, will be skipped', conflict: '✗ Conflict', error: '✗ Error' };
  const isBad = (item) => ['conflict', 'error'].includes(item.status);
  const bad = items.filter(isBad).length + problems.length;
  const title = bad ? `${bad} ${bad === 1 ? 'problem' : 'problems'} found` : 'No problems, ready to run';
  const heading = h('h3', { role: 'status' });
  const details = h('div', {},
    ...problems.map((p) => h('p', { className: 'bad' }, `✗ ${p}`)),
    items.length ? h('ul', { className: 'report' }, ...items.map((item) => h('li', {},
      h('strong', { className: isBad(item) ? 'bad' : '' }, LABEL[item.status]),
      ` ${item.action} `, link(item.link, item.title || item.link),
      item.uncertain ? h('small', {}, 'Estimate only, because an earlier link has a problem') : '',
      item.message ? h('small', {}, item.message) : '',
      item.files ? h('small', {}, `Files: ${item.files.join(', ')}`) : '',
      ...(item.related.length ? [h('small', {}, relatedHint(item.action))] : []),
      ...item.related.map((r) => {
        const add = h('button', { type: 'button', className: 'plain small' }, 'Add to the list');
        add.onclick = () => {
          onAdd(item.action, r.link, item.link);
          add.disabled = true;
          add.textContent = 'Added';
        };
        return h('div', { className: 'related' }, link(r.link, r.title), ` (${r.author}) `, add);
      })))) : h('p', {}, 'There are no cherry-pick or revert links.'));
  const el = h('div', { className: 'panel' }, heading,
    h('small', {}, `Checked ${form.ticket}: branch ${form.releaseBranch}, tag ${form.tag}`), details);
  return {
    el,
    setOutdated(outdated) {
      const next = outdated ? 'Out of date: the form changed after this check. Check again.' : `Check: ${title}`;
      if (heading.textContent !== next) heading.textContent = next;
      heading.className = outdated ? 'bad' : '';
      details.classList.toggle('outdated', outdated);
    },
  };
}

// Resolves a conflict. actions: { submit(body), cancel() }, submit throws when the server refuses.
export function conflictPanel(prompt, actions) {
  const theirsName = prompt.action === 'revert' ? 'Version after the revert' : 'PR/commit version';
  const theirsText = theirsName.replace('Version', 'version');
  const answers = {};
  const user = userField();
  const submit = h('button', { disabled: true }, 'Apply and continue');
  const progress = h('span', { role: 'status' });
  const message = h('p', { className: 'message', role: 'status' });
  const total = prompt.files.reduce((sum, f) => sum + (f.blocks?.length ?? 1), 0);

  const update = () => {
    const done = Object.values(answers).reduce((sum, a) => sum + (a.side ? 1 : a.blocks?.filter(Boolean).length ?? 0), 0);
    progress.textContent = `${done} of ${total} resolved`;
    submit.disabled = done < total;
  };
  // Buttons where one can be chosen. options: [[label, value]]
  const choices = (options, onPick) => {
    const buttons = options.map(([label, value]) => {
      const button = h('button', { type: 'button', className: 'plain', ariaPressed: 'false' }, label);
      button.onclick = () => { press(button); onPick(value); };
      return button;
    });
    const press = (active) => buttons.forEach((b) => { b.ariaPressed = String(b === active); });
    return { el: h('div', { className: 'choices' }, ...buttons), clear: () => press(null) };
  };

  const blockView = (file, block, i) => {
    const result = h('textarea', {
      rows: Math.min(12, Math.max(3, (block.ours + block.theirs).split('\n').length)),
      placeholder: 'Choose a version above, or write the result here', readOnly: !file.editable, spellcheck: false, className: 'code',
    });
    const texts = { ours: block.ours, theirs: block.theirs, both: block.ours + block.theirs };
    const { el, clear } = choices(
      [['Keep release version', 'ours'], [`Use ${theirsText}`, 'theirs'], ['Use both', 'both']],
      (choice) => {
        result.value = texts[choice];
        answers[file.path].blocks[i] = { choice };
        update();
      });
    result.oninput = () => {
      clear();
      answers[file.path].blocks[i] = { choice: 'custom', text: result.value };
      update();
    };
    return h('div', { className: 'block' },
      h('p', {}, `Block ${i + 1} of ${file.blocks.length}`),
      block.before ? h('pre', { className: 'context' }, block.before) : '',
      h('div', { className: 'sides' },
        h('div', {}, h('small', {}, 'Current release version'), code(block.ours)),
        h('div', {}, h('small', {}, theirsName), code(block.theirs))),
      block.after ? h('pre', { className: 'context' }, block.after) : '',
      el, h('label', {}, file.editable ? 'Result (you can edit it)' : 'Result (not UTF-8, so it cannot be edited by hand)', result));
  };

  const fileView = (file) => {
    answers[file.path] = file.blocks ? { blocks: file.blocks.map(() => null) } : {};
    const about = h('small', {}, `Last change on the release: ${file.oursBy || 'unknown'}. Other side: ${file.theirsBy || 'unknown'}.`);
    if (file.blocks) return h('div', { className: 'file' }, h('h4', {}, file.path), about, ...file.blocks.map((b, i) => blockView(file, b, i)));
    const label = (exists, name) => (exists ? `Use ${name}` : `Delete the file (as in ${name})`);
    const { el } = choices([[label(file.ours, 'release version'), 'ours'], [label(file.theirs, theirsText), 'theirs']],
      (side) => { answers[file.path].side = side; update(); });
    return h('div', { className: 'file' }, h('h4', {}, file.path), about,
      h('p', {}, 'This file is binary or was deleted on one side, so choose one whole version.'), el);
  };

  const copy = h('button', { type: 'button', className: 'plain' }, 'Copy details to ask someone');
  copy.onclick = async () => {
    const text = [`Conflict in ${prompt.action} ${prompt.link}: ${prompt.title}`,
      ...prompt.files.flatMap((f) => [`\n${f.path}`, `Last change on the release: ${f.oursBy}`, `Other side: ${f.theirsBy}`,
        ...(f.blocks ?? []).map((b, i) => `\nBlock ${i + 1}\n--- Release version\n${b.ours}--- ${theirsName}\n${b.theirs}`)])].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      message.textContent = 'Copied. The run keeps waiting for you.';
    } catch {
      message.textContent = 'The browser did not allow copying.';
    }
  };
  submit.onclick = () => act(submit, message, () =>
    actions.submit({ promptId: prompt.id, user: user.value, files: answers }), update);
  const cancel = h('button', { type: 'button', className: 'plain' }, 'Cancel this run');
  cancel.onclick = () => act(cancel, message, actions.cancel);

  const panel = h('div', { className: 'panel alert' },
    h('h3', {}, `Conflict in ${prompt.action}: `, link(prompt.link, prompt.title)),
    h('p', {}, 'Nothing has been pushed. Choose the result for each block below.'),
    ...(prompt.related.length ? [h('p', {}, relatedHint(prompt.action)),
      ...prompt.related.map((r) => h('div', { className: 'related' }, link(r.link, r.title), ` (${r.author})`)),
      h('small', {}, 'If one of these is missing, cancel, add its link to the form and run again.')] : []),
    ...prompt.files.map(fileView),
    h('div', { className: 'user' }, labeled('Your name (recorded in the commit)', user)),
    h('div', { className: 'choices' }, submit, copy, cancel, progress), message);
  update();
  return panel;
}

// Confirmation before pushing, only shown when conflicts were resolved.
export function reviewPanel(prompt, actions) {
  const user = userField();
  const message = h('p', { className: 'message', role: 'status' });
  const confirm = h('button', {}, 'Confirm and push');
  confirm.onclick = () => act(confirm, message, () => actions.submit({ promptId: prompt.id, user: user.value }));
  const cancel = h('button', { type: 'button', className: 'plain' }, 'Cancel this run');
  cancel.onclick = () => act(cancel, message, actions.cancel);
  return h('div', { className: 'panel alert' },
    h('h3', {}, 'Review before pushing'),
    h('p', {}, `Confirming pushes branch ${prompt.releaseBranch} and tag ${prompt.tag} to GitHub.`),
    ...prompt.items.map((item) => h('div', { className: 'file' },
      h('h4', {}, `${item.action}: `, link(item.link, item.title)),
      h('small', {}, `${item.user} resolved ${item.files.join(', ')}`),
      h('div', { className: 'sides' },
        h('div', {}, h('small', {}, 'Original change'), code(item.original)),
        h('div', {}, h('small', {}, 'Change after resolving'),
          code(item.result || 'No changes left, this commit is skipped'))))),
    h('div', { className: 'user' }, labeled('Your name', user)),
    h('div', { className: 'choices' }, confirm, cancel), message);
}

async function act(button, message, action, restore = () => { button.disabled = false; }) {
  button.disabled = true;
  message.textContent = '';
  try {
    await action();
  } catch (err) {
    message.textContent = err.message;
    restore();
  }
}
