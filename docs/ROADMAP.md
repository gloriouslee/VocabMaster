## Lộ trình cải thiện VocabMaster

### 1. Đánh giá hiện trạng

**Phương pháp học**
- Điểm mạnh: lịch ôn SM-2 được thực thi ở server (`record_vocabulary_review`, `record_study_session_review` với `p_expected_index`), có relearn trong phiên, undo 5 giây, kế hoạch ngày (`dailyPlan.ts`) có giới hạn từ mới và dàn trải backlog. Nền tảng đúng, chỉ cần tinh chỉnh.
- Điểm yếu lớn nhất: SM-2 "thô" — không có learning steps (thẻ mới bấm Good một lần là ra 1 ngày), Forgot/Hard trừ ease ngay cả ở lần gặp đầu, ease không bao giờ hồi, lapse xoá sạch interval 120 ngày, không fuzz, hàng đợi sắp theo thời gian tuyệt đối thay vì rủi ro quên (`spacedRepetition.ts:31-64`, `studyQueue.ts:18-31`).
- Mixed mode chọn dạng thẻ bằng `hash(id:repetitions) % 4` (`cards.ts:42-50`), "mastered" chỉ cần interval ≥ 21 ngày mà không cần nhớ chiều VI→EN; quiz thì mọi câu sai, kể cả listening và lỗi chính tả gần đúng, đều bị tính là Forgot (`quizReviewOutcomes`).
- Leech chỉ hiện badge (`LEECH_LAPSES = 3`), weak-word đếm mọi lapse từ thuở ban đầu, `review_logs` không lưu interval/elapsed nên không đo được retention thật.

**Trải nghiệm người dùng**
- Vào học mất hai click và chờ `getLapseCounts` quét toàn bộ log; mỗi rating sau đó chờ RPC của thẻ trước (`FlashcardDeck.tsx:142`); trên điện thoại thẻ 420px + header + tab bar đẩy nút rating xuống dưới màn hình, kbd badge hiển thị vô nghĩa.
- Dashboard tĩnh, không nói "làm gì tiếp theo", `planForExam` chỉ chia từ mới cho số ngày, streak gãy chỉ sau một ngày nghỉ, không có lịch sử tiến bộ.
- UI 100% tiếng Anh cho người dùng 100% Việt, lỗi Postgres hiện nguyên văn.

**Nội dung**
- Starter pack 40 từ không IPA, modal thêm từ 7 trường không tra cứu, import chỉ nhận file csv/xlsx với header chính xác, không dán danh sách, không bulk action; schema không có chỗ cho collocation/word family/ghi chú.

**Kỹ thuật**
- Mỗi lần vào trang: `auth.getUser()` (network) trước mọi query, `Shell` chặn render đến khi sync settings, tải lại toàn bộ `vocabularies` theo trang 1000 row tuần tự, và quét toàn bộ `review_logs` để tính streak — càng chăm càng chậm.
- Không service worker, không reminder, không `error.tsx`, test chỉ phủ pure logic và 5/15 migration.

### 2. Nguyên tắc ưu tiên

- **Giá trị cho người học trước**: ưu tiên việc giúp nhớ lâu hơn với ít lần ôn hơn (engine SM-2), rồi đến tốc độ vào học và màn hình điện thoại — nơi 80% thời gian sử dụng diễn ra.
- **Việc S làm trước việc M cùng giá trị**; việc L (i18n, schema mở rộng) chia thành lát mỏng.
- **Một migration cho một nhóm thay đổi**: gom `lapses`, `notes`, `collocations` và cột log vào ít migration nhất có thể, vì mỗi migration lại phải mirror sang `spacedRepetition.ts` và test PGlite.
- **Không thêm backend mới nếu Supabase + client làm được**; chỉ dùng API ngoài miễn phí, không cần key, và fail im lặng.
- **Đo được rồi mới tune**: cột log scheduling đi trước mọi ý tưởng FSRS/retention.

### 3. Giai đoạn 1 — 2-3 tuần: quick wins

