// Run with: node --test src-tauri/resources/focus.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const source = readFileSync(new URL('./focus.js', import.meta.url), 'utf8');

function harness({ lang = 'id', chat = true } = {}) {
  const h = { listeners: {}, tick: null, chat };
  const node = (id, ...children) => {
    const n = {
      id, tagName: id.toUpperCase(), children: [], attrs: {}, style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } }, parentElement: null,
      setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; }, hasAttribute(k) { return k in this.attrs; },
      appendChild(c) { c.parentElement = this; this.children.push(c); return c; },
      remove() { this.parentElement.children = this.parentElement.children.filter(c => c !== this); },
      contains(o) { for (; o; o = o.parentElement) if (o === this) return true; return false; },
      isConnected: true, matches() { return !!n.open; },
      querySelector(s) { return n.children.reduce((r, c) => r || (s.split(',').includes(c.id) ? c : c.querySelector(s)), null); },
      getBoundingClientRect: () => ({ width: n.wide ?? 380, height: 800, left: n.left ?? 0, right: n.right ?? 0 }),
    };
    children.forEach(c => n.appendChild(c));
    return n;
  };
  const list = node('side'), main = node('main');
  h.left = node('left', list); h.right = node('right', main);
  h.rail = node('rail'); h.panel = node('panel'); h.info = node('info');
  h.html = node('html', node('app', h.rail, h.panel, h.left, h.right, h.info));
  [[h.rail, 0, 64], [h.panel, 64, 440], [h.left, 64, 440], [h.right, 440, 1200], [h.info, 1200, 1500]].forEach(([n, l, r]) => { n.left = l; n.right = r; });
  const find = (n, id) => (n.id === id ? n : n.children.reduce((r, c) => r || find(c, id), null));
  // A closed panel: no size of its own, with a line where the list met the chat.
  h.line = node('div'); h.line.left = 439; h.line.right = 440; h.line.wide = 1;
  h.closed = node('div', h.line); h.closed.wide = 0; h.html.children[0].appendChild(h.closed);
  const document = {
    body: h.html,
    documentElement: h.html, createElement: tag => node(tag),
    getElementById: id => (id === 'main' && !h.chat ? null : find(h.html, id)),
  };
  h.logged = [];
  const window = { __TAURI__: { core: { invoke: (c, a) => { h.logged.push(a.msg); return Promise.resolve(); } } }, __WR_LANG: lang, location: { origin: 'https://web.whatsapp.com' }, addEventListener: (ev, fn) => { h.listeners[ev] = fn; }, __whatrustSidebarResize: { sync() { h.synced = h.on() ? 'on' : 'off'; } } };
  runInNewContext(source, { window, document, innerHeight: 800, getComputedStyle: () => ({ direction: 'ltr' }), navigator: { platform: 'Win32' }, setInterval: fn => { h.tick = fn; return 1; }, clearInterval() { h.tick = null; }, setTimeout() {}, clearTimeout() {} });
  h.press = (over = {}) => {
    const e = { code: 'KeyF', ctrlKey: true, shiftKey: true, prevented: false, preventDefault() { this.prevented = true; }, stopPropagation() {}, ...over };
    h.listeners.keydown(e);
    return e.prevented;
  };
  h.on = () => h.html.attrs['data-wr-focus'] === 'on';
  h.toast = () => h.html.children.find(c => c.attrs['data-whatrust'] === 'focus');
  return h;
}

test('the keys hide the list, say how to come back, and bring it back', () => {
  const h = harness();
  assert.equal(h.press(), true);
  assert.ok(h.on());
  assert.ok('data-wr-focus-side' in h.left.attrs && 'data-wr-focus-main' in h.right.attrs);
  assert.match(h.toast().children[0].textContent, /^Mode fokus aktif\. Tekan Ctrl\+Shift\+F/);
  h.press();
  assert.equal(h.synced, 'off', 'a dragged width comes back at once');
  assert.ok(!h.on() && !h.toast() && !('data-wr-focus-side' in h.left.attrs) && !('data-wr-focus-main' in h.right.attrs));
});

test('nothing of the list column is left standing in the chat', () => {
  const h = harness();
  h.press();
  assert.equal(h.synced, 'on', 'the handle of the divider goes at once');
  const hidden = () => [h.rail, h.panel, h.left, h.right, h.info].filter(n => 'data-wr-focus-side' in n.attrs).map(n => n.id);
  assert.deepEqual(hidden(), ['panel', 'left']);
  h.press();
  assert.deepEqual(hidden(), []);
});

test('a line of a closed panel where the list met the chat goes too, also one that comes later', () => {
  const h = harness();
  h.press();
  assert.ok('data-wr-focus-line' in h.line.attrs);
  assert.ok(!('data-wr-focus-line' in h.info.attrs) && !('data-wr-focus-line' in h.rail.attrs));
  assert.match(h.logged[0], /^focus: seam 440, hidden \d+, tall: [a-z0-9 ,-]+$/);
  const later = { ...h.line, attrs: {}, children: [] };
  h.closed.children = [later];
  for (let i = 0; i < 3; i++) h.tick();
  assert.ok('data-wr-focus-line' in later.attrs);
  // A panel opened at that place shows; its dialog is never touched.
  later.getBoundingClientRect = () => ({ width: 700, height: 800, left: 64, right: 764 });
  const dialog = { ...h.line, attrs: {}, children: [], matches: () => true };
  h.closed.children.push(dialog);
  for (let i = 0; i < 3; i++) h.tick();
  assert.ok(!('data-wr-focus-line' in later.attrs) && !('data-wr-focus-line' in dialog.attrs));
  h.press();
  assert.ok(!('data-wr-focus-line' in later.attrs) && !('data-wr-focus-line' in h.line.attrs));
  assert.equal(h.logged.length, 1);
});

test('other keys and a held key are left alone', () => {
  const h = harness();
  assert.equal(h.press({ shiftKey: false }), false);
  assert.equal(h.press({ altKey: true }), false);
  assert.equal(h.press({ code: 'KeyG' }), false);
  h.press({ repeat: true });
  assert.ok(!h.on());
});

test('without an open chat nothing is hidden, and closing it brings the list back', () => {
  const none = harness({ chat: false });
  none.press();
  assert.ok(!none.on());
  assert.match(none.toast().children[0].textContent, /^Buka sebuah chat/);
  const h = harness();
  h.press();
  h.chat = false;
  h.tick();
  assert.ok(h.on(), 'opening another chat takes a moment');
  h.tick();
  assert.ok(!h.on());
});

test('a click in the side bar brings the list back, one in the chat does not', () => {
  const h = harness();
  h.press();
  const click = (parentElement, left, right) => h.listeners.click({ isTrusted: true, target: { parentElement, closest: () => ({ getBoundingClientRect: () => ({ left, right }) }) } });
  click(h.right, 440, 1200);
  assert.ok(h.on());
  click(h.html.children[0], 1200, 1500);
  assert.ok(h.on(), 'the header of a panel beside the chat');
  click(h.html.children[0].children[0], 0, 64);
  assert.ok(!h.on());
});

test('WhatsApp keys that open something in the list column bring it back, and still reach WhatsApp', () => {
  const h = harness();
  h.press();
  assert.equal(h.press({ code: 'KeyN', altKey: true, shiftKey: false }), false);
  assert.ok(!h.on());
});
