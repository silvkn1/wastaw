// Run with: node --test src-tauri/resources/health.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const source = readFileSync(new URL('./health.js', import.meta.url), 'utf8');

function harness({ lang = 'id', rows = 5, pane = true, width = 1200, height = 800, hidden = false,
  broken = { controls: false, sidebar: false, blur: false }, origin = 'https://web.whatsapp.com', shown = false, paneWidth = 400 } = {}) {
  const h = { rows, pane, hidden, broken, logs: [], timers: [], listeners: {}, stored: new Map(shown ? [['wastaw.health.shown', '1']] : []) };
  const node = tag => ({
    tag, children: [], attrs: {}, style: {}, textContent: '', listeners: {}, parentNode: null,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    addEventListener(ev, fn) { this.listeners[ev] = fn; },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    append(...c) { c.forEach(x => this.appendChild(x)); },
    attachShadow() { this.shadow = node('#shadow'); return this.shadow; },
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(x => x !== this); this.parentNode = null; },
  });
  const html = node('html');
  const paneNode = { getBoundingClientRect: () => ({ width: paneWidth, height: 700 }), querySelectorAll: () => Array(h.rows).fill({}) };
  const document = {
    documentElement: html, body: node('body'),
    get visibilityState() { return h.hidden ? 'hidden' : 'visible'; },
    createElement: node,
    getElementById: id => (id === 'pane-side' && h.pane ? paneNode : null),
    addEventListener(ev, fn) { h.listeners[ev] = fn; },
    removeEventListener(ev) { delete h.listeners[ev]; },
  };
  const probe = name => ({ broken: () => h.broken[name] });
  const window = {
    __WR_LANG: lang, location: { origin }, innerWidth: width, innerHeight: height,
    __wastawControls: probe('controls'), __whatrustSidebarResize: probe('sidebar'), __whatrustPrivacy: probe('blur'),
    __TAURI__: { core: { invoke: (cmd, args) => { h.logs.push([cmd, args]); return Promise.resolve(); } } },
    sessionStorage: { getItem: k => h.stored.get(k) ?? null, setItem: (k, v) => h.stored.set(k, v) },
  };
  runInNewContext(source, { window, document, sessionStorage: window.sessionStorage, setTimeout: (fn, ms) => { h.timers.push({ fn, ms }); return h.timers.length; }, clearTimeout() {} });
  h.window = window; h.document = document; h.html = html;
  h.step = () => { const t = h.timers.shift(); if (!t) return false; t.fn(); return t.ms; };
  h.run = () => { let n = 0; while (h.step() !== false) assert.ok(++n < 200, 'the checks never stop'); return n; };
  h.banner = () => html.children.find(c => c.attrs['data-whatrust'] === 'health');
  h.text = () => h.banner()?.shadow.children.flatMap(function walk(c) { return [c, ...c.children.flatMap(walk)]; }).find(c => c.tag === 'span')?.textContent;
  return h;
}
const all = v => ({ controls: v, sidebar: v, blur: v });

test('one miss says nothing; two spaced misses name the feature once, with a close button', () => {
  const h = harness({ broken: { controls: true, sidebar: false, blur: null } });
  h.step();
  assert.equal(h.banner(), undefined);
  assert.ok(h.timers[0].ms >= 20000, 'the second check must come much later');
  h.run();
  assert.equal(h.text(), 'Sebagian fitur Wastaw mungkin tidak bekerja: pemilih akun. WhatsApp Web kemungkinan berubah.');
  assert.deepEqual(JSON.parse(JSON.stringify(h.logs)), [['dlog', { msg: 'health: anchor missing for controls' }]]);
  const close = h.banner().shadow.children.flatMap(c => [c, ...c.children]).find(c => c.tag === 'button');
  assert.equal(close.attrs['aria-label'], 'Tutup pemberitahuan');
  close.listeners.click();
  assert.equal(h.banner(), undefined);
});

test('a chat list too narrow for the account switcher is not reported for it', () => {
  // integration.js only mounts in a header at least 260px wide.
  const narrow = harness({ paneWidth: 240, broken: { controls: true, sidebar: false, blur: false } });
  narrow.run();
  assert.equal(narrow.banner(), undefined);
  const other = harness({ paneWidth: 240, broken: all(true) });
  other.run();
  assert.doesNotMatch(other.text(), /pemilih akun/);
  const wide = harness({ paneWidth: 260, broken: { controls: true, sidebar: false, blur: false } });
  wide.run();
  assert.match(wide.text(), /pemilih akun/);
});

test('only what is missing at both checks is named', () => {
  const h = harness({ broken: { controls: true, sidebar: true, blur: false } });
  h.step();
  h.broken.sidebar = false;
  h.broken.blur = true;
  h.run();
  assert.match(h.text(), /: pemilih akun\. /);
  const gone = harness({ broken: all(true) });
  gone.step();
  Object.assign(gone.broken, all(false));
  gone.run();
  assert.equal(gone.banner(), undefined);
});