**Bỏ vòng chờ khởi động: `getSession()` thay `getUser()`, Shell không chặn render**
Trang hiện ra ngay khi có session; settings sync chạy song song và phát `SETTINGS_UPDATED_EVENT`. Giảm 2-3 round trip tuần tự mỗi lần vào trang. `src/lib/storage.ts` (`currentUserId`), `src/lib/settings.ts`, `src/lib/explore.ts`, `src/components/layout/Shell.tsx`. **S**

**Bấm một lần từ dashboard, nhớ phạm vi lần trước**
CTA trỏ tới `/study?start=1`, tự gọi `handleStartStudy` với folder lần trước (lưu trong `vocabmaster.studyPrefs`); bỏ remount bằng `key` trong `ScopeSelector`. `src/app/page.tsx`, `src/app/study/page.tsx`, `src/components/study/ScopeSelector.tsx`, `src/components/dashboard/DailyProgress.tsx`, `src/components/layout/TodayCard.tsx`, `src/lib/settings.ts`. **S**

**Thẻ đầu tiên không chờ quét lapse log; warm voice**
Set queue ngay khi `startStudySession` trả về, `lapseCounts` đến sau; `getLapseCounts` lọc server-side theo `.in('vocabulary_id', chunk)`; gọi `loadVoices()` khi deck mount. `src/app/study/page.tsx`, `src/lib/storage.ts`, `src/components/study/FlashcardDeck.tsx`. **S**

**Layout thẻ cho điện thoại + accessibility của thẻ**
Chạm mặt thẻ để lật, thanh rating `fixed bottom-0` dưới `md`, ẩn `MobileNav` khi đang học (`hideMobileNav` prop), ẩn `<kbd>` và footer shortcut trên touch, `min-h` 320px dưới `sm`. Kèm gap: `aria-live` khi lật thẻ, focus chuyển sang thanh rating. `src/components/study/FlashcardDeck.tsx`, `src/components/layout/Shell.tsx`, `src/components/layout/MobileNav.tsx`, `src/app/study/page.tsx`. **M**

**Nhãn rating trung thực + bảng hướng dẫn lần đầu**
Forgot → "Again in 4 cards", Hard → "7 cards later · then 1 day"; panel giải thích 4 nút cho đến khi học 10 thẻ (key local `vocabmaster.ratingHelpSeen`). `src/components/study/FlashcardDeck.tsx`, `src/lib/spacedRepetition.ts`, `tests/spacedRepetition.test.ts`. **S**

**Thang dạng thẻ theo độ chín + typing trung thực**
Thay hash picker: repetitions 0-1 → classic; 2-3 → reverse/cloze; ≥ 4 → typing 60%; relearn luôn ở chiều sản xuất; gõ sai khoá Good/Easy, "I don't know" = Forgot; hiện dòng "Recall: meaning → word". `src/lib/cards.ts`, `src/components/study/FlashcardDeck.tsx`, `tests/folderAndCards.test.ts`. **S**

**Sắp hàng đợi theo rủi ro quên**
Sort theo `(now - nextReviewAt) / max(1, intervalDays)` giảm dần, cap 50 bỏ lại thẻ an toàn nhất; seed shuffle từ mới theo ngày; spacing theo folder trong cửa sổ 4 thẻ (tuỳ chọn). `src/lib/studyQueue.ts`, `tests/studyQueue.test.ts`. **S**

**Tự phát âm, phát chậm, toggle per deck**
`speak(text, { rate })`; `vocabmaster.autoSpeak` trong `SETTING_KEYS`; phát khi classic mount, khi lật ở reverse/typing/cloze; chạm lần hai trong 2 giây → rate 0.7, `Shift+P`. `src/lib/speech.ts`, `src/lib/settings.ts`, `src/components/study/FlashcardDeck.tsx`, `src/app/settings/page.tsx`, `tests/speech.test.ts`. **S**

