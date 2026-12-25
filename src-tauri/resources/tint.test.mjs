// Run with: node --test src-tauri/resources/tint.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const source = read('./tint.js');
const flush = () => new Promise(r => setTimeout(r, 0));

// id: light, dark, deep, action, soft, softDark, bubble, bubbleDark, dot
const COLUMNS = ['light', 'dark', 'deep', 'action', 'soft', 'softDark', 'bubble', 'bubbleDark', 'dot'];
const TABLE = Object.fromEntries(Object.entries({
  blue: '2f8ae5 55a7f7 164a80 1a66b5 d6eaff 12314f d9ecff 173f66 3d9bf5',
  purple: 'a06be8 b993f6 512d86 7440bd eaddff 352253 ece1ff 452b6e a877f0',
  pink: 'e05594 f283b5 7f1d4b b02a68 ffdce9 4d1c33 ffe1ec 662543 ea5f9d',
  orange: 'd9731a f29a52 733905 a04d08 ffe5cf 47270c ffe8d4 5f3410 ee8127',
  slate: '768492 a3afbc 38434d 4d5965 e3e8ed 2a323a e5eaef 37424d 8594a3',
}).map(([id, row]) => [id, Object.fromEntries(row.split(' ').map((hex, i) => [COLUMNS[i], '#' + hex]))]));

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ');

// --- A small CSSOM ---
const rule = (selectorText, declarations) => ({
  selectorText,
  style: { getPropertyValue: name => (Object.hasOwn(declarations, name) ? ' ' + declarations[name] : '') },
  cssRules: [],
});
const group = (preamble, ...cssRules) => ({ cssText: `${preamble} { }`, cssRules });
const DARK_MEDIA = '@media (prefers-color-scheme: dark)';

const lightTheme = (selector = '.x-light') => rule(selector, {
  '--WDS-accent': '#1DAA61', '--WDS-accent-RGB': '29, 170, 97',
  '--WDS-accent-deemphasized': '#D9FDD3', '--WDS-accent-deemphasized-RGB': '217, 253, 211',
  '--WDS-accent-emphasized': '#15603E',
  '--WDS-components-filter-surface-selected': '#D9FDD3',
  '--WDS-content-action-emphasized': '#1B8755', '--WDS-content-action-emphasized-RGB': '27, 135, 85',
  '--WDS-content-external-link': '#1B8755',
  '--WDS-persistent-activity-indicator': '#1DAB61',
  '--WDS-persistent-always-branded': '#1DAA61',
  '--WDS-systems-bubble-surface-outgoing': '#D9FDD3', '--WDS-systems-bubble-surface-outgoing-RGB': '217, 253, 211',
  '--WDS-components-message-bubble-state-layer-outgoing': 'rgba(29, 170, 97, .12)',
  '--WDS-surface-default': '#FFFFFF',
});
const darkTheme = (selector = '.x-dark') => rule(selector, {
  '--WDS-accent': '#21C063',
  '--WDS-accent-deemphasized': '#103529',
  '--WDS-accent-emphasized': '#D9FDD3',
  '--WDS-components-filter-surface-selected': '#103529',
  '--WDS-content-action-emphasized': '#21C063',
  '--WDS-content-external-link': '#21C063',
  '--WDS-persistent-activity-indicator': '#21C063',
  '--WDS-persistent-always-branded': '#21C063',
  '--WDS-systems-bubble-surface-outgoing': '#144D37',
  '--WDS-components-message-bubble-state-layer-outgoing': 'rgba(33, 192, 99, .12)',
});

