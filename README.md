![OneInbox — WhatsApp and Telegram in one inbox](docs/banner.png)

# OneInbox

OneInbox is a self-hosted inbox that puts **WhatsApp** and **Telegram** chats in the same place. You get one chat list, one conversation view and one reply box. Each chat is marked with a small badge so you always know where it came from.

It uses the **official WhatsApp Cloud API from Meta** and the **official Telegram Bot API**. No unofficial WhatsApp libraries, no browser scraping, no phone automation.

It runs on a small Node.js server with SQLite and serves a React web app. It starts in **Demo mode**, so you can try it right away without any tokens.

## Live demo

No hosted demo is published yet. You can put this repo's demo online in a few minutes on Render's free plan with the button below. It uses [`render.yaml`](render.yaml) and starts with `PUBLIC_DEMO=1`: seven sample chats, simulated replies, no tokens, no account setup and no database add-on.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/mohammadHarrisBin/oneinbox)

1. Click the button above and sign in to Render with GitHub (no card needed).
2. Choose **New → Blueprint**, paste `https://github.com/mohammadHarrisBin/oneinbox` as the public repo, and click **Deploy Blueprint**. The settings come from `render.yaml`; you do not need to add any secret.
3. Wait for the first build. Render gives you an address like `https://oneinbox-xxxx.onrender.com`.

Render's free plan sleeps after 15 minutes without visitors, so the first open can take up to a minute. Demo replies and read marks live in server memory and reset when the service sleeps or restarts. Because `PUBLIC_DEMO=1` is set, visitors cannot connect accounts or turn demo mode off. Nothing secret is stored in this repository.

