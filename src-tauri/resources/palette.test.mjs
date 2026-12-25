// Run with: node --test src-tauri/resources/palette.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const source = readFileSync(new URL('./palette.js', import.meta.url), 'utf8');
const flush = () => new Promise(r => setTimeout(r, 0));

class Node {
  constructor(tag, doc) {
    this.tagName = tag; this.doc = doc; this.children = []; this.attrs = {}; this.style = {};
    this.dataset = {}; this.listeners = {}; this.parentNode = null; this.hidden = false;
    this.value = ''; this.className = ''; this.open = false; this._text = '';
    this.classList = { contains: () => false };
  }
  set textContent(v) { this.children = []; this._text = String(v); }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  set innerHTML(_) { throw new Error('innerHTML must not be used'); }
  get isConnected() { return this.tagName === 'html' || !!(this.parentNode && this.parentNode.isConnected); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  removeAttribute(k) { delete this.attrs[k]; }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  append(...c) { c.forEach(x => this.appendChild(x)); }
  replaceChildren(...c) { this.children = []; this._text = ''; this.append(...c); }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(x => x !== this);
    this.parentNode = null;
  }
  attachShadow() {
    this.shadow = new Node('#shadow', this.doc);
    this.shadow.parentNode = this; this.shadow.host = this; this.doc.shadows.push(this.shadow);
    return this.shadow;
  }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  contains(n) { while (n && n !== this) n = n.parentNode; return !!n; }
  fire(type, event = {}) { (this.listeners[type] || []).forEach(fn => fn({ target: this, stopPropagation() {}, preventDefault() {}, ...event })); }
  dispatchEvent(event) { this.doc.dispatched.push({ node: this, event }); this.onDispatch?.(event); return !event.defaultPrevented; }
  focus() {
    let n = this;
    while (n.parentNode && n.tagName !== '#shadow') n = n.parentNode;
    if (n.tagName === '#shadow') { n.activeElement = this; this.doc.activeElement = n.host; }
    else this.doc.activeElement = this;
  }
  showModal() { this.open = true; }
  close() { this.open = false; this.fire('close'); }
  all() { return this.children.flatMap(c => [c, ...c.all(), ...(c.shadow ? c.shadow.children.flatMap(x => [x, ...x.all()]) : [])]); }
}

const REPLIES = [
  { id: 'r1', title: 'Saudação', text: 'Olá! Como posso ajudar?' },
  { id: 'r2', title: 'Horário', text: 'Atendemos das 8h às 17h' },
];
const DATA = {
  accounts: [
    { id: 'a', name: 'Work', unread: 2, color: '#1daa61', current: true },
    { id: 'b', name: 'Home', unread: 0, color: null, current: false },
  ],
  modes: [{ id: 's-1', name: 'Foco' }],
  active_mode: null,
  replies: REPLIES,
};

