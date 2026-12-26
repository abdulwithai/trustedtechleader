import { test, describe } from 'node:test';
import './support/keep-alive.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateFeature, loadFeatures, collectPublicRoutes, collectCrmRoutes, startFeatureJobs, stopFeatureJobs } from '../src/features/index.mjs';
import { parseConfig } from '../src/config.mjs';
import { createLeadStore } from '../src/crm/store.mjs';

const okRoute = { limiter: 'none', run: async () => ({ body: { ok: true } }) };
const okCrm = { method: 'GET', pattern: /^\/x$/, run: async () => ({ body: {} }) };
const okJob = { name: 'tick', intervalMs: 1000, run: () => {} };

describe('validateFeature', () => {
  test('accepts a minimal feature and a full one', () => {
    assert.equal(validateFeature({ name: 'forms' }).name, 'forms');
    const full = validateFeature({
      name: 'forms-2',
      publicRoutes: {
        'POST /forms/submit': { limiter: 'forms', body: true, run: async () => ({ body: {} }) },
        'POST /chat/send': { limiter: 'chat', body: true, run: async () => ({ body: {} }) },
        'GET /chat/poll': { limiter: 'chatPoll', run: async () => ({ body: {} }) },
      },
      crmRoutes: [okCrm],
      bookingHook: { onBooked: () => {} },
      jobs: [okJob],
      uiScript: 'forms.js',
    });
    assert.equal(full.uiScript, 'forms.js');
  });

  test('rejects a bad name, a bad route key, a bad limiter and a missing run', () => {
    assert.throws(() => validateFeature({ name: 'Forms' }), /name must be/);
    assert.throws(() => validateFeature({ name: 'f', publicRoutes: { '/x': okRoute } }), /METHOD \/path/);
    assert.throws(() => validateFeature({ name: 'f', publicRoutes: { 'GET /x': { limiter: 'open', run() {} } } }), /limiter/);
    assert.throws(() => validateFeature({ name: 'f', publicRoutes: { 'GET /x': { limiter: 'none' } } }), /run function/);
  });

  test('rejects bad crm routes, hooks, jobs and script names', () => {
    assert.throws(() => validateFeature({ name: 'f', crmRoutes: [{ ...okCrm, method: 'HEAD' }] }), /method/);
    assert.throws(() => validateFeature({ name: 'f', crmRoutes: [{ ...okCrm, pattern: '/x' }] }), /RegExp/);
    assert.throws(() => validateFeature({ name: 'f', bookingHook: { onBooked: 'x' } }), /onBooked/);
    assert.throws(() => validateFeature({ name: 'f', jobs: [{ name: 'j', intervalMs: 0, run() {} }] }), /intervalMs/);
    assert.throws(() => validateFeature({ name: 'f', jobs: [{ name: 'j', intervalMs: 5 }] }), /run function/);
    assert.throws(() => validateFeature({ name: 'f', uiScript: 42 }), /uiScript/);
  });
});

describe('loadFeatures', () => {
  test('loads the three feature modules in order', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'ttl-load-features-'));
    try {
      const features = await loadFeatures({
        config: parseConfig({ OWNER_TIMEZONE: 'UTC' }),
        leadStore: await createLeadStore({ dataDir }),
        email: { configured: true, send: async () => ({ id: 'fake' }) },
        log: { debug() {}, info() {}, warn() {}, error() {} },
        dataDir,
        now: () => Date.parse('2026-12-01T00:00:00Z'),
        publicSiteUrl: 'https://trustedtechleader.com',
      });
      assert.deepEqual(features.map((f) => f.name), ['forms', 'chat', 'campaigns']);
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });
});

describe('collectPublicRoutes', () => {
  test('merges the routes of all features', () => {
    const merged = collectPublicRoutes([
      { name: 'a', publicRoutes: { 'GET /a': okRoute } },
      { name: 'b' },
      { name: 'c', publicRoutes: { 'POST /c': okRoute } },
    ]);
    assert.deepEqual(Object.keys(merged), ['GET /a', 'POST /c']);
  });

  test('a key defined by two features throws', () => {
    assert.throws(
      () => collectPublicRoutes([
        { name: 'a', publicRoutes: { 'POST /dup': okRoute } },
        { name: 'b', publicRoutes: { 'POST /dup': okRoute } },
      ]),
      /Route collision: POST \/dup/,
    );
  });
});

