# Working on this project

- Before editing code, fetch `origin/main`, inspect its latest commit and make sure the working branch includes it.
- After completing and checking the changes, commit them with a short summary and push them to this GitHub repository.
- Restart the game server with the updated code and verify that the existing CloudPub URL serves the new version and accepts game connections.
- `server.js` handles sockets and turns. `board-rules.js` defines board rules. `dice-physics.js` simulates dice.
- `public/game.js` runs the browser game and renders the board. `public/dice-scene.mjs` renders dice. `public/index.html` and `public/styles.css` define the page and its styles.
- For JavaScript definitions and references, activate this directory in Serena if needed. Prefer `find_symbol` and `find_referencing_symbols` over reading whole files. Use targeted `rg` for literal text, CSS, or when Serena is unavailable.