**Sửa distractor mơ hồ, dùng band làm độ khó**
Loại candidate có cùng `normalizeWord(meaning)` khi `field === 'word'`; +1 cùng level, −0.5 lệch > 1 band; listening dùng bigram Dice trên phonetic. `src/lib/quizBuilder.ts` (`pickDistractors`), `tests/quizBuilder.test.ts`. **S**

**Chọn dạng câu hỏi quiz theo trạng thái từ, retry khó hơn**
Mixed: new/rep < 2 → mcq/listening; learning → reverse/cloze; mastered/interval ≥ 7 → typing; `handleRetryWrong` dựng lại câu với dạng khó hơn và distractor mới. `src/lib/quizBuilder.ts` (`typeFor`), `src/app/quiz/page.tsx`, `tests/quizBuilder.test.ts`. **S**

**Dán danh sách để import (Quizlet/Anki/Sheets/text)**
Textarea cạnh drop zone, nhận `.txt/.tsv`; `parsePastedText` dò delimiter theo thứ tự tab, " - ", ":", ";", ","; bỏ dòng `#` của Anki; hiện "Looks like a Quizlet export: 42 lines". `src/components/import/ImportWizard.tsx`, `src/lib/excelCsvParser.ts`, `src/types/index.ts`, `tests/importParsers.test.ts`. **M**

**Chuẩn hoá Level, `DEFAULT_LEVEL` dùng chung, folder lồng khi import**
`normalizeLevel('7' | 'band7' | 'B2')` → `'Band 7.0'`; `src/lib/vocabDefaults.ts` thay hai default khác nhau ('Band 7.0' vs 'Band 6.5'); tách `Environment / Climate` thành cha-con (migration nhỏ cho `create_vocabulary_import_batch`). `src/lib/excelCsvParser.ts`, `src/app/import/page.tsx`, `src/components/library/VocabModal.tsx`, `src/lib/storage.ts`, `supabase/migrations/`. **S**

**Tìm kiếm không dấu tiếng Việt** *(gap)*
`stripDiacritics` (NFD + bỏ `\p{M}`) trong `src/lib/normalizeWord.ts`, dùng ở `GlobalSearch.tsx`, lọc `VocabTable.tsx` và so đáp án gõ cho reverse/typing trong `quizBuilder.ts` — gõ "giam nhe" tìm ra "giảm nhẹ". **S**

**Học theo ngân sách thời gian** *(gap)*
Thêm lựa chọn "10 / 15 / 20 phút" trong `ScopeSelector.tsx`; `cards = minutes * 60 / SECONDS_PER_CARD` dùng `estimateMinutes` có sẵn trong `src/lib/dailyPlan.ts`. **S**

**Touch target ≥ 44px, `touch-action`**
Utility `.tap-target` trong `src/app/globals.css`; `user-select: none` trên mặt thẻ; tách Delete khỏi Edit trong list mobile. `src/components/library/VocabTable.tsx`, `src/components/quiz/QuizSession.tsx`, `src/components/layout/Header.tsx`, `src/components/study/FlashcardDeck.tsx`. **S**

**Highlight từ trong ví dụ, hiện câu cloze đã điền**
`splitExample()` export từ `src/lib/cards.ts` (dựa trên `wordPattern`), dùng ở `FlashcardDeck.tsx`, `WordOfTheDay.tsx`, `QuizSession.tsx`. **S**

**Lazy-load `xlsx` và `canvas-confetti`; dọn route mồ côi**
`await import('xlsx')` chỉ khi file `.xlsx/.xls`; confetti import động ở cuối deck/`QuizSummary`; xoá `src/app/mistakes` và `src/app/mindmap` nếu không ai link tới. `src/lib/excelCsvParser.ts`, `src/components/import/ImportWizard.tsx`, `src/components/study/FlashcardDeck.tsx`, `src/components/quiz/QuizSummary.tsx`. **S**

**`error.tsx` / `global-error.tsx`**
Màn "Đã xảy ra lỗi" với nút thử lại thay vì overlay Next. `src/app/error.tsx`, `src/app/global-error.tsx`. **S**

