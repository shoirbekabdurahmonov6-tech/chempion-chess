# Tuzilish

Maqsad: bitta oʻzgarish uchun bitta-ikkita kichik faylni oʻqish kifoya boʻlsin. Ish boshlashdan oldin shu jadvaldan kerakli faylni toping, qolganini ochmang.

| Nimani oʻzgartirmoqchisiz | Fayl |
|---|---|
| Bot qoʻshish yoki kuchini sozlash | `src/engine/bots.js` (`BOTS` jadvali) |
| Dvigatelni almashtirish | `src/engine/uci.js` (`ENGINE_URLS`) |
| Yurish bahosi chegaralari, belgilar, ranglar | `src/review/classify.js` |
| Tahlil chuqurligi, aniqlik, oʻyin darajasi | `src/review/analyze.js`, `src/core/eval-math.js` |
| Murabbiy gaplari | `src/review/coach.js` + matnlar `src/i18n/uz.js` |
| Tahlil ekrani | `src/app/review.js` |
| Oʻyin jarayoni (bot navbati, oldindan yurish, soat, maslahat) | `src/app/play.js` |
| Oʻyin holati va natija, saqlash | `src/game/session.js` |
| PGN | `src/game/pgn.js` |
| Taxta: bosish, sudrash, strelka, belgi | `src/ui/board.js`, `styles/board.css` |
| Ustunlik ustuni | `src/ui/evalbar.js` |
| Oʻyinchi paneli, chiqqan donalar, soat | `src/ui/playerbar.js` |
| Menyu, yangi oʻyin, sozlamalar, arxiv | `src/app/dialogs.js`, `styles/dialogs.css` |
| Dizaynlar oynasi | `src/app/designs.js` |
| Dizayn formati, import, qoʻllash | `src/themes/` + `THEMES.md` |
| Sozlama qoʻshish | `src/storage/settings.js` (`DEFAULTS`), `dialogs.js` (`openSettings`), `uz.js` (`set`) |
| Yangi til | `src/i18n/` |
| Ekran oʻlchamlari | `styles/board.css`, `styles/panel.css` ichidagi `@container` |

## Qatlamlar

`core` (sof hisob) → `game`, `engine`, `review` (ekransiz mantiq) → `ui` (qoidalarni bilmaydigan qismlar) → `app` (hammasini ulaydi). Pastki qatlam yuqoridagini import qilmaydi, faqat `ui/movelist.js` va `ui/graph.js` belgilarni `classify.js` dan oladi.

Qismlar hodisalar orqali gaplashadi. `GameSession` yuboradi: `move`, `undo`, `turn`, `premoves`, `end`, `tick`.

## Onlayn oʻyin qoʻshish

1. `players` ga `type: 'online'` qoʻying.
2. `play.js` dagi `#next()` ichida shu tur uchun serverdan yurish kuting va `session.move()` ni chaqiring.
3. `session.on('move')` da oʻz yurishingizni serverga yuboring.

Taxta, soat, tahlil va dizaynlar oʻzgarmaydi.

## Bilib qoʻyish kerak

- Baho doim oqlar nuqtayi nazaridan: `{cp}` yoki `{mate}`.
- Tugagan holatni (mot, pat) dvigatelga bermang: bu Stockfish yigʻmasi javob qaytarmaydi. `uci.js` buni kutish vaqti bilan ham himoyalaydi.
- Tahlil uchun `Contempt 0`, aks holda baho yurayotgan tomonga ogʻadi.
- Oʻyin paytida hisoblangan baholar `eval-cache.js` da qoladi va tahlilni tezlashtiradi.
- Bot reytinglari Stockfish `Skill Level` darajalariga qarshi qisqa oʻyinlar bilan taxminan oʻlchangan.
- `sw.js` dagi `VERSION` ni har relizda oshiring.
