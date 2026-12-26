# Tuzilish

Maqsad: bitta oʻzgarish uchun bitta-ikkita kichik faylni oʻqish kifoya boʻlsin. Ish boshlashdan oldin shu jadvaldan kerakli faylni toping, qolganini ochmang.

| Nimani oʻzgartirmoqchisiz | Fayl |
|---|---|
| Bot qoʻshish yoki kuchini sozlash | `src/engine/bots.js` (`BOTS` jadvali) |
| Dvigatelni almashtirish | `src/engine/uci.js` (`ANALYST`, `PLAYER`, `thinker`) |
| Jonli tahlilda nechta yadro va qancha xotira ishlashi | `src/engine/service.js` (`power`) |
| Holatni baholash: hajmi, keshi, adolatliligi | `src/engine/evaluate.js` (`BUDGET`) |
| Jonli tahlil | `src/app/live.js` (ekran), `src/review/live.js` (mantiq) |
| Oʻyindan chetga chiqib oʻz yurishlarini sinash (“shunday yursam-chi?”) | `src/app/branch.js` (`LiveController` ning davomi); oʻyin tahlilida boshlanadigan joyi: `src/app/review.js` (`#own`, `#explore`) |
| Boshqalarning oʻyinini kuzatish | `src/app/watch.js` (`BranchController` ning davomi), `src/net/watch.js` (aloqa) |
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
| Onlayn oʻyin: kirish, xona ochish, taklif, kutish oynasi, kuzatishga kirish | `src/app/online.js` |
| Onlayn oʻyin ekrani: raqib holati, durang savoli, qayta oʻynash | `src/app/play.js` (`#roomStatus`) |
| Reyting qoidasi: oʻyindan keyin necha ball oʻtadi | `src/core/ladder.js` |
| Server qoidalari: yurish, soat, natija, ilovadan chiqish | `server/referee.js` |
| Server: ulanishlar va xonalar; akkaunt va reytinglar; Google | `server/room.js`; `server/players.js`; `server/google.js` |
| Server bilan aloqa | `src/net/line.js` (ulanish va uzilgandan keyin tiklash), `src/net/room.js` (oʻyinchi), `src/net/watch.js` (kuzatuvchi), `src/net/account.js` (akkaunt) |
| Server manzili, Google Client ID | `src/net/config.js` |
| Menyu, yangi oʻyin, sozlamalar, arxiv | `src/app/dialogs.js`, `styles/dialogs.css` |
| Dizaynlar oynasi | `src/app/designs.js` |
| Dizayn formati, import, qoʻllash | `src/themes/` + `THEMES.md` |
| Sozlama qoʻshish | `src/storage/settings.js` (`DEFAULTS`), `dialogs.js` (`openSettings`), `uz.js` (`set`) |
| Yangi til | `src/i18n/` |
| Oʻrnatish, internetsiz ishlash, yangilanish | `src/platform.js`, `sw.js`, `tools/release.mjs` |
| Ekran oʻlchamlari, telefon koʻrinishi | `styles/board.css`, `styles/panel.css` ichidagi `@container` (`--fr` ramka oʻlchami, `--rest` taxta atrofidagi qatorlar joyi) |

## Qatlamlar

`core` (sof hisob) → `game`, `engine`, `review`, `net` (ekransiz mantiq) → `ui` (qoidalarni bilmaydigan qismlar) → `app` (hammasini ulaydi). `server/` alohida ishlaydi, ilovadan faqat `ladder.js`, `names.js`, `net/config.js` va `vendor/chess.js` ni oladi. Pastki qatlam yuqoridagini import qilmaydi, faqat `ui/movelist.js` va `ui/graph.js` belgilarni `classify.js` dan oladi.

Qismlar hodisalar orqali gaplashadi. `GameSession` yuboradi: `move`, `undo`, `turn`, `premoves`, `end`, `tick`, `flag` (faqat onlayn).

## Onlayn oʻyin

Ikki qurilma bir-biriga emas, serverga ulanadi (Cloudflare Workers, sozlamasi `wrangler.jsonc`), shuning uchun bitta Wi-Fi da ham, boshqa shaharda ham bir xil ishlaydi. Yurish toʻgʻriligi, vaqt va natijani server hal qiladi, reytingni ham faqat u oʻzgartiradi.

1. `online.js` xona ochadi yoki kod bilan kiradi va `net/room.js` dagi `Room` ni yaratadi.
2. Server har bir oʻzgarishdan keyin oʻyinning toʻliq holatini yuboradi. `Room` uni oddiy `GameSession` ga aylantiradi: raqibning turi `'online'`. Oʻz yurishi darhol koʻrinadi, server rad etsa, qaytarib olinadi.
3. `play.js` uni boshqa oʻyinlar kabi koʻrsatadi, faqat ustunlik ustuni, maslahat va yurishni qaytarish oʻyin tugaguncha yoʻq (`fair`).

Qoidalar (`referee.js`): reytingli oʻyinda vaqt boʻlishi shart, ranglar tasodifiy, qayta oʻyinda almashadi. Soat ikkala birinchi yurishdan keyin yuradi, har yurishda koʻpi bilan 0,5 soniya tarmoq kechikishi hisobga olinmaydi. Yurish navbati raqibda boʻlsa-yu, u 60 soniya ilovada boʻlmasa, gʻalabani olish mumkin. Ikkala tomon yurmasdan toʻxtatilgan oʻyin bekor boʻladi. Ilovadan chiqishlar soni va vaqti ikkala oʻyinchiga koʻrinadi va oʻyin bilan saqlanadi. Sahifa ekran rasmini yoki fokus olmaydigan suzuvchi oynani koʻra olmaydi.

