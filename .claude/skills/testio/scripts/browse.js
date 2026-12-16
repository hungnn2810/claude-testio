#!/usr/bin/env node
// Trinh duyet an danh cho tung thiet bi: mot tien trinh giu phien, cac lenh sau gui vao qua pipe noi bo.
//   node browse.js start <windows|iphone|ipad|"ten thiet bi Playwright"> [--headless]   (chay nen)
//   node browse.js <thiet-bi> <lenh> [tham so]
//   node browse.js help
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const HELP = `Lenh:
  goto <url>              mo trang, in ma HTTP
  snap [selector]         cay accessibility co [ref=eN]; dung aria-ref=eN lam selector
  text [selector]         chu dang hien tren trang
  click <selector>        cham (iphone/ipad) hoac bam chuot (windows) phan tu dang hien
  fill <selector> <gia tri>
  press <phim>            vd Enter, Escape, Tab
  scroll <px>             so am de cuon len
  back | forward | reload
  rotate                  xoay ngang / doc
  shot <file.png> [full]  chup man hinh
  eval <javascript>       chay trong trang, in ket qua
  log                     loi console va request loi ke tu lan xem truoc
  reset                   dong phien, mo phien an danh moi (khong cookie, khong cache)
  stop                    dong trinh duyet`;

const IDLE_MS = 30 * 60 * 1000;
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const pipeFor = (name) =>
  process.platform === 'win32' ? `\\\\.\\pipe\\testio-${slug(name)}` : path.join(os.tmpdir(), `testio-${slug(name)}.sock`);

function loadPlaywright() {
  for (const name of ['playwright', 'playwright-core']) {
    try { return require(name); } catch {}
  }
  // Dung lai goi da co trong cache npx, khong tai gi them.
  const root = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.npm'), process.env.LOCALAPPDATA ? 'npm-cache' : '', '_npx');
  const found = (fs.existsSync(root) ? fs.readdirSync(root) : [])
    .map((d) => path.join(root, d, 'node_modules', 'playwright-core'))
    .filter((d) => fs.existsSync(path.join(d, 'package.json')))
    .map((d) => ({ d, v: require(path.join(d, 'package.json')).version }))
    .sort((a, b) => b.v.localeCompare(a.v, undefined, { numeric: true }));
  if (found.length) return require(found[0].d);
  throw new Error('Khong tim thay Playwright. Cai bang: npm install playwright (roi npx playwright install webkit)');
}

function profileFor(pw, device, headless) {
  const key = device.toLowerCase();
  if (key === 'windows') {
    return {
      engine: pw.chromium,
      launch: { channel: 'msedge', headless, args: headless ? [] : ['--start-maximized'] },
      context: { viewport: headless ? { width: 1920, height: 1080 } : null, locale: 'en-US' },
    };
  }
  const alias = { iphone: 'iPhone 15', ipad: 'iPad Pro 11' }[key];
  const preset = pw.devices[alias || device];
  if (!preset) throw new Error(`Khong co thiet bi "${device}". Dung windows, iphone, ipad hoac ten thiet bi cua Playwright.`);
  const { defaultBrowserType, ...context } = preset;
  // Chuoi nhan dang cua preset la iOS cu; sua cho giong Safari tren may that.
  if (key === 'iphone') context.userAgent = context.userAgent.replace(/iPhone OS [\d_]+/, 'iPhone OS 18_7');
  if (key === 'ipad') {
    // iPadOS mac dinh yeu cau ban desktop nen tu xung la Macintosh. iPad Air 11 inch: 820x1180 diem.
    context.userAgent = context.userAgent
      .replace(/\(iPad;[^)]*\)/, '(Macintosh; Intel Mac OS X 10_15_7)')
      .replace(/ Mobile\/\w+/, '');
    context.viewport = { width: 820, height: 1180 };
  }
  return { engine: pw[defaultBrowserType], launch: { headless }, context: { ...context, locale: 'en-US' } };
}

