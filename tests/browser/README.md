Browser smoke tests (not run by `npm test`). They need `puppeteer-core` installed somewhere outside the repo,
Chrome at /usr/bin/google-chrome, and the app served at http://localhost:8765 (`python3 -m http.server 8765`).
`sync.smoke.mjs` runs two simulated phones against a fake Google Sheets API.
