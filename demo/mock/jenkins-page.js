// What the simulated Jenkins shows. Used by demo/mock/jenkins.js and by the GitHub Pages demo, so it also runs in a browser.
export const STAGES = ['Validate', 'Download', 'Copy', 'Verify'];
export const isAbsolute = (path) => /^(\/|\\\\|[A-Za-z]:[\\/])/.test(path ?? '');

// The console log of tools/jenkins/copy-output.Jenkinsfile, without doing the work. Returns { result, failedAt, log }.
export function simulateCopy({ SOURCE_URL: source = '', DEST_PATH: dest = '' }, canDownload = true) {
  const log = ['Started by user tool', '[Pipeline] Start of Pipeline'];
  const finish = (failedAt) => {
    const result = failedAt ? 'FAILURE' : 'SUCCESS';
    return { result, failedAt, log: [...log, '[Pipeline] End of Pipeline', `Finished: ${result}`].join('\n') };
  };
  const stage = (name, ...lines) => log.push('[Pipeline] stage', `[Pipeline] { (${name})`, ...lines);

  stage('Validate');
  if (!source.trim() || !isAbsolute(dest.trim())) {
    log.push(source.trim() ? 'ERROR: DEST_PATH is not an absolute path' : 'ERROR: SOURCE_URL is missing');
    return finish('Validate');
  }
  const file = source.replace(/[?#].*$/, '').split('/').at(-1);
  stage('Download', `+ curl -fsSL -o out/${file} ${source}`);
  if (!canDownload) {
    log.push('curl: (22) The requested URL returned an error');
    return finish('Download');
  }
  stage('Copy', `+ mkdir -p -- ${dest}`, `+ cp -- out/${file} ${dest}/`);
  stage('Verify', `+ cmp -- out/${file} ${dest}/${file}`);
  return finish(null);
}

const escape = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const STATES = { queued: 'Waiting', in_progress: 'Running', SUCCESS: 'Success', FAILURE: 'Failure' };
const stateOf = (build) => (build.state === 'completed' ? build.result : build.state);
const badge = (state) => `<span class="badge ${state}">${STATES[state]}</span>`;

// jobUrl: address of the job. builds: newest first, each { number, state, result, failedAt, params, log, startedAt }.
// number: the build to show, or nothing for the page of the job.
export function renderJenkins({ jobUrl, jobPath, builds, number }) {
  const build = builds.find((b) => b.number === number);
  const link = (n, text) => `<a href="${escape(`${jobUrl}/${n ? `${n}/` : ''}`)}">${escape(text)}</a>`;
  const time = (b) => escape(new Date(b.startedAt).toLocaleString('en-GB'));
  const history = builds.map((b) => `<li>${link(b.number, `#${b.number}`)} ${badge(stateOf(b))} <small>${time(b)}</small></li>`).join('');
  const params = build ? Object.entries(build.params).map(([name, value]) => `<tr><th>${escape(name)}</th><td>${escape(value)}</td></tr>`).join('') : '';
  const stages = build ? STAGES.map((name, i) => {
    const failed = STAGES.indexOf(build.failedAt);
    const state = build.state !== 'completed' ? build.state : failed < 0 || i < failed ? 'SUCCESS' : i === failed ? 'FAILURE' : 'skipped';
    return `<li class="${state}"><b>${name}</b><span>${STATES[state] ?? 'Not run'}</span></li>`;
  }).join('') : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escape(jobPath)}${build ? ` #${number}` : ''} [Simulated Jenkins]</title><style>
body{margin:0;font:15px/1.5 system-ui,sans-serif;color:#14141f;background:#f7f8fa}
header{padding:12px 24px;color:#fff;background:#1c2733;font-weight:600}
.sim{margin:0;padding:10px 24px;background:#fff1cc;border-bottom:1px solid #e3c46a}
nav,main{padding:0 24px}nav{margin:14px 0 0}h1{margin:8px 0 4px;font-size:24px}h2{margin:24px 0 8px;font-size:17px}
a{color:#0b5cad}ul{margin:0;padding:0;list-style:none}small{color:#5a6472}
.history li{padding:6px 0}.stages{display:flex;flex-wrap:wrap;gap:8px}
.stages li{flex:1 1 110px;padding:10px 12px;background:#e6e9ee;border-radius:6px}.stages span{display:block;font-size:13px}
.stages .SUCCESS{background:#d3efdb}.stages .FAILURE{background:#f8d5d3}.stages .in_progress{background:#d5e6fa}
.badge{padding:1px 8px;border-radius:9px;background:#e6e9ee;font-size:13px}.badge.SUCCESS{background:#d3efdb}.badge.FAILURE{background:#f8d5d3}.badge.in_progress{background:#d5e6fa}
table{width:100%;border-collapse:collapse}th,td{padding:6px 12px 6px 0;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{white-space:nowrap}
pre{margin:0 0 24px;padding:14px;color:#e8edf2;background:#10171f;border-radius:6px;font:13px/1.5 ui-monospace,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
</style></head><body><header>Jenkins</header>
<p class="sim"><b>Simulated Jenkins.</b> No file is copied. To connect your company's Jenkins, follow "Jenkins" in ADAPTING.md.</p>
<nav>${jobPath.split('/').slice(0, -1).map(escape).join(' / ')} / ${link(0, jobPath.split('/').at(-1))}${build ? ` / #${number}` : ''}</nav><main>
${build
    ? `<h1>Build #${number} ${badge(stateOf(build))}</h1><small>${time(build)}</small>
<h2>Stages</h2><ul class="stages">${stages}</ul><h2>Parameters</h2><table>${params}</table>
<h2>Console output</h2><pre>${escape(build.state === 'completed' ? build.log : 'The build has not finished yet. Reload to see the log.')}</pre>`
    : `<h1>Pipeline ${escape(jobPath.split('/').at(-1))}</h1><p>Copies a build output to a destination path. Parameters: SOURCE_URL, DEST_PATH.</p>`}
<h2>Build history</h2><ul class="history">${history || '<li>No builds yet</li>'}</ul></main></body></html>`;
}
