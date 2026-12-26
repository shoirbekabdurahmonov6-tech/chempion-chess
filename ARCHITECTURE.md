# Tuzilish

Maqsad: bitta oʻzgarish uchun bitta-ikkita kichik faylni oʻqish kifoya boʻlsin. Ish boshlashdan oldin shu jadvaldan kerakli faylni toping, qolganini ochmang.

| Nimani oʻzgartirmoqchisiz | Fayl |
|---|---|
| Bot qoʻshish yoki kuchini sozlash | `src/engine/bots.js` (`BOTS` jadvali) |
| Odam qanday yurishini biladigan neyron tarmoq (botlar va oʻyin darajasi uchun) | `src/engine/human.js`, tarmoqlar `vendor/maia` da |
| Dvigatelni almashtirish | `src/engine/uci.js` (`ANALYST`, `PLAYER`, `thinker`) |
| Jonli tahlilda nechta yadro va qancha xotira ishlashi; oʻyin tahlilida nechta dvigatel | `src/engine/service.js` (`power`; `helpers`) |
| Holatni baholash: hajmi, keshi, adolatliligi | `src/engine/evaluate.js` (`BUDGET`) |
| Jonli tahlil | `src/app/live.js` (ekran), `src/review/live.js` (mantiq) |
| Oʻyindan chetga chiqib oʻz yurishlarini sinash (“shunday yursam-chi?”) | `src/app/branch.js` (`LiveController` ning davomi); oʻyin tahlilida boshlanadigan joyi: `src/app/review.js` (`#own`, `#explore`) |
| Boshqalarning oʻyinini kuzatish | `src/app/watch.js` (`BranchController` ning davomi), `src/net/watch.js` (aloqa) |
| Yurish bahosi chegaralari, belgilar, ranglar | `src/review/classify.js` |
| Tahlil chuqurligi, aniqlik | `src/review/analyze.js`, `src/core/eval-math.js` |
| Oʻyin darajasi (reyting) | `src/review/skill.js` (bitta yurish nimani bildiradi), `src/review/rating.js` (yakuniy hisob) |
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
- Jonli tahlilda (va “shunday yursam-chi?” da) ikkita dvigatel navbat bilan ishlaydi: avval yurish belgisi, keyin chuqur tahlil. Birga boshlansa, telefonda `thinker` oqimlari `analyst` ni sekin yadroga surib qoʻyadi va belgi bir necha barobar kech chiqadi. “Chuqur” darajada dastlabki belgi hisobning choragidan keyin chiqadi (`entry.draft`), yakuniysi toʻliq hisobdan keyin. Biri (`analyst`) har bir yurishga oʻyin tahlilidagi bilan bir xil belgi qoʻyadi. Ikkinchisi (`thinker`) ekrandagi holatni u turguncha, koʻpi bilan 5 daqiqa chuqurlashtiradi: ustun, variantlar va strelka shundan. Tez tahlil 100 yurishdan taxminan 2 tasida jiddiy adashadi. `thinker` buni sezsa, oʻsha holat ham, undan oldingi va keyingisi ham 8 barobar uzunroq tahlil qilinadi va xato baholar birga almashtiriladi (`review/live.js`, `#task`): faqat bittasi almashsa, oʻyinchi ilgaridan bor boʻlgan muammo uchun ayblanib qolardi. Shu sabab jonli kuzatilgan oʻyinning tahlili boshqa qurilmadagidan bir-ikki yurishda farq qilishi mumkin.
- `thinker` bir nechta yadroda faqat sahifa `crossOriginIsolated` boʻlsa ishlaydi. GitHub Pages kerakli sarlavhalarni yubora olmaydi, ularni `sw.js` qoʻshadi (`APART`), shuning uchun saytga birinchi kirishda bitta yadro, keyingilarida koʻp yadro. Shu sarlavhalar tufayli boshqa saytdagi rasm, skript va iframe ochilmaydi: hamma fayl oʻzimizda turishi kerak.
- Adolat qoidalari: hajm vaqt bilan emas, tugunlar soni bilan oʻlchanadi (kuchli va kuchsiz qurilmada natija bir xil); dvigatel yurayotgan tomonni doim oq deb koʻradi (ranglar almashsa, baho ham aynan almashadi); birinchi yurishgacha koʻrsatiladigan baho 0.0. Buni `tests/engine.test.mjs` tekshiradi.
- Baholash usuli oʻzgarsa, `EVAL_VERSION` ni oshiring: saqlangan tahlillar qayta hisoblanadi.
- Baholovchi Stockfish 19 Lite. Juda eski brauzerda baholash Stockfish 10 ga oʻtadi.
- Bot yurishni Maia tarmogʻidan oladi: u millionlab odam oʻyinidan shu holatda qaysi yurish qanchalik koʻp tanlanishini oʻrgangan. 1500 va undan kuchli botlar bu yurishlarni Stockfish 10 bilan ham tekshiradi. Tarmoq, dvigatel yoki sozlama oʻzgarsa, bot reytingi qayta oʻlchanadi.
- Oʻyin darajasi aniqlikdan emas, yurishlarning qiyinligidan olinadi. Nazariya va yagona yurishdan tashqari har bir yurish uchun `skill.js` shu holatda shunday sifatli yurishni 100 dan 3300 gacha har bir darajadagi oʻyinchi qanchalik ehtimol bilan topishini hisoblaydi: Maia tarmoqlari odam nimani koʻrishini, dvigatel esa har bir yurish nimaga tushishini aytadi. Faqat sifat hisobga olinadi, uslub emas: yutuqni saqlagan oddiy yurish darajani tushirmaydi. `rating.js` bularni qoʻshadi va oʻyinchining odatdagi reytingidan (`myElo` sozlamasi, bot yoki onlayn reyting, PGN dagi Elo) boshlab yuqori yoki past suradi.
- `skill.js` dagi sonlar reytingi maʼlum odamlarning 157 ta Lichess oʻyiniga (8798 yurish) va eng yuqorida Stockfish ning oʻz yurishlariga moslangan. Bitta oʻyindan odamning reytingini topishdagi xato taxminan 355 ball (faqat yoʻqotilgan piyodalarga qaraydigan avvalgi jadvalda 400 edi). Oʻzgartirsangiz, `EVAL_VERSION` ni oshiring.
- Telefonda panel qismlari `display: contents` bilan taxta atrofiga `order` boʻyicha joylashadi (taxta 5).
- Saytga chiqarishdan oldin `npm run release`: `sw.js` dagi fayllar roʻyxati va versiya yangilanadi (unutilsa, test xato beradi).