function harness({ data = DATA, composer = true, handled = true, lang = 'en', origin = 'https://web.whatsapp.com', invoke } = {}) {
  const doc = { shadows: [], dispatched: [], activeElement: null };
  const html = new Node('html', doc), body = new Node('body', doc);
  html.appendChild(body);
  const box = new Node('div', doc);
  body.appendChild(box);
  if (handled) box.onDispatch = e => { e.defaultPrevented = true; };
  const commands = [], calls = [], keyEvents = [], listeners = {}, timers = [];
  const state = { composer };
  Object.assign(doc, {
    documentElement: html, body,
    createElement: tag => new Node(tag, doc),
    querySelector: sel => sel === '#main footer [contenteditable="true"]' && state.composer ? box : null,
    execCommand: (...args) => { commands.push(args); return true; },
    createRange: () => ({
      selectNodeContents(n) { this.startContainer = n; }, collapse(toStart) { this.atEnd = !toStart; },
      cloneRange() { return this; },
    }),
  });
  // Like Chromium: focusing the palette's box drops the page's caret.
  const selection = {
    ranges: [],
    get rangeCount() { return this.ranges.length; },
    get anchorNode() { return this.ranges[0]?.startContainer ?? null; },
    getRangeAt(i) { return this.ranges[i]; },
    removeAllRanges() { this.ranges = []; },
    addRange(r) { this.ranges.push(r); },
  };
  const window = {
    location: { origin }, __WR_LANG: lang, getSelection: () => selection,
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    __TAURI__: { core: { invoke(cmd, args) {
      calls.push([cmd, args]);
      if (invoke) return invoke(cmd, args);
      return Promise.resolve(cmd === 'palette_state' ? JSON.parse(JSON.stringify(data)) : null);
    } } },
  };
  class DataTransfer {
    constructor() { this.data = {}; }
    setData(k, v) { this.data[k] = v; }
    getData(k) { return this.data[k] || ''; }
  }
  class ClipboardEvent {
    constructor(type, init) { Object.assign(this, init, { type, defaultPrevented: false }); }
  }
  runInNewContext(source, {
    window, document: doc, DataTransfer, ClipboardEvent,
    setTimeout: (fn, ms) => timers.push({ fn, ms }),
    KeyboardEvent: class { constructor(type, init) { keyEvents.push([type, init]); } },
    getComputedStyle: () => ({ color: 'rgb(0, 0, 0)' }), matchMedia: () => ({ matches: false }),
  });
  const root = () => doc.shadows.map(s => s).reverse().find(s => s.host.isConnected);
  const all = () => root() ? root().children.flatMap(c => [c, ...c.all()]) : [];
  const find = role => all().find(n => n.attrs.role === role);
  const options = () => all().filter(n => n.attrs.role === 'option');
  const press = (key, extra = {}, type = 'keydown') => {
    const e = {
      type, key, code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, repeat: false,
      isComposing: false, defaultPrevented: false, stopped: false, ...extra,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() {},
      stopImmediatePropagation() { this.stopped = true; },
    };
    (listeners[type] || []).forEach(fn => fn(e));
    return e;
  };
  const chord = (extra = { ctrlKey: true }) => press('K', { code: 'KeyK', shiftKey: true, ...extra });
  const type = value => { const i = find('combobox'); i.value = value; i.fire('input'); };
  const select = title => {
    const at = options().findIndex(o => o.textContent.includes(title));
    assert.ok(at >= 0, 'option ' + title);
    for (let i = 0; i < at; i++) press('ArrowDown');
  };
  const pasted = () => doc.dispatched.filter(d => d.event.type === 'paste').map(d => d.event.clipboardData.getData('text/plain'));
  return {
    window, doc, box, selection, state, commands, calls, keyEvents, timers, root, all, find, options, press, chord, type, select, pasted,
    palette: () => window.__wastawPalette,
    async open() { window.__wastawPalette.open(); await flush(); },
  };
}

test('only runs on WhatsApp Web, and touches no DOM until opened', () => {
  assert.equal(harness({ origin: 'https://example.com' }).window.__wastawPalette, undefined);
  const h = harness();
  assert.equal(h.doc.shadows.length, 0);
  assert.equal(h.calls.length, 0);
});

test('match ignores case and accents and needs every word in the title or text', () => {
  const { _match } = harness().palette();
  const item = { title: 'Saudação', text: 'Olá! Como posso ajudar?' };
  assert.ok(_match('', item));
  assert.ok(_match('SAUDACAO', item));
  assert.ok(_match('ola ajudar', item));
  assert.ok(_match('saudacao como', item));
  assert.ok(!_match('saudacao amanha', item));
  assert.ok(_match('istanbul', { title: 'İstanbul', text: '' }));
  assert.ok(_match('foco', { title: 'Foco' }));
});

test('insert sends one plain-text paste to the composer', () => {
  const h = harness();
  assert.equal(h.palette()._insert('line 1\nline 2'), true);
  assert.equal(h.doc.dispatched.length, 1);
  assert.equal(h.doc.dispatched[0].node, h.box);
  assert.deepEqual(h.pasted(), ['line 1\nline 2']);
  assert.equal(h.commands.length, 0);
  assert.equal(h.keyEvents.length, 0);
});

test('an unhandled paste falls back to insertText once', () => {
  const h = harness({ handled: false });
  assert.equal(h.palette()._insert('hi'), true);
  assert.deepEqual(h.commands, [['insertText', false, 'hi']]);
  assert.equal(h.keyEvents.length, 0);
});

test('without a composer nothing happens and insert returns false', () => {
  const h = harness({ composer: false });
  assert.equal(h.palette()._insert('hi'), false);
  assert.equal(h.doc.dispatched.length, 0);
  assert.equal(h.commands.length, 0);
});

