// Run with: node --test src-tauri/resources/idle.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const source = readFileSync(new URL('./idle.js', import.meta.url), 'utf8');
const flush = () => new Promise(r => setTimeout(r, 0));
const box = text => ({ textContent: text, isContentEditable: true, hasAttribute: () => true });
const field = value => ({ value, hasAttribute: () => false });

// `open` is the chat on screen: its name and what its message box holds.
function page({ open = { name: 'Ana', text: '' }, pane = true, chat = true, footer = true, fields = [], titles = [], icon = false, dialog = false, onLine = true, stream } = {}) {
  const listeners = {};
  const document = {
    getElementById: id => id === 'pane-side' ? (pane ? {} : null)
      : id === 'main' && chat ? { querySelector: s => s.startsWith('header') ? { textContent: open.name } : footer ? box(open.text) : null } : null,
    addEventListener: (type, fn) => { listeners[type] = fn; },
    querySelector: s => (s.includes('data-icon') ? icon : dialog) ? {} : null,
    querySelectorAll: s => s === 'svg title' ? titles.map(textContent => ({ textContent })) : fields,
  };
  const mediaDevices = { getUserMedia: async () => stream };
  const window = { location: { origin: 'https://web.whatsapp.com' }, navigator: { onLine, mediaDevices }, document, listeners };
  runInNewContext(source, { window, document, setTimeout: fn => fn() });
  return window;
}
const idle = options => page(options).__wastawIdle();

test('a quiet page may be loaded again', () => {
  assert.equal(idle(), true);
  assert.equal(idle({ chat: false }), true);
  assert.equal(idle({ fields: [box('\n'), field('')], titles: ['wds-ic-send-filled', 'msg-dblcheck'] }), true);
});

test('nothing that would be lost', () => {
  assert.equal(idle({ fields: [box('a draft')] }), false, 'draft');
  assert.equal(idle({ fields: [field('typed')] }), false, 'a field');
  assert.equal(idle({ titles: ['msg-time'] }), false, 'message on its way');
  assert.equal(idle({ titles: ['status-time'] }), false, 'on its way, in the list');
  assert.equal(idle({ icon: true }), false, 'on its way, older page');
  assert.equal(idle({ footer: false }), false, 'picture not sent yet');
  assert.equal(idle({ dialog: true }), false, 'dialog');
});

test('a draft left in another chat counts until it is sent or deleted', () => {
  const open = { name: 'Ana', text: 'hello' };
  const w = page({ open });
  w.listeners.input();
  Object.assign(open, { name: 'Budi', text: '' });
  w.listeners.click();
  assert.equal(w.__wastawIdle(), false);
  Object.assign(open, { name: 'Ana', text: '' });
  w.listeners.keydown({ key: 'Enter' });
  assert.equal(w.__wastawIdle(), true);
});

test('not while signed out, loading or offline', () => {
  assert.equal(idle({ pane: false }), false);
  assert.equal(idle({ onLine: false }), false);
});

test('not during a call, and again once it is over', async () => {
  const track = { readyState: 'live' };
  const w = page({ stream: { getTracks: () => [track] } });
  await w.navigator.mediaDevices.getUserMedia({ audio: true });
  await flush();
  assert.equal(w.__wastawIdle(), false);
  track.readyState = 'ended';
  assert.equal(w.__wastawIdle(), true);
});