No Postgres is needed for the public demo: the sample chats are built in server memory, and the small SQLite file only holds scratch settings that reset on restart. For your own install with real chats, see [Configuration and secrets](#configuration-and-secrets).

## What it does

- **One inbox** for WhatsApp and Telegram chats, newest first, each with a WhatsApp or Telegram badge.
- **Filter tabs:** All, WhatsApp, Telegram, Unread.
- **Conversation view** with message bubbles, timestamps, sender names, day separators, and attachments (image previews and file chips).
- **Reply box** that sends each reply back to the right service. You can attach a photo or a file.
- **Telegram connection** with a bot token from @BotFather. It polls `getUpdates` and sends with `sendMessage`, `sendPhoto` or `sendDocument`.
- **WhatsApp Cloud API connection** with your Phone number ID, access token and verify token. Incoming messages arrive through the webhook endpoint (`/webhook/whatsapp`), and replies go out through the messages endpoint.
- **24-hour window notice:** Meta only allows free-form replies for 24 hours after the customer's last message. When that window is closed, OneInbox blocks the reply and shows a clear amber notice instead of failing silently.
- **Live updates:** the inbox refreshes on its own with server-sent events and light polling.
- **Unread counts, search, mark read, contact names, dark and light mode**, and a layout that works on desktop and phones.
- **Demo mode** with realistic sample chats, clearly labelled **Demo**.

## Screenshots

All screenshots below are real captures of the running app in Demo mode.

| Desktop — light | Desktop — dark |
| --- | --- |
| ![Desktop inbox in light mode](docs/screenshots/desktop-light.png) | ![Desktop inbox in dark mode](docs/screenshots/desktop-dark.png) |

| Phone — chat list | Phone — conversation |
| --- | --- |
| ![Phone chat list](docs/screenshots/mobile-chats.png) | ![Phone conversation](docs/screenshots/mobile-chat.png) |

![Settings page](docs/screenshots/settings.png)

## Quick start

You need **Node.js 22.5 or newer** (OneInbox uses Node's built-in SQLite module) and npm.

```bash
git clone https://github.com/mohammadHarrisBin/oneinbox.git
cd oneinbox
npm install
npm run build
npm start
```

Open [http://localhost:3000](http://localhost:3000).

Demo mode is on at first, so you will see sample WhatsApp and Telegram chats right away. Everything the server stores lives in the `data/` folder that is created next to the code.

Useful commands:

| Command | What it does |
| --- | --- |
| `npm start` | Start OneInbox on port 3000 (set `PORT` to change it). |
| `npm run build` | Build the React web app into `dist/`. |
| `npm run dev:server` | Start the server with auto-restart while you edit server code. |
| `npm run dev:web` | Start the Vite dev server for the UI (proxies API calls to port 3000). |
| `npm test` | Run the message mapping tests and the smoke check. |
| `npm run smoke` | Run only the smoke check. |

## Demo mode

Demo mode is on by default. It shows seven sample chats (four WhatsApp, three Telegram) with unread counts, photos, a PDF invoice and one WhatsApp chat whose 24-hour window is closed. Every sample chat has a **Demo** label, the sidebar shows a Demo mode banner, and the reply box says that demo replies stay on your server.

- Demo replies are stored in the server's memory only. They are never sent to WhatsApp or Telegram.
- Switch demo mode off with the toggle in the sidebar or on the Settings page. Real chats stay; sample chats disappear.
- Requesting the page with demo mode off and no connected accounts shows an empty inbox with a link to Settings.

### Public demo mode

Set `PUBLIC_DEMO=1` to host a demo that visitors cannot change (the Render blueprint in this repo does this):

- Demo mode is locked on. The sidebar banner says **Live demo — sample chats only**, and the toggle is hidden.
- Account setup is turned off. The Telegram and WhatsApp connect and disconnect endpoints answer `403`, and the Settings page shows only the demo note. The WhatsApp webhook is off too.
- Visitors can open the seven sample chats, search, filter, mark chats read, switch dark mode, and send simulated replies. Nothing is sent to WhatsApp or Telegram.
- With `PUBLIC_DEMO` unset or `0`, OneInbox behaves like a normal self-hosted install.

## Connect Telegram (about 2 minutes, no public URL needed)

1. Open Telegram and start a chat with [@BotFather](https://t.me/BotFather).
2. Send `/newbot`, then choose a name and a username that ends in `bot`.
3. Copy the token BotFather gives you. It looks like `123456789:AAE...`.
4. In OneInbox, open **Settings → Telegram**, paste the token and click **Connect Telegram**.
5. OneInbox checks the token with Telegram and starts polling `getUpdates`. Send your bot a message, photo or file from another Telegram account and it appears in the inbox.

What works for real:

- **Receiving:** new messages, photos (largest size), documents, videos, voice notes and audio are stored. Files are downloaded with `getFile` into `data/uploads/`.
- **Sending:** replies go out as `sendMessage` for text, `sendPhoto` for images and `sendDocument` for other files.
- **Groups:** add the bot to a group and each group becomes its own chat. With Telegram's default privacy mode, the bot only receives messages that mention it; turn privacy mode off with `/setprivacy` in @BotFather if you want every message.
- **Polling notes:** `getUpdates` only works when the bot has no webhook. OneInbox removes an existing webhook when you connect (with `deleteWebhook`). If Telegram still reports a conflict, the error appears on the Settings page.

## Connect WhatsApp (official Cloud API)

OneInbox uses only Meta's official WhatsApp Cloud API (`graph.facebook.com`). To receive real messages you need a Meta app with the WhatsApp product, and a public HTTPS address that Meta can call.

### Steps

1. Go to [developers.facebook.com/apps](https://developers.facebook.com/apps) and create an app of type **Business**. Add the **WhatsApp** product. Meta gives you a free test phone number to start with.
2. Open **WhatsApp → API Setup** in your app. Copy the **Phone number ID** and the **Access token** (the temporary token lasts 24 hours).
   For a token that keeps working, create a System User in Business Settings and give it the `whatsapp_business_messaging` and `whatsapp_business_management` permissions, then generate a token for that user.
3. Choose a **Verify token**: any short text with letters and numbers, for example `oneinbox-verify-2026`. You will type the same text in OneInbox and in Meta.
4. Make OneInbox reachable from the internet over HTTPS. On your own computer, a tunnel is enough:
   ```bash
   cloudflared tunnel --url http://localhost:3000
   # or: ngrok http 3000
   ```
   Your callback URL is the HTTPS address from the tunnel followed by `/webhook/whatsapp`, for example `https://your-tunnel.example/webhook/whatsapp`. The Settings page shows the URL to copy.
5. In Meta, open **WhatsApp → Configuration → Webhook**, click **Edit**, and enter the **Callback URL** and your **Verify token**. Click **Verify and save**. Meta sends a verification request to `GET /webhook/whatsapp`; OneInbox answers with the challenge when the verify token matches.
6. In the same Webhook section, click **Manage** and subscribe to the **messages** field.
7. Optional but recommended: open **App settings → Basic**, copy the **App secret**, and paste it into OneInbox. OneInbox then checks the `X-Hub-Signature-256` header on every webhook call and rejects calls with a bad signature.
8. In OneInbox, open **Settings → WhatsApp**, paste the Phone number ID, access token, verify token and app secret, and click **Connect WhatsApp**. OneInbox checks the details with Meta before saving them.
9. Send a WhatsApp message to your business number from a phone on your test list. It appears in the inbox. Reply from OneInbox and the message is sent through the Cloud API.

### What works for real

- **Receiving:** webhook messages of type text, image, document, audio, voice, video, sticker, location, contacts, button, interactive reply and reaction are mapped into the inbox. Status callbacks are ignored. Media is downloaded from Meta into `data/uploads/` and shown as an image preview or file chip.
- **Sending:** text uses `POST /{version}/{phone-number-id}/messages`. Images and documents are first uploaded with `POST /{version}/{phone-number-id}/media` and then sent by media ID.
- **Duplicate deliveries** from Meta retries are ignored.
- **24-hour window:** OneInbox tracks the last inbound message for each WhatsApp chat. If more than 24 hours have passed, the reply box is replaced by a notice. If Meta still answers with error `131047`, OneInbox shows the same notice.
- **Test number limits, business verification and templates — please read:**
  - Meta's free **test number** can only message phone numbers that you add to its test list. To message real customers from your own business number, your Meta app needs a WhatsApp Business Account with a payment method, and **Meta may require business verification** before the messaging limits are lifted.
  - Free-form replies are allowed **only inside the 24-hour customer service window** that opens when the customer messages you. Outside that window Meta requires an **approved message template**. OneInbox does not send templates yet; it blocks the reply and explains why.
  - Meta delivers webhooks **only to a public HTTPS URL**. Sending and the webhook verification check work on localhost, but incoming WhatsApp messages need a public tunnel or a deployed server.
  - If your access token expires or is revoked, Meta answers with error `190`; OneInbox tells you to generate a new token in Settings.
- **No unofficial WhatsApp:** OneInbox does not use `whatsapp-web.js`, Baileys, Puppeteer, a QR-code login, or any scraping of WhatsApp Web. If you need to message people outside the official API's rules, use an approved template through Meta.

## Configuration and secrets

You can connect everything on the Settings page, or set values with environment variables. Copy `.env.example` to `.env` and fill in what you need. Values saved in Settings take priority over `.env`.

| Variable | Used for |
| --- | --- |
| `PORT` | HTTP port (default `3000`). |
| `HOST` | Bind address (default `0.0.0.0`). |
| `DATA_DIR` | Folder for SQLite and uploads (default `./data`). |
| `PUBLIC_DEMO` | Set to `1` for a public demo: demo mode stays on, account setup and the WhatsApp webhook are turned off. The Render blueprint sets this. |
| `TELEGRAM_BOT_TOKEN` | Telegram bot token. |
| `WHATSAPP_PHONE_NUMBER_ID` | WhatsApp Cloud API phone number ID. |
| `WHATSAPP_ACCESS_TOKEN` | WhatsApp Cloud API access token. |
| `WHATSAPP_VERIFY_TOKEN` | The verify token you also enter in Meta's webhook settings. |
| `WHATSAPP_APP_SECRET` | Meta app secret for webhook signature checks (optional, recommended). |
| `WHATSAPP_API_VERSION` | Graph API version (default `v23.0`). |

Where secrets live:

- Tokens are saved **on the server** in `data/oneinbox.db` (SQLite) or read from `.env`. They are **never sent to the browser**. The API only reports whether a service is connected, plus public details such as the bot username, the business display number and the verify token (which is not an API credential and is needed to finish the Meta webhook setup).
- `data/` and `.env` are in `.gitignore`, so they are never committed. There are no API keys in this repository.
- Received and sent attachment copies are saved in `data/uploads/` with random file names. Uploads are served with `X-Content-Type-Options: nosniff` and a restrictive `Content-Security-Policy`.

**Security note:** OneInbox has no login screen. It is meant to run on your own machine or behind a password-protected reverse proxy. If you put it on a public server, add authentication in front of it before you share the address. For a public demo with sample data only, set `PUBLIC_DEMO=1` instead: it locks demo mode on and turns account setup and the webhook off.

## Tests

```bash
npm test
```

- `test/map.test.js` covers the pure message mapping: Telegram private, group and channel updates; photo picking, documents and voice notes; WhatsApp text, image, document, audio, location, button and interactive messages; phone number filtering; status callbacks; the 24-hour window helper; webhook signature checks.
- `test/smoke.test.js` boots the real Express app on a temporary data folder and checks: health, fresh demo state, chat list filters and search, opening a chat and marking it read, demo replies, the closed-window block, the demo toggle, WhatsApp webhook verification, signed webhook delivery with duplicate protection, the real-chat reply block, public demo mode (demo locked on, account setup and webhook refused, seven sample chats), JSON 404s and that tokens never appear in browser responses.

The tests do not call Telegram or Meta. Live calls need your own tokens.

## How it works

```
server/
  index.js            loads .env, starts the HTTP server
  app.js              Express routes, WhatsApp webhook, uploads, static UI
  store.js            SQLite schema + queries (node:sqlite)
  lib/map.js          pure Telegram update + WhatsApp webhook mapping, 24h window helper
  lib/telegram.js     Bot API client, getUpdates poller, sendMessage/sendPhoto/sendDocument
  lib/whatsapp.js     Cloud API client, media upload/download, error translation, signature check
  lib/demo.js         sample chats for Demo mode (in memory, server-side only)
  assets/demo/        sample photos and invoice used by Demo mode
src/
  App.jsx             app state, polling, event stream, send/read actions
  components/         Sidebar, Conversation (bubbles + composer), Settings, Switch
  icons.jsx           inline SVG icons
  styles.css          light/dark theme tokens and responsive layout
test/                 mapping tests + smoke check
docs/                 README banner and screenshots
render.yaml           Render Blueprint for the free public demo (PUBLIC_DEMO=1, no secrets)
```

- The server exposes `/api/*` for the UI, `/webhook/whatsapp` for Meta, `/uploads/*` for stored files and `/demo/*` for demo assets. Everything else serves the built React app.
- Telegram polling runs inside the server and starts whenever a bot token is set.
- When a message arrives, the server stores it, bumps the unread count and sends a server-sent event on `/api/events`. The UI also polls every few seconds as a fallback.
- Sending a reply checks the chat's platform, runs the 24-hour window check for WhatsApp, calls the right API, stores the outgoing message and returns it to the UI.

## Licence

MIT. See [LICENSE](LICENSE).
