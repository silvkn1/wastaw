// Run with: node --test src-tauri/resources/page-text.test.mjs
// Every text Wastaw puts on the WhatsApp page exists in all six languages.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8');
const LANGS = ['pt-BR', 'en', 'tr', 'id', 'es', 'ar'];
const INLINE = ['bridge.js', 'integration.js', 'privacy.js', 'sidebar-resize.js'];
const TABLES = ['palette.js', 'sensitive.js', 'health.js'];
const OTHERS = ['media.js', 'send-animation.js', 'upsell.js', 'glass.js', 'tint.js', 'suppress-web-notification-sounds.js'];
const STRING = /^\s*("(?:[^"\\\n]|\\.)*")\s*/;

// The string arguments of every L(...) call, apart from the definition.
function calls(source) {
  const found = [];
  for (const m of source.matchAll(/(?<![\w.$]|function )L\(/g)) {
    let rest = source.slice(m.index + 2);
    const args = [];
    for (let s = STRING.exec(rest); s; s = STRING.exec(rest)) {
      args.push(JSON.parse(s[1]));
      rest = rest.slice(s[0].length);
      if (rest[0] !== ',') break;
      rest = rest.slice(1);
    }
    found.push({ args, closed: rest[0] === ')', at: source.slice(0, m.index).split('\n').length });
  }
  return found;
}

for (const file of INLINE) {
  test(`${file}: every L() call has all six languages`, () => {
    const all = calls(read(file));
    assert.ok(all.length > 0);
    const bad = all.filter(c => !c.closed || c.args.length !== 6 || c.args.some(a => !a.trim()));
    assert.deepEqual(bad.map(c => `line ${c.at}: ${c.args[0]}`), []);
  });

  test(`${file}: L() picks the page's language and falls back to Portuguese`, () => {
    const fn = /function L\(pt[\s\S]*?\n?\s*\}(?=\r?\n)/.exec(read(file));
    assert.ok(fn);
    for (const [lang, want] of [['pt-BR', 'pt'], ['en', 'en'], ['tr', 'tr'], ['id', 'id'], ['es', 'es'], ['ar', 'ar'], [undefined, 'pt'], ['xx', 'pt']]) {
      const got = runInNewContext(`${fn[0]}; L("pt","en","tr","id","es","ar")`, { window: { __WR_LANG: lang } });
      assert.equal(got, want, String(lang));
    }
  });
}

for (const file of TABLES) {
  test(`${file}: the text table has the same keys in all six languages`, () => {
    const source = read(file);
    const start = source.indexOf('var TEXT = {');
    const end = /\r?\n  \};/.exec(source.slice(start));
    assert.ok(start >= 0 && end);
    const table = runInNewContext(`(${source.slice(start + 'var TEXT = '.length, start + end.index + end[0].length - 1)})`);
    assert.deepEqual(Object.keys(table).sort(), [...LANGS].sort());
    for (const lang of LANGS) {
      assert.deepEqual(Object.keys(table[lang]).sort(), Object.keys(table['pt-BR']).sort(), lang);
      assert.ok(Object.values(table[lang]).every(v => String(v).trim()), lang);
    }
  });
}

test('no page script writes a sentence that skips translation', () => {
  const direct = /(?:textContent|innerText|\.title|\.placeholder|\balt)\s*=\s*(["'`])[^"'`\n]*\p{L}{3}|setAttribute\(\s*["'](?:aria-label|title|placeholder|alt)["']\s*,\s*["'`][^"'`\n]*\p{L}{3}|\b(?:button|nativeNotify|toast)\(\s*["'`](?!Wastaw["'`])[^"'`\n]*\p{L}{3}/gu;
  const left = [];
  for (const file of [...INLINE, ...TABLES, ...OTHERS]) {
    for (const m of read(file).matchAll(direct)) {
      // element tags and the product's own names are not sentences
      if (/["'`](button|WhatsApp|Wastaw)["'`]?$/.test(m[0])) continue;
      left.push(`${file}: ${m[0]}`);
    }
  }
  assert.deepEqual(left, []);
});
