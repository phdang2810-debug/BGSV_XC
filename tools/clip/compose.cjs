// Turns recordings into one MP4: address bar on top, and each caption next to what it is about.
//   node tools/clip/compose.cjs <recordings folder> <list.json> <output.mp4>
// list.json: [{ "card": [small, title, lines...], "seconds": 3 } | { "scene": folder }]
const { chromium } = require('playwright');
const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const path = require('path');

const run = promisify(execFile);
const [folder, listFile, output] = process.argv.slice(2);
const work = `${output}.parts`;
const [W, H, BAR] = [1600, 900, 60];
const escape = (t) => String(t).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const FONT = 'font-family:Inter,system-ui,sans-serif';
const ENCODE = ['-r', '25', '-c:v', 'libx264', '-preset', 'medium', '-crf', '21', '-pix_fmt', 'yuv420p', '-threads', '1'];
const ffmpeg = (...args) => run('ffmpeg', ['-y', '-loglevel', 'error', ...args], { maxBuffer: 1e8 });

const SYSTEMS = [[/github\.com/, 'GitHub', '#24292f'], [/^Jira/, 'Jira (dữ liệu từ API)', '#0747a6'], [/:8080/, 'Jenkins', '#8a1c1c'], [/./, 'BGSV XC Integration', '#0b5c4d']];
const barHtml = (url, note) => {
  const [, name, colour] = SYSTEMS.find(([pattern]) => pattern.test(url));
  return `<div style="height:${BAR}px;box-sizing:border-box;padding:0 20px;display:flex;align-items:center;gap:16px;background:${colour};color:#fff;${FONT}">
<b style="font-size:22px;white-space:nowrap">${name}</b><span style="flex:1;padding:6px 18px;border-radius:18px;background:#ffffff26;font-size:17px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${escape(decodeURIComponent(url))}</span>
${note ? `<span style="font-size:17px">${escape(note)}</span>` : ''}</div>`;
};
// The bubble goes below, above, right or left of the box, wherever there is room, and otherwise inside at the bottom.
function tipHtml({ title, text, box: [x, y0, w, h] }) {
  const y = y0 + BAR;
  const width = Math.min(620, Math.max(300, Math.max(title.length * 15.5, text.length * 11) + 48));
  const lines = Math.ceil((title.length * 15.5) / (width - 44)) * 34 + (text ? Math.ceil((text.length * 10.6) / (width - 44)) * 27 : 0);
  const height = lines + 34;
  const clamp = (v, max) => Math.max(12, Math.min(v, max));
  const left = clamp(x, W - width - 12);
  const middle = clamp(y + h / 2 - height / 2, H - height - 12);
  const place = [
    [y + h + 18 + height < H - 8, left, y + h + 18], [y - 18 - height > BAR + 6, left, y - 18 - height],
    [x + w + 18 + width < W - 8, x + w + 18, middle], [x - 18 - width > 8, x - 18 - width, middle],
    [true, clamp(x + w - width - 24, W - width - 12), y + h - height - 24],
  ].find(([fits]) => fits);
  return `<div style="position:fixed;left:${x - 6}px;top:${y - 6}px;width:${w + 12}px;height:${h + 12}px;box-sizing:border-box;border:4px solid #ffb300;border-radius:10px;box-shadow:0 0 0 4000px #0a14124d"></div>
<div style="position:fixed;left:${place[1]}px;top:${place[2]}px;width:${width}px;box-sizing:border-box;padding:15px 22px;border-radius:12px;background:#ffcf4a;color:#1d1600;box-shadow:0 8px 28px #0007;${FONT}">
<b style="display:block;font-size:26px;line-height:34px">${escape(title)}</b>${text ? `<span style="font-size:19px;line-height:27px">${escape(text)}</span>` : ''}</div>
<div style="position:fixed;left:0;top:0;width:${W}px;height:0"></div>`;
}
const cardHtml = ([small, title, ...lines]) => `<div style="height:${H}px;box-sizing:border-box;padding:0 160px;background:#0b5c4d;color:#fff;display:flex;flex-direction:column;justify-content:center;${FONT}">
<span style="font-size:26px;color:#a9dccf">${escape(small)}</span><b style="font-size:62px;line-height:1.2;margin:14px 0 24px">${escape(title)}</b>${lines.map((l) => `<span style="font-size:29px;line-height:1.65;color:#e3f3ef">${escape(l)}</span>`).join('')}</div>`;

