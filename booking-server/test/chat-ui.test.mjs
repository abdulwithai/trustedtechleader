import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

// The CRM runs under CSP script-src 'self' and style-src 'self': the chat script must not build markup from strings
// or set inline styles. These checks catch the common mistakes without a browser.
const raw = await readFile(fileURLToPath(new URL('../crm-ui/chat.js', import.meta.url)), 'utf8');
// Comments are removed first: the header explains the rule in words.
const js = raw
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');
const css = await readFile(fileURLToPath(new URL('../crm-ui/chat.css', import.meta.url)), 'utf8');

test('chat.js never uses innerHTML, eval or inline style attributes', () => {
  assert.equal(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(js), false);
  assert.equal(/['"]style['"]\s*:|\.style\./.test(js), false, 'no inline styles set from script');
});

test('chat.js registers its view through TTLCRM and links its stylesheet itself', () => {
  assert.ok(js.includes('T.registerView({ id: VIEW_ID'));
  assert.ok(js.includes("link.href = 'assets/chat.css'"));
});

test('chat.css is plain stylesheet text with no script or remote imports', () => {
  assert.equal(/@import|url\(\s*['"]?https?:|expression\(/i.test(css), false);
});

// Regression: chat.js once called window.TTLCRM.api(method, path, body). The public API is api(path, { method, body }).
// Each view script is run in a vm context with a fake window.TTLCRM and a stub DOM, then its render() is called. The
// fake api records every call, so the test can check the request signature the view actually uses.
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

function stubNode() {
  return {
    firstChild: null,
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    dataset: {},
    style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    appendChild(child) { return child; },
    insertBefore(child) { return child; },
    removeChild(child) { return child; },
    replaceChildren() {},
    setAttribute() {},
    removeAttribute() {},
    addEventListener() {},
    removeEventListener() {},
    focus() {},
    select() {},
    remove() {},
    append() {},
    prepend() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    contains() { return false; }
  };
}

async function renderViewScript(name) {
  const source = await readFile(fileURLToPath(new URL(`../crm-ui/${name}`, import.meta.url)), 'utf8');
  const calls = [];
  const registered = [];
  const T = {
    registerView(view) { registered.push(view); },
    api(path, opts) { calls.push({ path, opts }); return new Promise(() => {}); },
    el() { return stubNode(); },
    toast() {}
  };
  const sandbox = {
    console,
    setInterval: () => 0,
    clearInterval() {},
    setTimeout: () => 0,
    clearTimeout() {},
    document: { hidden: false, head: stubNode(), createElement: () => stubNode(), querySelector: () => null }
  };
  sandbox.window = sandbox;
  sandbox.TTLCRM = T;
  vm.runInNewContext(source, sandbox, { filename: name });
  assert.equal(registered.length, 1, `${name} registers exactly one view`);
  registered[0].render(stubNode());
  return calls;
}

function assertApiSignature(calls, prefixes) {
  assert.ok(calls.length > 0, 'the view makes at least one request on render');
  for (const { path, opts } of calls) {
    assert.equal(typeof path, 'string', 'path is a string');
    assert.ok(path !== 'GET' && !METHODS.includes(path), `path is not a method name: ${path}`);
    assert.ok(prefixes.some((prefix) => path.startsWith(prefix)), `path ${path} starts with one of ${prefixes}`);
    assert.equal(typeof opts, 'object', 'second argument is an options object');
    assert.ok(METHODS.includes(opts.method), `opts.method is a method: ${opts.method}`);
  }
  assert.equal(calls[0].opts.method, 'GET', 'first request is a GET');
}

test('chat.js calls TTLCRM.api(path, { method, body }) on render', async () => {
  const calls = await renderViewScript('chat.js');
  assertApiSignature(calls, ['chat/']);
});

test('campaigns.js calls TTLCRM.api(path, { method, body }) on render', async () => {
  const calls = await renderViewScript('campaigns.js');
  assertApiSignature(calls, ['campaigns/']);
});

test('forms.js calls TTLCRM.api(path, { method, body }) on render', async () => {
  const calls = await renderViewScript('forms.js');
  assertApiSignature(calls, ['forms']);
});
