# Site Photos

A phone + computer web app for site trips: plan what to photograph, take and label photos on site, then send everything straight to the computer to review, comment on and export.

**No work data goes online.** Photos, comments, labels and GPS live only on the phone (in the app) and on the computer (in a folder you pick). Photos go phone → computer directly over Wi-Fi (WebRTC, encrypted). The only online parts are the static app files (GitHub Pages) and the free PeerJS pairing service, which only introduces the two devices. No relay (TURN) servers are used, so if a direct connection is impossible nothing is sent and you use the zip fallback instead.

## Use it
- **Phone (iPhone, Safari):** open the app link, tap Share → Add to Home Screen, then open it from the Home Screen.
- **Computer (Chrome or Edge):** open the same link, click **Get photos from phone**, choose your folder once (e.g. `Documents\Site Photos`).
- **Send:** phone → **Send to computer** → **Scan code** (or type the 12-character code) → **Send all unsent**. Each photo stays on the phone until the computer confirms it saved that exact file. Then you can **Free up space on phone**.
- **No connection?** Phone → **Send to computer** → **Save zip** (or a trip's **Back up to Files**). Copy the zip to the computer by cable, then **Import zip**.
- **Export (computer):** open a trip → **Download zip** (folders per area, `area - label - date.jpg`, marked-up copies beside originals, summary `.xlsx` that opens in Google Sheets) or **PDF report**.

## Develop
```
npm install
npm run dev        # local dev server
npm run build      # production build in dist/
npm test           # full end-to-end check (Playwright, two browsers: iPhone + desktop)
```
`npm test` builds the app, makes 5–6 MB test JPEGs with made-up GPS, runs a local pairing server, and drives a phone and two computers: trips, areas (drag reorder), shot lists, photos, comments, markup, offline use, zip backup + import, pairing, send-all with a cut connection (resume, SHA-256 match, no duplicates), free-up-space, renames/moves, zip/xlsx export (checked in LibreOffice) and PDF (checked with pdfimages). Screenshots land in `test-output/screens`. Needs Python 3 + Pillow, LibreOffice, poppler-utils and unzip.

Deploys to GitHub Pages from `.github/workflows/deploy.yml`.