describe('startFeatureJobs', () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // Waits for a condition, up to a deadline, instead of a fixed sleep. On Windows a 1 ms timer takes about 16 ms,
  // so a fixed window can hold fewer ticks than the test expects and fail intermittently.
  const waitUntil = async (check, timeoutMs = 2000) => {
    const deadline = Date.now() + timeoutMs;
    while (!check() && Date.now() < deadline) await wait(2);
  };
  const silentLog = { error() {}, info() {} };

  test('runs each job on its interval and stops them all on stop()', async () => {
    let runs = 0;
    const jobs = startFeatureJobs([{ name: 'f', jobs: [{ name: 'tick', intervalMs: 5, run: () => { runs += 1; } }] }], { log: silentLog });
    assert.equal(jobs.count, 1);
    await waitUntil(() => runs >= 2);
    assert.ok(runs >= 2, `expected several runs, got ${runs}`);
    jobs.stop();
    const atStop = runs;
    await wait(30);
    assert.equal(runs, atStop);
    jobs.stop(); // a second stop is harmless
  });

  test('a run never overlaps the previous one', async () => {
    let active = 0;
    let maxActive = 0;
    const jobs = startFeatureJobs([{
      name: 'f',
      jobs: [{
        name: 'slow',
        intervalMs: 2,
        run: async () => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          await wait(15);
          active -= 1;
        },
      }],
    }], { log: silentLog });
    await wait(80);
    jobs.stop();
    await wait(25); // let an in-flight run finish
    assert.equal(maxActive, 1);
  });

  test('a failing run is logged by name and code only, and the job keeps running', async () => {
    const logged = [];
    let calls = 0;
    const jobs = startFeatureJobs([{
      name: 'f',
      jobs: [{
        name: 'boom',
        intervalMs: 3,
        run: () => {
          calls += 1;
          const err = new Error('contains visitor@example.com');
          err.code = 'E_TEST';
          throw err;
        },
      }],
    }], { log: { error: (msg) => logged.push(msg), info() {} } });
    await waitUntil(() => calls >= 2 && logged.length >= 2);
    jobs.stop();
    assert.ok(calls >= 2, 'job kept running after a failure');
    assert.ok(logged.length >= 2);
    assert.ok(logged.every((msg) => msg === 'Feature job failed: f/boom (E_TEST)'));
    assert.ok(!logged.join(' ').includes('example.com'));
  });
});

describe('collectCrmRoutes', () => {
  const run = async () => ({ body: {} });

  test('merges the CRM routes of all features', () => {
    const merged = collectCrmRoutes([
      { name: 'a', crmRoutes: [{ method: 'GET', pattern: /^\/a$/, run }] },
      { name: 'b', crmRoutes: [{ method: 'POST', pattern: /^\/a$/, run }, { method: 'GET', pattern: /^\/b$/, run }] },
    ]);
    assert.equal(merged.length, 3, 'same pattern under another method is not a collision');
  });

  test('the same method and pattern defined twice throws, naming both features', () => {
    assert.throws(
      () => collectCrmRoutes([
        { name: 'forms', crmRoutes: [{ method: 'GET', pattern: /^\/x\/([a-z]+)$/, run }] },
        { name: 'chat', crmRoutes: [{ method: 'GET', pattern: /^\/x\/([a-z]+)$/, run }] },
      ]),
      /CRM route collision: GET \^\\\/x\\\/\(\[a-z\]\+\)\$ .*"forms".*"chat"/,
    );
  });
});

describe('stopFeatureJobs', () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const silentLog = { error() {}, info() {} };

  test('waits for a job that is already running before resolving', async () => {
    let started = false;
    let finished = false;
    const jobs = startFeatureJobs([{
      name: 'f',
      jobs: [{ name: 'slow', intervalMs: 5, run: async () => { started = true; await wait(80); finished = true; } }],
    }], { log: silentLog });
    const deadline = Date.now() + 2000;
    while (!started && Date.now() < deadline) await wait(2);
    assert.ok(started, 'the job is running');

    const result = await stopFeatureJobs(jobs, { timeoutMs: 2000 });
    assert.equal(result.timedOut, false);
    assert.equal(finished, true, 'the in-flight run finished before stopFeatureJobs resolved');
  });

  test('gives up after the timeout when a job never finishes', async () => {
    const jobs = startFeatureJobs([{
      name: 'f',
      jobs: [{ name: 'stuck', intervalMs: 5, run: () => new Promise(() => {}) }],
    }], { log: silentLog });
    await wait(30);
    const began = Date.now();
    const result = await stopFeatureJobs(jobs, { timeoutMs: 50 });
    assert.equal(result.timedOut, true);
    assert.ok(Date.now() - began < 1000, 'bounded by the timeout');
  });
});
