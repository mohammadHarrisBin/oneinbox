import { useState } from 'react';
import { api } from '../api.js';
import {
  ArrowLeftIcon,
  CheckIcon,
  CopyIcon,
  Logo,
  MoonIcon,
  SunIcon,
  TelegramIcon,
  WhatsAppIcon
} from '../icons.jsx';
import Switch from './Switch.jsx';

function CopyButton({ value, label = 'Copy' }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch {
        /* clipboard unavailable */
      }
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  return (
    <button type="button" className={`copy-btn ${copied ? 'copied' : ''}`} onClick={copy}>
      {copied ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
      {copied ? 'Copied' : label}
    </button>
  );
}

function StatusPill({ on, children }) {
  return <span className={`status-pill ${on ? 'on' : ''}`}>{children}</span>;
}

/* ----------------------------- Telegram ----------------------------- */

function TelegramCard({ state, onState }) {
  const tg = state.connections.telegram;
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [ok, setOk] = useState(null);

  async function connect(e) {
    e.preventDefault();
    if (!token.trim()) {
      setError('Paste the bot token from @BotFather first.');
      return;
    }
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const data = await api.connectTelegram(token.trim());
      onState(data.state);
      setToken('');
      setOk(`Connected as @${data.state.connections.telegram.username || data.info?.username || 'your bot'}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const data = await api.disconnectTelegram();
      onState(data.state);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <div className="card-title">
          <span className="svc-ico tg">
            <TelegramIcon size={22} />
          </span>
          <div>
            <h2>Telegram</h2>
            <p>Connect a bot from @BotFather. It takes about two minutes and needs no public URL.</p>
          </div>
        </div>
        <StatusPill on={tg.configured}>
          {tg.configured ? (tg.username ? `Connected · @${tg.username}` : 'Connected') : 'Not connected'}
        </StatusPill>
      </div>

      {tg.configured && (
        <div className="connected-box">
          <div>
            <strong>@{tg.username || 'your bot'}</strong>
            <span className={tg.lastError ? 'warn' : ''}>
              {tg.lastError ||
                (tg.polling
                  ? 'Listening for new messages with getUpdates.'
                  : 'Bot connected. Polling starts when the server runs.')}
            </span>
          </div>
          <button type="button" className="btn btn-ghost" onClick={disconnect} disabled={busy}>
            Disconnect
          </button>
        </div>
      )}

      <ol className="steps">
        <li>
          Open Telegram and start a chat with{' '}
          <a href="https://t.me/BotFather" target="_blank" rel="noreferrer">
            @BotFather
          </a>
          .
        </li>
        <li>
          Send <code>/newbot</code>. Give the bot a name and a username that ends with <code>bot</code>.
        </li>
        <li>
          Copy the token that BotFather sends you. It looks like <code>123456789:AAE...</code>.
        </li>
        <li>Paste it below and click Connect. OneInbox checks the token with Telegram, then starts polling.</li>
        <li>
          To test receiving: send a message, photo or file to your bot from another Telegram account. To use it in a
          group, add the bot to the group.
        </li>
      </ol>

      <form className="connect-form" onSubmit={connect}>
        <label className="field">
          <span>Bot token</span>
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={tg.configured ? 'Saved on the server. Paste a new token to replace it.' : '123456789:AAE...'}
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
        </label>
        <button type="submit" className="btn btn-tg" disabled={busy}>
          {busy ? 'Checking…' : tg.configured ? 'Replace token' : 'Connect Telegram'}
        </button>
      </form>

      {error && <div className="form-msg error">{error}</div>}
      {ok && <div className="form-msg success">{ok}</div>}

      <p className="fineprint">
        OneInbox uses the official Telegram Bot API only. It sends text with sendMessage and files with sendPhoto or
        sendDocument. When you connect, it removes any webhook on the bot so polling with getUpdates can work. In groups,
        Telegram only delivers messages that mention the bot unless you turn off privacy mode with <code>/setprivacy</code>{' '}
        in @BotFather.
      </p>
    </section>
  );
}

/* ----------------------------- WhatsApp ----------------------------- */

function WhatsAppCard({ state, onState }) {
  const wa = state.connections.whatsapp;
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [verifyToken, setVerifyToken] = useState(wa.verifyToken || '');
  const [appSecret, setAppSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [ok, setOk] = useState(null);

  // Works for the normal case (plain http/https) and falls back gracefully.
  let origin = '';
  try {
    origin = window.location.origin;
  } catch {
    origin = '';
  }
  const webhookUrl = `${origin}${wa.webhookPath}`;

  async function connect(e) {
    e.preventDefault();
    if (!phoneNumberId.trim() || !accessToken.trim()) {
      setError('Fill in the Phone number ID and the Access token from Meta first.');
      return;
    }
    if (!verifyToken.trim()) {
      setError('Add a verify token (any short text with letters and numbers). You will paste the same text into Meta.');
      return;
    }
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const data = await api.connectWhatsApp({
        phoneNumberId: phoneNumberId.trim(),
        accessToken: accessToken.trim(),
        verifyToken: verifyToken.trim(),
        appSecret: appSecret.trim()
      });
      onState(data.state);
      setPhoneNumberId('');
      setAccessToken('');
      setAppSecret('');
      setVerifyToken(data.state.connections.whatsapp.verifyToken || verifyToken.trim());
      setOk(
        data.info?.displayPhoneNumber
          ? `Connected to +${String(data.info.displayPhoneNumber).replace(/^\+/, '')}${
              data.info.verifiedName ? ` (${data.info.verifiedName})` : ''
            }.`
          : 'WhatsApp connected.'
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const data = await api.disconnectWhatsApp();
      onState(data.state);
      setVerifyToken('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const displayNumber = wa.displayPhoneNumber ? `+${String(wa.displayPhoneNumber).replace(/^\+/, '')}` : '';

  return (
    <section className="card">
      <div className="card-head">
        <div className="card-title">
          <span className="svc-ico wa">
            <WhatsAppIcon size={22} />
          </span>
          <div>
            <h2>WhatsApp — official Cloud API</h2>
            <p>Connect your Meta WhatsApp Business number. Messages arrive through Meta's webhook.</p>
          </div>
        </div>
        <StatusPill on={wa.configured}>
          {wa.configured ? `Connected${displayNumber ? ` · ${displayNumber}` : ''}` : 'Not connected'}
        </StatusPill>
      </div>

      {wa.configured && (
        <div className="connected-box">
          <div>
            <strong>
              {wa.verifiedName || 'WhatsApp business number'}
              {displayNumber ? ` · ${displayNumber}` : ''}
            </strong>
            <span>
              Webhook endpoint ready at <code>/webhook/whatsapp</code>.{' '}
              {wa.appSecretSet
                ? 'Webhook signatures are checked with your app secret.'
                : 'No app secret saved, so webhook signatures are not checked.'}
            </span>
            {wa.lastError && <span className="warn">{wa.lastError}</span>}
          </div>
          <button type="button" className="btn btn-ghost" onClick={disconnect} disabled={busy}>
            Disconnect
          </button>
        </div>
      )}

      <ol className="steps">
        <li>
          Go to{' '}
          <a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer">
            developers.facebook.com/apps
          </a>{' '}
          and create an app of type <b>Business</b>. Then add the <b>WhatsApp</b> product. You can start with Meta's
          free test number.
        </li>
        <li>
          Open <b>WhatsApp → API Setup</b> in your app. Copy the <b>Phone number ID</b> and the <b>Access token</b>. For
          a token that does not expire in 24 hours, create a System User in Business Settings and give it{' '}
          <code>whatsapp_business_messaging</code> and <code>whatsapp_business_management</code> permissions.
        </li>
        <li>
          Pick a <b>Verify token</b>: any short text with letters and numbers, for example{' '}
          <code>oneinbox-verify-2026</code>. Type the same text here and in Meta.
        </li>
        <li>
          In Meta, open <b>WhatsApp → Configuration → Webhook</b> and click <b>Edit</b>. Enter your <b>Callback URL</b>{' '}
          (shown below — it must be a public HTTPS address) and your verify token. Click <b>Verify and save</b>.
        </li>
        <li>
          In the same Webhook section, click <b>Manage</b> and subscribe to the <b>messages</b> field.
        </li>
        <li>
          Optional but recommended: copy the <b>App secret</b> from <b>App settings → Basic</b> and paste it here.
          OneInbox then checks that every webhook call really came from Meta.
        </li>
        <li>
          Send a WhatsApp message to your business number from a phone on your test list. It appears in the inbox. Reply
          from OneInbox and it goes out through the Cloud API.
        </li>
      </ol>

      <div className="hook-box">
        <div className="hook-row">
          <span className="hook-label">Callback URL (paste this into Meta)</span>
          <div className="copy-field">
            <code>{webhookUrl}</code>
            <CopyButton value={webhookUrl} />
          </div>
        </div>
        {wa.verifyToken && (
          <div className="hook-row">
            <span className="hook-label">Saved verify token</span>
            <div className="copy-field">
              <code>{wa.verifyToken}</code>
              <CopyButton value={wa.verifyToken} />
            </div>
          </div>
        )}
        <p className="fineprint">
          Meta must reach the callback URL from the internet over HTTPS. On your own computer, run a tunnel such as{' '}
          <code>cloudflared tunnel --url http://localhost:3000</code> or ngrok, then use the HTTPS address it gives you
          followed by <code>/webhook/whatsapp</code>.
        </p>
      </div>

      <form className="wa-form" onSubmit={connect}>
        <div className="form-grid">
          <label className="field">
            <span>Phone number ID</span>
            <input
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              placeholder={wa.configured ? 'Saved on the server. Paste a new one to replace it.' : 'e.g. 106540352242922'}
              value={phoneNumberId}
              onChange={(e) => setPhoneNumberId(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Access token</span>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={wa.configured ? 'Saved on the server. Paste a new token to replace it.' : 'EAAG... from API Setup'}
              value={accessToken}
              onChange={(e) => setAccessToken(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Verify token (you choose this)</span>
            <input
              autoComplete="off"
              spellCheck={false}
              placeholder="e.g. oneinbox-verify-2026"
              value={verifyToken}
              onChange={(e) => setVerifyToken(e.target.value)}
            />
          </label>
          <label className="field">
            <span>App secret (optional, for signature checks)</span>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={wa.appSecretSet ? 'Saved on the server.' : 'From App settings → Basic'}
              value={appSecret}
              onChange={(e) => setAppSecret(e.target.value)}
            />
          </label>
        </div>
        <div className="form-actions">
          <button type="submit" className="btn btn-wa" disabled={busy}>
            {busy ? 'Checking with Meta…' : wa.configured ? 'Update connection' : 'Connect WhatsApp'}
          </button>
          <span className="fineprint-inline">OneInbox checks these details with Meta before saving them.</span>
        </div>
      </form>

      {error && <div className="form-msg error">{error}</div>}
      {ok && <div className="form-msg success">{ok}</div>}

      <div className="notice-box">
        <strong>Before real messages flow — please read</strong>
        <ul>
          <li>
            OneInbox uses <b>only the official WhatsApp Cloud API</b> (graph.facebook.com). It does not scrape WhatsApp
            Web, does not automate a phone, and does not use unofficial libraries or gateways.
          </li>
          <li>
            <b>Test number limits:</b> Meta's free test number can only message phone numbers that you add to its test
            list. To talk to real customers from your own business number, your Meta app needs a WhatsApp Business
            Account, a payment method, and it may need <b>business verification</b> before Meta lifts the limits.
          </li>
          <li>
            <b>24-hour window:</b> Meta allows free-form replies only for 24 hours after the customer's last message.
            After that, OneInbox blocks the reply and shows a notice. Meta requires an approved message template for
            messages outside this window. OneInbox does not send templates yet.
          </li>
          <li>
            <b>Webhooks need a public HTTPS URL.</b> You can send and test while the app runs on localhost, but Meta
            cannot deliver incoming messages until your callback URL is reachable from the internet.
          </li>
        </ul>
      </div>

      <p className="fineprint">
        Sending uses <code>POST /{wa.apiVersion}/&#123;phone-number-id&#125;/messages</code> for text, and{' '}
        <code>POST /{wa.apiVersion}/&#123;phone-number-id&#125;/media</code> first for photos and documents. Receiving
        uses the <code>messages</code> webhook field. If Meta says the 24-hour window is closed (error 131047), OneInbox
        shows the same notice in the chat.
      </p>
    </section>
  );
}

/* ----------------------------- page ----------------------------- */

export default function Settings({ state, theme, onToggleTheme, onBack, onState, onToggleDemo, demoBusy }) {
  const publicDemo = Boolean(state.demo.publicDemo);
  return (
    <div className="settings-page">
      <header className="settings-top">
        <button type="button" className="icon-btn" onClick={onBack} aria-label="Back to inbox" title="Back to inbox">
          <ArrowLeftIcon />
        </button>
        <Logo size={30} />
        <h1>Settings</h1>
        <span className="spacer" />
        <button
          type="button"
          className="icon-btn"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
        >
          {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
        </button>
      </header>

      <div className="settings-scroll">
        <div className="settings-inner">
          <div className="settings-intro">
            <h2>{publicDemo ? 'OneInbox live demo' : 'Connect your accounts'}</h2>
            <p>
              {publicDemo
                ? 'This is a public demo. It shows seven sample WhatsApp and Telegram chats with fake messages. Replies are simulated and stay on this server only. Account setup is turned off here.'
                : 'Follow the steps for Telegram, WhatsApp, or both. Tokens are saved on this server only and are never sent to the browser. Demo mode shows sample chats until you switch it off.'}
            </p>
          </div>

          {publicDemo ? (
            <>
              <section className="card">
                <h2 className="card-h2">Demo mode is always on here</h2>
                <p className="fineprint">
                  This public copy runs in demo mode with no WhatsApp or Telegram tokens, so there is nothing to connect
                  and no real message can arrive. To use your own bot or business number, run OneInbox on your machine:
                  clone the repository, run <code>npm install &amp;&amp; npm run build &amp;&amp; npm start</code>, then open
                  Settings on localhost and follow the steps for Telegram and WhatsApp.
                </p>
              </section>

              <section className="card">
                <h2 className="card-h2">How your data is stored</h2>
                <p className="fineprint">
                  Demo replies and read marks live in server memory and reset when this free service sleeps or restarts.
                  Files attached to a demo reply are deleted on restart too. Do not enter real or private information:
                  anyone with the link can see this demo inbox.
                </p>
              </section>
            </>
          ) : (
            <>
              <TelegramCard state={state} onState={onState} />
              <WhatsAppCard state={state} onState={onState} />

              <section className="card card-row">
                <div>
                  <h2>Demo mode</h2>
                  <p>
                    Show sample WhatsApp and Telegram chats so you can try the inbox before connecting anything. Demo
                    replies stay on this server and are never sent to WhatsApp or Telegram. Turn it off to see only
                    your real chats.
                  </p>
                </div>
                <Switch
                  checked={state.demo.enabled}
                  onChange={onToggleDemo}
                  disabled={demoBusy}
                  label="Toggle demo mode"
                />
              </section>

              <section className="card">
                <h2 className="card-h2">How your data is stored</h2>
                <p className="fineprint">
                  Tokens and messages live in <code>data/oneinbox.db</code> (SQLite) in the folder where you run
                  OneInbox. Received files are saved in <code>data/uploads/</code>. If you prefer environment variables,
                  copy <code>.env.example</code> to <code>.env</code>; values saved on this page take priority. The{' '}
                  <code>data/</code> folder and <code>.env</code> are ignored by git, so they are never committed. The
                  app has no login screen: keep it on your own machine or put it behind a password-protected proxy
                  before you open it to the internet.
                </p>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