**Kuzatuvchi** (`#kuzat=123456` havolasi yoki xona kodi) akkauntsiz ham kiradi va hech narsa yubormaydi. Unga har bir yurish darhol, reytingli oʻyinda ham kechikishsiz boradi, oʻyinchilar esa nechta odam kuzatayotganini koʻradi. Oʻyinchining oʻz akkaunti bilan kuzatib boʻlmaydi. `branch.js` da `real` oʻyinning yurishlari, `branch` esa oʻz varianti nechanchi yurishdan ajralgani (`null`: oʻyinning oʻzi koʻrinyapti). Oxirgi holat koʻrinib tursa, yangi yurish oʻzi chiqadi; orqaga qaytgan yoki oʻz variantini sinayotgan boʻlsa, faqat “Jonliga qaytish” tugmasidagi son oshadi.

Server `main` dagi har bir oʻzgarishdan keyin Cloudflare da oʻzi yangilanadi. Kompyuterda sinash: `npx wrangler dev`, soʻng `net/config.js` da `SERVER` ni vaqtincha `http://localhost:8787` qiling. Eski ilovalar yangi server bilan gaplasha olmaydigan oʻzgarish boʻlsa, `PROTOCOL` ni oshiring. Google Client ID maxfiy emas; Client secret esa ishlatilmaydi va kodga yozilmaydi.

## Bilib qoʻyish kerak

- Baho doim oqlar nuqtayi nazaridan: `{cp}` yoki `{mate}`.
- Tugagan holatni (mot, pat) dvigatelga bermang: Stockfish 10 yigʻmasi javob qaytarmaydi. `uci.js` buni kutish vaqti bilan ham himoyalaydi.
- Hamma baho faqat `evaluate.js` dan olinadi (ustun, jonli tahlil, oʻyin tahlili), shuning uchun bitta holatning bahosi hamma joyda bir xil.
- Jonli tahlilda ikkita dvigatel yonma-yon ishlaydi. Biri (`analyst`) har bir yurishga oʻyin tahlilidagi bilan bir xil belgi qoʻyadi. Ikkinchisi (`thinker`) ekrandagi holatni u turguncha, koʻpi bilan 5 daqiqa chuqurlashtiradi: ustun, variantlar va strelka shundan. Tez tahlil 100 yurishdan taxminan 2 tasida jiddiy adashadi. `thinker` buni sezsa, oʻsha holat ham, undan oldingi va keyingisi ham 8 barobar uzunroq tahlil qilinadi va xato baholar birga almashtiriladi (`review/live.js`, `#task`): faqat bittasi almashsa, oʻyinchi ilgaridan bor boʻlgan muammo uchun ayblanib qolardi. Shu sabab jonli kuzatilgan oʻyinning tahlili boshqa qurilmadagidan bir-ikki yurishda farq qilishi mumkin.
- `thinker` bir nechta yadroda faqat sahifa `crossOriginIsolated` boʻlsa ishlaydi. GitHub Pages kerakli sarlavhalarni yubora olmaydi, ularni `sw.js` qoʻshadi (`APART`), shuning uchun saytga birinchi kirishda bitta yadro, keyingilarida koʻp yadro. Shu sarlavhalar tufayli boshqa saytdagi rasm, skript va iframe ochilmaydi: hamma fayl oʻzimizda turishi kerak.
- Adolat qoidalari: hajm vaqt bilan emas, tugunlar soni bilan oʻlchanadi (kuchli va kuchsiz qurilmada natija bir xil); dvigatel yurayotgan tomonni doim oq deb koʻradi (ranglar almashsa, baho ham aynan almashadi); birinchi yurishgacha koʻrsatiladigan baho 0.0. Buni `tests/engine.test.mjs` tekshiradi.
- Baholash usuli oʻzgarsa, `EVAL_VERSION` ni oshiring: saqlangan tahlillar qayta hisoblanadi.
- Baholovchi Stockfish 19 Lite, botlar esa Stockfish 10: ularning reytingi oʻshanda oʻlchangan. Juda eski brauzerda baholash ham Stockfish 10 ga oʻtadi.
- Oʻyin darajasi aniqlikdan emas, `rating.js` jadvallaridan olinadi: har bir yurishda yoʻqotilgan piyodalar soni oʻyinchining odatdagi reytingini (`myElo` sozlamasi, botning darajasi yoki PGN dagi Elo) yuqori yoki past suradi. Botlar va odamlar uchun jadval alohida, chunki bir xil reytingli bot va odam bir xil xato qilmaydi.
- Telefonda panel qismlari `display: contents` bilan taxta atrofiga `order` boʻyicha joylashadi (taxta 5).
- Bot reytinglari Stockfish `Skill Level` darajalariga qarshi qisqa oʻyinlar bilan taxminan oʻlchangan.
- Saytga chiqarishdan oldin `npm run release`: `sw.js` dagi fayllar roʻyxati va versiya yangilanadi (unutilsa, test xato beradi).
