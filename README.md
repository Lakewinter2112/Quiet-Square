# Quiet Square

Quiet Square is a browser-based chess study workspace powered by Stockfish 19. Screen sharing, board editing, and engine analysis happen locally in your browser.

## Run after downloading

1. Install [Node.js](https://nodejs.org/) version 20.19 or newer (or 22.12 or newer). npm is included with Node.js.
2. Download the project from GitHub using **Code > Download ZIP**, then extract the ZIP.
3. Open the extracted project folder in VS Code. Choose **Terminal > New Terminal**; make sure the terminal is in the folder containing `package.json`.
4. Install dependencies and start the app:

```sh
npm ci
npm run dev
```

Open the local URL printed in the terminal (usually `http://localhost:5173/`) in your browser. The first command installs the project dependencies; the start script also copies the Stockfish engine files into place. Press `Ctrl+C` in the terminal to stop the app.

The dev and build scripts copy the Stockfish 19 Lite single-threaded engine from `node_modules` into `public/engine`. This version is about 1.7 MB and does not require cross-origin isolation headers.

Play moves on the board, paste a FEN or PGN, or use the board editor to set up a position. The engine analyzes every position automatically and shows its top three lines; pause it from the Engine panel. A second engine reviews every position of the game at depth 14 and shows each side's accuracy under the move list, using the formula lichess publishes (chess.com keeps its own private). Screen share is an optional visual reference; the current version does not automatically recognize pieces from the captured image. Use engine review for study, not during rated games.

Stockfish.js is distributed under GPL-3.0. Its license is copied alongside the browser engine in `public/engine/Stockfish-LICENSE.txt`.

The piece images in `public/pieces` are the cburnett set by [Colin M.L. Burnett](https://en.wikipedia.org/wiki/User:Cburnett), licensed GPLv2+, as distributed by [lichess](https://github.com/lichess-org/lila).

Opening names in `public/openings.json` come from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0), converted to a lookup by position.