### 4. Giai đoạn 2 — 1-2 tháng: nâng cấp cách học

**Migration SRS #1: learning steps, không phạt ease khi đang học, Hard không re-queue**
Thẻ mới bấm Good → quay lại sau ~10 thẻ (dùng cơ chế `relearn_flags`, đổi sang step index), Good lần hai mới ra 1 ngày; Easy vẫn ra 4 ngày; khi `interval_days = 0` Forgot/Hard không chạm `ease_factor`; bỏ `'hard'` khỏi `RELEARN_GAP` và SQL. `supabase/migrations/` (thay `record_vocabulary_review`, `record_study_session_review`), `src/lib/spacedRepetition.ts`, `src/components/study/FlashcardDeck.tsx`, `src/lib/storage.ts`, `tests/spacedRepetition.test.ts`, `tests/studySession.db.test.ts`. **M**

**Migration SRS #2: lapse giữ 30% interval, cột `lapses`, ease hồi, fuzz**
Cột `lapses`, `lapse_interval_days = max(1, floor(old * 0.3))`; relearn xong về `lapse_interval_days` thay vì 1 ngày; +0.05 ease mỗi Good dưới 2.5; fuzz ±7% từ `hashtext(id || repetitions)` cho interval ≥ 3, hiện "~8 days". `getLapseCounts` đọc cột thay vì quét log; backfill từ `review_logs`. Cùng file với #1 cộng `src/types/index.ts`. **M** (gộp đề xuất fuzz, **S**)

**Migration SRS #3: cột ngữ cảnh trong `review_logs`**
`interval_before`, `ease_before`, `elapsed_days`, `scheduled_interval`, `card_mode`, `relearn`; `p_card_mode` cho hai RPC; RPC `review_retention_summary`. Đây là dữ liệu cho FSRS và panel retention sau này. `supabase/migrations/`, `src/lib/storage.ts`, `src/components/study/FlashcardDeck.tsx`, `src/app/study/page.tsx`, `tests/studySession.db.test.ts`. **M**

**Migration nội dung: `notes`, `collocations[]`, `word_family[]`, `synonyms[]`**
Thêm vào `vocabularies` và `collection_words`; bỏ `tags`. Cập nhật `mapVocabulary`, backup, parser (cột tuỳ chọn), `VocabModal` (mục "More" dạng chip), mặt sau thẻ (collocation + family dưới nghĩa), thẻ "collocation cloze" trong `cards.ts`. `supabase/migrations/`, `src/types/*`, `src/lib/storage.ts`, `src/lib/backup.ts`, `src/lib/excelCsvParser.ts`, `src/lib/cards.ts`, `src/components/library/VocabModal.tsx`, `src/components/study/FlashcardDeck.tsx`, `tests/explore.db.test.ts`. **L** — làm ngay sau SRS #2 vì leech rescue cần `notes`.

**Viết câu của mình ngay trên thẻ**
Hàng "Add a note or your own sentence" ở mặt đáp án, lưu qua `updateVocabulary` khi blur; thẻ leech tự mở ô này; đếm "1 tricky word tackled" trong summary. `src/components/study/FlashcardDeck.tsx`, `src/components/library/VocabTable.tsx`. **S**

**Leech: tạm dừng ở 4 lapse, có đường cứu**
`suspended_at` set khi `lapses >= 4` (ngưỡng 4/6/8/off trong Settings); queue, `countDueReviews`, `dueForecast`, `getDueCount`, `TodayCard` loại thẻ suspended; Weak Words có mục "Paused words" với Edit/Resume. `supabase/migrations/`, `src/lib/studyQueue.ts`, `src/lib/dailyPlan.ts`, `src/lib/storage.ts`, `src/components/weak/WeakWords.tsx`, `src/components/study/FlashcardDeck.tsx`, `src/app/settings/page.tsx`. **M**

