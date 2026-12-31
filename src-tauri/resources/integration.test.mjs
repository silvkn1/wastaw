// Run with: node --test src-tauri/resources/integration.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const source = readFileSync(new URL('./integration.js', import.meta.url), 'utf8');

class Node {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.attrs = {}; this.dataset = {}; this.style = {};
    this.textContent = ''; this.hidden = false; this.parentNode = null; this.className = '';
  }
  get isConnected() { return !!this.parentNode; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  appendChild(c) { c.remove?.(); c.parentNode = this; this.children.push(c); return c; }
  append(...c) { c.forEach(x => this.appendChild(x)); }
  prepend(c) { c.parentNode = this; this.children.unshift(c); }
  replaceChildren(...c) { this.children = []; this.append(...c); }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(x => x !== this);
    this.parentNode = null;
  }
  addEventListener() {}
  attachShadow() { this.shadow = new Node('#shadow'); this.shadow.host = this; return this.shadow; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  closest(q) { return q.split(',').includes(this.tagName) ? this : this.parentNode?.closest?.(q) ?? null; }
  contains(n) { return n === this || this.all().includes(n); }
  // The size of the account switcher, which its own style gives it in a browser.
  getBoundingClientRect() { return { left: 500, top: 10, width: 84, height: 40, right: 584, bottom: 50 }; }
  focus() {}
  all() { return this.children.flatMap(c => [c, ...c.all(), ...(c.shadow ? c.shadow.all() : [])]); }
}

function harness({ noOverlay = false, privacy = true, calls = [], timers = [], header = null, page = {}, observers = [] } = {}) {
  const html = new Node('html'), body = new Node('body');
  html.appendChild(body);
  const created = [];
  const forced = [];
  const document = {
    documentElement: html, body,
    createElement: tag => { const n = new Node(tag); created.push(n); return n; },
    createElementNS: (_, tag) => new Node(tag),
    getElementById: () => null, querySelector: q => (page.qr && q.startsWith('canvas') ? {} : null), querySelectorAll: q => (header && q.startsWith('#app header') ? [header] : []),
    addEventListener() {},
  };
  if (header) body.appendChild(header);
  const window = {
    __WHATRUST_WINDOWS__: true, __WHATRUST_NO_OVERLAY: noOverlay, __WR_LANG: 'en',
    addEventListener() {},
    __TAURI__: { core: { invoke: (...call) => { calls.push(call); return Promise.resolve(null); } } },
    __whatrustPrivacy: privacy ? { force: (key, on) => forced.push([key, on]) } : undefined,
  };
  runInNewContext(source, {
    window, document, location: { origin: 'https://web.whatsapp.com' },
    MutationObserver: class { constructor(cb) { observers.push(cb); } observe() {} takeRecords() {} disconnect() {} },
    matchMedia: () => ({ matches: false }), getComputedStyle: () => (header ? { display: 'flex', flexDirection: 'row' } : {}),
    setTimeout: fn => { timers.push(fn); return 0; }, setInterval: () => 0, innerWidth: 1000, innerHeight: 800,
  });
  const stripe = () => html.children.find(c => c.attrs['data-whatrust'] === 'accent');
  const dots = () => created.filter(c => c.className === 'dot' && !c.hidden && c.style.background);
  return { window, html, created, forced, stripe, dots };
}

const state = (extra = {}, color = '#1daa61') => ({
  current_id: 'a', native_notifications: false, notifications_locked: false, locked_notice: false,
  blur: { key: 'none:0:false', on: false },
  accounts: [{ id: 'a', name: 'Work', unread: 0, color }, { id: 'b', name: 'Home', unread: 0, color: null }],
  ...extra,
});

test('the state hands the locked-notice option and the blur to the page', () => {
  const h = harness();
  h.window.__whatrustState(state({ locked_notice: true, blur: { key: 's-1:1:true', on: true } }));
  assert.equal(h.window.__whatrustLockedNotice, true);
  assert.deepEqual(h.forced, [['s-1:1:true', true]]);
  h.window.__whatrustState(state());
  assert.equal(h.window.__whatrustLockedNotice, false);
});

test('a state without blur, or a page without privacy.js, does not throw', () => {
  const h = harness({ privacy: false });
  assert.doesNotThrow(() => h.window.__whatrustState(state()));
  assert.doesNotThrow(() => h.window.__whatrustState(state({ blur: undefined })));
});

test('an account colour draws a dot on the button and in the list', () => {
  const h = harness();
  h.window.__whatrustState(state());
  const dots = h.dots();
  assert.ok(dots.length >= 2, 'button and list entry');
  assert.ok(dots.every(d => d.style.background === '#1daa61'));
});

test('a colour that is not #rrggbb is never put into a style', () => {
  const h = harness();
  h.window.__whatrustState(state({}, 'red;}body{display:none'));
  assert.equal(h.dots().length, 0);
  assert.equal(h.stripe(), undefined);
});