(async () => {
  const list = JSON.parse(fs.readFileSync(listFile, 'utf8')).filter((item) => !item.scene || fs.existsSync(path.join(folder, item.scene, 'events.json')));
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  const draw = async (html, file, height = H) => {
    await page.setContent(`<body style="margin:0;background:transparent">${html}`);
    await page.screenshot({ path: file, omitBackground: true, clip: { x: 0, y: 0, width: W, height } });
  };
  const jobs = [];
  for (const [i, item] of list.entries()) {
    const target = path.resolve(work, `${i}.mp4`);
    if (item.card) {
      const image = `${target}.png`;
      await draw(cardHtml(item.card), image);
      const seconds = item.seconds ?? 2.8;
      jobs.push(() => ffmpeg('-loop', '1', '-t', String(seconds), '-i', image, '-vf', `fade=in:0:8,fade=out:${Math.round(seconds * 25) - 8}:8`, ...ENCODE, target));
      continue;
    }
    const dir = path.resolve(folder, item.scene);
    const { frames, events, end } = JSON.parse(fs.readFileSync(path.join(dir, 'events.json'), 'utf8'));
    const start = events.find((e) => e.type === 'page').from;
    const cuts = events.filter((e) => e.type === 'cut' && e.to > start);
    // Position in the finished clip: cut parts take no time.
    const at = (t) => Math.max(0, t - start - cuts.reduce((sum, c) => sum + Math.max(0, Math.min(t, c.to) - Math.max(start, c.from)), 0));
    const total = at(end);
    const isCut = (t) => cuts.some((c) => t > c.from && t < c.to - 1.2);
    const shown = [...frames].sort((a, b) => a[1] - b[1]).filter(([, t]) => t >= start - 1.5 && !isCut(t)).map(([file, t]) => [file, at(t)]);
    const concat = (name, rows) => {
      const text = rows.map(([file, t], n) => `file '${file}'\nduration ${Math.max(0.001, (rows[n + 1]?.[1] ?? total) - t).toFixed(4)}\n`).join('');
      fs.writeFileSync(`${target}.${name}`, `${text}file '${rows.at(-1)[0]}'\n`);
      return ['-f', 'concat', '-safe', '0', '-i', `${target}.${name}`];
    };
    const bars = [];
    for (const [n, e] of events.filter((x) => x.type === 'page').entries()) {
      const file = `${target}.bar${n}.png`;
      await draw(barHtml(e.url, item.note), file, BAR);
      bars.push([file, at(e.from)]);
    }
    const tips = events.filter((e) => e.type === 'tip');
    for (const [n, e] of tips.entries()) await draw(tipHtml(e), `${target}.tip${n}.png`);
    const filter = ['[0:v]fps=25,setsar=1,format=yuv420p[p]', '[1:v]fps=25,setsar=1,format=yuv420p[b]', '[b][p]vstack=shortest=1[v0]',
      ...tips.map((e, n) => `[v${n}][${n + 2}:v]overlay=0:0:enable='between(t,${at(e.from).toFixed(3)},${at(e.to).toFixed(3)})'[v${n + 1}]`)].join(';');
    jobs.push(() => ffmpeg(...concat('frames', shown.map(([f, t]) => [path.join(dir, f), t])), ...concat('bars', bars),
      ...tips.flatMap((_, n) => ['-i', `${target}.tip${n}.png`]), '-filter_complex', filter, '-map', `[v${tips.length}]`, '-t', total.toFixed(3), ...ENCODE, target));
  }
  await browser.close();
  const queue = [...jobs];
  await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await queue.shift()(); }));
  fs.writeFileSync(path.join(work, 'all'), list.map((_, i) => `file '${path.resolve(work, `${i}.mp4`)}'\n`).join(''));
  await ffmpeg('-f', 'concat', '-safe', '0', '-i', path.join(work, 'all'), '-c', 'copy', '-movflags', '+faststart', output);
  fs.rmSync(work, { recursive: true });
})().catch((err) => { console.error(err.stderr || err); process.exit(1); });
