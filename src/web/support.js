import { h } from '/web/dom.js';
import { getTicket } from '/web/ticket.js';

const topicList = (topics) => topics.map(([question, answer]) =>
  h('details', { className: 'topic' }, h('summary', {}, question), h('p', {}, answer)));
const contactLink = (text) => h('p', {}, h('a', { href: '#contact' }, text));

// Help of one widget: { steps: [text], topics: [[question, answer]] }.
export const helpContent = ({ steps, topics }) => h('div', {},
  h('h3', {}, 'How to use it'), h('ol', {}, ...steps.map((s) => h('li', {}, s))),
  h('h3', {}, 'Common questions'), ...topicList(topics), contactLink('Still stuck? Contact us'));

const GLOSSARY = [
  ['Base branch', 'The existing branch that the new release branch starts from.'],
  ['Release branch', 'The new branch for this integration.'],
  ['Cherry-pick', 'Copy the change of a PR or commit onto the release branch.'],
  ['Revert', 'Undo the change of a PR or commit on the release branch.'],
  ['Conflict', 'Two changes touch the same lines, so a person has to choose the result.'],
  ['F195', 'The version bytes of a model, stored in its sample_params file.'],
  ['KmsOn / KmsOff', 'The two build variants. Each uses its own GitHub Actions workflow.'],
];

// The general guide for new users.
export const guideContent = (steps) => h('div', {},
  h('h3', {}, 'The home page'),
  h('p', {}, 'MPC4 holds the integration chain and its tickets. Machines shows who is using which machine. INT Team shows who is in the office today.'),
  h('h3', {}, 'The MPC4 chain'),
  h('p', {}, 'Choose a project in MPC4. Chery and DFL also require a variant. The three steps share one ticket for that selection. Run them all, one after another, or only the one you need.'),
  h('ol', { className: 'guide' }, ...steps.map(({ id, title, description }) =>
    h('li', {}, h('a', { href: `#${id}` }, title), h('p', {}, description)))),
  h('h3', {}, 'Good to know'),
  h('ul', {},
    h('li', {}, 'You can close a window at any time. Runs continue, and unfinished edits stay until you reload the page.'),
    h('li', {}, '"Continue automatically" starts the next step when the current one passes. If a step fails, the chain ends there. Fix it, then retry from that step.'),
    h('li', {}, 'Each window has its own Help, and the ? next to a field explains that field.'),
    h('li', {}, 'Check is always safe. It never pushes anything.')),
  h('h3', {}, 'Words used in this tool'),
  h('dl', {}, ...GLOSSARY.flatMap(([word, meaning]) => [h('dt', {}, word), h('dd', {}, meaning)])),
  contactLink('Need a person? Contact us'));

const isWebUrl = (url) => /^https?:\/\//i.test(url ?? '');

export function contactContent({ name, email, chatUrl }, statuses) {
  const details = [
    `Ticket: ${getTicket() || 'none'}`,
    ...[...statuses.values()].map((s) => `${s.title}: ${s.text}${s.detail ? `. ${s.detail}` : ''}`),
    `Time: ${new Date().toISOString()}`,
    `Browser: ${navigator.userAgent}`,
  ].join('\n');
  const message = h('textarea', { rows: 9, value: `What went wrong:\n\n${details}`, ariaLabel: 'Message' });
  const result = h('p', { className: 'message', role: 'status' });
  const copy = h('button', { type: 'button', className: email ? 'plain' : '' }, 'Copy message');
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(message.value);
      result.textContent = 'Copied';
    } catch {
      message.select();
      result.textContent = 'Press Ctrl+C to copy the selected text';
    }
  };
  const write = h('button', { type: 'button' }, 'Write an email');
  write.onclick = () => {
    const subject = `BGSV XC Integration: help with ${getTicket() || 'the tool'}`;
    location.href = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message.value)}`;
  };

  const people = email || isWebUrl(chatUrl)
    ? h('dl', {},
      ...(name ? [h('dt', {}, 'Name'), h('dd', {}, name)] : []),
      ...(email ? [h('dt', {}, 'Email'), h('dd', {}, h('a', { href: `mailto:${encodeURIComponent(email)}` }, email))] : []),
      ...(isWebUrl(chatUrl) ? [h('dt', {}, 'Chat'), h('dd', {}, h('a', { href: chatUrl, target: '_blank', rel: 'noreferrer' }, 'Open chat'))] : []))
    : h('p', { className: 'bad' }, 'No contact is set yet. Add "contact" with name, email or chatUrl to config/config.local.json, then restart the tool.');
  return h('div', {}, people,
    h('h3', {}, 'Describe the problem'),
    h('p', {}, 'These details help us find the cause. Nothing is sent until you send it yourself.'),
    message, h('div', { className: 'choices' }, email ? write : '', copy), result);
}
