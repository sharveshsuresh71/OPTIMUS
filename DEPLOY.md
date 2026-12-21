# Deploying OPTIMUS

OPTIMUS is a static web app: plain HTML, CSS, and JavaScript with no server and no build step. You can host it as a website or install it as an app.

## 1. As a website (any static host)

Upload the whole folder (`index.html`, `src/`, `sw.js`, `manifest.webmanifest`, `icon.svg`). Options:

- **Netlify:** drag the folder onto app.netlify.com/drop. You get an HTTPS URL immediately.
- **Vercel:** `npx vercel` in the folder, accept the defaults. Output directory: `.`
- **GitHub Pages:** push the folder to a repo, then Settings > Pages > Deploy from branch (root).
- **Your own server:** any web server that serves the files over HTTPS.

HTTPS is required for the service worker (offline mode) and for the folder vault. `localhost` also works for testing.

## 2. As an installable app (PWA)

Once it is on HTTPS, open the site in Chrome or Edge and choose **Install app** from the address bar or menu. It opens in its own window, and the app shell works offline. Your notes stay in the browser unless you use a folder vault.

## 3. As a desktop app (Electron)

From the `electron/` folder:

```
cd electron
npm install
npm start          # runs the desktop window
npx electron-builder   # optional: packages an installer (add electron-builder first)
```

Run the folder next to `index.html` so `electron/main.js` can find the app files. Electron is not tested in this build. It is a thin wrapper around the same web app.

## Folder vaults and browser support

"Open folder as vault" uses the File System Access API. It works in Chrome, Edge, and the Electron app. It does not work in Firefox or Safari, which should use the browser-storage vault instead. OPTIMUS asks for permission to the folder, and after a restart you may need to click "Reconnect folder".

## Command-line use (agents and scripts)

No browser is needed:

```
node tools/optimus-cli.js lint ~/vault
node tools/optimus-cli.js dedup ~/vault
node tools/optimus-cli.js tags ~/vault ~/vault/_meta/taxonomy.md
node tools/optimus-cli.js pack ~/vault "tag:ml"
node tools/optimus-cli.js zip ~/vault site.zip
```

## Before you publish

- Notes tagged `visibility/internal` or `visibility/pii` are left out of site exports.
- Plugins run with full access to the app. Install only code you trust.

## Vercel with Gemini and Neon (v8)

1. **Push the folder to GitHub**, then import it at vercel.com/new. Framework preset: Other. Root directory: the folder that contains `index.html` and `api/`.
2. **Create a Neon database** at neon.tech. Copy its connection string (it starts with `postgresql://`).
3. **Get a Gemini key** in Google AI Studio.
4. **Add these environment variables in Vercel** (Settings → Environment Variables). Do not put them in code or chat:

| Name | Value | Required |
|---|---|---|
| `GEMINI_API_KEY` | your Gemini key | for Ask AI |
| `GEMINI_MODEL` | `gemini-2.5-flash` (default). Check AI Studio for newer names | optional |
| `DATABASE_URL` | the Neon connection string | for cloud sync |
| `SYNC_TOKEN` | a random string. In OPTIMUS, Tools → Cloud sync token → OK generates one | for cloud sync |

5. **Redeploy** after adding variables. Variables apply only to new deployments.
6. **In OPTIMUS**, open Tools → Cloud sync token and paste the same `SYNC_TOKEN`. It is saved in this browser only.

Anyone who knows `SYNC_TOKEN` can read and overwrite the synced vault. Keep it private, and use a fresh token if it leaks. This setup is for one person. It is not multi-user.

Local check: `npm install` then `npx vercel dev`, which runs the API routes locally with your environment variables.

## Sync token: how to make one
- **Easiest:** in OPTIMUS, open Tools → Cloud sync token, leave the box empty, press OK. A 64-character token is shown. Copy it into Vercel as `SYNC_TOKEN`, redeploy, and press OK.
- **Terminal:** `openssl rand -hex 32` prints a token you can paste into both places.
- Keep the token private. Anyone with it can read or overwrite your synced vault.

## Gemini model
Use `gemini-2.5-flash` (the default). To check for newer names, open Google AI Studio → Get API key → Models, and copy the name exactly into `GEMINI_MODEL`.

## Origin
Nothing to set. The API accepts requests from the site it runs on. `ALLOWED_ORIGINS` is optional, for extra domains only.

## Size
- Ask AI accepts prompts up to 20,000 characters and summaries up to 400,000 characters.
- Sync accepts one vault up to about 4 MB per save. Vercel does not allow larger single requests. For bigger vaults, store each note as its own row, which is the next planned change.
