// Smoke check: boots the real Express app against a temporary data folder and
// walks the main flows (state, demo inbox, replies, 24h notice, webhook, secrets).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHmac } from 'node:crypto';
import { createApp } from '../server/app.js';

let app;
let server;
let base;
let dataDir;

const ENV_KEYS = [
  'TELEGRAM_BOT_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_VERIFY_TOKEN',
  'WHATSAPP_APP_SECRET'
];

before(async () => {
  for (const key of ENV_KEYS) delete process.env[key];
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oneinbox-smoke-'));
  app = createApp({ rootDir: process.cwd(), dataDir, startPoller: false });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  app.locals.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function getJson(url) {
  const res = await fetch(base + url);
  return { status: res.status, body: await res.json() };
}

async function postJson(url, body, headers = {}) {
  const res = await fetch(base + url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed };
}

test('smoke: health endpoint answers', async () => {
  const { status, body } = await getJson('/api/health');
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.name, 'OneInbox');
});

test('smoke: fresh install starts in demo mode with both services unconnected', async () => {
  const { status, body } = await getJson('/api/state');
  assert.equal(status, 200);
  assert.equal(body.demo.enabled, true);
  assert.equal(body.connections.telegram.configured, false);
  assert.equal(body.connections.whatsapp.configured, false);
  assert.equal(body.connections.whatsapp.webhookPath, '/webhook/whatsapp');
});

test('smoke: demo inbox lists WhatsApp and Telegram chats with counts, filters and search', async () => {
  const all = await getJson('/api/chats');
  assert.equal(all.status, 200);
  assert.ok(all.body.chats.length >= 6);
  assert.ok(all.body.chats.every((c) => c.demo === true && ['whatsapp', 'telegram'].includes(c.platform)));
  assert.equal(all.body.counts.all, all.body.chats.length);
  assert.equal(all.body.counts.whatsapp + all.body.counts.telegram, all.body.counts.all);
  assert.ok(all.body.counts.unread >= 1);

  // Newest chat first.
  const times = all.body.chats.map((c) => Date.parse(c.lastMessage.createdAt));
  assert.deepEqual(times, [...times].sort((a, b) => b - a));

  const wa = await getJson('/api/chats?filter=whatsapp');
  assert.ok(wa.body.chats.length > 0);
  assert.ok(wa.body.chats.every((c) => c.platform === 'whatsapp'));

  const tg = await getJson('/api/chats?filter=telegram');
  assert.ok(tg.body.chats.length > 0);
  assert.ok(tg.body.chats.every((c) => c.platform === 'telegram'));

  const unread = await getJson('/api/chats?filter=unread');
  assert.ok(unread.body.chats.length > 0);
  assert.ok(unread.body.chats.every((c) => c.unreadCount > 0));

  const search = await getJson('/api/chats?q=invoice');
  assert.equal(search.body.chats.length, 1);
  assert.equal(search.body.chats[0].name, 'Northwind Supply');
  assert.ok(search.body.chats[0].lastMessage);
});

test('smoke: opening a chat returns messages, marks it read and shows the open 24h window', async () => {
  const chats = await getJson('/api/chats?q=Maya');
  const maya = chats.body.chats[0];
  assert.ok(maya);
  assert.ok(maya.unreadCount > 0);

  const conv = await getJson(`/api/chats/${maya.id}/messages`);
  assert.equal(conv.status, 200);
  assert.equal(conv.body.chat.id, maya.id);
  assert.equal(conv.body.chat.platform, 'whatsapp');
  assert.ok(conv.body.messages.length >= 3);
  assert.ok(conv.body.messages.some((m) => m.attachment?.type === 'image' && m.attachment.url === '/demo/mug.jpg'));
  assert.equal(conv.body.chat.window.isOpen, true);

  const read = await postJson(`/api/chats/${maya.id}/read`, {});
  assert.equal(read.status, 200);
  const convAfter = await getJson(`/api/chats/${maya.id}/messages`);
  assert.equal(convAfter.body.chat.unreadCount, 0);
});

test('smoke: demo reply is stored locally and flagged as simulated', async () => {
  const conv = await getJson('/api/chats/demo-wa-maya/messages');
  const before = conv.body.messages.length;
  const sent = await postJson('/api/chats/demo-wa-maya/messages', { text: 'A replacement is on its way!' });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.simulated, true);
  assert.equal(sent.body.message.direction, 'out');
  assert.equal(sent.body.message.senderName, 'You');
  assert.equal(sent.body.message.text, 'A replacement is on its way!');

  const after = await getJson('/api/chats/demo-wa-maya/messages');
  assert.equal(after.body.messages.length, before + 1);
  assert.equal(after.body.messages.at(-1).text, 'A replacement is on its way!');

  const empty = await postJson('/api/chats/demo-wa-maya/messages', { text: '   ' });
  assert.equal(empty.status, 400);
});