test('the current account colour draws a 3px stripe that takes no clicks', () => {
  const h = harness();
  h.window.__whatrustState(state());
  const css = h.stripe().style.cssText;
  assert.match(css, /position:fixed/);
  assert.match(css, /inset-inline-start:0/);
  assert.match(css, /width:3px/);
  assert.match(css, /pointer-events:none/);
  assert.equal(h.stripe().style.background, '#1daa61');
  h.window.__whatrustState(state({ current_id: 'b' }));
  assert.equal(h.stripe(), undefined);
});

test('no stripe when page overlays are off', () => {
  const h = harness({ noOverlay: true });
  h.window.__whatrustState(state());
  assert.equal(h.stripe(), undefined);
});

test('the state hands the glass style to glass.js', () => {
  const h = harness();
  const calls = [];
  h.window.__wastawGlass = on => calls.push(on);
  h.window.__whatrustState(state({ glass: true }));
  h.window.__whatrustState(state());
  h.window.__whatrustState(state({ glass: false }));
  assert.deepEqual(calls, [true, false]);
  delete h.window.__wastawGlass;
  assert.doesNotThrow(() => h.window.__whatrustState(state({ glass: true })));
});

test('the state hands the colour theme to tint.js', () => {
  const h = harness();
  const names = [];
  h.window.__wastawTint = name => names.push(name);
  h.window.__whatrustState(state({ tint: 'blue' }));
  h.window.__whatrustState(state());
  h.window.__whatrustState(state({ tint: 'green' }));
  assert.deepEqual(names, ['blue', 'green']);
  delete h.window.__wastawTint;
  assert.doesNotThrow(() => h.window.__whatrustState(state({ tint: 'blue' })));
});

test('the switcher leaves the page while the accounts are tabs, and comes back', () => {
  const calls = [], timers = [];
  const header = new Node('header');
  header.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 60, right: 600, bottom: 60 });
  header.querySelector = () => ({});
  const h = harness({ calls, timers, header });
  const controls = () => header.children.filter(n => n.id === '__whatrust_controls').length;
  const show = tabs => {
    h.window.__whatrustState(state({ tabs }));
    timers.splice(0).forEach(fn => fn());
    return [controls(), calls.filter(c => c[0] === 'report_integration').pop()?.[1].mounted];
  };
  assert.deepEqual(show(false), [1, true]);
  // Still reported as mounted: otherwise the window adds its fallback menu too.
  assert.deepEqual(show(true), [0, true]);
  assert.deepEqual(show(false), [1, true]);
});

test('the login screen counts as loaded for the other accounts, and only for them', () => {
  const calls = [], timers = [], page = {}, observers = [];
  const h = harness({ calls, timers, page, observers });
  h.window.__whatrustState(state({ tabs: true }));
  const report = () => {
    observers[0]([{ target: null }]);
    timers.splice(0).forEach(fn => fn());
    const last = calls.filter(c => c[0] === 'report_integration').pop()[1];
    return [last.loaded, last.ready];
  };
  assert.deepEqual(report(), [false, false]);
  page.qr = true;
  assert.deepEqual(report(), [false, true]);
});

test('with tabs, the header is measured once, and again when it was replaced', () => {
  const calls = [], timers = [], observers = [];
  const header = new Node('header');
  let measured = 0;
  header.getBoundingClientRect = () => { measured++; return { left: 0, top: 0, width: 600, height: 60, right: 600, bottom: 60 }; };
  header.querySelector = () => ({});
  const h = harness({ calls, timers, header, observers });
  h.window.__whatrustState(state({ tabs: true }));
  const pass = () => { observers[0]([{ target: null }]); timers.splice(0).forEach(fn => fn()); };
  pass();
  measured = 0;
  pass(); pass();
  assert.equal(measured, 0);
  header.remove();
  pass();
  assert.ok(measured > 0);
});

test('focus mode neither removes the switcher nor reports it as gone', () => {
  const calls = [], timers = [], observers = [];
  const header = new Node('header');
  let width = 600, focus = false;
  header.getBoundingClientRect = () => ({ left: 0, top: 0, width, height: 60, right: width, bottom: 60 });
  header.querySelector = () => ({});
  const h = harness({ calls, timers, header, observers });
  h.window.__wastawFocus = { active: () => focus };
  h.window.__whatrustState(state());
  const pass = () => {
    for (let i = 0; i < 6; i++) { observers[0]([{ target: null }]); timers.splice(0).forEach(fn => fn()); }
    return [header.children.filter(n => n.id === '__whatrust_controls').length, calls.filter(c => c[0] === 'report_integration').pop()[1].mounted];
  };
  assert.deepEqual(pass(), [1, true]);
  focus = true;
  width = 0; // no longer a place for the controls, as with a hidden header
  assert.deepEqual(pass(), [1, true]);
  focus = false;
  assert.deepEqual(pass(), [0, false]);
});
