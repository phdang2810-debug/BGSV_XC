// Records what happens on real pages as frames plus a list of events. The captions and the address bar are drawn later,
// so they can be changed without running the real systems again.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const SIZE = { width: 1600, height: 840 };
const now = () => Date.now() / 1000;

// Runs inside every page: a visible mouse pointer that stays above open windows, and no email addresses on screen.
function prepare() {
  if (window !== top) return;
  const hide = (root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.currentNode; node; node = walker.nextNode()) {
      if (node.nodeType === 3 && /@/.test(node.data)) {
        const text = node.data.replace(/[\w.+-]+@(?![\w.-]*\.invalid)[\w-]+(\.[\w-]+)+/g, 'user@example.invalid');
        if (text !== node.data) node.data = text;
      }
    }
  };
  document.addEventListener('DOMContentLoaded', () => {
    const layer = document.createElement('div');
    layer.popover = 'manual';
    layer.style.cssText = 'position:fixed;inset:auto;left:0;top:0;width:0;height:0;margin:0;padding:0;border:0;background:none;overflow:visible;pointer-events:none';
    layer.innerHTML = '<svg width="26" height="30" viewBox="0 0 26 30" style="position:absolute;left:0;top:0"><path d="M2 2v21l6-5 4 9 4-2-4-9h8z" fill="#fff" stroke="#111" stroke-width="1.8"/></svg>';
    document.body.append(layer);
    window.clipMove = (x, y) => { layer.style.transform = `translate(${x}px,${y}px)`; };
    window.clipClick = () => {
      const ring = document.createElement('i');
      ring.style.cssText = 'position:absolute;left:-18px;top:-18px;width:40px;height:40px;border-radius:50%;background:#e8a33daa';
      layer.prepend(ring);
      ring.animate([{ transform: 'scale(.3)', opacity: 1 }, { transform: 'scale(1.3)', opacity: 0 }], 500).onfinish = () => ring.remove();
    };
    const raise = () => { if (layer.matches(':popover-open')) layer.hidePopover(); layer.showPopover(); };
    raise();
    hide(document.body);
    new MutationObserver((changes) => {
      if (changes.some((c) => c.target.tagName === 'DIALOG' || [...c.addedNodes].some((n) => n.tagName === 'DIALOG'))) raise();
      for (const c of changes) {
        if (c.type === 'characterData') hide(c.target);
        for (const n of c.addedNodes) if (!layer.contains(n)) hide(n);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['open'] });
  });
}

async function createRecorder(out, options = {}) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch(options.launch);
  const context = await browser.newContext({ viewport: SIZE, colorScheme: 'light', bypassCSP: true, locale: 'en-GB', ...options.context });
  await context.addInitScript(prepare);
  const frames = [];
  const events = []; // { type: 'page' | 'tip' | 'cut', from, to, ... }
  let page;
  let cut = null;
  let mouse = [800, 420];
  const add = (data, t = now()) => {
    const file = `${String(frames.length).padStart(5, '0')}.jpg`;
    fs.writeFileSync(path.join(out, file), data);
    frames.push([file, t]);
  };
  const wait = (ms) => page.waitForTimeout(ms);
  const watched = new WeakMap();

  const rec = {
    context,
    get page() { return page; },
    wait,
    // Everything between hide() and show() is left out of the clip.
    hide() { cut ??= now(); },
    async show(next = page, url) {
      page = next;
      page.setDefaultTimeout(20_000);
      await page.bringToFront();
      if (!watched.has(page)) {
        const cdp = await context.newCDPSession(page);
        const mine = page;
        cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
          cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
          if (page === mine) add(Buffer.from(data, 'base64'), metadata.timestamp);
        });
        watched.set(page, cdp);
      }
      const cdp = watched.get(page);
      await cdp.send('Page.stopScreencast').catch(() => {});
      await page.evaluate(([x, y]) => window.clipMove?.(x, y), mouse).catch(() => {});
      await wait(200);
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90 });
      const first = await page.screenshot({ type: 'jpeg', quality: 90 });
      if (cut) events.push({ type: 'cut', from: cut, to: now() });
      cut = null;
      add(first);
      events.push({ type: 'page', from: now(), url: url ?? page.url() });
    },
    async move(locator) {
      const target = locator.first();
      await target.waitFor();
      await target.evaluate((e) => {
        const r = e.getBoundingClientRect();
        if (r.top < 90 || r.bottom > innerHeight - 60) e.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      await wait(600);
      const box = await target.boundingBox();
      const to = [box.x + Math.min(box.width / 2, 160), box.y + box.height / 2];
      for (let i = 1; i <= 16; i++) {
        const k = (i / 16) ** 2 * (3 - 2 * (i / 16));
        await page.evaluate(([x, y]) => window.clipMove?.(x, y), mouse.map((v, n) => v + (to[n] - v) * k));
        await wait(16);
      }
      mouse = to;
      await page.mouse.move(...to);
    },
    async click(locator) {
      await rec.move(locator);
      await page.evaluate(() => window.clipClick?.());
      await wait(180);
      await locator.first().click();
      await wait(400);
    },
    async type(locator, text) {
      await rec.click(locator);
      await locator.first().fill('');
      await locator.first().pressSequentially(text, { delay: 50 });
      await wait(250);
    },
    async pick(locator, value) {
      await rec.move(locator);
      await page.evaluate(() => window.clipClick?.());
      await locator.first().selectOption(value);
      await wait(400);
    },
    // Shows a caption next to the elements. A missing element must not stop a run on real systems.
    async tip(locators, title, text = '', ms = 3200) {
      try {
        const list = [locators].flat().map((l) => l.first());
        await list[0].waitFor({ timeout: 12_000 });
        await list[0].evaluate((e) => {
          const r = e.getBoundingClientRect();
          if (r.top < 100 || r.bottom > innerHeight - 170) e.scrollIntoView({ behavior: 'smooth', block: r.height > innerHeight * 0.6 ? 'nearest' : 'center' });
        });
        await wait(700);
        const boxes = (await Promise.all(list.map((l) => l.boundingBox()))).filter(Boolean);
        const x = Math.max(4, Math.min(...boxes.map((b) => b.x)));
        const y = Math.max(4, Math.min(...boxes.map((b) => b.y)));
        const right = Math.min(SIZE.width - 4, Math.max(...boxes.map((b) => b.x + b.width)));
        const bottom = Math.min(SIZE.height - 4, Math.max(...boxes.map((b) => b.y + b.height)));
        const picture = await page.screenshot({ type: 'jpeg', quality: 90 });
        const from = now();
        add(picture, from);
        await wait(ms);
        events.push({ type: 'tip', from, to: now(), title, text, box: [x, y, right - x, bottom - y] });
        await wait(200);
      } catch (err) {
        console.log(`No caption "${title}": ${err.message.split('\n')[0]}`);
        await page.screenshot({ path: path.join(out, `missing-${events.length}.png`) });
      }
    },
    async close(error) {
      if (error) await page?.screenshot({ path: path.join(out, 'error.png') }).catch(() => {});
      if (cut) events.push({ type: 'cut', from: cut, to: now() });
      fs.writeFileSync(path.join(out, 'events.json'), JSON.stringify({ frames, events, end: now() }));
      await browser.close();
      console.log(`${error ? `FAILED ${error.message.slice(0, 400)}` : 'ok'} ${path.basename(out)}: ${frames.length} frames`);
    },
  };
  return rec;
}
module.exports = { createRecorder };
