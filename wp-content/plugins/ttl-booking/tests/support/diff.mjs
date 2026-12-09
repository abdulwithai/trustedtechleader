#!/usr/bin/env node
/**
 * Differential request tool: sends the same request to the Node booking service and to the WordPress plugin, then compares.
 *
 * Usage:
 *   node diff.mjs <METHOD> <PATH> [jsonBody|-] [Header:value ...] [--ignore=key1,key2] [--node=URL] [--wp=URL]
 *
 *   PATH is relative to the API root, for example /config or /book (no /api/booking prefix).
 *   Node: http://127.0.0.1:9300/api/booking<PATH>     WordPress: http://localhost:9200/wpapi/booking<PATH>
 *   jsonBody: a JSON string, or "-" for none. Sent with Content-Type application/json unless you pass a Content-Type header.
 *   Header:value arguments apply to both requests (for example Origin:http://localhost:9200 or Content-Type:text/plain).
 *   --ignore: body keys removed at any depth before comparing (ids, tokens, times).
 *
 * Compared: status, content-type, retry-after, access-control-*, vary, cache-control, x-content-type-options, and the JSON body
 * (key order ignored). Non-JSON bodies are compared as text.
 *
 * Exit codes: 0 PASS, 1 DIFF, 2 a request failed (service not running, timeout).
 * Requires Node 20 or newer. No dependencies.
 */

const DEFAULT_NODE = 'http://127.0.0.1:9300/api/booking';
const DEFAULT_WP = 'http://localhost:9200/wpapi/booking';
const COMPARED_HEADERS = [
  'content-type',
  'retry-after',
  'access-control-allow-origin',
  'access-control-allow-methods',
  'access-control-allow-headers',
  'access-control-max-age',
  'vary',
  'cache-control',
  'x-content-type-options',
];
// Header names have at least two characters, so a Windows drive letter ("D:/...") is never taken for a header.
const HEADER_RE = /^[A-Za-z][A-Za-z0-9-]+:/;
const TIMEOUT_MS = 10_000;

/** Parses argv into positional values, headers and options. */
function parseArgs(args) {
  const opts = { ignore: [], node: DEFAULT_NODE, wp: DEFAULT_WP };
  const positional = [];
  const headers = [];
  for (const arg of args) {
    if (arg.startsWith('--ignore=')) opts.ignore = arg.slice(9).split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg.startsWith('--node=')) opts.node = arg.slice(7);
    else if (arg.startsWith('--wp=')) opts.wp = arg.slice(5);
    else if (HEADER_RE.test(arg) && !arg.startsWith('{') && !arg.startsWith('[')) headers.push(arg);
    else positional.push(arg);
  }
  const [method, rawPath, body] = positional;
  if (!method || !rawPath) throw new Error('usage: node diff.mjs <METHOD> <PATH> [jsonBody|-] [Header:value ...] [--ignore=a,b]');
  // Git Bash rewrites arguments that start with "/" into Windows paths (C:/Program Files/Git/config). Undo that.
  const path = rawPath.replace(/^[A-Za-z]:[\\/].*?[\\/]Git[\\/]/, '/');
  if (!path.startsWith('/')) throw new Error('PATH must start with / (Git Bash: prefix the command with MSYS_NO_PATHCONV=1)');
  return {
    ...opts,
    method: method.toUpperCase(),
    path,
    body: body === undefined || body === '-' ? null : body,
    headers,
  };
}

/** Builds the header object for fetch. Adds application/json when a body is sent without a Content-Type header. */
function buildHeaders(extra, hasBody) {
  const out = {};
  for (const line of extra) {
    const idx = line.indexOf(':');
    out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  const hasType = Object.keys(out).some((k) => k.toLowerCase() === 'content-type');
  if (hasBody && !hasType) out['Content-Type'] = 'application/json';
  return out;
}

/** Recursively drops the named keys from parsed JSON. */
function stripKeys(value, ignore) {
  if (Array.isArray(value)) return value.map((v) => stripKeys(v, ignore));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (!ignore.includes(k)) out[k] = stripKeys(v, ignore);
    }
    return out;
  }
  return value;
}

/** Stable JSON text with sorted object keys, so key order does not matter. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Sends one request and returns status, selected headers and the normalised body. */
async function send(label, url, opts) {
  let res;
  try {
    res = await fetch(url, {
      method: opts.method,
      headers: buildHeaders(opts.headers, opts.body !== null),
      body: opts.body,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const reason = err?.name === 'TimeoutError' ? 'timeout' : (err?.cause?.code ?? err?.code ?? 'network error');
    throw new Error(`${label} request failed: ${reason} (${url})`);
  }
  const text = await res.text();
  const headers = {};
  for (const name of COMPARED_HEADERS) headers[name] = res.headers.get(name);

  let bodyText = text;
  let parsed = null;
  let isJson = false;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
      isJson = true;
    } catch {
      isJson = false;
    }
  }
  if (isJson) bodyText = canonical(stripKeys(parsed, opts.ignore));
  return { label, url, status: res.status, headers, body: text, bodyText, isJson };
}

/** Prints one side. */
function printSide(side) {
  console.log(`--- ${side.label}  ${side.status}  ${side.url}`);
  for (const [name, value] of Object.entries(side.headers)) {
    if (value !== null) console.log(`    ${name}: ${value}`);
  }
  const shown = side.body.length > 800 ? `${side.body.slice(0, 800)}...(truncated)` : side.body;
  console.log(`    body: ${shown || '(empty)'}`);
}

/** Lists the differences between the two sides. */
function differences(a, b) {
  const out = [];
  if (a.status !== b.status) out.push(`status ${a.status} vs ${b.status}`);
  for (const name of COMPARED_HEADERS) {
    if (a.headers[name] !== b.headers[name]) out.push(`header ${name}: ${a.headers[name]} vs ${b.headers[name]}`);
  }
  if (a.bodyText !== b.bodyText) out.push('body differs (after --ignore keys and key-order normalisation)');
  return out;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const nodeUrl = opts.node + opts.path;
  const wpUrl = opts.wp + opts.path;
  const [nodeSide, wpSide] = await Promise.all([
    send('NODE', nodeUrl, opts),
    send('WP  ', wpUrl, opts),
  ]);
  printSide(nodeSide);
  printSide(wpSide);
  if (opts.ignore.length) console.log(`ignored body keys: ${opts.ignore.join(', ')}`);

  const diffs = differences(nodeSide, wpSide);
  if (diffs.length === 0) {
    console.log('VERDICT: PASS');
    return 0;
  }
  console.log('VERDICT: DIFF');
  for (const d of diffs) console.log(`  - ${d}`);
  return 1;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`ERROR: ${err.message}`);
    process.exit(2);
  },
);