**Quiz tác động lên lịch đúng mức**
Outcome `good | hard | forgot | recheck`: lỗi chính tả gần → hard; listening sai → chỉ log mistake; sai khi chưa đến hạn → `recheck` (= `now + 1 day`, giữ interval/ease); chọn đúng ở quiz "due" → hard để due pile giảm; bật `applyToSchedule` mặc định. `src/lib/quizBuilder.ts`, `src/app/quiz/page.tsx`, `supabase/migrations/` (`record_quiz_attempt`), `tests/quizBuilder.test.ts`. **M**

**Dạng câu hỏi dictation và clozeTyping; ẩn listening khi không có TTS**
Nghe-gõ và điền-một-từ không có lựa chọn, phonetic thành nút "Show hint"; `canSpeak()` trong `speech.ts`; migration mở rộng check constraint `quiz_format`. `src/lib/quizBuilder.ts`, `src/components/quiz/QuizSession.tsx`, `src/components/quiz/QuizConfig.tsx`, `src/app/quiz/page.tsx`, `src/lib/speech.ts`, `supabase/migrations/`. **M**

**Weak words quên lapse cũ, flashcard giải quyết mistake quiz**
Chỉ tính lapse 60 ngày, trừ 1 mỗi Good liên tiếp sau lapse cuối, cần ≥ 1 lapse/mistake trước khi cộng điểm overdue; `record_vocabulary_review` (study, good/easy) set `mistake_logs.resolved = true`; hiện "2 lapses in 60 days, 1 quiz miss" mỗi dòng. `src/lib/quizBuilder.ts`, `src/lib/storage.ts`, `src/components/weak/WeakWords.tsx`, `supabase/migrations/`. **M**

**Mastered = nhớ được chiều sản xuất**
`productive_successes` tăng khi `card_mode` là reverse/cloze/typing và rating good/easy; mastered cần interval ≥ 21 **và** ≥ 2; dashboard tách "Recognise" / "Can use"; backfill mastered hiện tại = 2. `supabase/migrations/`, `src/lib/spacedRepetition.ts`, `src/lib/cards.ts`, `src/lib/quizBuilder.ts`, `src/components/dashboard/StatsOverview.tsx`. **M**

**Rating không chờ round trip**
Chuỗi gửi tuần tự `chain = chain.then(send)`; apply optimistic ngay, giữ undo 5 giây; reject → huỷ phần còn lại, rewind về snapshot; pause/finish await cả chuỗi. `src/components/study/FlashcardDeck.tsx`, `tests/folderAndCards.test.ts`. **M**

**Summary khép vòng + kết thúc sớm**
Thanh goal "14 → 32 of 20", dòng streak từ `getUserStats()`, danh sách "Words to revisit" với link `/quiz?ids=`, "Tomorrow: N due"; timer dừng khi `document.hidden`; menu Pause → "Pause" / "End session now". Bỏ cột `elapsed_seconds` và confetti giữa phiên. `src/components/study/FlashcardDeck.tsx`, `src/app/study/page.tsx`, `src/lib/dailyPlan.ts`, `src/app/quiz/page.tsx`. **M**

**Thẻ "Bước tiếp theo" thay header dashboard**
`nextStep()` pure trong `dailyPlan.ts` trả về review-due / learn-new / spread-backlog / goal-met-practice / all-done; `NextStepCard.tsx` thay header và hai nút; bỏ StatCard "Due for Review" trùng, đổi "Long-term Review" → "Mastered". `src/app/page.tsx`, `src/lib/dailyPlan.ts`, `src/components/dashboard/NextStepCard.tsx`, `tests/dailyPlan.test.ts`. **M**

