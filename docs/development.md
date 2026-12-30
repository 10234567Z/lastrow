# Developing LastRow

Use Node.js 24 and npm. Run these commands from the repository root in a POSIX shell.

```sh
npm ci
npm run dev
```

Open the URL Vite prints. The npm scripts for development, builds and browser tests refresh `public/pdf-assets/` from PDF.js automatically.

## Run the checks

```sh
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
```

Install Chromium once and again after Playwright upgrades. By default, Playwright starts its own development server at `http://127.0.0.1:4308/lastrow/`. Keep port 4308 free.

To measure automatic close-ups on a local PDF, run `npm run measure -- --line=4 docs/shortest-paths.pdf`. See [Measurements](measurements.md) for how to read the counts.

## Build and serve

Choose one pair of commands. Each build replaces `dist/`. Use the same base path for the build and preview, including the trailing slash.

**Site root** (`http://127.0.0.1:4173/`):

```sh
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

**Subpath** (`http://127.0.0.1:4173/slides/`):

```sh
LASTROW_BASE=/slides/ npm run build
LASTROW_BASE=/slides/ npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

For static hosting, serve the contents of `dist/` at the chosen path over HTTPS. The build collects notices for bundled dependencies, fonts and PDF.js resources in `dist/third-party-licenses.txt`, available as `third-party-licenses.txt` under that path.

## Check the production build

Leave preview running. In another terminal, run the browser suite with the offline test enabled and generate a Playwright HTML report. For a root build, remove `slides/` from the URL.

```sh
LASTROW_E2E_URL=http://127.0.0.1:4173/slides/ LASTROW_E2E_OFFLINE=1 npm run test:e2e -- --reporter=html
npx playwright show-report
```

**Offline:** Use a production build in a secure context (HTTPS or local loopback) with service workers and Cache Storage enabled. While online, choose **Use offline → Download app**. Wait for **Ready offline**, disconnect and reopen the same URL in the same browser. Keep your PDF handy: the download saves the app only. Both recordings and the `#lesson` link need a connection. For the exercise offline, open [the PDF](shortest-paths.pdf) from your device.

**Phone pairing:** Open the presenter page at an HTTPS address the phone can reach. The QR code uses the current page address, so a loopback URL points back to the phone. Scan within three minutes and keep the code private. Both devices need internet access for PeerJS signaling. WebRTC tries local addresses and uses [Cloudflare STUN](https://developers.cloudflare.com/realtime/turn/faq/) to discover public addresses. There is no TURN relay. Guest Wi-Fi with client isolation, restricted networks and some NAT configurations can prevent a direct connection. The keyboard and on-screen controls work independently of pairing.

To test pairing with two Chromium contexts on one computer, run `LASTROW_E2E_PHONE=1 npm run test:e2e -- tests/phone.spec.ts`. This opt-in test uses the public services above, decodes the rendered QR code, controls the presentation over WebRTC and checks the messages sent in both directions. Add `LASTROW_E2E_URL` to test a specific deployment.

## Publish to GitHub Pages

Use a GitHub repository as `origin` with permission to push to `gh-pages`. Commit your changes and push `main` first. `scripts/deploy.mjs` requires a clean working tree and checks that `HEAD` matches `main` on `origin`.

```sh
npm run deploy
```

The default base is `/<repository-name>/`. For a site served at the domain root, use `LASTROW_BASE=/ npm run deploy`; for a custom mount, use `LASTROW_BASE=/slides/ npm run deploy`. The host must serve the files at that path.

The script runs type checking, unit tests and a fresh build, then pushes the contents of `dist/` to `gh-pages` if they changed. Run browser checks separately. In **Settings → Pages**, select **Deploy from a branch**, `gh-pages` and `/(root)` once the branch exists.