test('smoke: WhatsApp chat outside the 24h window cannot be replied to', async () => {
  const conv = await getJson('/api/chats/demo-wa-daniel/messages');
  assert.equal(conv.status, 200);
  assert.equal(conv.body.chat.window.isOpen, false);

  const blocked = await postJson('/api/chats/demo-wa-daniel/messages', { text: 'Hello again' });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.code, 'whatsapp_window_closed');
  assert.match(blocked.body.error, /24-hour reply window/i);
});

test('smoke: demo toggle off hides sample chats, toggle on brings them back', async () => {
  const off = await postJson('/api/settings/demo', { enabled: false });
  assert.equal(off.status, 200);
  assert.equal(off.body.state.demo.enabled, false);

  const chats = await getJson('/api/chats');
  assert.deepEqual(chats.body.chats, []);
  assert.equal(chats.body.counts.all, 0);

  const hidden = await getJson('/api/chats/demo-wa-maya/messages');
  assert.equal(hidden.status, 404);

  const bad = await postJson('/api/settings/demo', { enabled: 'yes' });
  assert.equal(bad.status, 400);

  const on = await postJson('/api/settings/demo', { enabled: true });
  assert.equal(on.body.state.demo.enabled, true);
  const back = await getJson('/api/chats');
  assert.ok(back.body.chats.length >= 6);
});

