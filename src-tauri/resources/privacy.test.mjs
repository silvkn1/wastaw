// Run with: node --test src-tauri/resources/privacy.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const source = readFileSync(new URL('./privacy.js', import.meta.url), 'utf8');

// Minimal DOM: enough for privacy.js to build its style and panel.
function node(tag) {
  return {
    tag, children: [], attrs: {}, hidden: false, textContent: '', style: {},
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'hidden') this.hidden = true; },
    removeAttribute(k) { delete this.attrs[k]; },
    getAttribute(k) { return this.attrs[k]; },
    appendChild(c) { this.children.push(c); return c; },
    append(...c) { this.children.push(...c); },
    addEventListener() {},
    attachShadow() { return (this.shadow = node('#shadow')); },
  };
}

function harness({ stored = null, documentElement = true, blur } = {}) {
  const listeners = {}, docListeners = {};
  const store = new Map(stored ? [['whatrust.privacy.v2', JSON.stringify(stored)]] : []);
  const html = node('html');
  const create = tag => { const n = node(tag); n.focus = () => { document.activeElement = n; }; return n; };
  const document = {
    documentElement: documentElement ? html : null,
    body: null, head: node('head'),
    createElement: create,
    addEventListener(ev, fn) { docListeners[ev] = fn; },
  };
  const window = { addEventListener(ev, fn) { listeners[ev] = fn; }, __WR_LANG: 'en', location: { origin: 'https://web.whatsapp.com' }, __wastawBlur: blur };
  runInNewContext(source, {
    window, document,
    localStorage: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, v) },
    setTimeout: () => 0, clearTimeout() {}, console,
  });
  return { window, document, html, listeners, docListeners, store };
}

test('mask leaves notifications alone while the blur is off', () => {
  const { window } = harness();
  const r = window.__whatrustPrivacy.mask('Alice', { body: 'hi', icon: 'x' });
  assert.equal(JSON.stringify(r), JSON.stringify({ title: 'Alice', options: { body: 'hi', icon: 'x' } }));
});

test('mask hides sender, text and photo while the blur is on', () => {
  const { window } = harness();
  window.__whatrustPrivacy.toggle();
  const r = window.__whatrustPrivacy.mask('Alice', { body: 'hi', icon: 'x', tag: 't' });
  assert.equal(r.title, 'WhatsApp');
  assert.equal(r.options.body, 'New message');
  assert.equal(r.options.icon, undefined);
  assert.equal(r.options.tag, 't');
});

test('init still runs when the script starts before <html> exists (WebView2)', () => {
  const { docListeners, document, html } = harness({ documentElement: false, stored: { on: true } });
  assert.equal(typeof docListeners.DOMContentLoaded, 'function');
  document.documentElement = html; document.body = node('body');
  assert.doesNotThrow(() => docListeners.DOMContentLoaded());
});

const shown = h => h.html.attrs['data-wr-privacy'];
const savedOn = h => JSON.parse(h.store.get('whatrust.privacy.v2')).on;

test('force() blurs without saving it into the user setting', () => {
  const h = harness();
  h.window.__whatrustPrivacy.force('a', true);
  assert.equal(shown(h), 'on');
  assert.equal(savedOn(h), false);
});

test('toggle() lifts a forced blur, and the same state sent again does not restore it', () => {
  const h = harness();
  const p = h.window.__whatrustPrivacy;
  p.force('a', true);
  p.toggle();
  assert.equal(shown(h), 'off');
  p.force('a', true);
  assert.equal(shown(h), 'off');
  assert.equal(savedOn(h), false);
});

test('a new state without blur returns the user setting', () => {
  const h = harness({ stored: { on: true } });
  const p = h.window.__whatrustPrivacy;
  p.force('a', true);
  p.toggle();
  assert.equal(shown(h), 'off');
  assert.equal(savedOn(h), true);
  p.force('b', false);
  assert.equal(shown(h), 'on');
});

test('mask follows the forced blur', () => {
  const h = harness();
  const p = h.window.__whatrustPrivacy;
  p.force('a', true);
  assert.equal(p.mask('Alice', { body: 'hi' }).title, 'WhatsApp');
  p.toggle();
  assert.equal(p.mask('Alice', { body: 'hi' }).title, 'Alice');
});

test('the start-up value applies at init and counts as the last key', () => {
  const h = harness({ blur: { key: 'a', on: true } });
  h.document.body = node('body');
  h.docListeners.DOMContentLoaded();
  assert.equal(shown(h), 'on');
  h.window.__whatrustPrivacy.toggle();
  h.window.__whatrustPrivacy.force('a', true);
  assert.equal(shown(h), 'off');
  assert.equal(savedOn(h), false);
});

test('force() before <html> exists does not throw and applies at init', () => {
  const h = harness({ documentElement: false });
  assert.doesNotThrow(() => h.window.__whatrustPrivacy.force('a', true));
  h.document.documentElement = h.html; h.document.body = node('body');
  h.docListeners.DOMContentLoaded();
  assert.equal(shown(h), 'on');
});

test('the tab bar opens the panel at the top, with the keyboard in it', () => {
  const { window, html, document, listeners } = harness();
  const chat = document.activeElement = { isConnected: true, focus() { document.activeElement = this; } };
  window.__whatrustPrivacy.panel(true);
  const panel = html.children.find(n => n.shadow).shadow.children.find(n => n.attrs.class === 'panel');
  assert.equal(panel.hidden, false);
  assert.equal(panel.style.top, '10px');
  assert.equal(document.activeElement.attrs.role, 'switch');
  let stopped = 0;
  listeners.keydown({ key: 'Escape', preventDefault() { stopped++; }, stopPropagation() { stopped++; } });
  assert.equal(panel.hidden, true);
  assert.equal(stopped, 2, 'Esc does not reach WhatsApp as well');
  assert.equal(document.activeElement, chat, 'the keyboard goes back');
  window.__whatrustPrivacy.panel(true);
  window.__whatrustPrivacy.panel(true);
  assert.equal(panel.hidden, true, 'the same button closes it');
  window.__whatrustPrivacy.panel();
  assert.equal(panel.style.top, '', 'the shortcut keeps the usual corner');
});
