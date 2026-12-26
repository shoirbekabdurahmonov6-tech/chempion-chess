# Chempion Chess Uz

Engil, modulli shaxmat ilovasi. Qurish bosqichi yoʻq: papka qanday boʻlsa, shundayligicha ishlaydi.

```
npm start        # http://localhost:5173
npm test         # yadro, matnlar va dvigatel testlari
npm run release  # saytga chiqarishdan oldin: internetsiz ishlash uchun fayllar roʻyxatini yangilaydi
```

Sayt GitHub Pages orqali `main` dan chiqadi: Settings → Pages → Deploy from a branch → `main`, `/(root)`. HTTPS saytda ilova telefon va kompyuterga oʻrnatiladi, internetsiz ham ishlaydi. Yangi versiya chiqsa, ilova oʻzi yuklab olib, “Yangilash” tugmasini koʻrsatadi.

- Kod qayerda turishi: [ARCHITECTURE.md](ARCHITECTURE.md)
- Yangi dizayn yaratish: [THEMES.md](THEMES.md)

## Litsenziyalar

| Qism | Litsenziya |
|---|---|
| Stockfish 19 Lite (`vendor/stockfish-19`), Stockfish 10 (`vendor/stockfish`) | GPL v3. Ilovani tarqatganda litsenziya matni va manba havolasi qolishi shart |
| chess.js (`vendor/chess.js`) | BSD-2 |
| lichess-org/chess-openings (`data/openings.txt`) | CC0 |
| Roboto Condensed, DSEG7 (`assets/fonts`) | OFL 1.1 |