**Kế hoạch thi tính cả review + chế độ tuần cuối** *(gộp gap)*
`ExamPlan` thêm `reviewsPerDayNeeded` (mô phỏng `scheduleReview('good')` đến ngày thi), `lastNewWordDate`, `status on-track/tight/behind`; banner "Behind: need ~48 cards/day, goal 20" với nút "Raise goal". 7 ngày cuối: tự khoá từ mới, queue ưu tiên từ yếu + mới học; ngày trước thi chỉ ôn nhẹ. `src/lib/examGoal.ts`, `src/lib/dailyPlan.ts`, `src/components/dashboard/ExamBanner.tsx`, `src/components/layout/TodayCard.tsx`, `src/app/study/page.tsx`, `src/app/settings/page.tsx`, `tests/backupAndGoals.test.ts`. **M**

**Mastery theo chủ đề + deep link**
`topicProgress()` trong `src/lib/progress.ts`, `TopicMastery.tsx` thay Quick Practice box; `/study?folder=` và `/quiz?folder=&source=weak`. `src/app/page.tsx`, `src/app/study/page.tsx`, `src/app/quiz/page.tsx`, `tests/progress.test.ts`. **S**

### 5. Giai đoạn 3 — 2-4 tháng: nền tảng và tăng trưởng

**Giao diện tiếng Việt (lát 1: shell + dashboard + study; lát 2: quiz/library/import; lát 3: explore/settings/auth)**
Không dùng `next-intl` routing (mọi trang `'use client'`, link query-string). `src/lib/i18n/{en,vi,index}.ts` với `vi satisfies Record<keyof typeof en, string>`, `useT()` qua `LocaleProvider` trong `Shell`, `vocabmaster.locale` trong `SETTING_KEYS`, mặc định `vi`; `document.documentElement.lang`; `date-fns/locale/vi`; `src/lib/describeError.ts` dịch lỗi Postgres. **L**

**RPC `activity_days` + `get_lapse_counts`, một lần fetch stats**
Tính streak/today/due/lapse ở SQL theo timezone client; `Shell` truyền stats xuống page qua context, dashboard thôi fetch trùng. `supabase/migrations/`, `src/lib/storage.ts`, `src/components/layout/Shell.tsx`, `src/app/page.tsx`, `tests/activityDays.db.test.ts`. **M**

**Data store dùng chung (stale-while-revalidate)**
`src/lib/dataStore.ts` cache `vocabularies`/`folders`, mọi write trong `StorageService` invalidate; `fetchAll` lấy count rồi `Promise.all` các trang; `useVocabularies()` thay 8 chỗ gọi `getVocabularies()`; `PageSkeleton` cho study/quiz/library. **M**

**Streak shield + mục tiêu ngày/tuần**
`src/lib/streak.ts` cho phép bắc cầu 1 ngày nghỉ khi run ≥ 7 ngày (tối đa 2); `daysPerWeek` trong `DailyPrefs`; dải chấm T2-CN; sau 18:00 chưa học → trạng thái "Study 5 cards to keep your streak". `src/components/dashboard/StreakBadge.tsx`, `src/components/layout/TodayCard.tsx`, `src/lib/dailyPlan.ts`, `tests/streak.test.ts`. **M**

**Trang Progress: heatmap 16 tuần + retention 7/30 ngày + panel retention theo bucket interval**
Inline SVG từ `activity_days` và `review_retention_summary`; gợi ý "Consider 5 new words/day" khi retention 11-30 ngày < 80%. `src/app/progress/page.tsx`, `src/components/progress/*`, `src/components/layout/Sidebar.tsx`. **M**

**Service worker + trang offline + banner mất mạng**
`@serwist/next`, precache app shell, `NetworkOnly` cho `*.supabase.co`, `src/app/offline/page.tsx`, toast "New version – Reload", `OfflineBanner` trong `Shell`. `next.config.mjs`, `src/sw.ts`, `src/app/layout.tsx`, `src/components/common/ServiceWorkerRegistrar.tsx`. **M**

**Nhắc học (phase 1, không backend)**
`vocabmaster.reminder {enabled, time}`; `navigator.setAppBadge(dueNow)`; notification local lúc giờ chọn khi tab mở. `src/lib/settings.ts`, `src/app/settings/page.tsx`, `src/components/settings/ReminderCard.tsx`, `src/components/layout/Shell.tsx`. **M**