test('smoke: WhatsApp webhook verification + signed incoming message + real chat in inbox', async () => {
  const store = app.locals.store;

  // Not configured yet -> verification is refused.
  const notReady = await fetch(`${base}/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=abc&hub.challenge=123`);
  assert.equal(notReady.status, 403);

  // Configure WhatsApp (stored server-side; no network call is made here).
  store.setSetting('whatsapp_phone_number_id', '106540352242922');
  store.setSetting('whatsapp_access_token', 'smoke-wa-access-token-SECRET');
  store.setSetting('whatsapp_verify_token', 'verify-me-123');
  store.setSetting('whatsapp_app_secret', 'smoke-app-secret');

  const okVerify = await fetch(
    `${base}/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=verify-me-123&hub.challenge=challenge-42`
  );
  assert.equal(okVerify.status, 200);
  assert.equal(await okVerify.text(), 'challenge-42');

  const badVerify = await fetch(`${base}/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=x`);
  assert.equal(badVerify.status, 403);

  const payload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'WA-BIZ-1',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '15551797781', phone_number_id: '106540352242922' },
              contacts: [{ profile: { name: 'Sheena Nelson' }, wa_id: '16505551234' }],
              messages: [
                {
                  from: '16505551234',
                  id: 'wamid.SMOKE1',
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  type: 'text',
                  text: { body: 'Does it come in another colour?' }
                }
              ]
            }
          }
        ]
      }
    ]
  };
  const raw = JSON.stringify(payload);

  // Missing / wrong signature is rejected when an app secret is set.
  const unsigned = await fetch(`${base}/webhook/whatsapp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: raw
  });
  assert.equal(unsigned.status, 401);

  const goodSignature = 'sha256=' + createHmac('sha256', 'smoke-app-secret').update(raw).digest('hex');
  const signed = await fetch(`${base}/webhook/whatsapp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': goodSignature },
    body: raw
  });
  assert.equal(signed.status, 200);
  assert.equal(await signed.text(), 'EVENT_RECEIVED');

  // Duplicate delivery (Meta retries) must not create a second message.
  const retry = await fetch(`${base}/webhook/whatsapp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': goodSignature },
    body: raw
  });
  assert.equal(retry.status, 200);

  const chats = await getJson('/api/chats');
  const real = chats.body.chats.find((c) => c.demo === false && c.platform === 'whatsapp');
  assert.ok(real, 'expected a real WhatsApp chat in the inbox');
  assert.equal(real.name, 'Sheena Nelson');
  assert.equal(real.unreadCount, 1);

  const conv = await getJson(`/api/chats/${real.id}/messages`);
  assert.equal(conv.status, 200);
  assert.equal(conv.body.messages.length, 1);
  assert.equal(conv.body.messages[0].text, 'Does it come in another colour?');
  assert.equal(conv.body.chat.window.isOpen, true);

  // A real WhatsApp chat with no open window is blocked before Meta is called.
  const store2 = app.locals.store;
  const old = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  store2.db.prepare('UPDATE chats SET last_inbound_at = ? WHERE id = ?').run(old, real.id);
  const blocked = await postJson(`/api/chats/${real.id}/messages`, { text: 'Too late' });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.code, 'whatsapp_window_closed');

  // Demo toggle off still shows real chats.
  await postJson('/api/settings/demo', { enabled: false });
  const onlyReal = await getJson('/api/chats');
  assert.equal(onlyReal.body.chats.length, 1);
  assert.equal(onlyReal.body.chats[0].id, real.id);
  await postJson('/api/settings/demo', { enabled: true });
});

test('smoke: tokens are never sent to the browser', async () => {
  const store = app.locals.store;
  store.setSetting('telegram_bot_token', '999999:SMOKE-telegram-token-SECRET');
  store.setSetting('telegram_bot_username', 'oneinbox_smoke_bot');
  store.setSetting('whatsapp_access_token', 'smoke-wa-access-token-SECRET');
  store.setSetting('whatsapp_app_secret', 'smoke-app-secret');

  const stateRes = await fetch(base + '/api/state');
  const stateText = await stateRes.text();
  assert.equal(stateRes.status, 200);
  assert.ok(!stateText.includes('SMOKE-telegram-token-SECRET'));
  assert.ok(!stateText.includes('smoke-wa-access-token-SECRET'));
  assert.ok(!stateText.includes('smoke-app-secret'));

  const state = JSON.parse(stateText);
  assert.equal(state.connections.telegram.configured, true);
  assert.equal(state.connections.telegram.username, 'oneinbox_smoke_bot');
  assert.equal(state.connections.whatsapp.configured, true);
  assert.equal(state.connections.whatsapp.verifyToken, 'verify-me-123');
  assert.equal(state.connections.whatsapp.appSecretSet, true);

  for (const url of ['/api/chats', '/api/chats/demo-wa-maya/messages']) {
    const text = await (await fetch(base + url)).text();
    assert.ok(!text.includes('SECRET'), `token leaked through ${url}`);
  }

  // Disconnecting clears the stored credentials.
  const disc = await postJson('/api/disconnect/whatsapp', {});
  assert.equal(disc.status, 200);
  assert.equal(disc.body.state.connections.whatsapp.configured, false);
  assert.equal(disc.body.state.connections.whatsapp.verifyToken, null);

  const discTg = await postJson('/api/disconnect/telegram', {});
  assert.equal(discTg.body.state.connections.telegram.configured, false);
});

test('smoke: public demo keeps demo mode on and blocks account setup and the webhook', async () => {
  const demoDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oneinbox-public-demo-'));
  const demoApp = createApp({ rootDir: process.cwd(), dataDir: demoDataDir, startPoller: false, publicDemo: true });
  const demoServer = await new Promise((resolve) => {
    const s = demoApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  const demoBase = `http://127.0.0.1:${demoServer.address().port}`;
  try {
    const health = await (await fetch(demoBase + '/api/health')).json();
    assert.equal(health.publicDemo, true);

    const state = await (await fetch(demoBase + '/api/state')).json();
    assert.equal(state.demo.enabled, true);
    assert.equal(state.demo.publicDemo, true);
    assert.equal(state.connections.telegram.configured, false);
    assert.equal(state.connections.whatsapp.configured, false);

    const chats = await (await fetch(demoBase + '/api/chats')).json();
    assert.equal(chats.chats.length, 7);
    assert.ok(chats.chats.every((c) => c.demo === true));

    const blocked = [
      ['/api/settings/demo', { enabled: false }],
      ['/api/connect/telegram', { token: '123:not-a-real-token' }],
      ['/api/connect/whatsapp', { phoneNumberId: '1', accessToken: 'x', verifyToken: 'y' }],
      ['/api/disconnect/telegram', {}],
      ['/api/disconnect/whatsapp', {}]
    ];
    for (const [url, body] of blocked) {
      const res = await fetch(demoBase + url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      });
      assert.equal(res.status, 403, url);
      assert.equal((await res.json()).code, 'public_demo');
    }

    const hook = await fetch(demoBase + '/webhook/whatsapp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}'
    });
    assert.equal(hook.status, 403);

    // Demo replies still work, and demo mode stays on after trying to switch it off.
    const reply = await fetch(demoBase + '/api/chats/demo-wa-maya/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Hello from the public demo' })
    });
    assert.equal(reply.status, 200);
    assert.equal((await reply.json()).simulated, true);
    const after = await (await fetch(demoBase + '/api/chats')).json();
    assert.equal(after.chats.length, 7);
  } finally {
    await new Promise((resolve) => demoServer.close(resolve));
    demoApp.locals.close();
    fs.rmSync(demoDataDir, { recursive: true, force: true });
  }
});

test('smoke: unknown API routes return JSON 404', async () => {
  const { status, body } = await getJson('/api/nope');
  assert.equal(status, 404);
  assert.equal(body.code, 'not_found');
});
