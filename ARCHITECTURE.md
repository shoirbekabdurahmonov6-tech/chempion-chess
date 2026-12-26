# Tuzilish

Maqsad: bitta oʻzgarish uchun bitta-ikkita kichik faylni oʻqish kifoya boʻlsin. Ish boshlashdan oldin shu jadvaldan kerakli faylni toping, qolganini ochmang.

| Nimani oʻzgartirmoqchisiz | Fayl |
|---|---|
| Bot qoʻshish yoki kuchini sozlash | `src/engine/bots.js` (`BOTS` jadvali) |
| Dvigatelni almashtirish | `src/engine/uci.js` (`ANALYST`, `PLAYER`) |
| Holatni baholash: hajmi, keshi, adolatliligi | `src/engine/evaluate.js` (`BUDGET`) |
| Jonli tahlil | `src/app/live.js` (ekran), `src/review/live.js` (mantiq) |
| Yurish bahosi chegaralari, belgilar, ranglar | `src/review/classify.js` |
| Tahlil chuqurligi, aniqlik | `src/review/analyze.js`, `src/core/eval-math.js` |
| Oʻyin darajasi (reyting): jadvallar va hisob | `src/review/rating.js` |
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
| Oʻrnatish, internetsiz ishlash, yangilanish | `src/platform.js`, `sw.js`, `tools/release.mjs` |
| Ekran oʻlchamlari, telefon koʻrinishi | `styles/board.css`, `styles/panel.css` ichidagi `@container` (`--fr` ramka oʻlchami, `--rest` taxta atrofidagi qatorlar joyi) |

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
- Tugagan holatni (mot, pat) dvigatelga bermang: Stockfish 10 yigʻmasi javob qaytarmaydi. `uci.js` buni kutish vaqti bilan ham himoyalaydi.
- Hamma baho faqat `evaluate.js` dan olinadi (ustun, jonli tahlil, oʻyin tahlili), shuning uchun bitta holatning bahosi hamma joyda bir xil.
- Adolat qoidalari: hajm vaqt bilan emas, tugunlar soni bilan oʻlchanadi (kuchli va kuchsiz qurilmada natija bir xil); dvigatel yurayotgan tomonni doim oq deb koʻradi (ranglar almashsa, baho ham aynan almashadi); birinchi yurishgacha koʻrsatiladigan baho 0.0. Buni `tests/engine.test.mjs` tekshiradi.
- Baholash usuli oʻzgarsa, `EVAL_VERSION` ni oshiring: saqlangan tahlillar qayta hisoblanadi.
- Baholovchi Stockfish 19 Lite, botlar esa Stockfish 10: ularning reytingi oʻshanda oʻlchangan. Juda eski brauzerda baholash ham Stockfish 10 ga oʻtadi.
- Oʻyin darajasi aniqlikdan emas, `rating.js` jadvallaridan olinadi: har bir yurishda yoʻqotilgan piyodalar soni oʻyinchining odatdagi reytingini (`myElo` sozlamasi, botning darajasi yoki PGN dagi Elo) yuqori yoki past suradi. Botlar va odamlar uchun jadval alohida, chunki bir xil reytingli bot va odam bir xil xato qilmaydi.
- Telefonda panel qismlari `display: contents` bilan taxta atrofiga `order` boʻyicha joylashadi (taxta 5).
- Bot reytinglari Stockfish `Skill Level` darajalariga qarshi qisqa oʻyinlar bilan taxminan oʻlchangan.
- Saytga chiqarishdan oldin `npm run release`: `sw.js` dagi fayllar roʻyxati va versiya yangilanadi (unutilsa, test xato beradi).
