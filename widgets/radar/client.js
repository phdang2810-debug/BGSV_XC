import { h } from '/web/dom.js';

export default function render(el, api) {
  api.setStatus('Coming later');
  el.append(h('p', { className: 'empty' }, 'There is nothing here yet. Have an idea for RADAR? ',
    h('a', { href: '#contact' }, 'Tell us')));
}
