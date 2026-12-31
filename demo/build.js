// Builds the static demo for GitHub Pages: the real pages and widgets, with simulated systems.
//   node demo/build.js <output folder> <base path, for example /BGSV_XC> <version, for example the commit>
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [site, sitePath = '', version = String(Date.now())] = process.argv.slice(2);
if (!site || existsSync(site)) throw new Error('Usage: node demo/build.js <new output folder> <base path> <version>');
// Every version has its own folder, so a browser never mixes old and new files.
const out = join(site, version);
const base = `${sitePath}/${version}`;
mkdirSync(out, { recursive: true });
const root = fileURLToPath(new URL('../', import.meta.url));
// Keep public URLs independent of the source tree. Only ship browser assets.
const copy = (source, target) => cpSync(join(root, source), join(out, target), { recursive: true });
copy('src/web', 'web');
copy('src/widgets', 'widgets');
copy('demo/pages', 'demo');
copy('demo/mock/jenkins-page.js', 'mock/jenkins-page.js');
copy('config/config.sample.json', 'config/config.sample.json');
for (const name of ['chain', 'errors', 'github', 'jira', 'call-api', 'ticket-branches']) {
  copy(`src/server/${name}.js`, `server/${name}.js`);
}

// The site lives in a subfolder, so absolute paths need the base path.
for (const file of readdirSync(out, { recursive: true }).filter((name) => /^(web|widgets)\b.*\.(js|html)$/.test(name))) {
  const text = readFileSync(join(out, file), 'utf8');
  writeFileSync(join(out, file), text.replace(/(['"`])\/(web|widgets)\//g, `$1${base}/$2/`));
}

const node = `${base}/demo/node.js`;
const imports = {
  'node:crypto': node, 'node:fs': node, 'node:path': node,
  [`${base}/server/store.js`]: `${base}/demo/store.js`,
  [`${base}/widgets/integration/flow.js`]: `${base}/demo/flow.js`,
  [`${base}/widgets/integration/run-log.js`]: `${base}/demo/run-log.js`,
};
const insert = (html, before, text) => {
  if (html.split(before).length !== 2) throw new Error(`web/index.html must contain ${before} once`);
  return html.replace(before, () => `${text}\n${before}`);
};
let html = readFileSync(join(out, 'web/index.html'), 'utf8');
html = insert(html, '</head>', `  <link rel="stylesheet" href="${base}/demo/demo.css">\n  <script type="importmap">${JSON.stringify({ imports })}</script>`);
html = insert(html, '      <!-- environment -->', '      <span class="demo-label">Demo</span>');
html = insert(html, '  </main>', '    <p class="demo-note">Demo mode · GitHub, Jenkins and Jira are simulated. Changes stay in this browser.</p>');
html = insert(html, `  <script type="module" src="${base}/web/main.js">`, `  <script type="module" src="${base}/demo/app.js"></script>`);
// Browsers may keep the page itself for 10 minutes. Ask for the current version, and load it when this one is older.
html = insert(html, '  <link rel="stylesheet" href="' + `${base}/web/style.css">`, `  <script>
    fetch('${sitePath}/version.txt', { cache: 'no-store' }).then((res) => (res.ok ? res.text() : '')).then(async (latest) => {
      if (!latest || latest === '${version}' || sessionStorage.getItem('updatedTo') === latest) return;
      sessionStorage.setItem('updatedTo', latest);
      await fetch(location.pathname, { cache: 'reload' });
      location.reload();
    }).catch(() => {});
  </script>`);
writeFileSync(join(site, 'index.html'), html);
writeFileSync(join(site, 'version.txt'), version);
writeFileSync(join(site, '.nojekyll'), '');
