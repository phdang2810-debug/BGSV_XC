import { icon } from '/web/icons.js';

// Light or dark. Follows the computer until the user chooses. index.html applies the choice before the
// page is drawn, so it does not flash.
const root = document.documentElement;
const system = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => (root.dataset.theme ? root.dataset.theme === 'dark' : system.matches);

export function setUpThemeButton(button) {
  const show = () => {
    button.replaceChildren(icon(isDark() ? 'sun' : 'moon'), isDark() ? 'Light' : 'Dark');
    button.ariaLabel = `Switch to ${isDark() ? 'light' : 'dark'} mode`;
  };
  button.onclick = () => {
    root.dataset.theme = isDark() ? 'light' : 'dark';
    localStorage.setItem('theme', root.dataset.theme);
    show();
  };
  system.addEventListener('change', show);
  show();
}
