// Build the static demo. Run npm ci first, then:
//   node demo/build.js <new output folder> <base path, for example /BGSV_XC> <version>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const [site, sitePath = '', version = String(Date.now())] = process.argv.slice(2);
if (!site || existsSync(site)) throw new Error('Usage: node demo/build.js <new output folder> <base path> <version>');
if (!/^[a-zA-Z0-9_-]+$/.test(version) || !/^(\/[a-zA-Z0-9_.-]+)*$/.test(sitePath)) throw new Error('Invalid version or base path');
const root = fileURLToPath(new URL('../', import.meta.url));
const read = (name) => readFileSync(join(root, name), 'utf8');
const template = read('src/web/index.html');
const styles = [...template.matchAll(/<link rel="stylesheet" href="\/(web\/[\w-]+\.css)">/g)].map((m) => './src/' + m[1]);
styles.push('./demo/pages/demo.css');

// Keep the Pages adapters separate from the real server. Never include local git or filesystem tools.
const adapters = new Map([
  ['src/server/store.js', 'store.js'],
  ['src/widgets/integration/flow.js', 'flow.js'],
  ['src/widgets/integration/run-log.js', 'run-log.js'],
].map(([path, mock]) => [join(root, path), join(root, 'demo/pages', mock)]));

const { outputFiles } = await build({
  absWorkingDir: root, bundle: true, write: false, minify: true, format: 'esm', target: 'es2022',
  outfile: 'app.js', loader: { '.svg': 'dataurl' },
  define: { DEMO_RUNS_URL: JSON.stringify(`${sitePath}/${version}/runs.json`) },
  stdin: {
    resolveDir: root,
    contents: [...styles, './demo/pages/app.js', './src/web/main.js'].map((path) => `import "${path}";`).join('\n'),
  },
  plugins: [{
    name: 'pages-adapters',
    setup(builder) {
      builder.onResolve({ filter: /^node:(fs|path|crypto)$/ }, () => ({ path: join(root, 'demo/pages/node.js') }));
      builder.onResolve({ filter: /^\/(web|widgets)\// }, ({ path }) => ({ path: join(root, 'src', path) }));
      builder.onResolve({ filter: /\/(store|flow|run-log)\.js$/ }, ({ path, resolveDir }) => {
        const mock = adapters.get(resolve(resolveDir, path));
        if (mock) return { path: mock };
      });
    },
  }],
});

// A single response renders the dashboard, including its styles, icons and widget handlers.
const css = outputFiles.find((file) => file.path.endsWith('.css')).text;
const js = outputFiles.find((file) => file.path.endsWith('.js')).text;
const logo = 'data:image/svg+xml;base64,' + Buffer.from(read('src/web/mark.svg')).toString('base64');
let html = template.replaceAll('/web/mark.svg', logo)
  .replace(/\s*<link rel="stylesheet" href="\/web\/[\w-]+\.css">/g, '')
  .replace('</head>', () => `  <style>${css}</style>\n</head>`)
  .replace('<!-- environment -->', '<span class="demo-label">Demo</span>')
  .replace('  </main>', '    <p class="demo-note">Demo mode · GitHub, Jenkins and Jira are simulated. Changes stay in this browser.</p>\n  </main>');

// A cached document can outlive a deployment. Check for updates off the startup path.
html = html.replace('</body>', `<script>
    addEventListener('load', () => {
      fetch('${sitePath}/version.txt', { cache: 'no-store' }).then((res) => res.ok ? res.text() : '').then(async (latest) => {
        if (!latest || latest === '${version}' || sessionStorage.getItem('updatedTo') === latest) return;
        sessionStorage.setItem('updatedTo', latest);
        await fetch(location.href, { cache: 'reload' });
        location.reload();
      }).catch(() => {});
    }, { once: true });
  </script>
</body>`);

// Insert the JS last. It also contains an HTML template for the Jenkins preview.
html = html.replace('<script type="module" src="/web/main.js"></script>', () => `<script type="module">${js}</script>`);

mkdirSync(join(site, version), { recursive: true });
writeFileSync(join(site, version, 'runs.json'), JSON.stringify(JSON.parse(read('demo/pages/recording.json')).runs));
writeFileSync(join(site, 'index.html'), html);
writeFileSync(join(site, 'version.txt'), version);
writeFileSync(join(site, '.nojekyll'), '');
