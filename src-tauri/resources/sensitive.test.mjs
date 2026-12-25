// Run with: node --test src-tauri/resources/sensitive.test.mjs
// Every number below is made up.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const read = name => readFileSync(new URL('./' + name, import.meta.url), 'utf8');
const source = read('sensitive.js');
const paletteSource = read('palette.js');
const flush = () => new Promise(r => setTimeout(r, 0));

const NIK = '3174012501900001';
const SECRET = 'NIK saya ' + NIK;

// Enough of the DOM: tag, #id, [attr="v"] and [attr*="v"], with " " and " > ".
function compound(node, part) {
  const tag = /^[a-z]+/i.exec(part);
  if (tag && node.tagName !== tag[0].toLowerCase()) return false;
  for (const [, id] of part.matchAll(/#([\w-]+)/g)) if (node.attrs.id !== id) return false;
  for (const [, key, op, value] of part.matchAll(/\[([\w-]+)(\*?=)"?([^"\]]*)"?\]/g)) {
    const have = node.attrs[key];
    if (have === undefined || (op === '=' ? have !== value : !have.includes(value))) return false;
  }
  return true;
}
function matches(node, selector) {
  return selector.split(',').some(one => {
    const parts = one.trim().split(/\s*>\s*|\s+/);
    if (!compound(node, parts.pop())) return false;
    let up = node.parentNode;
    while (parts.length && up) {
      if (compound(up, parts.at(-1))) parts.pop();
      up = up.parentNode;
    }
    return !parts.length;
  });
}

class Node {
  constructor(tag, doc, attrs = {}) {
    this.tagName = tag; this.doc = doc; this.attrs = { ...attrs }; this.children = []; this.style = {};
    this.listeners = {}; this.parentNode = null; this.hidden = false; this.value = ''; this.className = '';
    this._text = ''; this.classList = { contains: () => false };
  }
  set textContent(v) { this.children = []; this._text = String(v); }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  set innerHTML(_) { throw new Error('innerHTML must not be used'); }
  get isConnected() { return this.tagName === 'html' || !!(this.parentNode && this.parentNode.isConnected); }
  get parentElement() { return this.parentNode; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  append(...c) { c.forEach(x => this.appendChild(x)); }
  replaceChildren(...c) { this.children = []; this._text = ''; this.append(...c); }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(x => x !== this);
    this.parentNode = null;
  }
  attachShadow() {
    this.shadow = new Node('#shadow', this.doc);
    this.shadow.parentNode = this; this.doc.shadows.push(this.shadow);
    return this.shadow;
  }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  contains(n) { while (n && n !== this) n = n.parentNode; return !!n; }
  closest(selector) { let n = this; while (n && !matches(n, selector)) n = n.parentNode; return n; }
  all() { return this.children.flatMap(c => [c, ...c.all()]); }
  querySelectorAll(selector) { return this.all().filter(n => matches(n, selector)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  getBoundingClientRect() { return { top: 700, left: 400, width: 600, height: 40 }; }
  dispatchEvent(event) { this.onDispatch?.(event); return !event.defaultPrevented; }
  focus() {
    let n = this;
    while (n.parentNode && n.tagName !== '#shadow') n = n.parentNode;
    if (n.tagName === '#shadow') { n.activeElement = this; this.doc.activeElement = n.parentNode; }
    else this.doc.activeElement = this;
  }
  showModal() {}
  close() {}
}

function page({ on = true, lang = 'en', origin = 'https://web.whatsapp.com', dark = false, scripts = [source], data } = {}) {
  const doc = { shadows: [], activeElement: null };
  const node = (tag, attrs, ...children) => { const n = new Node(tag, doc, attrs); n.append(...children); return n; };
  const editable = () => node('div', { contenteditable: 'true' });
  const composer = editable(), search = editable(), caption = editable();
  const icon = node('span', { 'data-icon': 'wds-ic-send-filled' });
  const send = node('button', {}, icon);
  const mic = node('button', {}, node('span', { 'data-icon': 'ptt' }));
  const title = node('title', {});
  title.textContent = 'wds-ic-send-filled';
  const mediaSend = node('div', { role: 'button' }, node('svg', {}, title));
  const mediaClose = node('div', { role: 'button' }, node('span', { 'data-icon': 'x' }));
  const footer = node('footer', {}, composer, send, mic);
  const app = node('div', { id: 'app' },
    node('div', { id: 'side' }, search, node('div', { id: 'pane-side' })),
    node('div', { id: 'main' }, footer),
    node('div', {}, mediaClose, node('div', {}, caption), node('div', {}, mediaSend)));
  const body = node('body', {}, app), html = node('html', {}, body);
  if (dark) body.classList = { contains: c => c === 'dark' };

  const listeners = {}, timers = new Map(), observers = [];
  let clock = 0;
  let nextTimer = 1;
  Object.assign(doc, {
    body, documentElement: html,
    createElement: tag => new Node(tag, doc),
    querySelector: s => html.querySelector(s),
    querySelectorAll: s => html.querySelectorAll(s),
    execCommand: (_c, _u, value) => { composer.textContent = value; return true; },
    createRange: () => ({ selectNodeContents(n) { this.startContainer = n; }, collapse() {}, cloneRange() { return this; } }),
  });
  const selection = { rangeCount: 0, anchorNode: null, removeAllRanges() {}, addRange() {}, getRangeAt: () => null };
  const window = {
    location: { origin }, __WR_LANG: lang, __wastawWarnSensitive: on, innerHeight: 800,
    getSelection: () => selection,
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    __TAURI__: { core: { invoke: cmd => Promise.resolve(cmd === 'palette_state' ? data : null) } },
  };
  const sandbox = {
    window, document: doc, Date: { now: () => clock },
    setTimeout: (fn, ms) => { timers.set(nextTimer, { fn, ms }); return nextTimer++; },
    clearTimeout: id => timers.delete(id),
    MutationObserver: class {
      constructor(fn) { this.fn = fn; this.target = null; observers.push(this); }
      observe(target) { this.target = target; }
      disconnect() { this.target = null; }
    },
    DataTransfer: class { setData() { throw new Error('no clipboard'); } },
    getComputedStyle: () => ({ color: 'rgb(0, 0, 0)' }), matchMedia: () => ({ matches: false }),
  };
  for (const script of scripts) runInNewContext(script, sandbox);

  // Every event comes a second after the one before, unless `after` says so.
  const fire = (type, target, { after = 1000, ...extra } = {}) => {
    clock += after;
    const e = {
      type, target, defaultPrevented: false, stopped: false, ...extra,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() {},
      stopImmediatePropagation() { this.stopped = true; },
    };
    // Window capture listeners run in the order they were added.
    for (const fn of listeners[type] || []) { if (e.stopped) break; fn(e); }
    return e;
  };
  const press = (target, key = 'Enter', extra = {}, type = 'keydown') => fire(type, target, {
    key, code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, repeat: false, isComposing: false, keyCode: 0, ...extra,
  });
  const click = (target, detail = 1) => fire('click', target, { detail });
  const blur = () => fire('blur', window);
  const shown = () => doc.shadows.filter(s => s.parentNode.isConnected).flatMap(s => s.all()).filter(n => n.attrs.role === 'alert');
  return {
    window, doc, composer, search, caption, send, icon, mic, mediaSend, mediaClose, press, click, blur, shown,
    api: () => window.__wastawSensitive,
    type(field, value) {
      field.textContent = value;
      observers.filter(o => o.target === field).forEach(o => o.fn([]));
    },
    watching: () => observers.filter(o => o.target).length,
    pending: () => [...timers.values()],
    expire() { for (const [id, t] of [...timers]) { timers.delete(id); t.fn(); } },
  };
}

const held = e => e.defaultPrevented && e.stopped;
const passed = e => !e.defaultPrevented && !e.stopped;

test('only runs on WhatsApp Web, and touches no DOM until it warns', () => {
  assert.equal(page({ origin: 'https://example.com' }).window.__wastawSensitive, undefined);
  const p = page();
  p.type(p.composer, 'halo');
  assert.ok(passed(p.press(p.composer)));
  assert.equal(p.doc.shadows.length, 0);
});

test('detects NIK, NPWP, card and account numbers', () => {
  const { _detect } = page().api();
  const cases = {
    nik: [NIK, 'NIK: ' + NIK + '.', '3174 0125 0190 0001', '3174.0125.0190.0001', '31-74-01-250190-0001', '31.74.01.250190.0001',
      '3174016501900002', NIK + ' 2 lembar', 'baris satu\n' + NIK,
      '081234567890 ' + NIK, '+62 812 3456 7890 ' + NIK, '0812 3456 7890 3174 0125 0190 0001', '3174  0125  0190  0001', '3174\u20110125\u20110190\u20110001'],
    npwp: ['09.254.294.3-407.000', 'NPWP 09.254.294.3-407.000 ya', '09.254.294.3 407.000', 'npwp: 092542943407000'],
    card: ['4012888888881881', '5555 5555 5555 4444', '4012-8888-8888-1881', '378282246310005', '081234567890 4012888888881881'],
    account: ['rek 1234567890', 'No. Rek: 1234567890', 'norek 12345678', 'rekening saya 123-00-1234567-8', 'BCA 1234567890',
      '1234567890 a.n. Budi Contoh', 'transfer ke Mandiri 1234567890123', 'account number 1234567890',
      'BNI 0123456789', 'Rp1.500.000 ke BCA 1234567890', 'rek BRI 123456789012345, wa 081234567890',
      '1234567890 a/n Budi Contoh', '1234567890 a.n Budi Contoh', 'BCA 1234567000'],
  };
  for (const [kind, texts] of Object.entries(cases)) {
    for (const text of texts) assert.equal(_detect(text), kind, text);
  }
});

test('leaves ordinary numbers alone', () => {
  const { _detect } = page().api();
  for (const text of [
    '', 'halo, apa kabar', '081234567890', '0812-3456-7890', '+62 812 3456 7890', '+6281234567890',
    'hubungi 0812345678901', 'BCA sudah masuk, telepon saya di 0812 3456 7890', 'rek nanti ya, wa +62 812 3456 7890',
    '25-12-2026', 'tanggal 25/12/2026 jam 08.00', 'transfer BCA tanggal 25-12-2026',
    'Rp1.500.000', 'harga Rp 15.000.000,00 lewat BCA', 'bayar Rp15000000 ke Mandiri', 'total 1.500.000.000 di BRI',
    'nomor pesanan 1234567890', 'https://example.com/rek/3174012501900001', 'cek www.example.co.id/bca?id=4012888888881881',
    'wa.me/6281234567890', '1234567890123456', '3174013913900001', 'kode 123456 dari BCA',
    'transfer BCA 15000000', 'BCA 1500000000', 'BCA 20261225', 'Program mandiri 2025 2026',
    'IMEI 356938035643809', 'resi 8991234567890', '0812 3456 7890 25',
  ]) assert.equal(_detect(text), null, text);
});

test('the first Enter is held, a second fresh one passes', () => {
  const p = page();
  p.type(p.composer, SECRET);
  assert.ok(held(p.press(p.composer)));
  assert.equal(p.shown().length, 1);
  assert.ok(p.press(p.composer, 'Enter', {}, 'keypress').stopped);
  assert.ok(p.press(p.composer, 'Enter', {}, 'keyup').stopped);
  assert.ok(passed(p.press(p.composer)));
  assert.equal(p.shown().length, 0);
  assert.equal(p.watching(), 0);
  assert.equal(p.pending().length, 0);
  assert.ok(held(p.press(p.composer)), 'the same text later is checked again');
});

test('a second Enter before the warning can be read is held too', () => {
  const p = page();
  p.type(p.composer, SECRET);
  p.press(p.composer);
  assert.ok(held(p.press(p.composer, 'Enter', { after: 200 })));
  assert.equal(p.shown().length, 1);
  assert.ok(passed(p.press(p.composer, 'Enter', { after: 400 })));
});

test('a key released in another window leaves no key swallowed', () => {
  for (const leave of [p => p.blur(), p => p.press(p.search, 'a')]) {
    const p = page();
    p.type(p.composer, SECRET);
    p.press(p.composer);
    leave(p);
    assert.ok(passed(p.press(p.search, ' ', {}, 'keypress')));
    assert.ok(passed(p.press(p.search, ' ', {}, 'keyup')));
  }
});

test('holding Space on the send button to confirm still sends', () => {
  const p = page();
  p.type(p.composer, SECRET);
  p.press(p.send, ' ');
  p.press(p.send, ' ', {}, 'keyup');
  assert.ok(passed(p.press(p.send, ' ')));
  assert.ok(passed(p.press(p.send, ' ', { repeat: true })));
  assert.ok(passed(p.press(p.send, ' ', {}, 'keyup')));
  assert.ok(passed(p.click(p.send, 0)));
});

test('a long odd text does not freeze the page', () => {
  const { _detect } = page().api();
  for (const text of ['0.'.repeat(30000), 'rp' + ' '.repeat(60000), 'a-'.repeat(30000), '1 '.repeat(30000)]) {
    const start = performance.now();
    _detect(text);
    assert.ok(performance.now() - start < 1000, text.slice(0, 6));
  }
});

test('Ctrl+Enter is held as well', () => {
  const p = page();
  p.type(p.composer, SECRET);
  assert.ok(held(p.press(p.composer, 'Enter', { ctrlKey: true })));
});

test('a held key never counts as the confirmation', () => {
  const p = page();
  p.type(p.composer, SECRET);
  p.press(p.composer);
  for (let i = 0; i < 3; i++) assert.ok(held(p.press(p.composer, 'Enter', { repeat: true })));
  assert.equal(p.shown().length, 1);
  assert.ok(passed(p.press(p.composer)));
});

test('a repeat that arrives first is blocked and confirms nothing', () => {
  const p = page();
  p.type(p.composer, SECRET);
  assert.ok(held(p.press(p.composer, 'Enter', { repeat: true })));
  assert.ok(held(p.press(p.composer)), 'the first fresh press is still held');
});

test('Shift+Enter and IME composition are left alone', () => {
  const p = page();
  p.type(p.composer, SECRET);
  for (const extra of [{ shiftKey: true }, { isComposing: true }, { keyCode: 229 }]) {
    assert.ok(passed(p.press(p.composer, 'Enter', extra)));
  }
  assert.equal(p.shown().length, 0);
});

test('changed text starts over, and the warning goes away', () => {
  const p = page();
  p.type(p.composer, SECRET);
  p.press(p.composer);
  p.type(p.composer, SECRET + ' ya');
  assert.equal(p.shown().length, 0);
  assert.ok(held(p.press(p.composer)));
  p.composer.textContent = SECRET + ' ya!'; // a change the observer has not reported yet
  assert.ok(held(p.press(p.composer)));
  assert.equal(p.shown().length, 1);
});

test('Esc and ten seconds dismiss the warning, and the next send is held again', () => {
  const p = page();
  p.type(p.composer, SECRET);
  p.press(p.composer);
  assert.ok(held(p.press(p.composer, 'Escape')), 'Esc closes the warning, not the chat');
  assert.equal(p.shown().length, 0);
  assert.ok(passed(p.press(p.composer, 'Escape')));
  p.press(p.composer);
  assert.deepEqual(p.pending().map(t => t.ms), [10000]);
  p.expire();
  assert.equal(p.shown().length, 0);
  assert.equal(p.watching(), 0);
  assert.ok(held(p.press(p.composer)));
});

test('Esc elsewhere closes the warning without being swallowed', () => {
  const p = page();
  p.type(p.composer, SECRET);
  p.press(p.composer);
  assert.ok(passed(p.press(p.search, 'Escape')));
  assert.equal(p.shown().length, 0);
});

test('switched off it touches nothing', () => {
  for (const p of [page({ on: false }), page()]) {
    if (p.window.__wastawWarnSensitive) p.api().set(false);
    p.type(p.composer, SECRET);
    for (const e of [p.press(p.composer), p.press(p.composer, 'Enter', { repeat: true }), p.click(p.icon)]) assert.ok(passed(e));
    assert.equal(p.doc.shadows.length, 0);
    p.api().set(true);
    assert.ok(held(p.press(p.composer)));
    p.api().set(false);
    assert.equal(p.shown().length, 0, 'turning it off removes the warning');
  }
});

test('the send button is treated like Enter', () => {
  const p = page();
  p.type(p.composer, SECRET);
  assert.ok(held(p.click(p.icon)));
  assert.equal(p.shown().length, 1);
  assert.ok(passed(p.click(p.send)));
  assert.ok(held(p.press(p.composer)));
  assert.ok(passed(p.click(p.send)), 'Enter then the button');
  assert.ok(held(p.click(p.send)));
  assert.ok(passed(p.press(p.composer)), 'the button then Enter');
});

test('a double click is one press', () => {
  const p = page();
  p.type(p.composer, SECRET);
  assert.ok(held(p.click(p.send, 1)));
  assert.ok(held(p.click(p.send, 2)));
  assert.ok(passed(p.click(p.send, 1)));
});

test('other buttons and other fields are not touched', () => {
  const p = page();
  p.type(p.composer, SECRET);
  p.type(p.caption, SECRET);
  p.type(p.search, SECRET);
  for (const e of [p.click(p.mic), p.click(p.mediaClose), p.click(p.composer), p.press(p.mic), p.press(p.search)]) assert.ok(passed(e));
  assert.equal(p.doc.shadows.length, 0);
});

test('a media caption is checked on Enter and on its send button', () => {
  const p = page();
  p.type(p.caption, SECRET);
  assert.ok(held(p.press(p.caption)));
  assert.ok(passed(p.press(p.caption)));
  assert.ok(held(p.click(p.mediaSend)));
  assert.ok(passed(p.click(p.mediaSend)));
});

test('the send button worked from the keyboard is held once, not twice', () => {
  for (const [button, field] of [['send', 'composer'], ['mediaSend', 'caption']]) {
    const p = page();
    p.type(p[field], SECRET);
    assert.ok(held(p.press(p[button])), button);
    assert.ok(held(p.press(p[button], 'Enter', { repeat: true })), button);
    assert.ok(passed(p.press(p[button])), button);
    assert.ok(passed(p.click(p[button], 0)), 'the click that follows the confirming key: ' + button);
    assert.ok(held(p.press(p[button], ' ')), button);
  }
});

test('the warning names the kind, never the number, in six languages', () => {
  const messages = new Set();
  for (const lang of ['pt-BR', 'en', 'es', 'ar', 'id', 'tr']) {
    const p = page({ lang });
    p.composer.focus();
    const seen = [];
    for (const text of [SECRET, '09.254.294.3-407.000', '4012888888881881', 'rek 1234567890']) {
      p.type(p.composer, text);
      p.press(p.composer);
      const [alert] = p.shown();
      seen.push(alert.textContent);
      assert.ok(!alert.textContent.includes('undefined'), lang);
      assert.ok(!/\d{4}/.test(alert.textContent), lang);
      assert.equal(alert.attrs.dir, lang === 'ar' ? 'rtl' : 'ltr');
      assert.equal(p.doc.activeElement, p.composer, 'the composer keeps the focus');
      const root = p.doc.shadows.at(-1);
      assert.equal(root.all().filter(n => n.tagName === 'button').length, 0, 'there is no send button');
    }
    assert.equal(new Set(seen).size, 4, lang);
    seen.forEach(m => messages.add(m));
  }
  assert.equal(messages.size, 24);
});

test('the warning follows the WhatsApp theme', () => {
  for (const dark of [false, true]) {
    const p = page({ dark });
    p.type(p.composer, SECRET);
    p.press(p.composer);
    assert.equal(p.doc.shadows[0].parentNode.attrs['data-theme'], dark ? 'dark' : 'light');
  }
});

test('next to the palette, in either order: the palette keeps its keys and the filled reply is checked', async () => {
  const data = { accounts: [], modes: [], active_mode: null, replies: [{ id: 'r', title: 'Dados', text: SECRET }] };
  for (const scripts of [[source, paletteSource], [paletteSource, source]]) {
    const p = page({ scripts, data });
    p.composer.focus();
    p.window.__wastawPalette.open();
    await flush();
    const host = p.doc.shadows[0].parentNode;
    assert.ok(p.press(host).stopped, 'the palette takes the Enter');
    assert.equal(p.composer.textContent, SECRET);
    assert.equal(p.shown().length, 0);
    assert.ok(held(p.press(p.composer, 'Enter', { repeat: true })), 'the key still held sends nothing');
    p.press(p.composer, 'Enter', {}, 'keyup');
    assert.ok(held(p.press(p.composer)), 'the first own Enter is checked');
    assert.equal(p.shown().length, 1);
    assert.ok(passed(p.press(p.composer)));
  }
});
