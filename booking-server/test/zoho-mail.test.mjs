import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createZohoAuth } from '../src/zoho-auth.mjs';
import { createEmailNotifier } from '../src/notify-email.mjs';

// All tests use fake fetch functions: no network.

const CREDS = { clientId: 'cid-test', clientSecret: 'csec-test', refreshToken: 'rtok-test' };
const MSG = { to: 'guest@example.com', subject: 'Hi', html: '<p>Hello</p>', text: 'Hello' };

function jsonRes(status, body) {
  return { status, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } };
}

/** Records every request; the handler returns { status, body, headers } or throws for unexpected requests. */
function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const call = { url: String(url), method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body };
    calls.push(call);
    const r = await handler(call, calls);
    if (!r) throw new Error(`unexpected request ${call.method} ${call.url}`);
    return new Response(r.body ?? '', { status: r.status ?? 200, headers: r.headers });
  };
  fn.calls = calls;
  return fn;
}

/** Answers the token endpoint with AT-1, AT-2, ... and passes everything else to route. */
function withTokens(route, expiresIn = 3600) {
  let n = 0;
  return async (call, calls) => {
    if (call.url.endsWith('/oauth/v2/token')) {
      n += 1;
      return jsonRes(200, { access_token: `AT-${n}`, expires_in: expiresIn });
    }
    return route(call, calls);
  };
}

/** Default Mail API behaviour. Each override may be a response object or a function(call) returning one. */
function mailRoute(overrides = {}) {
  const pick = (v, call, fallback) => {
    const out = typeof v === 'function' ? v(call) : v;
    return out ?? fallback;
  };
  return (call) => {
    const path = new URL(call.url).pathname;
    if (call.method === 'GET' && path === '/api/accounts') {
      return pick(overrides.accounts, call, jsonRes(200, { data: [{ accountId: '9', primaryEmailAddress: 'booking@trustedtechleader.com' }] }));
    }
    if (call.method === 'POST' && path.endsWith('/messages/attachments')) {
      return pick(overrides.upload, call, jsonRes(200, { data: { storeName: 's1', attachmentPath: '/p/1', attachmentName: 'invite.ics' } }));
    }
    if (call.method === 'POST' && path.endsWith('/messages')) {
      return pick(overrides.send, call, jsonRes(200, { status: { code: 200 } }));
    }
    return null;
  };
}

/** Pass { accountId: undefined } to exercise the lookup path; omit the key to use account '9'. */
function setup(route, opts = {}) {
  const { from = 'Booking <booking@trustedtechleader.com>', expiresIn = 3600, now } = opts;
  const accountId = 'accountId' in opts ? opts.accountId : '9';
  const fetchImpl = fakeFetch(withTokens(route, expiresIn));
  const auth = createZohoAuth({ ...CREDS, fetchImpl, ...(now ? { now } : {}) });
  const email = createEmailNotifier({
    from,
    transport: 'zoho',
    zoho: { auth, mailApiUrl: 'https://mail.zoho.com', accountId },
    fetchImpl,
  });
  return { email, auth, calls: fetchImpl.calls, fetchImpl };
}

const isSend = (c) => c.method === 'POST' && /\/api\/accounts\/[^/]+\/messages$/.test(new URL(c.url).pathname);

// ---- token (src/zoho-auth.mjs) ----

test('token: cached until 60 seconds before expiry, then refreshed', async () => {
  let t = 1_000_000;
  const fetchImpl = fakeFetch(withTokens(() => null, 3600));
  const auth = createZohoAuth({ ...CREDS, fetchImpl, now: () => t });
  assert.equal(await auth.getAccessToken(), 'AT-1');
  assert.equal(await auth.getAccessToken(), 'AT-1');
  t += 3600_000 - 60_000 - 1;
  assert.equal(await auth.getAccessToken(), 'AT-1', 'still inside the cache window');
  t += 1;
  assert.equal(await auth.getAccessToken(), 'AT-2', 'refreshed at expiry minus 60 seconds');
  assert.equal(fetchImpl.calls.length, 2);
});

