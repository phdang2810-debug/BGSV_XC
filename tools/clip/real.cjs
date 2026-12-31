// Records the three steps on the real systems: the tool, Jira data, GitHub and Jenkins. This pushes a real branch and tag.
// Started by .github/workflows/record-clip.yaml.   node tools/clip/real.cjs <output folder>
const { readFileSync } = require('fs');
const { join } = require('path');
const { createRecorder } = require('./lib.cjs');

const root = join(__dirname, '..');
const read = (file) => readFileSync(join(root, file), 'utf8');
const config = JSON.parse(read('config/config.local.json'));
const settings = Object.fromEntries(read('.env').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const { TICKET = 'TNR-1', BRANCH = 'int/TNR-1-release', FROM = 'integration', TOOL = 'http://127.0.0.1:3000' } = process.env;
const DESTINATION = '/mnt/share/ota';
const web = config.repo.webUrl;

const get = async (url, headers) => {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${new URL(url).pathname}: ${res.status}`);
  return res.json();
};
const github = (path) => get(`${config.github.baseUrl}/repos/${config.repo.owner}/${config.repo.name}${path}`, { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` });
const jira = (path) => get(config.jira.baseUrl + path, process.env.JIRA_TOKEN
  && { Authorization: `Basic ${Buffer.from(`${process.env.JIRA_USER}:${process.env.JIRA_TOKEN}`).toString('base64')}` });
const until = async (what, minutes, load) => {
  for (const end = Date.now() + minutes * 60_000; Date.now() < end;) {
    const value = await load().catch((err) => console.log(`${what}: ${err.message}`));
    if (value) return value;
    await new Promise((resolve) => { setTimeout(resolve, 3000); });
  }
  throw new Error(`${what}: nothing after ${minutes} minutes`);
};