test('Ctrl/Cmd+Shift+K opens and closes, and does not reach the page', async () => {
  const h = harness();
  const first = h.chord();
  await flush();
  assert.ok(first.defaultPrevented && first.stopped);
  assert.ok(h.find('combobox'));
  assert.ok(h.find('listbox'));
  assert.deepEqual(h.calls[0], ['palette_state', undefined]);
  h.chord({ metaKey: true });
  assert.equal(h.root(), undefined);
});

test('the list is a combobox with replies, accounts and scenes', async () => {
  const h = harness();
  await h.open();
  const text = h.options().map(o => o.textContent).join('|');
  for (const word of ['Saudação', 'Horário', 'Work', 'Home', 'No scene', 'Foco']) assert.ok(text.includes(word), word);
  const input = h.find('combobox');
  assert.equal(h.root().activeElement, input);
  assert.equal(input.attrs['aria-activedescendant'], h.options()[0].attrs.id);
  h.press('ArrowUp');
  assert.equal(input.attrs['aria-activedescendant'], h.options().at(-1).attrs.id);
  assert.equal(h.options().at(-1).attrs['aria-selected'], 'true');
});

test('keys typed in the palette never reach WhatsApp', async () => {
  const h = harness();
  await h.open();
  for (const key of ['a', 'Enter', 'Escape', 'ArrowDown']) {
    if (!h.root()) await h.open();
    assert.ok(h.press(key).stopped, key);
  }
});

test('Enter fills the composer with the reply, closes, and keeps no reply around', async () => {
  const h = harness();
  await h.open();
  const list = h.find('listbox');
  h.type('horario');
  assert.equal(h.options().length, 1 + 4);
  const enter = h.press('Enter');
  assert.ok(enter.defaultPrevented && enter.stopped);
  assert.deepEqual(h.pasted(), [REPLIES[1].text]);
  assert.equal(h.doc.activeElement, h.box);
  assert.equal(h.root(), undefined);
  assert.equal(list.textContent, '');
  assert.equal(h.keyEvents.length, 0);
  assert.deepEqual(h.calls.map(c => c[0]), ['palette_state']);
});

test('a held Enter cannot send what was just inserted', async () => {
  const h = harness();
  await h.open();
  h.press('Enter');
  const repeat = h.press('Enter', { repeat: true });
  assert.ok(repeat.defaultPrevented && repeat.stopped);
  assert.ok(h.press('Enter', {}, 'keyup').stopped);
  const own = h.press('Enter');
  assert.ok(!own.defaultPrevented && !own.stopped, "the user's next Enter is their own");
});

test('without an open chat the palette stays and says so', async () => {
  const h = harness({ composer: false });
  await h.open();
  h.press('Enter');
  assert.ok(h.find('combobox'));
  assert.equal(h.find('status').textContent, 'Open a chat first');
  assert.equal(h.options().length, 6 + 4);
  assert.equal(h.doc.dispatched.length, 0);
  assert.equal(h.commands.length, 0);
});

test('clicking a reply fills the composer too', async () => {
  const h = harness();
  await h.open();
  h.options()[0].fire('click');
  assert.deepEqual(h.pasted(), [REPLIES[0].text]);
});

test('Escape closes and returns focus', async () => {
  const h = harness();
  h.box.focus();
  await h.open();
  h.press('Escape');
  assert.equal(h.root(), undefined);
  assert.equal(h.doc.activeElement, h.box);
});

test('accounts and scenes are switched through their commands', async () => {
  for (const [title, expected] of [
    ['Home', ['switch_account', { id: 'b' }]],
    ['Foco', ['set_mode', { id: 's-1' }]],
    ['No scene', ['set_mode', { id: null }]],
  ]) {
    const h = harness();
    await h.open();
    h.select(title);
    h.press('Enter');
    assert.equal(JSON.stringify(h.calls.at(-1)), JSON.stringify(expected), title);
    assert.equal(h.root(), undefined);
  }
});