for (const [name, options] of [
  ['the QR screen or a page still loading', { pane: false }],
  ['a chat list without rows yet', { rows: 0 }],
  ['an account with hardly any chats', { rows: 2 }],
  ['a narrow window', { width: 700 }],
  ['a low window', { height: 400 }],
]) {
  test(`nothing is said on ${name}, and the checks stop`, () => {
    const h = harness({ ...options, broken: all(true) });
    const checks = h.run();
    assert.ok(checks <= 60, String(checks));
    assert.equal(h.banner(), undefined);
    assert.deepEqual(h.logs, []);
  });
}

test('a hidden window is not checked and not polled; checks resume when it is shown', () => {
  const h = harness({ hidden: true, broken: all(true) });
  h.run();
  assert.equal(h.banner(), undefined);
  assert.equal(h.timers.length, 0);
  h.hidden = false;
  h.listeners.visibilitychange();
  h.run();
  assert.ok(h.banner());
});

test('a feature that is off, or whose probe throws, is never named', () => {
  const h = harness({ broken: all(null) });
  h.window.__wastawControls.broken = () => { throw new Error('x'); };
  delete h.window.__whatrustSidebarResize;
  h.run();
  assert.equal(h.banner(), undefined);
});

test('a healthy page is checked once and then left alone', () => {
  assert.equal(harness().run(), 1);
});

test('once per session, and only on WhatsApp Web', () => {
  const h = harness({ shown: true, broken: all(true) });
  h.run();
  assert.equal(h.banner(), undefined);
  const first = harness({ broken: all(true) });
  first.run();
  assert.equal(first.stored.get('wastaw.health.shown'), '1');
  assert.equal(harness({ origin: 'https://example.com', broken: all(true) }).timers.length, 0);
});

test('the notice never claims a feature was switched off, and the script stays light', () => {
  assert.doesNotMatch(source, /disabled|dimatikan|desativad/i);
  assert.doesNotMatch(source, /MutationObserver|setInterval|innerText|textContent\s*\)|\.textContent\.trim/);
});

// The probes belong to the features, so their selectors stay in one place.
test('privacy blur reports a chat list whose previews it no longer finds', () => {
  const privacy = readFileSync(new URL('./privacy.js', import.meta.url), 'utf8');
  const run = (saved, matches) => {
    const window = { addEventListener() {}, __WR_LANG: 'en', location: { origin: 'https://web.whatsapp.com' } };
    const style = { setAttribute() {} };
    const document = {
      documentElement: { setAttribute() {}, removeAttribute() {}, appendChild() {} }, head: { appendChild() {} }, body: null,
      createElement: () => ({ ...style }), addEventListener() {}, querySelector: q => (matches.includes(q) ? {} : null),
    };
    runInNewContext(privacy, { window, document, localStorage: { getItem: () => saved, setItem() {} }, setTimeout: () => 0, clearTimeout() {} });
    return window.__whatrustPrivacy.broken();
  };
  assert.equal(run(null, []), null, 'blur off');
  assert.equal(run(JSON.stringify({ on: true }), []), true);
  assert.equal(run(JSON.stringify({ on: true }), ['div._ak8k']), false);
  assert.equal(run(JSON.stringify({ on: true, g: { preview: { on: false } } }), []), null);
});

test('account controls report only when they should be there and never were', () => {
  const src = readFileSync(new URL('./integration.js', import.meta.url), 'utf8');
  const run = (flags, state) => {
    const element = () => ({ setAttribute() {}, appendChild() {} });
    const window = { __WHATRUST_WINDOWS__: true, addEventListener() {}, ...flags };
    const document = { body: null, documentElement: element(), addEventListener() {}, createElement: element, getElementById: () => null };
    runInNewContext(src, { window, document, location: { origin: 'https://web.whatsapp.com' }, setTimeout: () => 0 });
    if (state) window.__whatrustState(state);
    return window.__wastawControls.broken();
  };
  const state = { accounts: [], current_id: '' };
  assert.equal(run({}, null), null, 'the state is not known yet');
  assert.equal(run({}, state), true);
  assert.equal(run({}, { ...state, tabs: true }), null, 'the window has its own tabs');
  assert.equal(run({ __WHATRUST_NO_OVERLAY: true }, state), null);
});

test('the script is injected after the features it asks', () => {
  const rs = readFileSync(new URL('../src/window.rs', import.meta.url), 'utf8');
  assert.ok(rs.indexOf('resources/health.js') > rs.indexOf('initialization_script(if crate::settings::load($app).hide_app_banner'));
});
