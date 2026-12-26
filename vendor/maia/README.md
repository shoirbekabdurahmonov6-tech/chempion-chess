Maia chess networks (Maia 1100 and Maia 1900) by CSSLab, University of Toronto: https://github.com/CSSLab/maia-chess
Paper: McIlroy-Young, Sen, Kleinberg, Anderson, "Aligning Superhuman AI with Human Behavior: Chess as a Model System", KDD 2020.
License: GNU GPL v3 (Copying.txt). Changed here: only the layers that choose a move are kept, with weights rounded to
8 bits (`npm run maia -- maia-1100.pb.gz maia-1900.pb.gz`, `tools/build-maia.mjs`). Run by `src/engine/human.js`.
