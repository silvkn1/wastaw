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
      id, children: [], attrs: {}, style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } }, parentElement: null,
      setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; },
      appendChild(c) { c.parentElement = this; this.children.push(c); return c; },
      remove() { this.parentElement.children = this.parentElement.children.filter(c => c !== this); },
      contains(o) { for (; o; o = o.parentElement) if (o === this) return true; return false; },
      getBoundingClientRect: () => ({ width: 380, left: n.left ?? 0, right: n.right ?? 0 }),
    };
    children.forEach(c => n.appendChild(c));
    return n;
  };
  const list = node('side'), main = node('main');
  h.left = node('left', list); h.right = node('right', main);
  h.html = node('html', node('app', node('rail'), h.left, h.right));
  h.right.left = 440; h.right.right = 1200;
  const find = (n, id) => (n.id === id ? n : n.children.reduce((r, c) => r || find(c, id), null));
  const document = {
    documentElement: h.html, createElement: tag => node(tag),
    getElementById: id => (id === 'main' && !h.chat ? null : find(h.html, id)),
  };
  const window = { __WR_LANG: lang, location: { origin: 'https://web.whatsapp.com' }, addEventListener: (ev, fn) => { h.listeners[ev] = fn; }, __whatrustSidebarResize: { sync() { h.synced = !h.on(); } } };
  runInNewContext(source, { window, document, getComputedStyle: () => ({ direction: 'ltr' }), navigator: { platform: 'Win32' }, setInterval: fn => { h.tick = fn; return 1; }, clearInterval() { h.tick = null; }, setTimeout() {}, clearTimeout() {} });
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
  assert.equal(h.synced, true, 'a dragged width comes back at once');
  assert.ok(!h.on() && !h.toast() && !('data-wr-focus-side' in h.left.attrs) && !('data-wr-focus-main' in h.right.attrs));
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