test('with no replies a button opens Settings', async () => {
  const h = harness({ data: { ...DATA, replies: [] } });
  await h.open();
  const add = h.all().find(n => n.tagName === 'button');
  assert.equal(add.hidden, false);
  assert.equal(add.textContent, 'Add replies in Settings');
  add.focus();
  h.press('Enter', { repeat: true });
  assert.equal(h.calls.at(-1)[0], 'palette_state', 'a held Enter does nothing');
  assert.ok(h.press('Enter').defaultPrevented);
  assert.ok(h.press('Enter', {}, 'keyup').stopped, 'the release stays out of the composer');
  assert.equal(h.calls.at(-1)[0], 'open_app_panel');
  assert.equal(h.root(), undefined);
});

test('user text is shown as text, and a bad colour is not used', async () => {
  const h = harness({ data: {
    accounts: [{ id: 'a', name: '<img src=x>', unread: 0, color: 'url(x)', current: true }],
    modes: [], active_mode: null, replies: [{ id: 'r', title: '<b>t</b>', text: 'x' }],
  } });
  await h.open();
  assert.ok(h.options().some(o => o.textContent.includes('<b>t</b>')));
  assert.ok(h.all().every(n => !n.style.background));
});

test('a palette closed before the answer arrives renders nothing', async () => {
  let answer;
  const h = harness({ invoke: () => new Promise(r => { answer = r; }) });
  h.palette().open();
  const list = h.find('listbox');
  h.palette().close();
  answer(DATA);
  await flush();
  assert.equal(list.textContent, '');
});

test('a refused command (app locked) shows a message and no items', async () => {
  const h = harness({ invoke: () => Promise.reject(new Error('locked')) });
  await h.open();
  assert.equal(h.options().length, 0);
  assert.equal(h.find('status').textContent, 'The palette is not available right now');
});

test('every language has its own name and messages, Arabic reads right to left', async () => {
  const names = { 'pt-BR': 'Paleta rápida', en: 'Quick palette', es: 'Paleta rápida', ar: 'اللوحة السريعة', id: 'Palet cepat', tr: 'Hızlı palet' };
  const messages = new Set();
  for (const [lang, name] of Object.entries(names)) {
    const h = harness({ lang, composer: false });
    await h.open();
    const dialog = h.all().find(n => n.tagName === 'dialog');
    assert.equal(dialog.attrs['aria-label'], name);
    assert.equal(dialog.attrs.dir, lang === 'ar' ? 'rtl' : 'ltr');
    h.press('Enter');
    const message = h.find('status').textContent;
    assert.ok(message && !message.includes('undefined'));
    messages.add(message);
    assert.ok(!dialog.textContent.includes('undefined'));
  }
  assert.equal(messages.size, 6);
});

test('the caret comes back where it was before the text goes in', async () => {
  const h = harness({ handled: false });
  const caret = { startContainer: h.box, cloneRange() { return this; } };
  h.selection.addRange(caret);
  h.box.focus();
  await h.open();
  h.selection.removeAllRanges();
  let atInsert;
  h.doc.execCommand = () => { atInsert = h.selection.ranges[0]; return true; };
  h.press('Enter');
  assert.equal(atInsert, caret);
});

test('with no caret in the composer the text goes at its end', () => {
  const h = harness({ handled: false });
  h.palette()._insert('x');
  const [range] = h.selection.ranges;
  assert.equal(range.startContainer, h.box);
  assert.equal(range.atEnd, true);
});

const REMINDERS = [['15m', 'In 15 minutes'], ['1h', 'In 1 hour'], ['3h', 'In 3 hours'], ['tomorrow', 'Tomorrow at 08:00']];
const active = h => h.find('combobox').attrs['aria-activedescendant'];
const selected = h => h.options().filter(o => o.attrs['aria-selected'] === 'true');

test('the four reminders come last, stay for any search and carry it as the note', async () => {
  const h = harness();
  await h.open();
  const titles = () => h.options().slice(-4).map(o => o.children.find(c => c.className === 'name').textContent);
  assert.deepEqual(titles(), REMINDERS.map(r => r[1]));
  assert.ok(h.find('listbox').textContent.includes('Reminders'));
  h.type('  call back zzz ');
  assert.equal(h.options().length, 4);
  assert.deepEqual(titles(), REMINDERS.map(r => r[1]));
  for (const o of h.options()) assert.equal(o.children.find(c => c.className === 'detail').textContent, 'call back zzz');
});

