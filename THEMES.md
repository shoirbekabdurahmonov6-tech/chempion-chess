# Dizayn formati

Dizayn bitta `.json` fayl. Ilovada: Dizaynlar → Dizayn faylini yuklash. Faylda donalar, taxta yoki ikkalasi boʻlishi mumkin.

```json
{
  "format": "chempion-theme",
  "version": 1,
  "id": "registon",
  "name": "Registon",
  "ui": { "bg": "#0f2a3f", "ink": "#fbf5e6", "muted": "#9fc3cc", "line": "#3f8d99", "panel": "#143a54", "inset": "#0d2638",
          "btn": "#1a4a67", "btnInk": "#fbf5e6", "accent": "#e4b34a", "accentInk": "#1b2a30",
          "frame": "#155a6b", "frameEdge": "#e4b34a", "coord": "#f4dda1", "clock": "#0d2638", "clockInk": "#fbf5e6" },
  "frame": "plain | rivets | corners | wood",
  "backdrop": "fon rasmi (ixtiyoriy)",
  "board": { "light": "#efe5cd", "dark": "#2b8f9b", "grid": "#…", "last": "#…", "select": "#…", "dot": "#…", "premove": "#…", "image": "8x8 taxta rasmi (ixtiyoriy)" },
  "pieces": { "wK": "…", "wQ": "…", "wR": "…", "wB": "…", "wN": "…", "wP": "…", "bK": "…", "bQ": "…", "bR": "…", "bB": "…", "bN": "…", "bP": "…" }
}
```

- Rasm: `<svg …>` matni yoki `data:image/png|webp|jpeg|svg+xml;base64,…`. Dona kvadrat, foni shaffof, 176–256 px yetarli.
- Taxta rasmida chap yuqori katak (a8) och rangda.
- Rang boʻlmagan yoki notanish qiymatlar tashlab yuboriladi. Fayl eng koʻpi 12 MB.
- Kod bilan chizilgan namuna: `tools/make-registon.mjs`.
- Papkadagi rasmlardan bitta fayl yigʻish: `npm run theme -- themes/camo`.
- Ilovaga doimiy qoʻshish: `themes/<id>/` papkasini yarating va `src/themes/registry.js` dagi `BUILT_IN` ga `id` ni yozing.