// --- A small DOM ---
function world({ origin = 'https://web.whatsapp.com', frame = false, initial, root = true, responses = {}, parsed = {} } = {}) {
  const observers = [], listeners = {}, fetched = [];
  let reads = 0;
  class Node {
    constructor(nodeName) {
      this.nodeName = nodeName; this.childNodes = []; this.parentNode = null; this.attrs = {};
      this.textContent = ''; this.rel = ''; this.sheet = null;
    }
    get nextSibling() {
      const siblings = this.parentNode?.childNodes;
      return siblings ? siblings[siblings.indexOf(this) + 1] || null : null;
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    appendChild(child) {
      child.remove();
      child.parentNode = this; this.childNodes.push(child);
      record(this, [child], []);
      return child;
    }
    remove() {
      const parent = this.parentNode;
      if (!parent) return;
      parent.childNodes = parent.childNodes.filter(n => n !== this);
      this.parentNode = null;
      record(parent, [], [this]);
    }
  }
  function record(target, addedNodes, removedNodes) {
    for (const o of observers) {
      if (!o.targets.has(target)) continue;
      if (!o.queue.length) queueMicrotask(() => { const q = o.queue.splice(0); if (q.length) o.callback(q); });
      o.queue.push({ target, addedNodes, removedNodes });
    }
  }
  class MutationObserver {
    constructor(callback) { this.callback = callback; this.targets = new Set(); this.queue = []; observers.push(this); }
    observe(target) { this.targets.add(target); }
    disconnect() { this.targets.clear(); this.queue.length = 0; }
  }

  const all = node => node.childNodes.flatMap(c => [c, ...all(c)]);
  const document = new Node('#document');
  Object.assign(document, {
    createElement: tag => new Node(tag.toUpperCase()),
    addEventListener: (type, fn) => (listeners[type] ||= []).push(fn),
  });
  Object.defineProperty(document, 'documentElement', { get: () => document.childNodes.find(n => n.nodeName === 'HTML') || null });
  Object.defineProperty(document, 'head', { get: () => document.documentElement?.childNodes.find(n => n.nodeName === 'HEAD') || null });
  Object.defineProperty(document, 'styleSheets', {
    get: () => { reads++; return all(document).map(n => n.sheet).filter(Boolean); },
  });

  function addRoot() {
    const html = document.appendChild(new Node('HTML'));
    html.appendChild(new Node('HEAD'));
  }
  if (root) addRoot();

  // A sheet on its own element; `rules === null` means the browser refuses to read it.
  function sheetNode(rules, { tag = 'STYLE', href = null } = {}) {
    const node = new Node(tag);
    if (tag === 'LINK') node.rel = 'stylesheet';
    node.sheet = {
      href, ownerNode: node,
      get cssRules() { if (rules === null) throw new Error('SecurityError'); return rules; },
    };
    return node;
  }
  const add = (rules, options) => document.head.appendChild(sheetNode(rules, options));

  const window = { location: { origin }, __WASTAW_TINT: initial };
  window.top = frame ? {} : window;
  const context = {
    window, document, MutationObserver,
    fetch: async (url, options) => {
      fetched.push([url, options]);
      if (!(url in responses)) throw new Error('offline');
      return { ok: true, status: 200, text: async () => responses[url] };
    },
    CSSStyleSheet: class { async replace(text) { return { cssRules: parsed[text] }; } },
  };
  const start = () => runInNewContext(source, context);
  const styles = () => all(document).filter(n => n.attrs['data-wastaw'] === 'tint');
  const css = () => styles()[0]?.textContent ?? '';
  // Declarations of every shadow rule for `selector`, with the wrappers around it.
  const shadows = selector => css().split('\n').filter(line => line.includes(selector + '{')).map(line => {
    const at = line.indexOf(selector + '{');
    const body = line.slice(at + selector.length + 1, line.indexOf('}', at));
    return {
      wrapper: line.slice(0, at),
      vars: Object.fromEntries(body.split(';').map(d => [d.slice(0, d.indexOf(':')), d.slice(d.indexOf(':') + 1)])),
    };
  });
  const fire = (type, target) => (listeners[type] || []).forEach(fn => fn({ type, target }));
  const tint = name => window.__wastawTint(name);
  return { window, document, Node, add, sheetNode, addRoot, start, styles, css, shadows, fire, tint, fetched, observers, reads: () => reads };
}

test('only web.whatsapp.com, and only the main frame', () => {
  for (const options of [{ origin: 'https://example.com', initial: 'blue' }, { frame: true, initial: 'blue' }]) {
    const w = world(options);
    w.add([lightTheme()]);
    w.start();
    assert.equal(w.window.__wastawTint, undefined);
    assert.equal(w.styles().length, 0);
  }
});

test('green touches nothing: no scan, no observer, no style', () => {
  for (const initial of [undefined, 'green', 'Blue', 'red;}', 'constructor', '']) {
    const w = world({ initial });
    w.add([lightTheme()]);
    w.start();
    assert.equal(w.styles().length, 0, String(initial));
    assert.equal(w.observers.length, 0, String(initial));
    assert.equal(w.reads(), 0, String(initial));
  }
});

test('the light default rule gets a shadow with the same selector, in our colours', () => {
  const w = world({ initial: 'blue' });
  w.add([lightTheme()]);
  w.start();
  const t = TABLE.blue;
  assert.match(w.css(), new RegExp(`^html\\{--wastaw-accent-light:${t.light};--wastaw-accent-dark:${t.dark}\\}`));
  const [{ wrapper, vars }] = w.shadows('.x-light');
  assert.equal(wrapper, '');
  assert.deepEqual(vars, {
    '--WDS-accent': t.light, '--WDS-accent-RGB': rgb(t.light),
    '--WDS-accent-deemphasized': t.soft, '--WDS-accent-deemphasized-RGB': rgb(t.soft),
    '--WDS-accent-emphasized': t.deep,
    '--WDS-components-filter-surface-selected': t.soft,
    '--WDS-content-action-emphasized': t.action, '--WDS-content-action-emphasized-RGB': rgb(t.action),
    '--WDS-content-external-link': t.action,
    '--WDS-persistent-activity-indicator': t.dot,
    '--WDS-persistent-always-branded': t.light,
    '--WDS-systems-bubble-surface-outgoing': t.bubble, '--WDS-systems-bubble-surface-outgoing-RGB': rgb(t.bubble),
    '--WDS-components-message-bubble-state-layer-outgoing': `rgba(${rgb(t.light)}, .12)`,
  });
});

test('the dark rule and rules inside @media, @supports and @layer keep their wrappers', () => {
  const w = world({ initial: 'purple' });
  w.add([
    darkTheme(),
    group(DARK_MEDIA, darkTheme('.in-media')),
    group('@layer theme', group('@supports (color: red)', lightTheme('.nested'))),
  ]);
  w.start();
  const t = TABLE.purple;
  const [dark] = w.shadows('.x-dark');
  assert.deepEqual(dark.vars, {
    '--WDS-accent': t.dark,
    '--WDS-accent-deemphasized': t.softDark,
    '--WDS-accent-emphasized': t.soft,
    '--WDS-components-filter-surface-selected': t.softDark,
    '--WDS-content-action-emphasized': t.dark,
    '--WDS-content-external-link': t.dark,
    '--WDS-persistent-activity-indicator': t.dot,
    '--WDS-persistent-always-branded': t.dark,
    '--WDS-systems-bubble-surface-outgoing': t.bubbleDark,
  });
  assert.equal(w.shadows('.in-media')[0].wrapper, DARK_MEDIA + '{');
  assert.equal(w.shadows('.nested')[0].wrapper, '@layer theme{@supports (color: red){');
  assert.equal(w.shadows('.nested')[0].vars['--WDS-accent'], t.light);
  // Every wrapper is closed again.
  for (const line of w.css().split('\n')) assert.equal(line.split('{').length, line.split('}').length, line);
});

test('only declared variables are set', () => {
  const w = world({ initial: 'pink' });
  w.add([rule('.small', { '--WDS-accent': '#1daa61' })]);
  w.start();
  assert.deepEqual(w.shadows('.small')[0].vars, { '--WDS-accent': TABLE.pink.light });
});

test('chat themes and a link colour that is not green are left alone', () => {
  const w = world({ initial: 'blue' });
  w.add([
    rule('.chat-var', { '--WDS-accent': 'var(--x4nsuzh)', '--WDS-systems-bubble-surface-outgoing': '#D9FDD3' }),
    rule('.chat-rgb', { '--WDS-accent': 'rgb(100, 144, 44)' }),
    rule('.other', { color: 'red' }),
    rule('.blue-link', { '--WDS-accent': '#1daa61', '--WDS-content-external-link': '#0063CB', '--WDS-content-external-link-RGB': '0, 99, 203' }),
  ]);
  w.start();
  for (const selector of ['.chat-var', '.chat-rgb', '.other']) assert.deepEqual(w.shadows(selector), [], selector);
  assert.deepEqual(w.shadows('.blue-link')[0].vars, { '--WDS-accent': TABLE.blue.light });
});

test('blue, then green, then purple', () => {
  const w = world();
  w.add([lightTheme()]);
  w.start();
  w.tint('blue');
  assert.equal(w.shadows('.x-light')[0].vars['--WDS-accent'], TABLE.blue.light);
  w.tint('green');
  assert.equal(w.styles().length, 0);
  assert.equal(w.observers[0].targets.size, 0);
  w.tint('purple');
  assert.equal(w.styles().length, 1);
  assert.equal(w.shadows('.x-light').length, 1);
  assert.equal(w.shadows('.x-light')[0].vars['--WDS-accent'], TABLE.purple.light);
  w.tint('no-such-colour');
  assert.equal(w.styles().length, 0);
});

test('the same name twice does no work', () => {
  const w = world({ initial: 'slate' });
  w.add([lightTheme()]);
  w.start();
  const before = w.reads();
  w.tint('slate');
  assert.equal(w.reads(), before);
});

test('a sheet that arrives later is picked up when it loads, and ours stays after it', async () => {
  const w = world({ initial: 'orange' });
  w.start();
  assert.equal(w.shadows('.late').length, 0);
  const link = w.sheetNode([lightTheme('.late')], { tag: 'LINK' });
  const sheet = link.sheet;
  link.sheet = null; // still loading
  w.document.head.appendChild(link);
  await flush();
  assert.equal(w.shadows('.late').length, 0);
  link.sheet = sheet;
  w.fire('load', link);
  await flush();
  assert.equal(w.shadows('.late')[0].vars['--WDS-accent'], TABLE.orange.light);
  assert.equal(w.document.head.childNodes.at(-1), w.styles()[0]);

  w.add([darkTheme('.later')]);
  await flush();
  assert.equal(w.shadows('.later').length, 1);
  assert.equal(w.document.head.childNodes.at(-1), w.styles()[0]);
  assert.equal(w.styles().length, 1);
});

test('a sheet filled after it was scanned is scanned again', async () => {
  const w = world({ initial: 'blue' });
  const rules = [];
  w.add(rules);
  w.start();
  rules.push(lightTheme('.filled'));
  w.tint('pink');
  assert.equal(w.shadows('.filled')[0].vars['--WDS-accent'], TABLE.pink.light);
});

test('a failed re-read is tried again, three times at most', async () => {
  const href = 'https://static.whatsapp.net/rsrc.php/a.css';
  const responses = {};
  const w = world({ initial: 'blue', responses, parsed: { A: [lightTheme('.fetched')] } });
  w.add(null, { tag: 'LINK', href });
  w.start();
  await flush();
  assert.equal(w.shadows('.fetched').length, 0);
  responses[href] = 'A';
  w.tint('pink');
  await flush();
  assert.equal(w.shadows('.fetched')[0].vars['--WDS-accent'], TABLE.pink.light);

  const never = world({ initial: 'blue' });
  never.add(null, { tag: 'LINK', href });
  never.start();
  for (const name of ['pink', 'blue', 'pink', 'blue', 'pink']) { await flush(); never.tint(name); }
  await flush();
  assert.equal(never.fetched.length, 3);
});

test('a script element after ours does not move it', async () => {
  const w = world({ initial: 'blue' });
  w.start();
  const script = w.document.head.appendChild(new w.Node('SCRIPT'));
  await flush();
  assert.equal(w.document.head.childNodes.at(-1), script);
});

test('it waits for the document element and the head', async () => {
  const w = world({ initial: 'blue', root: false });
  w.start();
  assert.equal(w.styles().length, 0);
  w.addRoot();
  await flush();
  w.add([lightTheme()]);
  await flush();
  assert.equal(w.shadows('.x-light').length, 1);
  assert.equal(w.styles()[0].parentNode, w.document.head);
});

test('an unreadable sheet is read again only from WhatsApp, once per address', async () => {
  const href = 'https://static.whatsapp.net/rsrc.php/a.css';
  const own = 'https://web.whatsapp.com/b.css';
  const w = world({
    initial: 'blue',
    responses: { [href]: 'A', [own]: 'B' },
    parsed: { A: [lightTheme('.fetched')], B: [darkTheme('.own')] },
  });
  for (const address of [href, own, 'https://example.com/c.css', 'https://static.whatsapp.net.example.com/d.css', 'http://web.whatsapp.com/e.css', null]) {
    w.add(null, { tag: 'LINK', href: address });
  }
  w.start();
  await flush();
  assert.deepEqual(w.fetched.map(([url]) => url), [href, own]);
  assert.ok(w.fetched.every(([, options]) => options.redirect === 'error'));
  assert.equal(w.shadows('.fetched')[0].vars['--WDS-accent'], TABLE.blue.light);
  assert.equal(w.shadows('.own')[0].vars['--WDS-accent'], TABLE.blue.dark);
  w.tint('green');
  w.tint('pink');
  await flush();
  assert.equal(w.fetched.length, 2);
  assert.equal(w.shadows('.fetched')[0].vars['--WDS-accent'], TABLE.pink.light);
});

test('a failed or late read is silent', async () => {
  const href = 'https://static.whatsapp.net/gone.css';
  const w = world({ initial: 'blue' });
  w.add(null, { tag: 'LINK', href });
  w.start();
  await flush();
  assert.equal(w.fetched.length, 1);
  assert.match(w.css(), /^html\{/);

  const slow = world({ initial: 'blue', responses: { [href]: 'A' }, parsed: { A: [lightTheme()] } });
  slow.add(null, { tag: 'LINK', href });
  slow.start();
  slow.tint('green');
  await flush();
  assert.equal(slow.styles().length, 0);
});

// --- The colour table ---
const luminance = hex => {
  const [r, g, b] = rgb(hex).split(', ').map(v => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('every row of the table keeps the contrast the design asks for', () => {
  for (const [id, t] of Object.entries(TABLE)) {
    assert.ok(contrast('#ffffff', t.light) >= 3, `${id}: white on light`);
    assert.ok(contrast('#0a0a0a', t.light) >= 4.5, `${id}: dark text on light`);
    assert.ok(contrast(t.dark, '#161717') >= 4.5, `${id}: dark accent on the dark surface`);
    assert.ok(contrast(t.action, '#ffffff') >= 4.5, `${id}: action text on white`);
    assert.ok(contrast('#0a0a0a', t.bubble) >= 7, `${id}: message text on the light bubble`);
    assert.ok(contrast('#fafafa', t.bubbleDark) >= 7, `${id}: message text on the dark bubble`);
  }
});

test('settings-ui/tints.css carries the same colours as tint.js', () => {
  const sheet = read('../../settings-ui/tints.css');
  const rows = [...sheet.matchAll(/:root\[data-tint="?(\w+)"?\][^{]*\{\s*--accent-light:\s*(#[0-9a-f]{6});\s*--accent-dark:\s*(#[0-9a-f]{6});?\s*\}/g)];
  assert.deepEqual(rows.map(r => r[1]).sort(), Object.keys(TABLE).sort());
  for (const [, id, light, dark] of rows) assert.deepEqual([light, dark], [TABLE[id].light, TABLE[id].dark], id);
});

test('the fixed greens of the other page scripts follow the tint', () => {
  for (const file of ['integration.js', 'palette.js', 'privacy.js', 'sidebar-resize.js', 'bridge.js']) {
    const text = read('./' + file);
    const bare = text
      .replace(/var\(--wastaw-accent-dark,#21c063\)/g, '')
      .replace(/var\(--wastaw-accent-light,#(1daa61|1f9d3f|008069)\)/g, '')
      // For engines without color-mix(): each is followed by its tinted form.
      .replace('border:1px solid #00806966;border-color:color-mix', '')
      .replace('background:#00806922;background:color-mix', '');
    assert.doesNotMatch(bare, /#21c063|#1daa61|#1f9d3f|#008069|rgba\(33, ?192, ?99/i, file);
    assert.match(text, /var\(--wastaw-accent-(light|dark),/, file);
  }
});