test('token: concurrent callers share one refresh request (single flight)', async () => {
  const fetchImpl = fakeFetch(withTokens(() => null));
  const auth = createZohoAuth({ ...CREDS, fetchImpl });
  const tokens = await Promise.all([1, 2, 3, 4, 5].map(() => auth.getAccessToken()));
  assert.deepEqual(tokens, ['AT-1', 'AT-1', 'AT-1', 'AT-1', 'AT-1']);
  assert.equal(fetchImpl.calls.length, 1);
});

test('token: refresh request is a form POST of the refresh_token grant to the accounts URL', async () => {
  const fetchImpl = fakeFetch(withTokens(() => null));
  await createZohoAuth({ ...CREDS, fetchImpl }).getAccessToken();
  const [call] = fetchImpl.calls;
  assert.equal(call.url, 'https://accounts.zoho.com/oauth/v2/token');
  assert.equal(call.method, 'POST');
  const params = new URLSearchParams(call.body);
  assert.equal(params.get('grant_type'), 'refresh_token');
  assert.equal(params.get('client_id'), 'cid-test');
  assert.equal(params.get('client_secret'), 'csec-test');
  assert.equal(params.get('refresh_token'), 'rtok-test');
});

test('token: HTTP 200 with an error body is a failure and is not cached', async () => {
  let n = 0;
  const fetchImpl = fakeFetch(async () => {
    n += 1;
    return n === 1
      ? jsonRes(200, { error: 'invalid_code' })
      : jsonRes(200, { access_token: 'AT-ok', expires_in: 3600 });
  });
  const auth = createZohoAuth({ ...CREDS, fetchImpl });
  await assert.rejects(auth.getAccessToken(), /invalid_code/);
  assert.equal(await auth.getAccessToken(), 'AT-ok', 'the next call tries again');
});

test('token: HTTP failure exposes the status only, never the secret or refresh token', async () => {
  const fetchImpl = fakeFetch(() => jsonRes(400, { error: 'invalid_client', refresh_token: 'rtok-test' }));
  const auth = createZohoAuth({ ...CREDS, fetchImpl });
  await assert.rejects(auth.getAccessToken(), (err) => {
    assert.match(err.message, /HTTP 400/);
    assert.ok(!err.message.includes('csec-test') && !err.message.includes('rtok-test') && !err.message.includes('cid-test'));
    return true;
  });
});

test('token: invalidate() forces a refresh on the next call', async () => {
  const fetchImpl = fakeFetch(withTokens(() => null));
  const auth = createZohoAuth({ ...CREDS, fetchImpl });
  assert.equal(await auth.getAccessToken(), 'AT-1');
  auth.invalidate();
  assert.equal(await auth.getAccessToken(), 'AT-2');
});

test('token: every refresh failure is tagged beforeSend (nothing was submitted)', async () => {
  const cases = [
    fakeFetch(async () => { throw new Error('socket hang up'); }),
    fakeFetch(async () => jsonRes(400, { error: 'invalid_client' })),
    fakeFetch(async () => ({ status: 200, body: 'not json', headers: {} })),
    fakeFetch(async () => jsonRes(200, { error: 'invalid_code' })),
    fakeFetch(async () => jsonRes(200, { expires_in: 3600 })),
  ];
  for (const fetchImpl of cases) {
    const auth = createZohoAuth({ ...CREDS, fetchImpl });
    await assert.rejects(auth.getAccessToken(), (err) => err.beforeSend === true && !/rtok-test|csec-test/.test(err.message));
  }
});

test('token: missing credentials are rejected at construction', () => {
  assert.throws(() => createZohoAuth({ clientId: 'a', clientSecret: '', refreshToken: 'c' }), /needs clientId/);
});

// ---- Zoho transport (src/notify-email.mjs) ----

