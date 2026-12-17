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
  dblclick <selector>     bam dup / cham hai lan (iphone/ipad: hai click, khong co su kien dblclick)
  fill <selector> <gia tri>
  type <selector> <chu>   go tung ky tu (goi y tim kiem, o co dinh dang)
  press <phim>            vd Enter, Escape, Tab
  select <selector> <gia tri hoac nhan>...   chon trong <select>
  hover <selector>        re chuot (mo menu, tooltip)
  drag <tu> <den>         keo tha bang chuot
  upload <selector> <file>...   chon file cho <input type=file>
  dialog accept [chu] | dismiss   cach tra loi alert/confirm/prompt (mac dinh dismiss)
  wait <ms | selector>    cho
  tabs | tab <so> | newtab [url] | closetab   nhieu tab cung mot phien
  offline on|off          ngat / noi mang cua phien
  slow <ms>               lam cham moi request fetch/XHR (0 = tat)
  fail <doan url | off>   lam hong request fetch/XHR co url chua doan do
  net [doan url]          cac request fetch/XHR/POST gan day, co so thu tu
  body <so>               noi dung tra ve cua request do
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
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
// Che token / mat khau truoc khi in ra: phien co the da dang nhap tay.
const SECRET = 'pass|token|secret|session|jwt|auth|api_?key|card|cvv';
const redactUrl = (u) => u.replace(new RegExp(`([?&#][^=&#]*(?:${SECRET})[^=&#]*=)[^&#]*`, 'gi'), '$1***');
const redactBody = (t) => t.replace(new RegExp(`("[^"]*(?:${SECRET})[^"]*"\\s*:\\s*)"(?:[^"\\\\]|\\\\.)*"`, 'gi'), '$1"***"');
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
  let context, page, events = [], dialogs = [], requests = [], requestNo = 0;
  let answer = { accept: false }, delay = 0, failPart = '', routed = false;

  const short = (u) => u.split('?')[0].slice(0, 200);
  const watch = (p) => {
    page = p;
    p.on('dialog', async (d) => {
      const accept = d.type() === 'beforeunload' || answer.accept;
      const line = `dialog ${d.type()}: "${d.message().slice(0, 300)}" -> ${accept ? 'accept' : 'dismiss'}`;
      events.push(line);
      dialogs.push(line);
      await (accept ? d.accept(answer.text) : d.dismiss()).catch(() => {});
    });
    p.on('response', (r) => {
      const req = r.request();
      if (!['fetch', 'xhr'].includes(req.resourceType()) && req.method() === 'GET') return;
      requests.push({ no: ++requestNo, method: req.method(), status: r.status(), url: r.url(), response: r });
      if (requests.length > 200) requests.shift();
    });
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
    requests = [];
    answer = { accept: false };
    delay = 0;
    failPart = '';
    routed = false;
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
  const where = async () => [`${page.url()} | ${await page.title()}`, ...dialogs.splice(0)].join('\n');

  // Chi chan request khi dang gia lap mang: route lam tat cache cua trinh duyet.
  const simulate = async (route) => {
    const req = route.request();
    if (!['fetch', 'xhr'].includes(req.resourceType())) return route.continue().catch(() => {});
    if (delay) await sleep(delay);
    if (failPart && req.url().includes(failPart)) return route.abort().catch(() => {});
    return route.continue().catch(() => {});
  };
  const network = async () => {
    const needed = delay > 0 || failPart !== '';
    if (needed && !routed) await context.route('**/*', simulate);
    if (!needed && routed) await context.unroute('**/*', simulate);
    routed = needed;
    return `slow ${delay}ms | fail ${failPart || 'off'}`;
  };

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
    async dblclick([selector]) {
      const el = target(selector);
      if (profile.context.hasTouch) {
        await el.tap({ timeout: 10000 });
        await el.tap({ timeout: 2000 }).catch((e) => events.push(`cham lan 2 khong duoc: ${e.message.split('\n')[0]}`));
      } else await el.dblclick({ timeout: 10000 });
      await settle();
      return where();
    },
    async type([selector, value = '']) {
      await target(selector).pressSequentially(value, { delay: 80, timeout: 20000 });
      await settle();
      return 'ok';
    },
    async select([selector, ...values]) {
      if (!values.length) throw new Error('Thieu gia tri can chon');
      const chosen = await target(selector).selectOption(values, { timeout: 10000 });
      await settle();
      return [`da chon: ${chosen.join(', ')}`, await where()].join('\n');
    },
    async hover([selector]) {
      await target(selector).hover({ timeout: 10000 });
      await page.waitForTimeout(500);
      return 'ok';
    },
    async drag([from, to]) {
      await target(from).dragTo(target(to), { timeout: 10000 });
      await settle();
      return where();
    },
    async upload([selector, ...files]) {
      if (!files.length) throw new Error('Thieu ten file');
      // Khong loc theo visible: o chon file thuong bi an sau nut.
      await page.locator(selector).first().setInputFiles(files, { timeout: 10000 });
      await settle();
      return where();
    },
    async dialog([mode, text]) {
      if (!['accept', 'dismiss'].includes(mode)) throw new Error('Dung: dialog accept [chu] | dialog dismiss');
      answer = { accept: mode === 'accept', text };
      return `dialog tiep theo: ${mode}${text ? ` "${text}"` : ''}`;
    },
    async wait([what = '1000']) {
      if (/^\d+$/.test(what)) await page.waitForTimeout(Math.min(Number(what), 60000));
      else await target(what).waitFor({ timeout: 30000 });
      return where();
    },
    async tabs() {
      const lines = await Promise.all(context.pages().map(async (p, i) => `${p === page ? '*' : ' '} ${i} ${p.url()} | ${await p.title()}`));
      return lines.join('\n');
    },
    async tab([index]) {
      const next = context.pages()[Number(index)];
      if (!next) throw new Error(`Khong co tab ${index}`);
      page = next;
      await page.bringToFront();
      return where();
    },
    async newtab([url]) {
      await context.newPage(); // watch() tu chuyen page sang tab moi
      if (url) await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await settle();
      return where();
    },
    async closetab() {
      if (context.pages().length < 2) throw new Error('Chi con mot tab, dung stop hoac reset');
      await page.close();
      return where();
    },
    async offline([mode]) {
      if (!['on', 'off'].includes(mode)) throw new Error('Dung: offline on|off');
      await context.setOffline(mode === 'on');
      return `offline ${mode}`;
    },
    async slow([ms]) { delay = Math.min(Math.max(Number(ms) || 0, 0), 30000); return network(); },
    async fail([part]) {
      if (!part) throw new Error('Dung: fail <doan url> | fail off');
      failPart = part === 'off' ? '' : part;
      return network();
    },
    async net([part]) {
      const rows = requests.filter((r) => !part || r.url.includes(part));
      return clip(rows.map((r) => `#${r.no} ${r.method} ${r.status} ${redactUrl(r.url).slice(0, 200)}`).join('\n') || '(khong co request)');
    },
    async body([no]) {
      const found = requests.find((r) => r.no === Number(String(no).replace('#', '')));
      if (!found) throw new Error(`Khong co request ${no}, xem lai bang net`);
      const text = redactBody(await found.response.text());
      return text.length > 4000 ? `${text.slice(0, 4000)}\n... (cat bot ${text.length - 4000} ky tu)` : text || '(rong)';
    },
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
          if (cmd === 'upload') args.splice(1, Infinity, ...args.slice(1).map((f) => path.resolve(cwd, f)));
          socket.end(String(await commands[cmd](args)));
        } catch (e) {
          const lines = e.message.split('\n');
          // Dong noi ro vi sao bam khong duoc thuong nam sau 8 dong dau.
          const why = lines.slice(8).find((l) => l.includes('intercepts pointer events'));
          socket.end(`ERROR: ${[...lines.slice(0, 8), ...(why ? [why] : [])].join('\n')}`);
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
