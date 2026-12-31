# Features kept

Every feature a person uses in this app, with the code that makes it.
`tests/features.test.mjs` fails if any mark below disappears, so a refactor cannot
drop a feature silently (2026-11-03, after the lost-features audit).
To remove a feature on purpose, delete its line here in the same commit and say why.
- 問法律: the AI, its verdict streamed as written, 新對話 — `public/app.mjs`: `draftHtml`, `新對話`
- 對話紀錄 (kept chats) — `public/lib/chats.mjs`: `對話紀錄`
- 附上文件 in 問法律: up to 3 papers, each a file chip (reading, its words, or unread), sent before they're read (the question waits) — `public/app.mjs`, `public/lib/chat.mjs`: `const fileChip`, `export function docsPayload`, `stage: 'docs'`
- 分享對話 (a kept chat as text, through the phone's share sheet) — `public/app.mjs`, `public/lib/chats.mjs`: `function shareChat`, `export function chatText`
- An article opened in a sheet shows its 章 and 節 — `public/lib/view.mjs`: `export function headingsOver`
- A law from 問法律 or a sheet read in a sheet over it, not 最近看過 — `public/app.mjs`: `function readOver`, `if (!over) addRecent`
- A sheet's link opens over it; ✕ back on it — `public/lib/stack.mjs`: `export function opensOver`
- A ruling's own AI, 白話解釋 of articles, bills and diffs — `public/app.mjs`, `public/lib/ask.mjs`: `askRuling`, `rulingAiBtn`, `白話解釋`, `askBill`, `askDiff`
- One search across laws, rules, rulings, bills and legislators — `public/app.mjs`: `findAll`
- 首頁's lead: the hero in Law's colour, a white field, three equal ways in (問法律, 搜尋法規, 看合約); three questions to tap under it — `public/app.mjs`: `function findCard`, `asksHtml`
- 繼續閱讀 on 首頁 — `public/app.mjs`: `resumeRows`, `繼續閱讀`
- 為你推薦 on 首頁, learning from what's opened and passed over — `public/app.mjs`, `public/lib/foryou.mjs`: `function recommend`, `forYou`
- A law's 沿革 — `public/app.mjs`: `沿革`
- Structured text in rulings and bills — `public/lib/view.mjs`: `proseHtml`
- 立委 by county or party, independents' alignment — `public/app.mjs`: `peopleBy`, `alignment`
- 立法院 | 地方: the county council and the reader's own town's 代表會 on one page — `public/app.mjs`: `lw-scope`, `townOfMine`, `townCardHtml`
- Following 議員 and 代表 (☆ in their sheet), their newest doings in 我的, 地方 and 首頁 — `public/app.mjs`: `townFeed`, `ccCards`, `drawLocalFollows`, `drawHomeReps`
- On a computer: 立委 in one packed flow by 縣市; 議程's days side by side with their bills — `public/app.mjs`: `lw-seats`, `lw-agenda-cols`
- 議程 and 直播中 from IVOD — `public/app.mjs`, `public/lib/agenda.mjs`: `law-live`, `直播中`, `meetState`
- 地方法規 for the reader's city — `public/lib/chat.mjs`: `地方法規`
- 代表會 day by day: each recorded day a row (what the sitting did), opening its recording with what was said or reported — `public/app.mjs`: `townDay`, `dayWhat`
- 總質詢 with its recording: tap a turn to play from it, the transcript follows (laid over the recording by code at build) — `public/app.mjs`, `public/lib/town-audio.mjs`, `scripts/build-town.mjs`: `alignDay`, `turnAt`, `alignRecording`
- 總質詢 lined up with its recording by speech recognition, nightly and free (faster-whisper on the runner) — `scripts/town-hear.mjs`, `scripts/asr.py`, `.github/workflows/town-hear.yml`, `public/lib/town-audio.mjs`: `alignHeard`
- Every 代表會's recordings made into text, who spoke read from the meeting's order, names only from the members' list (中選會), misheard names put right by sound — `scripts/town-hear.mjs`, `public/lib/town-speakers.mjs`, `scripts/town-roster.mjs`, `scripts/town-roster.json`, `public/app.mjs`: `vocabOf`, `machinePaper`, `heardTurns`, `fixTerms`, `memberOf`, `ELC_R2`, `heardOf`, `錄音逐字稿`
- 總質詢 by member and topic, long turns folded, 重點摘要 per member — `public/app.mjs`, `public/lib/town-audio.mjs`: `askBlocks`, `data-askw`
- 施政報告 and 各課室工作報告 as an office a card, 重點摘要 on a tap — `public/app.mjs`, `public/lib/town-paper.mjs`, `public/lib/ask.mjs`: `paperParts`, `wireParts`, `askPaper`
- A 代表's sheet: their 總質詢 across sessions, their page with pictures whole — `public/app.mjs`, `public/lib/reader.mjs`: `townMember`, `data-small`
- A 質詢 clip's transcript as turns, each its speaker's (the API's pyannote laid on whisperx), who answered named on top, long turns folded — `public/lib/ly.mjs`: `clipTurns`, `speakerName`
- A video at a sheet's top stays in view under its head while the rest scrolls — `public/app.mjs`: `pinVideo`
- An iPhone's own player still without a picture 10 s after play, or stuck after it, hands the recording to hls.js (ManagedMediaSource) where it was; a turn's start sought once a load — `public/lib/player.mjs`: `NATIVE_FIRST_MS`
- A 質詢 clip's transcript from the 立法院公報's own record once it's out (its section for the legislator, near the clip's time) in place of the AI's, no switch, each turn timed from the AI's lines (a tap plays from it, the turn playing marked) — `public/lib/ly.mjs`: `gazetteTurns`, `alignTurns`; `public/app.mjs`: `gazetteFor`, `showGazette`
- 看合約 (首頁's third way in) is 問法律 with the contract attached and its question in the box (Jay 12-09) — `public/app.mjs`: `function contractAsk`, `contractQ`
- 問法律 附上文件: a paper's photos or PDF read into its words by the cheap model, kept with the chat and sent with each question — `public/app.mjs`, `public/lib/chat.mjs`: `attachDoc`, `paperFiles`, `doc: {`
- 法規 | 裁判: one tab, two sides (12-22), each opening on its search on the hero, 法規's with everyday questions to tap — `public/app.mjs`: `function lawsTop`, `function findHero`, `side=rulings`
- 裁判's courts as tiles, each with how many it holds; a court or a topic a page of the tab, ‹ back to the courts — `public/app.mjs`: `function courtTiles`, `rulingsBack`
- 立法's hero: the term's bills step by step (提案 → 三讀), a step tapped for its bills — `public/app.mjs`, `public/lib/cards.mjs`: `lw-funnel-hero`, `export function billFunnel`
- On an iPad or a computer: 首頁, 法規, 裁判 and 我的 in set columns; a bill, a 立委, a meeting, a ruling or a law from 問法律 opened beside the list, its row lit — `public/app.mjs`, `public/law.css`: `function setBoards`, `const beside`, `lw-board`
- A phone on its side: the title, 立法院/地方 and the search in one row, 立法's six in one more; each tab in two set columns — `public/law.css`: `q-side`
- 我的's hero: what's followed and how much moved since the last look — `public/app.mjs`: `件新進度`
- An AI app connected to the Pass is answered by Law's own code: the one search, a law's articles, 沿革, 修正, 子法, rulings, bills and English, a judgment or 憲法法庭 ruling, a bill's 對照表 and votes, 立委, councils and 代表會, 議程, 三讀, 預告 and 預算 (never 問法律) — `ask.mjs`: `async function search(`, `async function law(`, `async function ruling(`, `async function bill(`, `async function person(`, `async function council(`, `async function now(`, `async function budget(`
