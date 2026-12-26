Stockfish 19 Lite, WebAssembly builds: https://github.com/nmrugg/stockfish.js (npm `stockfish@19.0.1`)
License: GNU GPL v3 (Copying.txt). Files are unmodified. Both need WebAssembly SIMD.
- `stockfish-19-lite-single`: one thread, no special server headers. Used for every score: advantage column, hints, marks, Game Review.
- `stockfish-19-lite`: several threads, only on a cross-origin isolated page (see sw.js). Looks deep into the shown position in live analysis.