test('transport: notifier is not configured without a zoho auth object', async () => {
  assert.equal(createEmailNotifier({ from: 'x@y.com', transport: 'zoho' }).configured, false);
  const auth = createZohoAuth({ ...CREDS, fetchImpl: fakeFetch(() => null) });
  assert.equal(createEmailNotifier({ from: 'x@y.com', transport: 'zoho', zoho: { auth } }).configured, true);
  assert.deepEqual(await createEmailNotifier({ from: '', transport: 'zoho', zoho: { auth } }).send(MSG), { skipped: true });
});

test('send: payload has fromAddress (bare), comma-joined toAddress, html content, no reply-to', async () => {
  const { email, calls } = setup(mailRoute());
  const result = await email.send({
    to: ['a@x.com', 'b@y.com'],
    subject: 'Subj',
    html: '<p>Hi</p>',
    text: 'Hi',
    replyTo: 'guest@example.com',
  });
  assert.deepEqual(result, { ok: true });
  const send = calls.find(isSend);
  assert.equal(send.url, 'https://mail.zoho.com/api/accounts/9/messages');
  assert.equal(send.headers.authorization, 'Zoho-oauthtoken AT-1');
  assert.deepEqual(JSON.parse(send.body), {
    fromAddress: 'booking@trustedtechleader.com',
    toAddress: 'a@x.com,b@y.com',
    subject: 'Subj',
    content: '<p>Hi</p>',
    mailFormat: 'html',
  });
});

test('send: a single string recipient is sent as toAddress', async () => {
  const { email, calls } = setup(mailRoute());
  await email.send(MSG);
  assert.equal(JSON.parse(calls.find(isSend).body).toAddress, 'guest@example.com');
});

test('account id: looked up by the EMAIL_FROM address (case-insensitive) and cached', async () => {
  const accounts = jsonRes(200, {
    data: [
      { accountId: '111', primaryEmailAddress: 'other@example.com' },
      { accountId: '222', sendMailDetails: [{ fromAddress: 'Booking@TrustedTechLeader.com' }] },
    ],
  });
  const { email, calls } = setup(mailRoute({ accounts }), { accountId: undefined });
  await email.send(MSG);
  await email.send(MSG);
  assert.equal(calls.filter((c) => c.method === 'GET' && c.url.endsWith('/api/accounts')).length, 1);
  assert.equal(calls.filter(isSend).length, 2);
  assert.ok(calls.filter(isSend).every((c) => c.url === 'https://mail.zoho.com/api/accounts/222/messages'));
});

test('account id: no matching account is an error that names no address', async () => {
  const accounts = jsonRes(200, { data: [{ accountId: '111', primaryEmailAddress: 'other@example.com' }] });
  const { email, calls } = setup(mailRoute({ accounts }), { accountId: undefined });
  await assert.rejects(email.send(MSG), (err) => {
    assert.match(err.message, /ZOHO_MAIL_ACCOUNT_ID/);
    assert.ok(!err.message.includes('booking@'));
    return true;
  });
  assert.equal(calls.filter(isSend).length, 0);
});

test('attachments: uploaded first (raw body, fileName query), then referenced in the send', async () => {
  const ics = Buffer.from('BEGIN:VCALENDAR\r\nEND:VCALENDAR').toString('base64');
  const { email, calls } = setup(mailRoute());
  await email.send({
    ...MSG,
    attachments: [{ filename: 'invite.ics', content: ics, content_type: 'text/calendar; charset=utf-8; method=REQUEST' }],
  });
  const upload = calls.find((c) => c.url.includes('/messages/attachments'));
  const send = calls.find(isSend);
  assert.equal(upload.url, 'https://mail.zoho.com/api/accounts/9/messages/attachments?fileName=invite.ics');
  assert.equal(upload.method, 'POST');
  assert.equal(upload.headers['content-type'], 'application/octet-stream');
  assert.deepEqual(Buffer.from(upload.body), Buffer.from(ics, 'base64'));
  assert.ok(calls.indexOf(upload) < calls.indexOf(send), 'upload happens before the send');
  assert.deepEqual(JSON.parse(send.body).attachments, [
    { storeName: 's1', attachmentPath: '/p/1', attachmentName: 'invite.ics' },
  ]);
});

