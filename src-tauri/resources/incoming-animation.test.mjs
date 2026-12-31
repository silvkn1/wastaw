// Run with: node --test src-tauri/resources/incoming-animation.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const source = read('./incoming-animation.js');

function load(origin = 'https://web.whatsapp.com') {
  const window = { location: { origin }, addEventListener() {}, matchMedia: () => ({ matches: false }) };
  const document = { hidden: false, addEventListener() {}, getElementById: () => null };
  runInNewContext(source, { window, document, setInterval() {}, setTimeout() {}, clearTimeout() {}, performance });
  return window.__wastawIncoming;
}

test('recognises the typing status in several languages, alone and in a group', () => {
  const { isTyping } = load();
  for (const text of ['typing…', 'typing...', 'sedang mengetik…', 'Akun Uji sedang mengetik...', 'Akun Uji is typing…', 'escribiendo…', 'digitando…', 'yazıyor...', 'يكتب…', '\u200esedang mengetik…']) {
    assert.equal(isTyping(text), true, text);
  }
});

test('other header texts are not a typing status', () => {
  const { isTyping } = load();
  for (const text of ['online', 'typing', 'terakhir dilihat hari ini pukul 10.00', 'recording audio…', 'Tim Prototyping…', 'Akun A, Akun B, Akun C…', '', 'x'.repeat(95) + ' typing…']) {
    assert.equal(isTyping(text), false, text);
  }
});

test('does nothing outside WhatsApp Web', () => assert.equal(load('https://example.com'), undefined));

test('never reads message text and never sends anything', () => {
  assert.doesNotMatch(source, /textContent|innerText|innerHTML|cloneNode|fetch\(|XMLHttpRequest|localStorage/);
});

test('only moves, scales and fades', () => {
  for (const [call] of source.matchAll(/\.animate\(\s*\[[^\]]*\]/g)) assert.doesNotMatch(call, /width|height|left|boxShadow/, call);
  assert.doesNotMatch(source, /requestAnimationFrame/);
});

test('the send animation leaves the dots where they are', () => {
  assert.match(read('./send-animation.js'), /getAttribute\("data-whatrust"\) === "typing"\) return false/);
});