test('with nothing else found, Enter makes no reminder until an arrow picks one', async () => {
  const h = harness();
  await h.open();
  h.type('zzz');
  assert.equal(h.find('status').textContent, 'Nothing found');
  assert.equal(active(h), undefined);
  assert.equal(selected(h).length, 0);
  h.press('Enter');
  await flush();
  assert.ok(h.find('combobox'));
  assert.equal(h.calls.length, 1);
  h.press('ArrowDown');
  assert.equal(active(h), h.options()[0].attrs.id);
  h.type('zzzz');
  assert.equal(active(h), undefined);
  h.press('ArrowUp');
  assert.equal(active(h), h.options()[3].attrs.id);
  assert.equal(selected(h).length, 1);
});

test('a search that finds something still highlights its first hit', async () => {
  const h = harness();
  await h.open();
  h.type('horario');
  assert.equal(active(h), h.options()[0].attrs.id);
});

test('picking a reminder adds it, closes and confirms for a moment', async () => {
  for (const [when, label] of REMINDERS) {
    const h = harness();
    await h.open();
    h.type(' call back ');
    h.press('ArrowDown');
    for (let i = 0; i < REMINDERS.findIndex(r => r[0] === when); i++) h.press('ArrowDown');
    assert.ok(selected(h)[0].textContent.includes(label));
    h.press('Enter');
    assert.ok(h.press('Enter', { repeat: true }).stopped);
    await flush();
    assert.equal(JSON.stringify(h.calls.at(-1)), JSON.stringify(['add_reminder', { note: 'call back', when }]));
    assert.equal(h.calls.length, 2);
    assert.equal(h.find('combobox'), undefined);
    assert.equal(h.find('status').textContent, 'Reminder set');
    assert.equal(h.doc.dispatched.length, 0);
    assert.equal(h.commands.length, 0);
    h.timers.forEach(t => t.fn());
    assert.equal(h.root(), undefined);
  }
});

test('a clicked reminder is added once, however often it is picked while waiting', async () => {
  let answer;
  const h = harness({ invoke: cmd => cmd === 'palette_state' ? Promise.resolve(DATA) : new Promise(r => { answer = r; }) });
  await h.open();
  h.options().at(-1).fire('click');
  h.options().at(-1).fire('click');
  assert.equal(h.calls.filter(c => c[0] === 'add_reminder').length, 1);
  assert.equal(JSON.stringify(h.calls.at(-1)[1]), JSON.stringify({ note: '', when: 'tomorrow' }));
  answer(null);
  await flush();
  assert.equal(h.find('combobox'), undefined);
});

test('a full list is said in the palette, which stays open', async () => {
  for (const [error, message] of [['full', 'You already have 50 reminders. Delete some in Settings.'], ['locked', 'The palette is not available right now']]) {
    const h = harness({ invoke: cmd => cmd === 'palette_state' ? Promise.resolve(DATA) : Promise.reject(error) });
    await h.open();
    h.options().at(-1).fire('click');
    await flush();
    assert.ok(h.find('combobox'));
    assert.equal(h.find('status').textContent, message);
    h.options().at(-1).fire('click');
    assert.equal(h.calls.filter(c => c[0] === 'add_reminder').length, 2, 'it can be tried again');
  }
});

test('the answer is still shown when the palette was closed meanwhile', async () => {
  let refuse;
  const h = harness({ invoke: cmd => cmd === 'palette_state' ? Promise.resolve(DATA) : new Promise((_, r) => { refuse = r; }) });
  await h.open();
  h.options().at(-1).fire('click');
  h.press('Escape');
  refuse('full');
  await flush();
  assert.equal(h.find('status').textContent, 'You already have 50 reminders. Delete some in Settings.');
});

test('reminders speak every language', async () => {
  const groups = { 'pt-BR': 'Lembretes', en: 'Reminders', es: 'Recordatorios', ar: 'التذكيرات', id: 'Pengingat', tr: 'Hatırlatıcılar' };
  const done = new Set();
  for (const [lang, group] of Object.entries(groups)) {
    const h = harness({ lang });
    await h.open();
    assert.ok(h.find('listbox').textContent.includes(group), lang);
    assert.ok(!h.find('listbox').textContent.includes('undefined'), lang);
    h.options().at(-1).fire('click');
    await flush();
    done.add(h.find('status').textContent);
  }
  assert.equal(done.size, 6);
});