## Bot reytinglari

Botlarning ismi yoʻq, ularni faqat reytingi bildiradi. Maqsad: N deb yozilgan bot chess.com rapid da N reytingli odam bilan teng oʻynasin. Qanday oʻlchangan:

1. Oʻlchov raqibi Maia-3: har xil darajadagi odamlarni taqlid qiladigan katta tarmoq (ilovaga kirmagan). Uning darajalari oʻz yorligʻi bilan emas, Lichess da odamlarga qarshi oʻynagan akkauntlari topgan rapid reytingi bilan belgilangan.
2. Lichess reytingi chess.com ga ChessGoals jadvali (2026-yil iyul) boʻyicha oʻtkazilgan.
3. Shkala tekshirilgan: Maia-1 botlari Lichess da odamlarga qarshi 1,2 million oʻyin oʻynab 1507, 1686 va 1708 topgan, bizning usul ularga 1564, 1686 va 1824 berdi.
4. Botlar shu raqibga va bir-biriga qarshi oʻynagan, `heat`, `depth`, `spread` natija yorliqqa tushguncha sozlangan.

| Bot | Oʻlchangan reyting | Nimaga tayanadi |
|---|---|---|
| 400, 700, 1000, 1200 | 402, 693, 989, 1211 (±31–38) | har biri 140 oʻyin, model bilan toʻgʻridan-toʻgʻri |
| 1500, 1800, 2100, 2400 | 1481, 1783, 2093, 2417 (±25–41) | 1520 oʻyin boʻyicha bitta silliq egri chiziq |

Cheklovlar: raqib odam emas, odam modeli; shkalaning oʻzida 60 ball atrofida (eng koʻpi 120) xato boʻlishi mumkin. Model chess.com dagi 1900 dan kuchli oʻynay olmaydi, shuning uchun 2100 va 2400 asosan botlarning oʻzaro oʻyinlariga tayanadi. 400 va 2400 da ChessGoals jadvali davom ettirilgan. 3000 toʻliq kuchdagi dvigatel, oʻlchanmagan. Haqiqiy odamlar oʻyini yigʻilsa, sozlama shunga qarab tuzatiladi.