// Development details of the ticket, exactly as Jira returns them.
async function loadDevelopment() {
  const issue = await jira(`/rest/api/2/issue/${TICKET}?fields=summary,status`);
  const { summary } = await jira(`/rest/dev-status/1.0/issue/summary?issueId=${issue.id}`);
  const type = Object.keys(summary.repository?.byInstanceType ?? {})[0];
  if (!type) return null;
  const detail = async (dataType) => (await jira(`/rest/dev-status/1.0/issue/detail?${new URLSearchParams({ issueId: issue.id, applicationType: type, dataType })}`)).detail ?? [];
  const branches = (await detail('branch')).flatMap((d) => d.branches ?? []);
  const commits = (await detail('repository')).flatMap((d) => d.repositories ?? []).flatMap((r) => r.commits ?? []);
  return { issue, branches, commits };
}
const escape = (text) => String(text ?? '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const jiraPage = ({ issue, branches, commits }) => `<!doctype html><meta charset="utf-8"><title>${TICKET}</title><style>
body{margin:0;font:18px/1.5 Inter,system-ui,sans-serif;color:#172b4d;background:#f4f5f7}header{padding:14px 60px;background:#0747a6;color:#fff}
main{max-width:1200px;margin:34px auto;padding:30px 40px;background:#fff;border-radius:10px}h1{margin:4px 0 22px;font-size:30px}h2{margin:26px 0 8px;font-size:20px}
li{display:flex;gap:18px;padding:11px 0;border-top:1px solid #dfe1e6}ul{margin:0;padding:0}a{color:#0052cc}code{color:#5e6c84}small{margin-left:auto;color:#5e6c84}</style>
<header>Data read live from the Jira API. This is not the Jira screen, which needs a login.</header><main><b>${TICKET}</b><h1>${escape(issue.fields.summary)}</h1>
<b>Status:</b> ${escape(issue.fields.status.name)}<h2>Development: branches (${branches.length})</h2><ul>${branches
    .sort((a, b) => (b.name === BRANCH) - (a.name === BRANCH)).map((b) => `<li class="${b.name === BRANCH ? 'new' : ''}"><a href="${escape(b.url)}">${escape(b.name)}</a><small>${escape(b.lastCommit?.displayId)}</small></li>`).join('')}</ul>
<h2>Development: commits (${commits.length})</h2><ul>${commits.sort((a, b) => Date.parse(b.authorTimestamp) - Date.parse(a.authorTimestamp)).slice(0, 5)
    .map((c, i) => `<li class="${i ? '' : 'commit'}"><code>${escape(c.displayId)}</code>${escape(c.message.split('\n')[0])}<small>${escape(new Date(c.authorTimestamp).toLocaleString('en-GB'))}</small></li>`).join('')}</ul></main>`;

const order = ['integration', 'evidence', 'actions', 'jenkins'];
const scenes = {
  async integration(rec, app) {
    await app.goto(`${TOOL}/#tnr-tickets`);
    await app.locator('.tickets details').first().waitFor();
    await rec.show(app);
    const tickets = app.locator('#widget-tnr-tickets');
    const row = tickets.locator('.tickets details').filter({ has: app.locator('strong', { hasText: new RegExp(`^${TICKET}$`) }) });
    await rec.tip(row.locator('summary'), 'Ticket thật, đọc từ Jira', 'Chọn ticket cần tích hợp', 2600);
    await rec.click(row.locator('summary'));
    await rec.tip(row.locator('.ticket-box'), 'Đủ thông tin tích hợp', 'Tag, branch, F195, PR cần cherry-pick và revert');
    await rec.click(row.getByRole('button', { name: 'Use this ticket' }));
    const form = app.locator('#widget-integration');
    await form.getByText(`Loaded ${TICKET}.`).waitFor();
    await rec.tip(form.getByRole('region', { name: 'Your input' }), 'Tool tự điền từ ticket', 'Không phải chép tay');
    await rec.type(form.locator('[name=releaseBranch]'), BRANCH);
    await rec.type(form.locator('[name=bswPath]'), '/srv/bsw/1.0.0');
    await rec.tip([form.locator('[name=releaseBranch]'), form.locator('[name=bswPath]')], 'Chỉ cần nhập thêm 2 ô', 'Release branch và đường dẫn BSW', 2400);
    await rec.click(form.locator('button[value=start]'));
    const output = form.getByLabel('Console output');
    await rec.tip(output, 'Bước 1 đang chạy', 'Mọi lệnh git đều hiện ra', 3000);
    await form.getByText('Next: GitHub Actions').waitFor({ timeout: 180_000 });
    await output.evaluate((e) => { e.scrollTop = e.scrollHeight; });
    await rec.tip(output, 'Branch và tag được push cùng lúc', 'Lệnh git push --atomic: có cả hai, hoặc không có gì', 5000);
  },
  async evidence(rec) {
    rec.hide();
    const data = await until('Jira', 12, async () => {
      const found = await loadDevelopment();
      return found?.branches.some((b) => b.name === BRANCH) && found.commits.length ? found : null;
    });
    const { commit } = await github(`/branches/${BRANCH}`);
    const tag = (await github('/tags?per_page=100')).find((t) => t.commit.sha === commit.sha)?.name;
    console.log(`Branch ${BRANCH} is at ${commit.sha}, tag on that commit: ${tag}`);
    const page = await rec.context.newPage();
    await page.setContent(jiraPage(data));
    await rec.show(page, `Jira: ${TICKET}`); // without the address of the Jira site
    await rec.tip(page.locator('.commit'), 'Jira đã nhận commit vừa push', `Nhờ mã ${TICKET} trong nội dung commit`);
    await rec.tip(page.locator('.new'), 'Và thấy đúng branch mới', 'Bấm vào để sang GitHub', 2600);
    rec.hide();
    await page.goto(`${web}/tree/${BRANCH}`, { waitUntil: 'load' });
    await page.waitForTimeout(2500);
    await rec.show(page);
    await rec.tip(page.getByRole('button', { name: new RegExp(BRANCH) }), 'Branch đã có trên GitHub', 'Đúng tên đã nhập trong tool');
    await rec.tip(page.getByText(commit.commit.message.split('\n')[0]), 'Commit cuối do tool tạo', 'Có mã ticket và tên tag', 2800);

    rec.hide();
    await page.goto(`${web}/tags`, { waitUntil: 'load' });
    await page.waitForTimeout(2000);
    await rec.show(page);
    await rec.tip([page.getByRole('link', { name: tag ?? 'SAMPLE_BSW', exact: true }), page.getByText(commit.sha.slice(0, 7))], 'Tag cũng đã lên GitHub',
      `Nằm đúng commit mới nhất của branch: ${commit.sha.slice(0, 7)}`, 4000);

    rec.hide();
    await page.goto(`${web}/compare/${process.env.BASE ?? 'release/2026.12'}...${BRANCH}`, { waitUntil: 'load' });
    await page.waitForTimeout(3500);
    await rec.show(page);
    const line = (text) => page.getByText(text).first();
    await rec.tip([line('add-diag'), line('Add OTA retry')], 'Các PR đã được cherry-pick', 'PR #2 và PR #3 trong ticket', 3600);
    await rec.tip(line(/^Revert/), 'PR #1 đã được revert', '', 3000);
    const row = (text) => page.locator('tr').filter({ hasText: text });
    await rec.tip([row('[102, 119, 136]'), row(/"SAMPLE_TAG_NAME": "SAMPLE_BSW_1\.0\.0"/)], 'F195 và tag đã được ghi vào file của model', 'Đúng giá trị trong ticket', 4000);
    await rec.tip(page.locator('tr').filter({ hasText: /"SAMPLE_TAG_NAME": "SAMPLE_BSW_1\.0\.0"/ }).nth(1), 'Các model khác chỉ đổi tag', '', 2800);
    await rec.tip(row('BSW_PATH="/srv/bsw/1.0.0"'), 'Đường dẫn BSW đã được điền', '', 3000);
  },
  async actions(rec, app) {
    rec.hide();
    await app.goto(`${TOOL}/#github-actions`);
    const el = app.locator('#widget-github-actions');
    if (await el.locator('input').first().inputValue() !== TICKET) await el.locator('input').first().fill(TICKET);
    await app.keyboard.press('Tab');
    const branch = el.locator('select').filter({ has: app.locator(`option[value="${BRANCH}"]`) });
    await until('Branch in the tool', 10, async () => {
      await el.getByRole('button', { name: 'Search again' }).click();
      await app.waitForTimeout(6000);
      return branch.count();
    });
    await rec.show(app);
    await rec.pick(branch, BRANCH);
    await el.getByText('Tag on the latest commit:').waitFor();
    await rec.tip([branch, el.getByText('Tag on the latest commit:')], 'Bước 2: tool tìm ra branch từ ticket', 'Commit mới nhất đã có tag nên được phép chạy', 3800);
    await rec.pick(el.locator('select').first(), 'KmsOn');
    const earlier = await el.locator('.runs a').evaluateAll((links) => links.map((a) => a.href));
    await rec.click(el.getByRole('button', { name: 'Run GitHub Actions' }));
    const run = el.locator('.runs a').first();
    await until('New run in the tool', 2, async () => await run.count() && !earlier.includes(await run.evaluate((a) => a.href)));
    await rec.tip(el.locator('.runs li').first(), 'Đã gọi GitHub Actions', 'Bấm số run để mở trên GitHub', 2000);
    const [page] = await Promise.all([rec.context.waitForEvent('page'), rec.click(run)]);
    rec.hide();
    const lastRun = async () => (await github(`/actions/runs?branch=${encodeURIComponent(BRANCH)}&per_page=1`)).workflow_runs[0];
    await until('GitHub Actions start', 5, async () => (await lastRun())?.status !== 'queued');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await rec.show(page);
    await rec.tip([page.getByText('In progress', { exact: true }), page.getByText(BRANCH)], 'Pipeline đang chạy trên GitHub', 'Đúng branch vừa tạo, được gọi từ tool', 3000);
    rec.hide();
    await until('GitHub Actions run', 8, async () => {
      const last = await lastRun();
      if (last?.status === 'completed' && last.conclusion !== 'success') throw new Error(`run ended with ${last.conclusion}`);
      return last?.status === 'completed';
    });
    // The page can lag behind the API.
    await until('Success on the page', 3, async () => {
      await page.reload({ waitUntil: 'load' });
      await page.waitForTimeout(1500);
      return page.getByText('Success', { exact: true }).first().isVisible();
    });
    await rec.show(page);
    await rec.tip(page.getByText('Success', { exact: true }), 'Build đã đạt', '', 2600);
  },
  async jenkins(rec, app) {
    rec.hide();
    const jenkins = await rec.context.newPage(); // logs in before it is shown
    await jenkins.goto(`${config.jenkins.baseUrl}/login`);
    await jenkins.locator('[name=j_username]').fill(settings.JENKINS_USER);
    await jenkins.locator('[name=j_password]').fill(settings.JENKINS_PASSWORD);
    await jenkins.locator('[name=j_password]').press('Enter');
    await jenkins.waitForURL((url) => !/login/.test(url.pathname));
    const job = `${config.jenkins.baseUrl}/job/${config.jenkins.path.split('/').join('/job/')}/`;
    await jenkins.goto(job);
    await jenkins.waitForTimeout(800);

    await app.goto(`${TOOL}/#jenkins`);
    const el = app.locator('#widget-jenkins');
    if (await el.locator('input').first().inputValue() !== TICKET) await el.locator('input').first().fill(TICKET);
    await app.keyboard.press('Tab');
    const branch = el.locator('select').filter({ has: app.locator(`option[value="${BRANCH}"]`) });
    await branch.waitFor();
    await branch.selectOption(BRANCH);
    const source = el.locator('select').last();
    await source.locator('option').first().waitFor({ state: 'attached', timeout: 60_000 });
    await rec.show(app);
    await rec.tip(source, 'Bước 3: tool tự lấy output', 'Đọc link từ log của GitHub Actions vừa chạy');
    await rec.type(el.getByLabel('Destination path', { exact: true }), DESTINATION);
    await rec.click(el.getByRole('button', { name: 'Run copy' }));
    await rec.wait(700);
    rec.hide();
    await until('Jenkins build', 1, async () => (await jenkins.request.get(`${job}lastBuild/api/json`)).ok());
    await jenkins.goto(`${job}lastBuild/console`);
    await rec.show(jenkins);
    await rec.tip(jenkins.locator('#breadcrumbBar, .jenkins-breadcrumbs').first(), 'Jenkins thật đang chạy job này', 'Được gọi từ nút Run copy trong tool', 3200);
    await jenkins.getByText('Finished:').waitFor({ timeout: 60_000 });
    await rec.wait(800);
    await jenkins.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await rec.tip(jenkins.locator('pre').last(), 'Đã copy và so sánh file', 'Kết thúc với SUCCESS', 4500);
    rec.hide();
    await jenkins.goto(`${job}lastBuild/parameters/`);
    await rec.show(jenkins);
    await rec.tip(jenkins.locator('#main-panel'), 'Link output và thư mục đích do tool truyền sang', '', 3600);
    rec.hide();
    await until('Copy status', 1, async () => /Passed/.test(await el.locator('.runs').innerText()));
    await rec.show(app);
    await rec.tip(el.locator('.runs li').first(), 'Tool cũng báo đã xong', 'Từ ticket đến file, không rời khỏi quy trình', 3200);
  },
};

(async () => {
  const out = process.argv[2];
  let failed;
  for (const name of process.env.ONLY ? [process.env.ONLY] : order.slice(order.indexOf(FROM))) {
    const rec = await createRecorder(join(out, name), { launch: process.env.CLIP_PROXY && { proxy: { server: process.env.CLIP_PROXY, bypass: '127.0.0.1,localhost' } } });
    try {
      const app = await rec.context.newPage();
      if (name === 'actions' || name === 'jenkins') await app.goto(TOOL);
      await scenes[name](rec, app);
    } catch (err) {
      failed = err;
    }
    await rec.close(failed);
    if (failed) break;
  }
  process.exit(failed ? 1 : 0);
})();
