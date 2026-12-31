import { h, labeled } from '/web/dom.js';
import { projects, projectName, storageKey, validSelection } from '/web/projects.js';

const key = 'mpc4.selection';
const restore = () => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    if (saved && validSelection(saved)) return { project: saved.project, variant: saved.variant ?? '' };
  } catch { /* Ignore a damaged preference. */ }
  return { project: '', variant: '' };
};
let selected = restore();
export const selection = () => selected;
let workspace = selected;
export const projectKey = (name) => storageKey(name, workspace);
const demo = Boolean(document.querySelector('.demo-label'));
export const canOpen = () => validSelection(selected) && (demo || selected.project === 'BYD');

let opened = false;
let submitted = false;
export function markOpened() { opened = true; }
export function withProject(body) {
  if (!canOpen()) throw new Error('Choose a configured MPC4 project first.');
  submitted = true;
  return { ...body, ...selected };
}

export function createProjectPicker(ticket, onChange) {
  const group = (label) => h('div', { className: 'project-group', role: 'group', ariaLabel: label },
    h('strong', {}, label), h('div', { className: 'project-choices' }));
  const project = group('Project');
  const variant = group('Variant');
  const panel = h('section', { className: 'project-picker', ariaLabel: 'MPC4 settings' },
    project, variant, h('div', { className: 'current-ticket' }, labeled('Current ticket', ticket)));
  const notice = h('p', { role: 'status' });
  const choice = (value, choose) => h('button', {
    type: 'button', className: 'plain', value, onclick: () => choose(value),
  }, value);
  const highlight = (group, value) => {
    for (const button of group.querySelectorAll('button')) button.ariaPressed = String(button.value === value);
  };
  const update = () => {
    highlight(project, selected.project);
    highlight(variant, selected.variant);
    ticket.disabled = !canOpen();
    if (!selected.project) notice.textContent = 'Select a project to continue.';
    else if (!validSelection(selected)) notice.textContent = `Select a variant for ${selected.project} to continue.`;
    else if (!canOpen()) notice.textContent = `${projectName(selected)} is available in the demo only. This server is configured for BYD.`;
    else if (selected.project !== 'BYD') notice.textContent = `${projectName(selected)} uses the BYD sample data in this demo.`;
    else notice.textContent = 'Run all steps in order or select a step to run it separately.';
    onChange(canOpen());
  };

  // A workspace owns its in-memory widgets, including automatic steps and destinations.
  // Reload only when switching away from an initialized workspace or restoring a draft.
  const hasDraft = (s) => ['ticket', 'integrationForm'].some((name) => sessionStorage.getItem(storageKey(name, s)));
  const showVariants = (name) => {
    const models = projects[name] ?? [];
    variant.hidden = !models.length;
    variant.lastChild.replaceChildren(...models.map((value) =>
      choice(value, (v) => { if (v !== selected.variant) choose({ project: name, variant: v }); })));
  };
  const choose = (next) => {
    if (validSelection(next)) {
      const switching = workspace.project !== next.project || workspace.variant !== next.variant;
      if (switching && demo && submitted && !confirm('Switch project and reset simulated runs? Your ticket and integration draft will be saved.')) return;
      sessionStorage.setItem(key, JSON.stringify(next));
      if (switching && (opened || hasDraft(workspace) || hasDraft(next))) {
        location.reload();
        return;
      }
      workspace = next;
      ticket.value = sessionStorage.getItem(projectKey('ticket')) ?? '';
    } else {
      sessionStorage.removeItem(key);
      ticket.value = '';
    }
    if (next.project !== selected.project) showVariants(next.project);
    selected = next;
    update();
  };
  project.lastChild.append(...Object.keys(projects).map((name) => choice(name, (p) => {
    if (p !== selected.project) choose({ project: p, variant: '' });
  })));
  showVariants(selected.project);
  update();
  return { panel, notice };
}