**Manifest hoàn chỉnh + prompt cài đặt đúng lúc**
`id`, `shortcuts` (/study, /quiz, /library?add=1), `screenshots`, icon maskable thật, `viewportFit: 'cover'` + safe-area top cho Header; `InstallBanner` trên dashboard sau 2 phiên học. `src/app/manifest.ts`, `src/app/layout.tsx`, `public/icons/`, `src/components/common/InstallAppCard.tsx`, `src/components/layout/Header.tsx`. **S**

**Dark mode** *(gap)*
`tailwind.config.js` đã có `darkMode: 'class'` nhưng chưa có class `dark:` nào; token màu trong `globals.css`, mặc định theo `prefers-color-scheme`, toggle trong Settings. **M**

**Onboarding 3 bước, ẩn dashboard trống**
Bước 1 band/ngày thi/goal; bước 2 chọn topic starter + 3 bộ Explore phổ biến; bước 3 "Study 10 new words"; `totalWords === 0` chỉ render header + card. `src/components/dashboard/OnboardingCard.tsx`, `src/app/page.tsx`, `src/lib/settings.ts`, `src/lib/explore.ts`. **M**

**Starter pack 10 topic × 15-20 từ, 3 tier, có IPA**
Script `scripts/enrich-starter-pack.mjs` sinh IPA một lần; `importStarterPack(topics, tier)`; mục "Starter topics" trong `/import`. `src/lib/starterPack.ts`, `src/lib/storage.ts`, `src/app/import/page.tsx`, `tests/starterPack.test.ts`. **M**

**Tra từ điển trong modal + "Save & add another" + thêm nhanh từ search**
`src/lib/dictionary.ts` gọi `api.dictionaryapi.dev` (timeout 4 giây, cache), chỉ điền trường trống; bỏ cột `audio_url`; `GlobalSearch` hiện "Add «term»" → `/library?add=`. `src/components/library/VocabModal.tsx`, `src/components/layout/GlobalSearch.tsx`, `src/app/library/page.tsx`. **M**

**Map cột khi import, headerless, nhiều sheet**
Alias tiếng Việt ("từ vựng", "nghĩa tiếng việt"); `ColumnMapper.tsx` khi < 2 cột khớp; mỗi sheet một folder. `src/lib/excelCsvParser.ts`, `src/components/import/ImportWizard.tsx`, `src/components/import/ColumnMapper.tsx`. **M**

**Trùng lặp thông minh**
`wordKey()` bỏ "to ", dấu câu, "(v)"; dòng Duplicate mở rộng với Skip / Fill blanks / Replace qua RPC `apply_import_updates(jsonb)`; modal cảnh báo "You already have «mitigate» in Environment". `src/lib/normalizeWord.ts`, `src/components/import/ImportWizard.tsx`, `src/components/library/VocabModal.tsx`, `src/lib/storage.ts`, `supabase/migrations/`. **M**

**Multi-select + bulk action thư viện; export Anki/Quizlet** *(gộp gap)*
Checkbox + thanh action (Move, Set level, Set type, Reset progress, Export, Delete); `bulkUpdateVocabularies`/`bulkDeleteVocabularies` theo chunk 200; export TSV word/meaning/example. `src/components/library/VocabTable.tsx`, `src/app/library/page.tsx`, `src/lib/storage.ts`, `tests/library.db.test.ts`. **M**

**Explore: sync ba chiều, xem toàn bộ từ**
`sync_subscription` insert thiếu / update khi `updated_at <= last_synced_at` / trả `removed_ids` để client xác nhận; `get_collection_words` có `p_offset`, trang 50. `supabase/migrations/`, `src/lib/explore.ts`, `src/app/explore/collection/page.tsx`, `tests/explore.db.test.ts`. **M**

