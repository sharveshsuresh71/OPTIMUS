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