async function serve(device, headless) {
  const pw = loadPlaywright();
  const profile = profileFor(pw, device, headless);
  const browser = await profile.engine.launch(profile.launch);
  let context, page, events = [];

  const short = (u) => u.split('?')[0].slice(0, 200);
  const watch = (p) => {
    page = p;
    p.on('console', (m) => m.type() === 'error' && events.push(`console: ${m.text().slice(0, 300)}`));
    p.on('pageerror', (e) => events.push(`pageerror: ${e.message.slice(0, 300)}`));
    p.on('requestfailed', (r) => events.push(`failed: ${short(r.url())} ${r.failure()?.errorText || ''}`));
    p.on('response', (r) => r.status() >= 400 && events.push(`HTTP ${r.status()}: ${short(r.url())}`));
    p.on('close', () => { const rest = context.pages(); if (rest.length) page = rest[rest.length - 1]; });
  };
  const fresh = async () => {
    if (context) await context.close();
    context = await browser.newContext(profile.context); // context moi = phien an danh
    events = [];
    context.on('page', watch);
    await context.newPage();
  };
  await fresh();

  const settle = async () => {
    await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(800);
  };
  const target = (selector) => page.locator(selector).filter({ visible: true }).first();
  const clip = (s) => (s.length > 20000 ? `${s.slice(0, 20000)}\n... (cat bot ${s.length - 20000} ky tu, thu hep bang selector)` : s);
  const where = async () => `${page.url()} | ${await page.title()}`;

  const commands = {
    async goto([url]) {
      const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await settle();
      return `HTTP ${res ? res.status() : '?'} | ${await where()}`;
    },
    async snap([selector]) {
      const out = selector ? await target(selector).ariaSnapshot({ mode: 'ai' }) : await page.ariaSnapshot({ mode: 'ai' });
      return clip(out);
    },
    async text([selector]) { return clip(await target(selector || 'body').innerText()); },
    async click([selector]) {
      const el = target(selector);
      await (profile.context.hasTouch ? el.tap({ timeout: 10000 }) : el.click({ timeout: 10000 }));
      await settle();
      return where();
    },
    async fill([selector, value = '']) { await target(selector).fill(value, { timeout: 10000 }); return 'ok'; },
    async press([key]) { await page.keyboard.press(key); await settle(); return where(); },
    async scroll([dy]) {
      await page.evaluate((y) => window.scrollBy(0, y), Number(dy) || 600);
      await page.waitForTimeout(500);
      return 'ok';
    },
    async back() { await page.goBack(); await settle(); return where(); },
    async forward() { await page.goForward(); await settle(); return where(); },
    async reload() { await page.reload(); await settle(); return where(); },
    async rotate() {
      const size = page.viewportSize();
      if (!size) throw new Error('Cua so desktop khong xoay duoc');
      await page.setViewportSize({ width: size.height, height: size.width });
      return `${size.height}x${size.width}`;
    },
    async shot([file, full]) {
      if (!file) throw new Error('Thieu ten file');
      const dest = path.resolve(file);
      await page.screenshot({ path: dest, fullPage: full === 'full', scale: 'css' });
      return dest;
    },
    async eval([code]) { return clip(JSON.stringify(await page.evaluate(code), null, 1) ?? 'undefined'); },
    async log() { const out = events.join('\n') || '(khong co loi)'; events = []; return clip(out); },
    async reset() { await fresh(); return 'phien an danh moi'; },
  };

  const pipe = pipeFor(device);
  let queue = Promise.resolve();
  let idle;
  const quit = async () => { server.close(); await browser.close().catch(() => {}); process.exit(0); };
  const touch = () => { clearTimeout(idle); idle = setTimeout(quit, IDLE_MS); };

  const server = net.createServer((socket) => {
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => {
      buffer += chunk;
      if (!buffer.includes('\n')) return;
      const { cmd, args, cwd } = JSON.parse(buffer);
      buffer = '';
      touch();
      queue = queue.then(async () => {
        if (cmd === 'stop') { socket.end('da dong', quit); return; }
        try {
          if (!Object.hasOwn(commands, cmd)) throw new Error(`Lenh khong co: ${cmd}\n${HELP}`);
          if (cmd === 'shot' && args[0]) args[0] = path.resolve(cwd, args[0]);
          socket.end(String(await commands[cmd](args)));
        } catch (e) {
          socket.end(`ERROR: ${e.message.split('\n').slice(0, 8).join('\n')}`);
        }
      });
    });
  });
  server.on('error', (e) => { console.error(`Phien "${device}" da chay hoac loi pipe: ${e.message}`); process.exit(1); });
  browser.on('disconnected', () => process.exit(0));
  server.listen(pipe, () => {
    touch();
    console.log(`San sang: ${device} (${profile.engine.name()}${headless ? ', headless' : ''})`);
  });
}

function send(device, cmd, args) {
  const socket = net.connect(pipeFor(device), () => socket.write(JSON.stringify({ cmd, args, cwd: process.cwd() }) + '\n'));
  let out = '';
  socket.setEncoding('utf8');
  socket.on('data', (c) => (out += c));
  socket.on('end', () => { console.log(out); if (out.startsWith('ERROR')) process.exitCode = 1; });
  socket.on('error', () => {
    console.error(`Chua co phien "${device}". Chay nen: node browse.js start ${device}`);
    process.exitCode = 1;
  });
}

const [first, second, ...rest] = process.argv.slice(2);
if (first === 'start' && second) {
  serve(second, rest.includes('--headless')).catch((e) => { console.error(e.message); process.exit(1); });
} else if (first && second && first !== 'help') {
  send(first, second, rest);
} else {
  console.log(HELP);
}