**Xoá tài khoản + bền vững free tier** *(gap)*
RPC `delete_my_account` SECURITY DEFINER + edge function gọi `auth.admin`; GitHub Actions cron ping RPC mỗi 5 ngày để Supabase không pause; rollup `review_logs` > 12 tháng; mục chi phí trong README. `src/app/settings/page.tsx`, `supabase/functions/`, `.github/workflows/`. **M**

**Harness test: mọi migration + vài UI test + báo lỗi client**
`tests/db.ts` đọc cả thư mục migrations; `tests/db/rpc.db.test.ts` cho `record_quiz_attempt`, import batch, RLS `user_settings`; jsdom chỉ cho `tests/ui/FlashcardDeck.test.tsx` và `QuizSession.test.tsx`; bảng `client_errors` + `reportError()` ở các `.catch(() => ...)`. `vitest.config.ts`, `tests/`, `src/lib/monitoring.ts`, `.github/workflows/ci.yml`. **M**

### 6. Những ý tưởng cân nhắc sau / không làm

- **Web Push + `push_subscriptions` + edge function + pg_cron**: L, chỉ làm khi app badge và reminder local cho thấy người dùng thực sự quay lại.
- **Chuyển hẳn sang FSRS**: chưa có dữ liệu `interval_before/elapsed_days`; thu thập 3-6 tháng rồi mới cân nhắc.
- **Bảng `progress_snapshots` / biểu đồ mastered-over-time**: thêm bảng chỉ để vẽ một đường; heatmap + retention đủ dùng.
- **Cột `elapsed_seconds` cho session, confetti giữa phiên, cột `audio_url`, `tags` + GIN index, `senses` table**: migration cho tính năng phụ, không đáng.
- **Học offline hoàn toàn (queue rating khi mất mạng)**: xung đột với thứ tự server-enforced của `record_study_session_review`; chỉ làm app shell offline.
- **`next-intl` với route `[locale]`**: phá mọi link chia sẻ query-string hiện có.
- **Bundle-analyzer gate trong CI, test tap-target bằng testing-library, UI test cho ShareDialog/ImportWizard**: chi phí bảo trì cao hơn giá trị cho solo dev.
- **Sibling spacing trong queue**: no-op khi học theo một folder; chỉ làm nếu rảnh sau relative-overdue sort.

### 7. Chỉ số để biết cải thiện có hiệu quả

1. **Retention thật theo bucket interval** (1-3 / 4-10 / 11-30 / 31+ ngày): % rating không phải Forgot trên thẻ đến hạn, từ RPC `review_retention_summary` sau Migration SRS #3. Mục tiêu bucket 11-30 ngày ≥ 85%.
2. **Số review trung bình để một từ đạt interval ≥ 21 ngày**: đếm `review_logs` per `vocabulary_id` đến lần đầu `scheduled_interval >= 21`; learning steps + lapse 30% phải kéo con số này xuống.
3. **Tỷ lệ lapse trên review đã graduated**: `forgot` / tổng rating với `interval_before > 0` theo tuần, từ `activity_days`; kỳ vọng giảm sau format ladder và leech suspension.
4. **Ngày học mỗi tuần và streak ≥ 7 ngày**: từ `activity_days`, hiển thị trong `StreakBadge`; đo trước/sau reminder và streak shield.
5. **Thời gian tới thẻ đầu tiên**: `performance.now()` từ click CTA đến `sessionQueue` set, ghi qua `reportError`-style event vào `client_errors` hoặc console trong dev; mục tiêu < 1 giây trên 4G.
6. **Tỷ lệ bấm "Spread my backlog"**: đếm lần gọi `spreadOverdue` trong `storage.ts`; fuzz + relative-overdue sort phải làm nó hiếm đi.
7. **Tỷ lệ từ có phonetic và example khác rỗng**: query một dòng trên `vocabularies`; đo tác động của dictionary auto-fill và starter pack mới.
8. **Tỷ lệ quiz có `applyToSchedule = true` và tỷ lệ `recheck` so với `forgot`**: từ `quiz_results` + `review_logs.source = 'quiz'`; cho biết người học có tin quiz đủ để cho nó chạm lịch không.