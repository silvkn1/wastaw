// Run with: node --test src-tauri/resources/glass.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const source = read('./glass.js');
const flush = () => new Promise(r => setTimeout(r, 0));

const ATTR = 'data-wastaw-glass';
const WALL = '--WDS-systems-chat-background-wallpaper';
const DARK_TEXT = 'rgb(250, 250, 250)', LIGHT_TEXT = 'rgb(10, 10, 10)';

// --- A small DOM with just enough layout ---
// An 800px tall chat: header on top, footer at the bottom, the message area
// between them. Our style sheet is read back to move things, and `faults`
// break one measurement at a time once the area has been widened.
function world({ origin = 'https://web.whatsapp.com', frame = false, initial, windows = true, blur = true, side = true, main = true, rows = 6, content = 2000, footWrapped = false, text = LIGHT_TEXT, wall = '#f5f1eb', body = true, faults = {} } = {}) {
  const observers = [], resizers = [], timers = [], warned = [], listeners = {}, maps = [];
  let measures = 0;
  const size = { head: 64, foot: 62, main: 800 };

  class Node {
    constructor(tagName, name = '') {
      this.tagName = tagName.toUpperCase(); this.name = name; this.children = []; this.parentElement = null;
      this.attrs = {}; this.vars = {}; this.css = {}; this.textContent = ''; this.role = '';
    }
    get nodeName() { return this.tagName; }
    get parentNode() { return this.parentElement; }
    get id() { return this.attrs.id || ''; }
    get isConnected() { let n = this; while (n.parentElement) n = n.parentElement; return n === html; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return Object.hasOwn(this.attrs, k) ? this.attrs[k] : null; }
    hasAttribute(k) { return Object.hasOwn(this.attrs, k); }
    removeAttribute(k) { delete this.attrs[k]; }
    appendChild(child) {
      child.remove();
      child.parentElement = this; this.children.push(child);
      record(this, [child], []);
      return child;
    }
    append(...nodes) { nodes.forEach(n => this.appendChild(n)); }
    insertBefore(child, ref) {
      child.remove();
      child.parentElement = this; this.children.splice(this.children.indexOf(ref), 0, child);
      record(this, [child], []);
      return child;
    }
    remove() {
      const parent = this.parentElement;
      if (!parent) return;
      parent.children = parent.children.filter(n => n !== this);
      this.parentElement = null;
      record(parent, [], [this]);
    }
    contains(other) { for (let n = other; n; n = n.parentElement) if (n === this) return true; return false; }
    all() { return this.children.flatMap(c => [c, ...c.all()]); }
    matches(selector) {
      return selector.startsWith('[') ? this.hasAttribute(selector.slice(1, -1)) : this.tagName === selector.toUpperCase();
    }
    querySelectorAll(selector) { return this.all().filter(n => n.matches(selector)); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    closest(selector) { for (let n = this; n; n = n.parentElement) if (n.matches(selector)) return n; return null; }
    getBoundingClientRect() { measures++; return layout(this); }
    get clientWidth() { return layout(this).width; }
    get clientHeight() { return layout(this).height; }
    get scrollWidth() { return layout(this).width + (stretched() && faults.hscroll && this.role === 'scroller' ? 30 : 0); }
    get scrollHeight() {
      if (this.role !== 'scroller') return layout(this).height;
      const pad = parseFloat(computed(this).paddingTop) + parseFloat(computed(this).paddingBottom);
      return Math.max(layout(this).height, this.content + pad);
    }
    get scrollTop() {
      const max = this.scrollHeight - this.clientHeight;
      // A position that does not hold: at the end (loseBottom) or in the middle (loseScroll).
      const lost = stretched() && (faults.loseBottom || faults.loseScroll) && this.role === 'scroller';
      return Math.max(0, Math.min(this.top || 0, max) - (lost ? 40 : 0));
    }
    set scrollTop(v) { this.top = Math.max(0, Math.min(v, this.scrollHeight - this.clientHeight)); }
  }

  function record(target, addedNodes, removedNodes) {
    for (const o of observers) {
      if (!o.targets.some(([t, opts]) => t === target || (opts.subtree && t.contains(target)))) continue;
      if (!o.queue.length) queueMicrotask(() => { const q = o.queue.splice(0); if (q.length) o.callback(q); });
      o.queue.push({ type: 'childList', target, addedNodes, removedNodes });
    }
  }
  class MutationObserver {
    constructor(callback) { this.callback = callback; this.targets = []; this.queue = []; observers.push(this); }
    observe(target, options) { this.targets.push([target, options]); }
    disconnect() { this.targets = []; this.queue.length = 0; }
    takeRecords() { return this.queue.splice(0); }
  }
  class ResizeObserver {
    constructor(callback) { this.callback = callback; this.targets = []; resizers.push(this); }
    observe(target) { this.targets.push(target); }
    disconnect() { this.targets = []; }
  }

  const html = new Node('html'), head = new Node('head');
  const document = {
    documentElement: html, head,
    body: null,
    createElement: tag => {
      const el = new Node(tag);
      if (tag === 'canvas') {
        el.getContext = () => ({
          createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(4 * width * height) }),
          putImageData: image => { el.image = image; },
        });
        el.toDataURL = () => { maps.push(el.image); return `data:image/png,${maps.length - 1}`; };
      }
      return el;
    },
    createElementNS: (_, tag) => new Node(tag),
    getElementById: id => html.all().find(n => n.id === id) || null,
    addEventListener: (type, fn) => (listeners[type] ||= []).push(fn),
    elementFromPoint: (x, y) => {
      const main = byId('main');
      if (!main || !parts.head) return document.body;
      for (const [box, el, fault] of [[parts.headBox, parts.head, 'headCovered'], [parts.footBox, parts.foot, 'footCovered']]) {
        const r = layout(el), style = computed(box);
        if (y < r.top || y > r.bottom) continue;
        // Without a position and a z-index of its own, the later message area paints over it.
        const lifted = style.position !== 'static' && +style.zIndex >= 2;
        if (stretched() && (faults[fault] || !lifted)) return parts.scroller;
        return el;
      }
      return parts.scroller;
    },
  };
  html.appendChild(head);
  const byId = id => document.getElementById(id);

  // --- our style sheet, read back ---
  const styles = () => html.all().filter(n => n.getAttribute('data-wastaw') === 'glass' && n.tagName === 'STYLE');
  const sheet = () => styles()[0]?.textContent ?? '';
  function rules() {
    return sheet().split('}').filter(s => s.includes('{')).map(s => {
      const [selectors, body] = [s.slice(0, s.indexOf('{')), s.slice(s.indexOf('{') + 1)];
      return { selectors: selectors.split(',').map(x => x.trim()), body };
    });
  }
  const declarations = body => Object.fromEntries(body.split(';').filter(Boolean).map(d => {
    const at = d.indexOf(':');
    return [d.slice(0, at).trim(), d.slice(at + 1).replace('!important', '').trim()];
  }));
  function own(el) {
    const tokens = (el.getAttribute(ATTR) || '').split(' ');
    const out = {};
    for (const rule of rules()) {
      if (rule.selectors.some(s => { const m = /^\[data-wastaw-glass~="([\w-]+)"\]$/.exec(s); return m && tokens.includes(m[1]); })) {
        Object.assign(out, declarations(rule.body));
      }
    }
    return out;
  }
  function computed(el) {
    const o = own(el);
    const value = (name, fallback) => o[name] ?? el.css[name] ?? fallback;
    return {
      position: value('position', 'static'),
      zIndex: value('z-index', 'auto'),
      overflowY: value('overflow-y', 'visible'),
      paddingTop: value('padding-top', '0px'), paddingBottom: value('padding-bottom', '0px'),
      marginTop: value('margin-top', '0px'), marginBottom: value('margin-bottom', '0px'),
      color: value('color', el.parentElement ? computed(el.parentElement).color : ''),
      getPropertyValue: name => {
        for (let n = el; n; n = n.parentElement) {
          const mine = own(n)[name] ?? n.vars[name];
          if (mine !== undefined) return ' ' + mine;
        }
        return '';
      },
    };
  }

  // --- layout ---
  const parts = {};
  const margin = name => (faults.noReach ? 0 : parseFloat(computed(parts.area)[name]));
  const stretched = () => !!parts.area && parseFloat(computed(parts.area).marginTop) < 0;
  const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  function layout(el) {
    const shift = name => (stretched() && faults[name] ? 3 : 0);
    if (el === parts.head || el === parts.headBox) return box(420, shift('headMoves'), 780, size.head);
    if (el === parts.foot || el === parts.footBox) return box(420, 800 - size.foot + shift('footMoves'), 780, size.foot);
    if (el === parts.area || el === parts.scroller) {
      const top = size.head + margin('marginTop'), bottom = 800 - size.foot - margin('marginBottom');
      return box(420, top, 780, bottom - top);
    }
    if (el === parts.down) {
      // Anchored to the bottom of the area.
      const bottom = parts.area ? layout(parts.area).bottom - 12 : 0;
      return box(1130, bottom - 40, 40, 40);
    }
    if (el === parts.date || el === parts.holder) {
      // A wrapper with no box of its own.
      return box(420, 0, 0, 0);
    }
    if (el === parts.main) return box(420, 0, 780, size.main);
    if (el === parts.column || el === parts.side || el === parts.sideWrap) return box(64, 0, 356, 800);
    if (el === parts.listHead) return box(64, 0, 356, 60);
    if (el === parts.rail) return box(0, 0, 64, 800);
    if (el === parts.drawer) return box(420, 0, 0, 800);
    if (el === parts.pinned) return box(420, 64, 780, 48);
    return box(0, 0, 1200, 800);
  }

  // --- the page ---
  const make = (tag, name, parent, attrs = {}) => {
    const el = new Node(tag, name);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    if (parent) parent.appendChild(el);
    return el;
  };
  let nextRow = 0;
  function addRow() {
    const row = make('div', 'row', parts.scroller, { 'data-id': 'false_1_' + nextRow++ });
    parts.scroller.content = content;
    return row;
  }
  function addMain() {
    const main = make('div', 'main', parts.mainColumn, { id: 'main' });
    main.vars = {};
    parts.main = main;
    parts.wallLayer = make('div', 'wallLayer', main);
    parts.wallLayer.css.position = 'absolute';
    parts.head = make('header', 'head', null);
    parts.headBox = parts.head;
    main.appendChild(parts.head);
    parts.head.css.color = text;
    parts.area = make('div', 'area', main);
    parts.scroller = make('div', 'scroller', parts.area);
    parts.scroller.role = 'scroller';
    parts.scroller.content = 0;
    parts.scroller.css = { 'overflow-y': 'auto', 'padding-top': '8px', 'padding-bottom': '8px' };
    for (let i = 0; i < rows; i++) addRow();
    parts.date = make('span', 'date', parts.area);
    parts.holder = make('span', 'holder', parts.area);
    parts.down = make('div', 'down', parts.holder);
    if (footWrapped) {
      parts.footBox = make('div', 'footBox', main);
      parts.foot = make('footer', 'foot', parts.footBox);
    } else {
      parts.foot = parts.footBox = make('footer', 'foot', main);
    }
    parts.scroller.scrollTop = 1e6;
  }
  function addBody() {
    document.body = make('body', 'body', html);
    parts.app = make('div', 'app', document.body, { id: 'app' });
    parts.app.vars[WALL] = wall;
    parts.wrap = make('div', 'wrap', parts.app);
    parts.rail = make('header', 'rail', parts.wrap);
    parts.column = make('div', 'column', parts.wrap);
    parts.listHead = make('header', 'listHead', parts.column);
    parts.sideWrap = make('div', 'sideWrap', parts.column);
    if (side) parts.side = make('div', 'side', parts.sideWrap, { id: 'side' });
    parts.mainColumn = make('div', 'mainColumn', parts.wrap);
    if (main) addMain();
  }
  if (body) addBody();

  const media = {};
  const matchMedia = query => media[query] ||= {
    matches: false, listeners: new Set(),
    addEventListener(_, fn) { this.listeners.add(fn); },
    removeEventListener(_, fn) { this.listeners.delete(fn); },
  };
  const window = { location: { origin }, __WASTAW_GLASS: initial, matchMedia };
  if (windows) window.__WHATRUST_WINDOWS__ = true;
  window.top = frame ? {} : window;
  const context = {
    window, document, MutationObserver, ResizeObserver, matchMedia,
    getComputedStyle: computed,
    CSS: { supports: (prop, value) => (prop === 'color' ? /^(#|rgb|hsl)/.test(value) : blur) },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: id => { if (timers[id - 1]) timers[id - 1].fn = null; },
    console: { warn: (...args) => warned.push(args.join(' ')), info() {}, log() {} },
  };

  const marked = () => html.all().concat(html).filter(n => n.hasAttribute(ATTR));
  const tokens = el => (el.getAttribute(ATTR) || '').split(' ').filter(Boolean).sort();
  const run = () => { for (const t of timers.splice(0)) t.fn?.(); };
  return { maps,
    window, document, html, parts, size, warned, observers, resizers, timers, media, faults, listeners, make, addRow, addMain, addBody,
    marked, tokens, styles, sheet, computed, run,
    measures: () => measures,
    start: () => runInNewContext(source, context),
    glass: on => window.__wastawGlass(on),
    // A change on the page: the observer fires, then the 100 ms timer.
    async settle() { await flush(); run(); await flush(); run(); },
    resize() { resizers.forEach(r => r.targets.length && r.callback([])); },
    prefer(query, value) {
      const q = matchMedia(query);
      q.matches = value;
      [...q.listeners].forEach(fn => fn());
    },
    svg: () => html.all().filter(n => n.tagName === 'SVG'),
    filter: id => html.all().find(n => n.tagName === 'FILTER' && n.id === id),
  };
}

const REDUCED = '(prefers-reduced-transparency: reduce)';
const FORCED = '(forced-colors: active)';
const active = w => w.observers.filter(o => o.targets.length).length + w.resizers.filter(r => r.targets.length).length;
const listening = w => Object.values(w.media).reduce((n, q) => n + q.listeners.size, 0);
const untouched = w => {
  assert.deepEqual(w.marked().map(n => n.name), [], 'attributes left behind');
  assert.equal(w.styles().length, 0, 'style left behind');
  assert.equal(w.svg().length, 0, 'svg left behind');
};
const widened = w => w.tokens(w.parts.area).includes('area');

test('only web.whatsapp.com, and only the main frame', () => {
  for (const options of [{ origin: 'https://example.com' }, { frame: true }]) {
    const w = world({ ...options, initial: true });
    w.start();
    assert.equal(w.window.__wastawGlass, undefined);
    untouched(w);
  }
});

test('off leaves no trace: no observer, no listener, no change', async () => {
  for (const initial of [undefined, false, 'true', 1]) {
    const w = world({ initial });
    w.start();
    await w.settle();
    untouched(w);
    assert.equal(w.observers.length + w.resizers.length, 0, String(initial));
    assert.equal(listening(w), 0);
    assert.equal(w.timers.length, 0);
  }
});

test('on: the panels are marked, the wrappers cleared, one style and one svg', () => {
  const w = world({ initial: true });
  w.start();
  const p = w.parts;
  assert.equal(w.html.getAttribute(ATTR), 'on');
  assert.deepEqual(w.tokens(p.app), ['clear']);
  assert.deepEqual(w.tokens(p.wrap), ['clear']);
  assert.deepEqual(w.tokens(p.mainColumn), ['clear']);
  assert.deepEqual(w.tokens(p.column).sort(), ['rel', 'side']);
  assert.deepEqual(w.tokens(p.sideWrap), ['clear']);
  assert.deepEqual(w.tokens(p.side), ['list']);
  assert.deepEqual(w.tokens(p.listHead), ['list']);
  assert.deepEqual(w.tokens(p.rail), ['list'], 'the strip of icons shows the gradient');
  assert.deepEqual(w.tokens(p.main), ['chat']);
  assert.ok(w.tokens(p.head).includes('head'));
  assert.ok(w.tokens(p.foot).includes('foot'));
  assert.equal(w.styles().length, 1);
  assert.equal(w.styles()[0].parentNode, w.document.head);
  assert.equal(w.svg().length, 1);
  assert.equal(w.svg()[0].parentNode, w.document.body);
  // At most two blurred surfaces: the bars.
  assert.equal(w.sheet().split('}').filter(r => /[{;]backdrop-filter:/.test(r)).length, 2);
  assert.doesNotMatch(w.sheet(), /\.[a-z_][\w-]*[\s{,:]/i, 'no WhatsApp class names');
  for (const blurred of w.sheet().matchAll(/blur\((\d+)px\)/g)) assert.ok(+blurred[1] <= 12);
  assert.doesNotMatch(w.sheet(), /animation|@keyframes|transition/);
});

test('messages pass behind both bars: widened area, padded scroller', () => {
  for (const footWrapped of [false, true]) {
    const w = world({ initial: true, footWrapped });
    w.start();
    const { area, scroller, footBox, head } = w.parts;
    assert.ok(widened(w), 'footWrapped ' + footWrapped);
    assert.equal(w.computed(area).marginTop, '-64px');
    assert.equal(w.computed(area).marginBottom, '-62px');
    assert.equal(w.computed(scroller).paddingTop, '72px');
    assert.equal(w.computed(scroller).paddingBottom, '70px');
    assert.equal(w.computed(head).zIndex, '2');
    assert.equal(w.computed(footBox).position, 'relative');
    assert.deepEqual([scroller.getBoundingClientRect().top, scroller.getBoundingClientRect().bottom], [0, 800]);
    assert.equal(w.warned.length, 0);
  }
});

test('on then off gives everything back and keeps the scroll position', () => {
  for (const where of ['bottom', 'middle']) {
    const w = world();
    w.start();
    const s = w.parts.scroller;
    s.scrollTop = where === 'bottom' ? 1e6 : 500;
    const before = s.scrollTop;
    w.glass(true);
    assert.ok(widened(w), where);
    assert.equal(s.scrollTop, before, where);
    if (where === 'bottom') assert.equal(s.scrollHeight - s.scrollTop - s.clientHeight, 0);
    w.glass(false);
    untouched(w);
    assert.equal(active(w), 0);
    assert.equal(listening(w), 0);
    assert.equal(s.scrollTop, before, where);
    w.glass(true);
    assert.equal(w.styles().length, 1);
    assert.equal(w.svg().length, 1);
    assert.ok(widened(w));
  }
});

test('it starts once the body exists', async () => {
  const w = world({ initial: true, body: false });
  w.start();
  untouched(w);
  w.addBody();
  w.listeners.DOMContentLoaded.forEach(fn => fn());
  assert.equal(w.html.getAttribute(ATTR), 'on');
});

// --- Self-check: every condition cancels the widening on its own ---
for (const fault of ['headMoves', 'footMoves', 'headCovered', 'footCovered', 'noReach', 'loseBottom', 'loseScroll', 'hscroll']) {
  test(`self-check: ${fault} takes the widening back`, async () => {
    const w = world({ faults: { [fault]: true } });
    w.start();
    const s = w.parts.scroller;
    s.scrollTop = fault === 'loseBottom' ? 1e6 : 500;
    const before = s.scrollTop;
    w.glass(true);
    assert.ok(!widened(w), 'still widened');
    for (const el of w.marked()) {
      for (const token of ['area', 'scroller', 'top', 'up', 'down']) assert.ok(!w.tokens(el).includes(token), `${el.name} ${token}`);
    }
    assert.doesNotMatch(w.sheet(), /margin-top|padding-top/);
    assert.equal(s.scrollTop, before, 'scroll position');
    // The panels stay glass.
    assert.ok(w.tokens(w.parts.head).includes('head'));
    assert.deepEqual(w.tokens(w.parts.column).sort(), ['rel', 'side']);
    assert.equal(w.warned.length, 1);
    assert.match(w.warned[0], /^\[wastaw\] glass: /);
    assert.doesNotMatch(w.warned[0], /false_1_|main|footer/);
    // Not tried again on this page, whatever changes, and logged once.
    w.parts.main.remove();
    w.addMain();
    await w.settle();
    assert.ok(!widened(w));
    w.glass(false);
    untouched(w);
    w.glass(true);
    assert.ok(!widened(w));
    assert.equal(w.warned.length, 1);
  });
}

test('nothing is changed without #side', async () => {
  const w = world({ initial: true, side: false });
  w.start();
  await w.settle();
  untouched(w);
  assert.equal(w.warned.length, 0);
});

test('no chat open: only the chat list is glass', async () => {
  const w = world({ initial: true, main: false });
  w.start();
  await w.settle();
  assert.deepEqual(w.tokens(w.parts.column).sort(), ['rel', 'side']);
  assert.deepEqual(w.tokens(w.parts.app), ['clear']);
  assert.deepEqual(w.tokens(w.parts.mainColumn), [], 'the start page stays solid');
  assert.equal(w.warned.length, 0);
  w.glass(false);
  untouched(w);
});

test('follows chat changes: closed, opened and rebuilt', async () => {
  const w = world({ initial: true });
  w.start();
  const old = w.parts.main;
  old.remove();
  await w.settle();
  assert.ok(!widened(w));
  assert.equal(old.getAttribute(ATTR), null);
  assert.equal(old.all().filter(n => n.hasAttribute(ATTR)).length, 0, 'the detached chat is cleaned too');
  w.addMain();
  await w.settle();
  assert.ok(widened(w));
  const second = w.parts.main;
  second.remove();
  w.addMain();
  await w.settle();
  assert.ok(widened(w));
  assert.equal(second.all().concat(second).filter(n => n.hasAttribute(ATTR)).length, 0);
  assert.equal(w.styles().length, 1);
  assert.equal(w.svg().length, 1);
});

test('a panel laid over the chat list does not show the list through its glass', () => {
  const w = world({ initial: true });
  w.start();
  const at = w.sheet().split('}').map(rule => rule.trim());
  const page = at.find(rule => rule.startsWith('html[data-wastaw-glass="on"]{'));
  const behind = at.find(rule => rule.startsWith('[data-wastaw-glass~="side"]::after{'));
  const gradient = /;background:(.* fixed)/.exec(page)[1];
  assert.ok(behind.includes('background:' + gradient), 'the same picture as the page');
  assert.match(gradient, /,#[0-9a-f]{6} fixed$/, 'and nothing shines through it');
  assert.match(behind, /inset:0;z-index:-2;/);
});

test('a closed drawer is not made see-through', () => {
  const w = world({ initial: false });
  w.start();
  w.parts.drawer = w.make('div', 'drawer', w.parts.wrap);
  w.glass(true);
  assert.deepEqual(w.tokens(w.parts.drawer), []);
});

test('a bar pinned under the header: panels only for that chat, given up for no other', async () => {
  const w = world({ initial: true });
  w.start();
  assert.ok(widened(w));
  const pinned = w.make('div', 'pinned', null);
  w.parts.pinned = pinned;
  w.parts.main.insertBefore(pinned, w.parts.area);
  await w.settle();
  assert.ok(!widened(w), 'the messages would cover it');
  assert.equal(w.warned.length, 0);
  pinned.remove();
  await w.settle();
  assert.ok(widened(w));
});

test('a chat theme chosen while the chat is open is followed', async () => {
  const w = world({ initial: true });
  w.start();
  await w.settle();
  w.parts.main.vars[WALL] = '#123456';
  await w.settle();
  for (const o of w.observers) {
    if (o.targets.some(([t, options]) => t === w.parts.main && options.attributes)) o.callback([{ type: 'attributes', attributeName: 'class', target: w.parts.main }]);
  }
  await w.settle();
  assert.equal(w.computed(w.parts.main).getPropertyValue(WALL).trim(), 'color-mix(in srgb,#123456 35%,transparent)');
});

test('a rebuilt chat turns to glass before it is painted, not 100 ms later', async () => {
  const w = world({ initial: true });
  w.start();
  w.parts.main.remove();
  w.addMain();
  await flush();
  assert.ok(w.tokens(w.parts.head).includes('head'));
});

test('switching chats: same sheet, one pass, bars that come late are glass before the paint', async () => {
  const w = world({ initial: true });
  w.start();
  await w.settle();
  const before = w.sheet();
  w.parts.main.remove();
  await flush();
  assert.equal(w.sheet(), before, 'the sheet does not change while no chat is there');
  w.addMain();
  const foot = w.parts.footBox;
  foot.remove();
  await flush();
  assert.equal(w.sheet(), before, 'nor while the chat is half built');
  w.parts.main.appendChild(foot);
  await flush();
  // Without the 100 ms timer.
  assert.ok(w.tokens(w.parts.foot).includes('foot'));
  assert.ok(widened(w));
  assert.equal(w.sheet(), before);
});

test('rows that come back into the same chat do not make every later change a pass', async () => {
  const w = world({ initial: true });
  w.start();
  await w.settle();
  // Measured again (a reply makes the footer taller) while the list is empty.
  for (const row of [...w.parts.scroller.children]) row.remove();
  w.size.foot += 30;
  w.resize();
  w.addRow();
  await w.settle();
  const before = w.measures();
  for (let i = 0; i < 20; i++) { w.make('span', 'note' + i, w.parts.area); await flush(); }
  assert.equal(w.measures(), before);
});

test('a size report without a new size costs no pass', () => {
  const w = world({ initial: true });
  w.start();
  w.parts.head.removeAttribute(ATTR);
  w.resize();
  assert.deepEqual(w.tokens(w.parts.head), [], 'nothing was written again');
});

test('dragging the list width does not read the theme again', async () => {
  const w = world({ initial: true });
  w.start();
  w.run();
  w.html.style = { cssText: '--wr-side-width: 420px;' };
  for (const o of w.observers) {
    if (o.targets.some(([t, options]) => t === w.html && options.attributes)) o.callback([{ type: 'attributes', attributeName: 'style', target: w.html }]);
  }
  assert.equal(w.timers.filter(t => t.fn).length, 0);
});

test('no stacking context around the app: page overlays keep their order', () => {
  const w = world({ initial: true });
  w.start();
  assert.deepEqual(w.tokens(w.parts.app), ['clear']);
  assert.match(w.sheet(), /html\[data-wastaw-glass="on"\]\{[^}]*background:radial-gradient/);
  assert.doesNotMatch(w.sheet(), /~="(side|clear|chat)"\]\{[^}]*isolation/);
});

test('a chat without messages yet: panels only, widened when they arrive', async () => {
  const w = world({ initial: true, rows: 0 });
  w.start();
  assert.ok(!widened(w));
  assert.ok(w.tokens(w.parts.head).includes('head'));
  assert.equal(w.warned.length, 0);
  w.addRow();
  w.parts.scroller.scrollTop = 1e6;
  await w.settle();
  assert.ok(widened(w));
});

test('mutations are collected: at most one pass per 100 ms, no attributes in the chat', async () => {
  const w = world({ initial: true });
  w.start();
  w.run();
  for (let i = 0; i < 5; i++) { w.addRow(); await flush(); }
  assert.deepEqual(w.timers.filter(t => t.fn).map(t => t.ms), [100]);
  for (const o of w.observers) {
    for (const [target, options] of o.targets) {
      if (options.attributes) {
        assert.ok(!options.subtree, 'attributes only on the root elements');
        assert.ok(target.contains(w.parts.main), 'only the chat and what is around it');
        assert.ok(!options.attributeFilter.includes(ATTR));
      }
    }
  }
});

test('new messages do not measure the panels again, and neither does scrolling', async () => {
  const w = world({ initial: true });
  w.start();
  await w.settle();
  const widths = w.sheet();
  const header = w.parts.head.getBoundingClientRect.bind(w.parts.head);
  let measured = 0;
  w.parts.head.getBoundingClientRect = () => { measured++; return header(); };
  w.addRow();
  await w.settle();
  w.parts.scroller.scrollTop = 100;
  await w.settle();
  assert.equal(measured, 0);
  assert.equal(w.sheet(), widths);
  assert.equal(w.listeners.scroll, undefined);
});

test('a chat hidden or too short is left for later, not given up on', () => {
  for (const height of [0, 126]) {
    const w = world();
    w.start();
    w.size.main = height;
    w.glass(true);
    assert.ok(!widened(w), String(height));
    assert.equal(w.warned.length, 0);
    w.size.main = 800;
    w.resize();
    assert.ok(widened(w), String(height));
  }
});

test('the scrollbar of the widened list stays clear of the bars', () => {
  const w = world({ initial: true });
  w.start();
  // bridge.js sets these on every element, which would switch the track rule off.
  assert.match(w.sheet(), /\[data-wastaw-glass~="scroller"\]\{[^}]*scrollbar-width:auto!important;scrollbar-color:auto!important\}/);
  assert.match(w.sheet(), /\[data-wastaw-glass~="scroller"\]::-webkit-scrollbar-track\{margin-top:64px!important;margin-bottom:62px!important\}/);
});

test('a taller composer is followed at once and the chat stays at the bottom', () => {
  const w = world({ initial: true });
  w.start();
  w.size.foot = 130;
  w.resize();
  const s = w.parts.scroller;
  assert.equal(w.computed(w.parts.area).marginBottom, '-130px');
  assert.equal(w.computed(s).paddingBottom, '138px');
  assert.equal(s.scrollHeight - s.scrollTop - s.clientHeight, 0);
  w.size.foot = 62;
  w.resize();
  assert.equal(w.computed(s).paddingBottom, '70px');
  assert.equal(s.scrollHeight - s.scrollTop - s.clientHeight, 0);
  assert.equal(w.warned.length, 0);
});

test('a tall header with a large picture gets no panel, the composer keeps its glass', () => {
  const w = world({ initial: true });
  w.size.head = 165;
  w.start();
  const { head, foot, area, scroller } = w.parts;
  assert.deepEqual(w.tokens(head), ['clear']);
  assert.ok(w.tokens(foot).includes('foot') && widened(w));
  assert.equal(parseFloat(w.computed(area).marginTop), 0);
  assert.equal(w.computed(area).marginBottom, '-62px');
  assert.equal(w.computed(scroller).paddingTop, '8px');
  assert.equal(w.warned.length, 0);
  // Back to a normal bar, and tall again, without opening another chat.
  w.size.head = 64;
  w.resize();
  assert.ok(w.tokens(head).includes('head'));
  assert.equal(w.computed(area).marginTop, '-64px');
  w.size.head = 165;
  w.resize();
  assert.deepEqual(w.tokens(head), ['clear']);
  assert.equal(w.warned.length, 0);
  w.glass(false);
  untouched(w);
});

test('a button over the messages is kept clear of the composer', async () => {
  const w = world({ initial: true });
  w.start();
  assert.ok(w.tokens(w.parts.down).includes('up'));
  assert.equal(w.computed(w.parts.down).position, 'static', 'its own position is kept');
  assert.match(w.sheet(), /\[data-wastaw-glass~="up"\]\{translate:0 -62px/);
  w.glass(false);
  assert.equal(w.parts.down.getAttribute(ATTR), null);
  // One that appears later.
  const late = world({ initial: true });
  const button = () => late.parts.down;
  late.start();
  button().remove();
  await late.settle();
  late.parts.holder.appendChild(button());
  await late.settle();
  assert.ok(late.tokens(button()).includes('up'));
});

test('reduced transparency and forced colours show the normal style, live', async () => {
  for (const query of [REDUCED, FORCED]) {
    const w = world();
    w.start();
    w.prefer(query, true);
    w.glass(true);
    await w.settle();
    untouched(w);
    assert.equal(active(w), 0, query);
    w.prefer(query, false);
    assert.ok(widened(w), query);
    w.prefer(query, true);
    untouched(w);
    assert.equal(active(w), 0);
    w.glass(false);
    assert.equal(listening(w), 0);
  }
});

test('without backdrop-filter the panels are nearly solid and nothing is widened', () => {
  const w = world({ initial: true, blur: false });
  w.start();
  assert.ok(!widened(w));
  assert.doesNotMatch(w.sheet(), /backdrop-filter:/);
  assert.equal(w.svg().length, 0);
  const fills = [...w.sheet().matchAll(/border-image:url\("([^"]+)"\)/g)].map(m => /rgba\([\d,]+,(\.\d+)\)/.exec(decodeURIComponent(m[1]))).map(m => +m[1]);
  assert.ok(fills.length >= 2);
  assert.ok(fills.every(a => a >= 0.92), String(fills));
  assert.equal(w.warned.length, 0);
});

test('edge refraction is for Chromium only', () => {
  const webkit = world({ initial: true, windows: false });
  webkit.start();
  assert.equal(webkit.svg().length, 0);
  assert.doesNotMatch(webkit.sheet(), /url\(#/);
  assert.equal(webkit.maps.length, 0);
  assert.match(webkit.sheet(), /-webkit-backdrop-filter:blur\(8px\)/);

  const chromium = world({ initial: true });
  chromium.start();
  assert.match(chromium.sheet(), /;backdrop-filter:url\(#wastaw-glass-head\)/);
  assert.match(chromium.sheet(), /;backdrop-filter:url\(#wastaw-glass-foot\)/);
  assert.match(chromium.sheet(), /-webkit-backdrop-filter:url/);
});

test('the refraction map is neutral inside and pulls only inwards at the rim', () => {
  const w = world({ initial: true });
  w.start();
  const filter = w.filter('wastaw-glass-head');
  assert.equal(filter.getAttribute('color-interpolation-filters'), 'sRGB');
  assert.equal(filter.getAttribute('width'), '768');
  assert.equal(filter.getAttribute('height'), '54');
  const mapOf = (from = filter) => w.maps[+from.children[0].getAttribute('href').split(',')[1]];
  // One dot for 2 by 2 pixels: a full-size map makes scrolling much heavier.
  assert.deepEqual([mapOf().width, mapOf().height], [384, 28]);
  const reach = +filter.children.find(n => n.tagName === 'FEDISPLACEMENTMAP').getAttribute('scale');
  // From a bar too low to be real to a composer with many lines.
  for (const height of [16, 24, 40, 56, 136, 200]) {
    w.size.foot = height + 8;
    w.resize();
    const image = mapOf(w.filter('wastaw-glass-foot'));
    assert.deepEqual([image.width, image.height], [384, height / 2]);
    const at = (x, y) => [...image.data.slice(4 * (y * image.width + x), 4 * (y * image.width + x) + 4)];
    assert.deepEqual(at(192, height / 4), [128, 128, 255, 255], 'the middle is blurred, not bent');
    let outside = 0, outwards = 0, uneven = 0;
    for (let y = 0; y < image.height; y++) {
      for (let x = 0; x < image.width; x++) {
        const [red, green, soft, alpha] = at(x, y), twin = at(image.width - 1 - x, y);
        const dx = (red - 128) / 255 * reach, dy = (green - 128) / 255 * reach, left = 2 * x + 1, top = 2 * y + 1;
        if (left + dx < 0 || left + dx > 768 || top + dy < 0 || top + dy > height) outside++;
        if ((Math.abs(dx) > 0.1 && dx > 0 !== left < 384) || (Math.abs(dy) > 0.1 && dy > 0 !== top < height / 2)) outwards++;
        // Both halves mirror each other; a dot may differ by one step of rounding.
        if (alpha !== 255 || Math.abs(red + twin[0] - 256) > 1 || twin[1] !== green || twin[2] !== soft) uneven++;
      }
    }
    assert.deepEqual([outside, outwards, uneven], [0, 0, 0], `height ${height}`);
    if (height < 56) continue;
    // The long edge bends straight in, the round end towards its centre.
    const [sideways, edge, clear] = at(192, 0), corner = at(4, 4);
    assert.ok(sideways === 128 && edge > 200 && clear < 10);
    assert.ok(corner[0] > 128 && corner[0] === corner[1]);
  }
});

test('the filter bends the edge and blurs the middle, with a small blur', () => {
  const w = world({ initial: true });
  w.start();
  for (const part of ['head', 'foot']) {
    const steps = w.filter(`wastaw-glass-${part}`).children;
    const read = (n, ...names) => names.map(name => n.getAttribute(name));
    assert.deepEqual(steps.map(n => n.tagName), ['FEIMAGE', 'FEGAUSSIANBLUR', 'FEDISPLACEMENTMAP', 'FEGAUSSIANBLUR', 'FECOLORMATRIX', 'FECOMPOSITE', 'FECOMPOSITE']);
    const [map, thin, bend, soft, middle, cut, join] = steps;
    assert.deepEqual(read(map, 'result'), ['map']);
    assert.deepEqual(read(thin, 'in', 'result'), ['SourceGraphic', 'thin']);
    assert.deepEqual(read(bend, 'in', 'in2', 'xChannelSelector', 'yChannelSelector', 'result'), ['thin', 'map', 'R', 'G', 'edge']);
    assert.deepEqual(read(soft, 'in', 'result'), ['SourceGraphic', 'soft']);
    // Blue of the map becomes the opacity of the blurred middle.
    assert.deepEqual(read(middle, 'in', 'values', 'result'), ['map', '0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0', 'middle']);
    assert.deepEqual(read(cut, 'in', 'in2', 'operator'), ['soft', 'middle', 'in']);
    assert.deepEqual(read(join, 'in', 'in2', 'operator'), [null, 'edge', 'over']);
    assert.ok(+thin.getAttribute('stdDeviation') < 2 && +soft.getAttribute('stdDeviation') >= 4 && +soft.getAttribute('stdDeviation') <= 12);
  }
});

test('the map is rebuilt only when the size changes by 8px', () => {
  const w = world({ initial: true });
  w.start();
  const image = () => w.filter('wastaw-glass-head').children[0];
  let writes = 0;
  const set = image().setAttribute.bind(image());
  image().setAttribute = (k, v) => { if (k === 'href') writes++; set(k, v); };
  w.size.head = 66;
  w.resize();
  assert.equal(writes, 0);
  assert.equal(w.filter('wastaw-glass-head').getAttribute('height'), '56');
  w.size.head = 80;
  w.resize();
  assert.equal(writes, 1);
});

test('the chat wallpaper lets the gradient through and keeps its own colour', async () => {
  const w = world({ initial: true });
  w.start();
  const wall = () => w.computed(w.parts.main).getPropertyValue(WALL).trim();
  assert.equal(wall(), 'color-mix(in srgb,#f5f1eb 35%,transparent)');
  // The theme changes: the value is read again, not mixed with itself.
  w.parts.app.vars[WALL] = '#161717';
  w.parts.head.css.color = DARK_TEXT;
  w.observers.forEach(o => o.targets.some(([, options]) => options.attributes) && o.callback([{ type: 'attributes', target: w.html }]));
  await w.settle();
  assert.equal(wall(), 'color-mix(in srgb,#161717 35%,transparent)');
  // A wallpaper of the chat's own (the person's chat theme) is used as it is chosen.
  w.parts.main.vars[WALL] = '#123456';
  w.parts.main.remove();
  w.parts.mainColumn.appendChild(w.parts.main);
  w.glass(false);
  w.glass(true);
  assert.equal(wall(), 'color-mix(in srgb,#123456 35%,transparent)');

  for (const value of ['', 'red;}body{display:none', 'url(x)']) {
    const other = world({ initial: true, wall: value });
    other.start();
    assert.doesNotMatch(other.sheet(), /background-wallpaper/, value);
    assert.doesNotMatch(other.sheet(), /display:none/);
  }
});

test('the gradient takes the colour theme, dim green without one', () => {
  const w = world({ initial: true });
  w.start();
  const backdrop = /html\[data-wastaw-glass="on"\]\{[^}]*\}/.exec(w.sheet())[0];
  assert.match(backdrop, /color-mix\(in srgb,var\(--wastaw-accent-light,#5f8f76\)/);
  assert.match(backdrop, /color-mix\(in srgb,var\(--wastaw-accent-dark,#5f8f76\)/);
});

// --- Contrast of the text on the glass, worst case behind it ---
const channels = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const luminance = rgb => {
  const [r, g, b] = rgb.map(v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const over = (rgb, alpha, under) => rgb.map((v, i) => v * alpha + under[i] * (1 - alpha));
const fillOf = (css, pattern) => {
  const rule = css.split('}').find(r => pattern.test(r.slice(0, r.indexOf('{') + 1)));
  const picture = decodeURIComponent(/border-image:url\("([^"]+)"\)/.exec(rule)[1]);
  const [, r, g, b, a] = /fill='rgba\((\d+),(\d+),(\d+),(\.\d+)\)'/.exec(picture);
  // As much of it as is there 10px from the edge of the glass, where texts start.
  const inset = +/<rect x='([\d.]+)'/.exec(picture)[1], spread = +/stdDeviation='([\d.]+)'/.exec(picture)[1];
  let part = 0;
  for (let d = -40; d < 10 - inset; d += 0.01) part += 0.01 * Math.exp(-(d * d) / (2 * spread * spread)) / (spread * Math.sqrt(2 * Math.PI));
  return [[+r, +g, +b], +a * part];
};
// Default and tinted bubbles (tint.js), plus white and black photos.
const BEHIND = {
  light: ['#d9fdd3', '#ffffff', '#d9ecff', '#ece1ff', '#ffe1ec', '#ffe8d4', '#e5eaef', '#000000'],
  dark: ['#144d37', '#242626', '#173f66', '#452b6e', '#662543', '#5f3410', '#37424d', '#ffffff'],
};
const ACCENTS = ['#5f8f76', '#2f8ae5', '#55a7f7', '#a06be8', '#b993f6', '#e05594', '#f283b5', '#d9731a', '#f29a52', '#768492', '#a3afbc'];
const TEXT = { light: ['#0a0a0a', '#111b21'], dark: ['#fafafa', '#e9edef'] };

test('the fill is gone at the edge and fits any size', () => {
  const w = world({ initial: true });
  w.start();
  const pictures = [...w.sheet().matchAll(/border-image:url\("([^"]+)"\) 27 fill\/27px stretch/g)].map(m => decodeURIComponent(m[1]));
  assert.equal(pictures.length, 2, 'the list, and both bars together');
  for (const picture of pictures) {
    const inset = +/<rect x='([\d.]+)'/.exec(picture)[1], spread = +/stdDeviation='([\d.]+)'/.exec(picture)[1];
    assert.ok(inset >= 2 * spread);
  }
});

test('text keeps 4.5:1 on the glass, whatever is behind it', () => {
  for (const mode of ['light', 'dark']) {
    const w = world({ initial: true, text: mode === 'dark' ? DARK_TEXT : LIGHT_TEXT });
    w.start();
    for (const part of ['head', 'foot']) {
      const [rgb, a] = fillOf(w.sheet(), new RegExp(`~="${part}"\\]::before`));
      assert.ok(a >= (mode === 'light' ? 0.61 : 0.6), `${mode} ${part} ${a}`);
      for (const under of BEHIND[mode]) {
        for (const ink of TEXT[mode]) {
          const ratio = contrast(channels(ink), over(rgb, a, channels(under)));
          assert.ok(ratio >= 4.5, `${mode} ${part} ${ink} over ${under}: ${ratio.toFixed(2)}`);
        }
      }
    }
    // The chat list has only the gradient behind it: at its strongest, one accent on
    // the base. Its dim text counts too.
    const [rgb, a] = fillOf(w.sheet(), /~="side"\]::before/);
    const backdrop = /html\[data-wastaw-glass="on"\]\{[^}]*\}/.exec(w.sheet())[0];
    const share = Math.max(...[...backdrop.matchAll(/\) (\d+)%,transparent\)/g)].map(m => +m[1] / 100));
    const base = channels(/,(#[0-9a-f]{6}) fixed!important/.exec(backdrop)[1]);
    for (const accent of ACCENTS) {
      const behind = over(channels(accent), share, base);
      const dim = mode === 'dark' ? '#a5a5a5' : '#636261';
      const dimRatio = contrast(channels(dim), over(rgb, a, behind));
      assert.ok(dimRatio >= 4.5, `${mode} side, dim text, ${accent}: ${dimRatio.toFixed(2)}`);
      for (const ink of TEXT[mode]) assert.ok(contrast(channels(ink), over(rgb, a, behind)) >= 4.5, `${mode} side ${accent}`);
    }
    // Menus and the palette can open over anything.
    const menu = /--wastaw-glass-menu:light-dark\(rgba\((\d+),(\d+),(\d+),(\.\d+)\),rgba\((\d+),(\d+),(\d+),(\.\d+)\)\)/.exec(w.sheet());
    const at = mode === 'light' ? 1 : 5;
    for (const under of BEHIND[mode]) {
      for (const ink of TEXT[mode]) {
        const glass = over([+menu[at], +menu[at + 1], +menu[at + 2]], +menu[at + 3], channels(under));
        assert.ok(contrast(channels(ink), glass) >= 4.5, `${mode} menu over ${under}`);
      }
    }
  }
});

// --- The account menu and the quick palette ---
test('menu and palette turn glass only through the variables glass.js sets', () => {
  const w = world({ initial: true });
  w.start();
  assert.match(w.sheet(), /html\[data-wastaw-glass="on"\]\{--wastaw-glass-menu:.*--wastaw-glass-blur:blur\(10px\)/);
  for (const [file, fallback] of [['./integration.js', 'light-dark(#fff,#232626)'], ['./palette.js', 'var(--bg)']]) {
    const text = read(file);
    assert.ok(text.includes(`background:var(--wastaw-glass-menu,${fallback})`), file);
    assert.ok(text.includes('backdrop-filter:var(--wastaw-glass-blur,none)'), file);
  }
});

// --- The local pages (settings-ui/glass.css) ---
test('settings and picker load glass.css, the lock screen does not', () => {
  for (const page of ['index.html', 'shell.html']) assert.match(read('../../settings-ui/' + page), /href="glass\.css"/, page);
  assert.doesNotMatch(read('../../settings-ui/lock.html'), /glass/);
});

test('every local glass rule needs data-glass, and both system settings turn it off', () => {
  const css = read('../../settings-ui/glass.css').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selector] of css.matchAll(/(?:^|[{}])\s*([^{}@]+?)\s*\{/g)) {
    // Only top-level commas: :is() has its own.
    let flat = selector;
    while (/\([^()]*\)/.test(flat)) flat = flat.replace(/\([^()]*\)/g, '');
    for (const one of flat.split(',')) assert.match(one.trim(), /^:root\[data-glass=on\]/, one);
  }
  const off = css.slice(css.indexOf('@media (prefers-reduced-transparency: reduce), (forced-colors: active)'));
  assert.ok(off.length > 1);
  // Everything glass looks like goes through variables, so all are reset.
  const set = new Set([...css.matchAll(/(--glass-[\w-]+):/g)].map(m => m[1]));
  for (const name of set) {
    if (name === '--glass-rgb' || name === '--glass-alpha' || name === '--glass-base') continue;
    assert.match(off, new RegExp(name + ':[^;]+!important'), name);
  }
});

test('no text of the picker sits on the bare gradient', () => {
  assert.match(read('../../settings-ui/glass.css'), /:root\[data-glass=on\] body > main \{[^}]*background: var\(--glass-panel\)/);
});

test('dim text keeps 4.5:1 on the local panels over the gradient', () => {
  const css = read('../../settings-ui/glass.css');
  const share = Math.max(...[...css.matchAll(/\) (\d+)%, transparent\)/g)].map(m => +m[1] / 100));
  const rows = [...css.matchAll(/--glass-rgb: (\d+), (\d+), (\d+); --glass-alpha: (\.\d+); --glass-base: (#[0-9a-f]{6});/g)];
  assert.equal(rows.length, 3, 'light, dark by system, dark by setting');
  rows.forEach(([, r, g, b, a, base], i) => {
    const dim = i === 0 ? '#626262' : '#a1a5a5';
    for (const accent of ACCENTS) {
      const behind = over(channels(accent), share, channels(base));
      assert.ok(contrast(channels(dim), over([+r, +g, +b], +a, behind)) >= 4.5, dim + ' ' + accent);
    }
  });
});