test('attachments: an upload response without the expected fields fails and sends nothing', async () => {
  const { email, calls } = setup(mailRoute({ upload: jsonRes(200, { data: { storeName: 's1' } }) }));
  await assert.rejects(
    email.send({ ...MSG, attachments: [{ filename: 'a.ics', content: 'QQ==' }] }),
    /unexpected response/,
  );
  assert.equal(calls.filter(isSend).length, 0);
});

test('auth: 401 invalidates the token and retries once with a fresh token', async () => {
  let sends = 0;
  const { email, calls } = setup(
    mailRoute({
      send: () => {
        sends += 1;
        return sends === 1 ? jsonRes(401, { status: { code: 401 } }) : jsonRes(200, { status: { code: 200 } });
      },
    }),
  );
  assert.deepEqual(await email.send(MSG), { ok: true });
  const sendCalls = calls.filter(isSend);
  assert.equal(sendCalls.length, 2);
  assert.equal(sendCalls[0].headers.authorization, 'Zoho-oauthtoken AT-1');
  assert.equal(sendCalls[1].headers.authorization, 'Zoho-oauthtoken AT-2');
});

test('auth: an INVALID_OAUTHTOKEN body (non-401) also triggers one retry', async () => {
  let sends = 0;
  const { email, calls } = setup(
    mailRoute({
      send: () => {
        sends += 1;
        return sends === 1 ? jsonRes(400, { status: { description: 'INVALID_OAUTHTOKEN' } }) : jsonRes(200, {});
      },
    }),
  );
  assert.deepEqual(await email.send(MSG), { ok: true });
  assert.equal(calls.filter(isSend).length, 2);
});

test('auth: a token rejected twice fails after exactly one retry', async () => {
  const { email, calls } = setup(mailRoute({ send: jsonRes(401, { status: { code: 401 } }) }));
  await assert.rejects(email.send(MSG), /HTTP 401/);
  assert.equal(calls.filter(isSend).length, 2);
});

test('errors: API failures expose the status only, not recipients, bodies or tokens', async () => {
  const { email } = setup(
    mailRoute({ send: jsonRes(500, { message: 'bounced victim@example.com for AT-1' }) }),
  );
  await assert.rejects(email.send(MSG), (err) => {
    assert.match(err.message, /HTTP 500/);
    assert.ok(!err.message.includes('victim@example.com'));
    assert.ok(!err.message.includes('AT-1'));
    assert.ok(!err.message.includes('guest@example.com'));
    return true;
  });
});

test('errors: an accounts lookup failure exposes the status only', async () => {
  const { email } = setup(mailRoute({ accounts: jsonRes(403, { status: { description: 'booking@trustedtechleader.com' } }) }), {
    accountId: undefined,
  });
  await assert.rejects(email.send(MSG), (err) => {
    assert.equal(err.message, 'Zoho Mail accounts responded with HTTP 403');
    return true;
  });
});

test('send: HTTP 200 with a Zoho status code other than 200 is a failure that reports only the code', async () => {
  const { email } = setup(mailRoute({ send: jsonRes(200, { status: { code: 500, description: 'victim@example.com bounced' } }) }));
  await assert.rejects(email.send(MSG), (err) => {
    assert.equal(err.message, 'Zoho Mail send responded with status code 500');
    assert.ok(!err.message.includes('victim'));
    return true;
  });
});

test('send: status code 200, or no status object at all, is a success', async () => {
  const ok = setup(mailRoute({ send: jsonRes(200, { status: { code: 200, description: 'success' } }) }));
  assert.deepEqual(await ok.email.send(MSG), { ok: true });
  const bare = setup(mailRoute({ send: jsonRes(200, {}) }));
  assert.deepEqual(await bare.email.send(MSG), { ok: true });
});
