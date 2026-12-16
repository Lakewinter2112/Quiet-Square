# Quiet Square

Quiet Square is a browser-based chess study workspace powered by Stockfish 19. Screen sharing, board editing, and engine analysis happen locally in your browser.

## Run locally

```sh
npm install
npm run dev
```

To start


cd "C:\Users\chara\Desktop\chess moment"
npm install
npm run dev


The dev and build scripts copy the Stockfish 19 Lite single-threaded engine from `node_modules` into `public/engine`. This version is about 1.7 MB and does not require cross-origin isolation headers.

Use the FEN field or board editor to set up a position. Screen share is an optional visual reference; the current version does not automatically recognize pieces from the captured image. “Brilliant” labels vary by platform, so engine analysis cannot guarantee one. Use engine review for study, not during rated games.

Stockfish.js is distributed under GPL-3.0. Its license is copied alongside the browser engine in `public/engine/Stockfish-LICENSE.txt`.

## Deploy on GitHub Pages

1. Create a GitHub repository and push this project to it.
2. In the repository, open **Settings > Pages**.
3. Under **Build and deployment**, select **GitHub Actions** as the source.
4. Push to `main` (or `master`) to trigger the included workflow.

The app runs entirely in the browser and does not need a backend. Screen sharing requires HTTPS, which GitHub Pages provides.