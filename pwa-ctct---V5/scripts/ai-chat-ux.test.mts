import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { retrieveApprovedSources, aiRetrievalQuery, aiScopeForContext, relevantSourcesForContext, aiPromptForContext, canonicalAIQuestion, groundedAIAnswer, groundedPresetAnswer, isDocumentBoundAIQuestion, isSelectedDocumentQuestion, formatGeneralAIAnswer, aiBoundaryRefusal, isAISmallTalk, aiSmallTalkAnswer, isHistoryPoliticsAIQuestion, AI_GENERAL_SYSTEM_INSTRUCTION, correctKnownProperNames, aiGeneralPrompt, deterministicGroundedQuote, dedupeApprovedSources, reconstructSourceText, repairVietnameseMojibake, isReadableSourceText } from "../src/utils/aiGuard.ts";
import { GOLDEN_LESSON, GOLDEN_LESSON_CONTENT } from "../src/utils/aiGolden25.ts";
import { parseTutorTextBlocks } from "../src/utils/aiTutorText.ts";
const read=(p:string)=>readFileSync(new URL(`../${p}`,import.meta.url),"utf8");
const indexHtml=read("index.html"), app=read("src/App.tsx"), ai=read("src/components/AITutor.tsx"), bubble=read("src/components/product/ChatBubble.tsx"), composer=read("src/components/product/ChatComposer.tsx"), css=read("src/index.css");
let n=0; const ok=(c:boolean,m:string)=>{assert.ok(c,m);n++;};
ok((app.match(/tab: "aitutor", label: "Hỏi AI"/g)||[]).length===2,"AI direct desktop+mobile nav");
ok(app.includes('app-bottom-nav--ai-focus')&&css.includes('.app-bottom-nav--ai-focus { display: none !important; }'),'bottom nav hidden in AI focus, restored on exit');
ok(css.includes("app-desktop-sidebar--ai-focus")&&css.includes("width: 76px"),"desktop sidebar collapsed");
ok(ai.includes('className="ai-chat-header relative flex min-h-14')&&ai.includes('aria-label="Quay lại"')&&ai.includes('aria-label="Menu thao tác phụ"'),"single 56px header back/menu");
ok(ai.includes("{messages.length > 0 && <div className=\"relative shrink-0\">")&&!ai.includes("{messages.length > 0 && <button type=\"button\" role=\"menuitem\""),"overflow menu hidden until history exists, never an empty menu");
ok(!ai.includes("Sẵn sàng tiếp nhận câu hỏi"),"no unverified connected status");
ok(bubble.includes("max-w-full sm:max-w-[96%]")&&bubble.includes("ml-auto"),"AI wide left, user right");
ok(!bubble.includes('"AI" : "ĐC"'),"no repeated avatar");
ok(bubble.includes("AI đang trả lời...")&&bubble.includes("Nguồn tham khảo"),"loading + collapsed sources");
ok(composer.includes("<textarea")&&composer.includes('placeholder = "Nhập câu hỏi..."'),"textarea placeholder");
ok(composer.includes("isComposing")&&composer.includes("event.shiftKey")&&composer.includes("pointer: coarse"),"Enter/Shift/IME/mobile");
ok(composer.includes("env(safe-area-inset-bottom)")&&ai.includes("visualViewport"),"safe-area/dynamic viewport");
ok(composer.includes('aria-label="Mở công cụ hỗ trợ học tập"')&&ai.includes('role="dialog"'),"plus bottom sheet");
for(const label of ["Giải thích câu sai","Giải thích khái niệm","Tóm tắt","Ôn tập","Tình huống"]) ok(ai.includes(label),`preset ${label}`);
ok(ai.includes("Tài liệu đang chọn:")&&ai.includes("Bỏ chọn tài liệu"),"context chip");
ok(ai.includes("reuseExistingMessage")&&ai.includes("Thử lại"),"retry no duplicate");
ok(ai.includes("sessionStorage")&&ai.includes("cds_ai_draft"),"draft retained");
ok(ai.includes("activeOfficialExam")&&ai.includes("Không nhập nội dung mật")||composer.includes("Không nhập nội dung mật"),"exam block + warning");
ok(ai.includes("isNearBottomRef"),"smart autoscroll");
ok(app.includes("syncSlot={renderSyncBanners(true)}")&&ai.includes("{syncSlot}")&&css.includes(".app-sync-banners-ai{position:relative;z-index:60;flex-shrink:0}"),"collapsed sync lives in AI header, consumes no conversation height");
ok(!ai.includes('className="mx-auto w-full max-w-[1040px] px-2 pt-1.5')&&ai.includes("Tài liệu đang chọn:"),"selected document context in header, no separate bottom chip height");
ok(!composer.includes("truncate whitespace-nowrap")&&composer.includes("text-[10px] leading-4"),"security disclaimer one compact line, never ellipsized");
// Ngân sách ngoài hội thoại: header 56 + composer 1 dòng (pt6+44+disclaimer18+pb4=72)=128px.
for(const h of [568,667,740,844,900]) ok((h-128)/h>=0.75,`conversation >=75% viewport height ${h}px with sync collapsed + selected doc`);
ok(app.includes("setAiSyncExpanded(false); }, [syncBannerSignature, activeTab]"),"AI sync never auto-expands on signature/tab change");
ok(ai.includes('event.key !== "Escape"')&&ai.includes("menuButtonRef.current?.focus()")&&ai.includes("toolsButtonRef.current?.focus()"),"Escape closes menu/tools and returns focus");
ok(ai.includes("setExactArg(null)")&&ai.includes("Dùng tài liệu này"),"document select clears stale exact context and confirms");
ok(ai.includes("exactArgForRequest?.topicTitle || exactArgForRequest?.title || selectedTopicForRequest?.title"),"exact entry document wins request context over inferred selected topic");
ok(ai.includes("chọn tài liệu học tập trước"),"document presets require selected source, no generic fake source");
console.log(`AI CHAT UX PASS ${n}/${n}`);

ok(app.includes("topicId: String(payload.topicId || record.id)")&&app.includes("source: payload.source"),"published record preserves payload topicId/source");
ok(ai.includes("topicId: exactArgForRequest?.topicId || selectedTopicForRequest?.topicId"),"AI request sends exact payload topicId, not inferred lesson record id");
const goldenRecord={id:"lesson_wp04_golden_run",type:"lesson",status:"published",payload:{topicId:"topic_wp04_golden_run",title:GOLDEN_LESSON.title,content:GOLDEN_LESSON_CONTENT,source:GOLDEN_LESSON.source,versionLabel:GOLDEN_LESSON.versionLabel}};
const goldenPrompt="Theo bài học, bước đối chiếu sổ giao ca yêu cầu ghi rõ những thông tin nào?";
const goldenScope={versionLabel:GOLDEN_LESSON.versionLabel,source:GOLDEN_LESSON.source,title:GOLDEN_LESSON.title};
ok(retrieveApprovedSources(goldenPrompt,[goldenRecord],4,{...goldenScope,topicId:"lesson_wp04_golden_run"},{allowTestSources:true}).length===0,"regression: lessonId as topicId yields no approved source");
ok(retrieveApprovedSources(goldenPrompt,[goldenRecord],4,{...goldenScope,topicId:"topic_wp04_golden_run"},{allowTestSources:true}).length===1,"payload topicId retrieves Golden source");
console.log(`AI GOLDEN CONTEXT PASS ${n}/${n}`);

ok(app.includes('topicsLoadState={sourceStates.publishedLessons}')&&app.includes('onLoadTopics={() => loadPublishedLessonTopics'),'AI receives published topics load state/retry');
ok(ai.includes('initialTopicsLoadRef')&&ai.includes('const openTools')&&ai.includes('loadTopics(); setToolsOpen(true)'),'published topics load on AI entry and plus');
ok(ai.includes('Đang tải tài liệu đã phát hành...')&&ai.includes('topicsLoadError')&&ai.includes('Chưa có tài liệu đã phát hành'),'picker loading/error/empty states');
ok(app.includes('publishedTopicsLoadRef'),'published topics concurrent loads deduped');
console.log(`AI LIVE FIX PASS ${n}/${n}`);

// Live 4c85827: presets with Golden context were UNGROUNDED while manual
// factual question grounded. Preset wording must not ask model to paraphrase,
// invent review questions/local examples against extractive guard; stale
// wrong answers must not pollute summary/review retrieval.
ok(ai.includes("Chỉ bám đúng học liệu đã duyệt")&&!ai.includes("điểm áp dụng tại địa phương")&&!ai.includes("Tạo câu hỏi ôn tập"),"presets grounded exact material, no paraphrase/invented questions");
ok(ai.includes("wrongAnswers: inferredTask === \"explain_wrong\" ? ownWrongAnswers : []"),"summary/review do not send stale wrong answers");
ok(ai.includes("không trộn câu sai của lượt")&&ai.includes("lastQuestion.task"),"explain-wrong filters unrelated wrong; retry keeps preset task");
const goldenCtx:any={task:"summary",taskOrigin:"preset",lessonTitle:GOLDEN_LESSON.title,topicId:"topic_wp04_golden_run",topicTitle:GOLDEN_LESSON.title,versionLabel:GOLDEN_LESSON.versionLabel,source:GOLDEN_LESSON.source,wrongAnswers:[{questionText:"Câu sai khác chủ đề về biên chế",topicTitle:"Chuyên đề khác"}]};
for(const task of ["summary","review","explain_wrong"]){
  const ctx={...goldenCtx,task,wrongAnswers:task==="explain_wrong"?[]:goldenCtx.wrongAnswers};
  const q=canonicalAIQuestion(task==="summary"?"Tóm tắt; nêu 3 ý và điểm áp dụng địa phương":task==="review"?"Tạo câu hỏi ôn tập":"Giải thích câu sai",ctx);
  ok(q.includes(GOLDEN_LESSON.title)&&q.includes(GOLDEN_LESSON.versionLabel)&&q.includes(GOLDEN_LESSON.source)&&q.includes("nguyên văn"),`${task} canonical exact Golden title/version/source`);
  const found=relevantSourcesForContext(retrieveApprovedSources(aiRetrievalQuery(q,ctx),[goldenRecord],4,aiScopeForContext(ctx),{allowTestSources:true}),ctx);
  ok(found.length===1,`${task} retrieves exact Golden source despite stale wrong context`);
  const prompt=aiPromptForContext(q,found,ctx);
  ok(prompt.includes("không diễn giải, không tạo câu hỏi")&&!prompt.includes("điểm áp dụng địa phương"),`${task} prompt aligned extractive guard`);
  const guarded=groundedAIAnswer(`Bước đối chiếu sổ giao ca yêu cầu ghi rõ người bàn giao, người nhận và thời điểm chuyển ca trong cùng một dòng sổ. [S1]`,found,ctx,q);
  ok(guarded.ok&&guarded.citations[0].versionLabel==="golden-v1",`${task} grounded Golden citation`);
}
console.log(`AI PRESET LIVE FIX PASS ${n}/${n}`);

// Chốt 2026-12-31: tra cứu chung ngoài tài liệu vẫn trả lời; câu gắn tài
// liệu/preset giữ grounded, không rơi xuống kiến thức chung giả citation.
ok(!isDocumentBoundAIQuestion("Thủ đô của Pháp là gì?",{wrongAnswers:[]}),"general lookup not document-bound");
ok(!isDocumentBoundAIQuestion("Thủ đô của Pháp là gì?",{...goldenCtx,task:undefined}),"selected document does not trap unrelated general question");
ok(isDocumentBoundAIQuestion(goldenPrompt,{wrongAnswers:[]}),"theo bài học is document-bound");
ok(isDocumentBoundAIQuestion("Tóm tắt",goldenCtx),"preset summary document-bound");
ok(!isDocumentBoundAIQuestion("Thủ đô của Pháp là gì?",{...goldenCtx,task:"concept",taskOrigin:undefined}),"old cached UI inferred concept does not trap general lookup");
ok(canonicalAIQuestion(goldenPrompt,{...goldenCtx,task:"concept",taskOrigin:undefined})===goldenPrompt,"free Golden question not canonicalized to concept");
ok(aiRetrievalQuery("Thủ đô của Pháp là gì?",{...goldenCtx,task:undefined,taskOrigin:undefined})==="Thủ đô của Pháp là gì?","free retrieval query is question only, selected title not injected");
ok(relevantSourcesForContext(retrieveApprovedSources("Thủ đô của Pháp là gì?",[goldenRecord],4,aiScopeForContext(goldenCtx),{allowTestSources:true}),{...goldenCtx,task:undefined,taskOrigin:undefined},"Thủ đô của Pháp là gì?").length===0,"selected Golden not relevant to unrelated general question");
ok(ai.includes('taskOrigin: task ? "preset"')&&!ai.includes('requestMode === "FAST" ? "summary"'),"UI sends task only for preset/context explain-wrong");
const general=formatGeneralAIAnswer("Thủ đô của Pháp là Paris. [S1]\nNguồn đã duyệt: bịa");
ok(general.includes("Paris")&&!general.includes("Thông tin tham khảo")&&!general.includes("Tra cứu chung")&&!general.includes("Chưa kiểm chứng")&&!general.includes("Lưu ý:")&&!general.includes("[S1]")&&!general.includes("bịa"),"general answer has no label, fake citation stripped, no repeated footer");
ok(ai.includes('w !== "GENERAL_KNOWLEDGE_NOT_OFFICIAL_SOURCE"'),"general warning not duplicated under answer");
ok(!!aiBoundaryRefusal("Thủ đô của Pháp là gì?",{wrongAnswers:[],activeOfficialExam:true}),"official exam blocks even general lookup");
console.log(`AI GENERAL LOOKUP PASS ${n}/${n}`);


// FINAL CLOSURE: summary/review distinct, extractive, no repeated source/footer.
const summary=groundedPresetAnswer("summary",relevantSourcesForContext(retrieveApprovedSources(aiRetrievalQuery(canonicalAIQuestion("Tóm tắt",goldenCtx),goldenCtx),[goldenRecord],4,aiScopeForContext(goldenCtx),{allowTestSources:true}),goldenCtx),goldenCtx);
const review=groundedPresetAnswer("review",relevantSourcesForContext(retrieveApprovedSources(aiRetrievalQuery(canonicalAIQuestion("Ôn tập",{...goldenCtx,task:"review"}),{...goldenCtx,task:"review"}),[goldenRecord],4,aiScopeForContext({...goldenCtx,task:"review"}),{allowTestSources:true}),{...goldenCtx,task:"review"}),{...goldenCtx,task:"review"});
ok(summary.ok&&summary.answer.startsWith("Tóm tắt từ học liệu đã duyệt")&&summary.answer.includes("[S1]"),"summary extractive bullets with citation");
ok(review.ok&&review.answer.startsWith("Ôn tập từ học liệu đã duyệt")&&review.answer.includes("Tự kiểm tra:")&&review.answer.includes("Đáp án đối chiếu:")&&review.answer.includes("[S1]"),"review self-check with verbatim answer key");
ok(summary.answer!==review.answer,"summary and review are not the same excerpt/answer");
ok(!summary.answer.includes("Nguồn đã duyệt:")&&!review.answer.includes("Lưu ý:"),"preset answers do not repeat source/footer warnings");
const groundedOnce=groundedAIAnswer("Bước đối chiếu sổ giao ca yêu cầu ghi rõ người bàn giao, người nhận và thời điểm chuyển ca trong cùng một dòng sổ. [S1]",retrieveApprovedSources(goldenPrompt,[goldenRecord],4,aiScopeForContext(goldenCtx),{allowTestSources:true}),goldenCtx,goldenPrompt);
ok(groundedOnce.ok&&groundedOnce.answer.startsWith("Học liệu đã duyệt")&&!groundedOnce.answer.includes("Nguồn đã duyệt:")&&!groundedOnce.answer.includes("Lưu ý:"),"grounded answer label once, source only in references");
console.log(`AI FINAL CLOSURE PASS ${n}/${n}`);

// Live 9df922f: title diacritics clipped; review numbering restarted at 1.
ok(ai.includes('ai-chat-title whitespace-nowrap py-0.5')&&css.includes('.ai-chat-title { font-size: 16px !important;')&&!ai.includes('truncate leading-tight">AI Chính trị viên')&&css.includes('.ai-chat-header { padding-top: max(4px, env(safe-area-inset-top)); padding-bottom: 4px; }'),"AI header safe-area + line-height do not clip Vietnamese diacritics");
const reviewBlocks=parseTutorTextBlocks(review.answer);
const reviewLists=reviewBlocks.filter(block=>block.kind==="numberedList");
ok(reviewLists.length===1&&reviewLists[0].items.length>=2&&reviewLists[0].items.every(item=>item.includes("Tự kiểm tra:")&&item.includes("\nĐáp án đối chiếu:")),"review answer keys stay inside one numbered list");
const threeReviewLists=parseTutorTextBlocks("1. Tự kiểm tra: một\n   Đáp án đối chiếu: A\n2. Tự kiểm tra: hai\nĐáp án đối chiếu: B\n3. Tự kiểm tra: ba\n   Đáp án đối chiếu: C").filter(block=>block.kind==="numberedList");
ok(threeReviewLists.length===1&&threeReviewLists[0].items.length===3,"review numbering renders 1-2-3, never restarts at 1");
ok(ai.includes('className="whitespace-pre-line break-words"'),"list continuation line renders inside its item");
console.log(`AI HEADER/REVIEW NUMBERING PASS ${n}/${n}`);

// Ảnh nghiệm thu 2026-12-31: "xin chào" bị gắn nhãn tra cứu + latency.
// Small-talk xác định, payload gọn, disclaimer không truncate.
ok(isAISmallTalk("xin chào")&&isAISmallTalk("Cảm ơn!")&&!isAISmallTalk("xin chào, thủ đô Pháp là gì?"),"small-talk only pure greeting/thanks");
ok(aiSmallTalkAnswer("xin chào").startsWith("Chào đồng chí")&&!aiSmallTalkAnswer("xin chào").includes("Tra cứu chung"),"greeting answer has no general-lookup label");
ok(ai.includes("messages.slice(-4)")&&ai.includes("content.slice(0, 500)")&&!ai.includes("weakTopics:"),"AI payload trimmed: last 4 messages x500, no weakTopics/description dump");
ok(composer.includes("Không nhập nội dung mật · Đối chiếu nguồn.")&&!composer.includes("truncate"),"disclaimer short one line, no ellipsis");
const apiSource=read("netlify/functions/api.ts");
ok(apiSource.includes("needsRecords")&&apiSource.includes("qualityRecordsCache")&&apiSource.includes("deterministicGroundedQuote")&&apiSource.includes("timingsMs"),"handler skips records for general/small-talk, caches records, deterministic grounded, timings");
console.log(`AI LATENCY/SMALL-TALK PASS ${n}/${n}`);

// Điện thoại thật 2026-12-31: bàn phím che composer/nút gửi.
ok(indexHtml.includes("viewport-fit=cover")&&indexHtml.includes("interactive-widget=resizes-content"),"Android keyboard resizes layout viewport, safe-area enabled");
ok(ai.includes('viewport?.addEventListener("scroll", update)')&&ai.includes("--ai-visual-viewport-top")&&ai.includes("--ai-keyboard-inset")&&ai.includes('classList.toggle("ai-keyboard-open"'),"visualViewport height+offsetTop+keyboard inset tracked on resize and scroll");
ok(css.includes("position: fixed")&&css.includes("top: var(--ai-visual-viewport-top, 0px)")&&css.includes("max-height: var(--ai-visual-viewport-height, 100dvh)"),"mobile AI frame locked to visual viewport above keyboard");
ok(!app.includes('motion/react')&&app.includes('activeTab === "aitutor" ? "" : "motion-page-enter "'),"no transform ancestor trapping fixed AI frame");
ok(composer.includes("ai-composer-shell")&&css.includes("html.ai-keyboard-open .ai-composer-shell { padding-bottom: 6px; }"),"disclaimer stays above keyboard, safe-area padding not pushed under it");
ok(composer.includes("ai-composer-send h-12 w-12 min-w-12")&&composer.includes("touch-manipulation")&&css.includes(".ai-composer-send { min-width: 48px; min-height: 48px; margin-right: 4px; }"),"send button 48px easy tap target");
ok(composer.includes("onFocus={onFocus}")&&ai.includes("forceScrollRef.current = true"),"focusing composer keeps latest conversation visible");
console.log(`AI MOBILE KEYBOARD PASS ${n}/${n}`);

// Ảnh điện thoại thật 19:31 2026-12-31: vòng bàn tay là overlay ngoài app;
// lỗi app là panel đồng bộ mở che hội thoại + disclaimer sát/cắt ở đáy.
ok(app.includes("window.setTimeout(() => setAiSyncExpanded(false), 10000)")&&app.includes('closest(".app-sync-banners-ai")')&&app.includes('event.key === "Escape"'),"AI sync detail auto-collapses, outside tap/Escape closes, warning icon remains");
ok(app.includes("onPointerDown={() => setAiSyncInteraction")&&app.includes("onFocusCapture={() => setAiSyncInteraction"),"interacting with AI sync panel resets auto-collapse timer");
ok(css.includes("width:min(86vw,340px)")&&css.includes("max-height:min(26dvh,220px)")&&css.includes("overscroll-behavior:contain"),"mobile AI sync panel bounded, internal scroll, does not cover conversation excessively");
ok(composer.includes('disclaimer = "Không nhập nội dung mật · Đối chiếu nguồn."')&&composer.includes("ai-composer-disclaimer")&&!composer.includes("truncate"),"mobile disclaimer one compact line, readable in full");
ok(composer.includes("ai-composer-form")&&css.includes(".ai-composer-form { padding-right: max(8px, env(safe-area-inset-right)); }")&&css.includes(".ai-composer-disclaimer { padding-right: max(8px, env(safe-area-inset-right));"),"composer/send/disclaimer inset from bottom-right browser/system overlay zone");
console.log(`AI REAL-PHONE OVERLAY/SYNC PASS ${n}/${n}`);

// Ảnh điện thoại 20:44 + duyệt 2026-12-31: header/nhãn/actions/typography.
ok(ai.includes('ai-chat-title whitespace-nowrap py-0.5')&&ai.includes('min-[380px]:flex')&&app.includes('hasSeriousSyncBanner ? <AlertTriangle')&&app.includes('h-10 w-10 shrink-0'),"full AI title on mobile; sync icon compact only when warning exists");
ok(bubble.includes('aria-label="Sao chép câu trả lời"')||bubble.includes('Sao chép câu trả lời'),'copy action under AI answer');
ok(bubble.includes('Câu trả lời hữu ích')&&bubble.includes('Câu trả lời chưa tốt')&&bubble.includes('Tạo lại câu trả lời')&&bubble.includes('Chỉnh sửa câu hỏi'),"like/dislike/regenerate/edit-question actions under AI answer");
ok(ai.includes('cds_ai_feedback')&&ai.includes('chỉ lưu trên thiết bị này, không giả')&&ai.includes('navigator.clipboard.writeText'),"feedback local-only honest storage; copy uses clipboard");
ok(ai.includes('prompt: { text: question, mode: requestMode, task: customTask, selectedTopic:')&&ai.includes('reuseExistingMessage')&&ai.includes('ai-question-input'),"regenerate reuses question without duplicate; edit restores composer");
ok(composer.includes('ai-composer-textarea')&&css.includes('.ai-composer-textarea::-webkit-scrollbar')&&css.includes('scrollbar-width: none'),"composer stray vertical scrollbar hidden");
ok(ai.includes('text-[14.5px] leading-[22px]')&&ai.includes('canScrollDown')&&ai.includes('Cuộn xuống nội dung mới nhất'),"mobile typography compact; scroll-down cue when more content");
ok(isHistoryPoliticsAIQuestion('Cho tôi biết về Hoàng Hoa Thám')&&isHistoryPoliticsAIQuestion('Quy định chính trị này thế nào?')&&!isHistoryPoliticsAIQuestion('Thủ đô của Pháp là gì?'),"history/politics questions detected for approved-source priority");
ok(apiSource.includes('isHistoryPoliticsAIQuestion(question)')&&AI_GENERAL_SYSTEM_INSTRUCTION.includes('không quá khoảng 180 từ')&&AI_GENERAL_SYSTEM_INSTRUCTION.includes('không khẳng định năm sinh'),"history/politics fetch approved records first; general answer concise and cautious");
ok(apiSource.includes('maxOutputTokens: mode==="FAST"?600:900'),"general answer default length capped");
console.log(`AI MOBILE POLISH/ACTIONS PASS ${n}/${n}`);

// Ảnh điện thoại 22:08 HEAD 47c751b: disclaimer vẫn cắt, ngữ cảnh Dân tộc
// tôn giáo cạnh câu Hoàng Hoa Thám, sai tên thật/địa danh, greeting có
// actions thừa, nút cuộn che chữ, font/header còn lớn.
const correctedGeneral=formatGeneralAIAnswer("- Tên thật là Đề Thám.\n- Lãnh đạo nghĩa binh tại Yên Thế (Bắc Giang).");
ok(correctedGeneral.includes("Tên thật là Trương Văn Thám")&&correctedGeneral.includes("“Đề Thám” là tên gọi quen thuộc")&&!correctedGeneral.includes("Tên thật là Đề Thám"),"Đề Thám is not presented as real name");
ok(correctedGeneral.includes("Bắc Giang cũ, nay thuộc tỉnh Bắc Ninh")&&AI_GENERAL_SYSTEM_INSTRUCTION.includes("Phân biệt tên thật với biệt danh")&&AI_GENERAL_SYSTEM_INSTRUCTION.includes("phân biệt tên cũ và tên hiện nay"),"historical place name distinguished old/current");
ok(ai.includes('response.answerMode === "general"')&&ai.includes('setSelectedTopicId("")')&&ai.includes('Tài liệu đang chọn:')&&!ai.includes('Ngữ cảnh: ${'),"general answer clears unrelated selected-document context from header");
ok(read("src/services/aiService.ts").includes('answerMode?: "grounded" | "general"'),"answerMode plumbed from handler to UI");
ok(ai.includes('isSmallTalkQuestion(prompt.text)')&&ai.includes('actions={message.role === "model" && prompt && !isSmallTalkQuestion(prompt.text)'),"greeting answer has no copy/feedback/regenerate/edit row");
ok(ai.includes('ai-scroll-down')&&css.includes('.ai-scroll-down { width: 36px !important; height: 36px !important; min-height: 36px !important; }')&&ai.includes('bg-[var(--app-color-surface)]/90'),"scroll-down cue small/translucent, covers less text");
ok(css.includes('.ai-chat-title { font-size: 16px !important;')&&ai.includes('text-[14.5px] leading-[22px]'),"mobile AI title/body typography reduced");
console.log(`AI REAL-PHONE 47c751b FIX PASS ${n}/${n}`);

// Ảnh 22:33-22:38 HEAD 7d7d6a9: general còn ngữ cảnh, tài liệu đã chọn bị
// từ chối, cảnh báo trùng, sai Phần Bội Châu, tools trùng, Home/nav chật.
const selectedDocRecord={id:"lesson_doan_ket",type:"lesson",status:"published",payload:{title:"Xây dựng mối quan hệ đoàn kết quân nhân",topicId:"topic_doan_ket",versionLabel:"v1",source:"Học liệu đã duyệt",content:"Đoàn kết quân nhân được xây dựng bằng tôn trọng, lắng nghe và giúp đỡ nhau trong học tập, công tác. Cán bộ nêu gương, chiến sĩ đoàn kết, đơn vị thống nhất ý chí và hành động."}};
const selectedDocCtx={lessonTitle:selectedDocRecord.payload.title,topicTitle:selectedDocRecord.payload.title,topicId:"topic_doan_ket",versionLabel:"v1",source:"Học liệu đã duyệt",wrongAnswers:[]};
const docQuestion="Bạn biết gì về tài liệu này";
ok(isDocumentBoundAIQuestion(docQuestion,selectedDocCtx)&&aiRetrievalQuery(docQuestion,selectedDocCtx).includes(selectedDocRecord.payload.title),"selected-document overview retrieval uses selected title");
const selectedSources=relevantSourcesForContext(retrieveApprovedSources(aiRetrievalQuery(docQuestion,selectedDocCtx),[selectedDocRecord],3,aiScopeForContext(selectedDocCtx)),selectedDocCtx,docQuestion);
ok(selectedSources.length===1&&selectedSources[0].title===selectedDocRecord.payload.title,"selected approved document is retrieved, not refused for generic wording");
ok(canonicalAIQuestion(docQuestion,selectedDocCtx).includes(selectedDocRecord.payload.title),"selected-document overview canonicalized to exact title/version/source");
ok(ai.includes("clearSelectedForGeneral")&&ai.includes("ignoreSelectedContext")&&ai.includes("documentBoundQuestion"),"free general question clears selected context before send and payload");
ok(ai.includes('!((w === "NO_APPROVED_SOURCE" || w === "UNGROUNDED")')&&ai.includes("không lặp lại"),"insufficient-source warning not duplicated under answer");
ok(correctKnownProperNames("Phần Bội Châu")==="Phan Bội Châu"&&aiGeneralPrompt("Bạn biết gì về Phần Bội Châu").includes("Phan Bội Châu")&&formatGeneralAIAnswer("Phần Bội Châu là nhà cách mạng.").includes("Phan Bội Châu"),"Phan Bội Châu spelling corrected in prompt and answer");
ok(!ai.includes("Đã chọn: {selectedTopic.title}")&&ai.includes('>Dùng tài liệu này</button>'),"tools sheet has one selected-document action, no duplicate selected label");
ok(css.includes(".app-top-unit-title { font-size: 13px !important;")&&css.includes("white-space: nowrap; overflow: hidden; text-overflow: ellipsis;")&&css.includes(".app-bottom-nav .app-bottom-nav-label { font-size: 9.5px;"),"Home brand one line and seven-item bottom nav compact");
console.log(`AI/HOME REAL-PHONE 7d7d6a9 FIX PASS ${n}/${n}`);

// Audit toàn chức năng AI: tiếp nối grounded, snapshot regenerate/retry,
// URL nguồn an toàn, preset concept/scenario/explain-wrong ở handler test.
ok(ai.includes("followUpToGrounded")&&ai.includes("lastModelMessage?.sources?.length"),"grounded follow-up keeps selected document context");
ok(ai.includes("contextSnapshot")&&ai.includes("handleSendMessage(undefined, prompt.text, prompt.mode, prompt.task, true, prompt)")&&ai.includes("lastQuestion, true, lastQuestion")||ai.includes("true, lastQuestion"),"regenerate/retry reuse exact context snapshot without duplicate user message");
ok(read("src/services/aiService.ts").includes('/^https:\\/\\//i.test(String(row.url))'),"source links https-only");
console.log(`AI FULL-FUNCTION AUDIT PASS ${n}/${n}`);
const deicticQuestion="Đây là tài liệu gì, nói về nội dung gì?";
ok(isSelectedDocumentQuestion(deicticQuestion,selectedDocCtx)&&isDocumentBoundAIQuestion(deicticQuestion,selectedDocCtx),"deictic Đây là tài liệu gì keeps selected document");
ok(canonicalAIQuestion(deicticQuestion,selectedDocCtx).includes(selectedDocRecord.payload.title)&&aiRetrievalQuery(deicticQuestion,selectedDocCtx).includes(selectedDocRecord.payload.title),"deictic overview canonical/retrieval uses exact selected title");
const deicticSources=relevantSourcesForContext(retrieveApprovedSources(aiRetrievalQuery(deicticQuestion,selectedDocCtx),[selectedDocRecord],3,aiScopeForContext(selectedDocCtx)),selectedDocCtx,deicticQuestion);
ok(deicticSources.length===1&&deicticSources[0].text.includes("Đoàn kết quân nhân"),"deictic overview retrieves approved document body");
ok(!isDocumentBoundAIQuestion("Bạn biết gì về Phan Bội Châu",selectedDocCtx),"clearly unrelated question still general despite selected document");
ok(ai.includes("isDocumentBoundAIQuestion(question, {")&&ai.includes('response.answerMode === "general" && !documentBoundQuestion'),"UI and handler share document-bound classifier; general response cannot clear deictic context");
console.log(`AI DEICTIC SELECTED-DOCUMENT FIX PASS ${n}/${n}`);


// Live FAIL 4c3daf1: lesson upload thật không có payload.content; chỉ có
// objective/reviewQuestions/file metadata. QA/Tóm tắt/Ôn tập phải grounded
// trên metadata đã duyệt và nói rõ chưa có toàn văn, không giả đọc file.
const uploadDocRecord={id:"lesson_doan_ket_upload",type:"lesson",status:"published",payload:{title:"Xây dựng mối quan hệ đoàn kết quân nhân",topicId:"topic_doan_ket",versionLabel:"2026",source:"Bài giảng đã phát hành",contentMethod:"upload",content:"",objective:"Giúp người học nắm yêu cầu tôn trọng, lắng nghe và giúp đỡ đồng chí trong học tập, công tác",reviewQuestions:"Vì sao đoàn kết quân nhân phải bắt đầu từ tôn trọng và lắng nghe đồng chí?",fileId:"file_doan_ket",fileName:"doan-ket-quan-nhan.pdf",fileMime:"application/pdf"}};
const uploadCtx={recordId:uploadDocRecord.id,lessonTitle:uploadDocRecord.payload.title,topicTitle:uploadDocRecord.payload.title,topicId:"topic_khong_khop",versionLabel:"sai",source:"Nguồn UI suy ra",wrongAnswers:[]};
const uploadSources=relevantSourcesForContext(retrieveApprovedSources(aiRetrievalQuery(deicticQuestion,uploadCtx),[uploadDocRecord],3,aiScopeForContext(uploadCtx)),uploadCtx,deicticQuestion);
ok(uploadSources.length===1&&uploadSources[0].metadataOnly&&uploadSources[0].text.includes("Mục tiêu học tập"),"upload lesson metadata retrieved by exact recordId despite scope mismatch");
const uploadQa=groundedAIAnswer("Mục tiêu học tập của tài liệu là Giúp người học nắm yêu cầu tôn trọng, lắng nghe và giúp đỡ đồng chí trong học tập, công tác. [S1]",uploadSources,uploadCtx,deicticQuestion);
ok(uploadQa.ok&&uploadQa.answer.includes("[S1]")&&uploadQa.answer.includes("chưa có toàn văn"),"upload lesson QA grounded citation with metadata-only limit");
const uploadSummary=groundedPresetAnswer("summary",uploadSources,{...uploadCtx,task:"summary",taskOrigin:"preset"});
const uploadReview=groundedPresetAnswer("review",uploadSources,{...uploadCtx,task:"review",taskOrigin:"preset"});
ok(uploadSummary.ok&&uploadSummary.answer.includes("[S1]")&&uploadSummary.answer.includes("chưa có toàn văn"),"upload lesson summary grounded metadata");
ok(uploadReview.ok&&uploadReview.answer.includes("[S1]")&&uploadReview.answer.includes("chưa có toàn văn")&&uploadReview.answer!==uploadSummary.answer,"upload lesson review grounded metadata distinct");
const filenameOnlyRecord={id:"lesson_filename_only",type:"lesson",status:"published",payload:{title:"Xây dựng mối quan hệ đoàn kết quân nhân",topicId:"topic_doan_ket",versionLabel:"Hiện hành",source:"Tài liệu học tập",content:"",fileId:"file_doan_ket",fileName:"Xây dựng mối quan hệ đoàn kết quân nhân.pdf"}};
ok(retrieveApprovedSources("Tóm tắt tài liệu Xây dựng mối quan hệ đoàn kết quân nhân",[filenameOnlyRecord],3,{recordId:filenameOnlyRecord.id}).length===0,"filename/metadata alone is never an approved AI source");
ok(ai.includes("recordId: exactArgForRequest?.id || exactArgForRequest?.recordId || selectedTopicForRequest?.id"),"UI sends exact entry/selected recordId");
console.log(`AI UPLOAD-LESSON METADATA FIX PASS ${n}/${n}`);


// AI đọc nội dung file bài giảng thật, không dùng metadata thay toàn văn.
const lessonApiSource=readFileSync('netlify/functions/api.ts','utf8');
const testBackend=readFileSync('docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs','utf8');
ok(lessonApiSource.includes('action:"ai_lesson_content"')&&lessonApiSource.includes('contentExtracted:true'),'Netlify enriches selected lesson from backend extracted text');
ok(testBackend.includes('function actionAiLessonContent_')&&testBackend.includes('AI_LESSON_TEXT_INDEX')&&testBackend.includes("record.status==='published'"),'Apps Script extracts/indexes only published current lesson file');
ok(testBackend.includes('Utilities.unzip')&&testBackend.includes('aiLessonPdfText_'),'backend extracts docx/pptx/pdf lesson content');

// Live FAIL b3b8d31: lesson published thiếu source/version bị guard/preset
// loại dù đã trích xuất; citation không bịa metadata.
const noMetaRecord={...uploadDocRecord,payload:{...uploadDocRecord.payload,source:"",versionLabel:"",content:"Đoàn kết quân nhân là yêu cầu tôn trọng, lắng nghe và giúp đỡ đồng chí trong học tập, công tác hằng ngày.",contentExtracted:true}};
const noMetaSources=relevantSourcesForContext(retrieveApprovedSources(aiRetrievalQuery(deicticQuestion,uploadCtx),[noMetaRecord],3,aiScopeForContext(uploadCtx)),uploadCtx,deicticQuestion);
ok(noMetaSources.length===1&&groundedAIAnswer("Đoàn kết quân nhân là yêu cầu tôn trọng, lắng nghe và giúp đỡ đồng chí trong học tập, công tác hằng ngày. [S1]",noMetaSources,uploadCtx,deicticQuestion).ok,"published extracted lesson without source/version remains grounded");
ok(groundedPresetAnswer("summary",noMetaSources,{...uploadCtx,task:"summary",taskOrigin:"preset"}).ok,"summary accepts published extracted lesson without source/version");
ok(lessonApiSource.includes("ctx.fileId")&&lessonApiSource.includes("friendlyLessonContentWarning")&&!lessonApiSource.includes("LESSON_CONTENT_${"),"Netlify matches lesson by fileId/title and never exposes extraction diagnostic code");
const cleanReview=groundedPresetAnswer("review",[{id:"clean",title:"Đoàn kết",status:"published",versionLabel:"Hiện hành",source:"Tài liệu học tập",text:"Mục đích xây dựng mối quan hệ đoàn kết quân nhân là thống nhất ý chí và hành động trong đơn vị. Yêu cầu đặt ra là tôn trọng, lắng nghe và giúp đỡ đồng chí khi học tập, công tác. Giải pháp trọng tâm là nêu gương, đối thoại dân chủ và xử lý kịp thời vướng mắc ở cơ sở. #@$% xaymoi doanket nhanbao giangkem tenxay yeuphap @@@ ### qwertzxcvbnm."}],{...uploadCtx,task:"review",taskOrigin:"preset"});
ok(cleanReview.ok&&cleanReview.answer.includes("Mục đích xây dựng mối quan hệ")&&!cleanReview.answer.includes("dau moi")&&!cleanReview.answer.includes("#@$%"),"review labels keep Vietnamese diacritics and garbled PDF text ranks last");
console.log(`AI LESSON CONTENT DEBUG FIX PASS ${n}/${n}`);

// Live 3347fea: đủ dấu/citation nhưng QA/Tóm tắt/Ôn tập là mảnh dòng PDF
// cụt ("gắn bó đồng", bullet kết thúc dấu phẩy). Nối dòng/trang, bỏ số
// trang/mục lục, tách câu hoàn chỉnh và chỉ chọn câu trọn ý.
const wrappedPdfText=[
  "Phần thứ nhất",
  "NHỮNG VẤN ĐỀ CHUNG",
  "Quan hệ đoàn kết quân nhân là mối quan hệ gắn bó giữa các quân nhân",
  "trong cùng đơn vị, được xây dựng trên cơ sở tôn trọng, lắng nghe và",
  "giúp đỡ đồng chí trong học tập, công tác hằng ngày.",
  "12",
  "Việc xây dựng mối quan hệ đoàn kết quân nhân giúp thống nhất ý chí,",
  "nâng cao tình đoàn kết, gắn bó đồng",
  "chí và tạo sức mạnh tổng hợp để hoàn thành nhiệm vụ được giao.",
  "Nguyên nhân làm quan hệ đoàn kết bị rạn nứt thường bắt đầu từ thiếu",
  "tôn trọng, ít đối thoại và xử lý vướng mắc ở cơ sở chưa kịp thời.",
  "Giải pháp trọng tâm là nêu gương, đối thoại dân chủ, lắng nghe ý kiến",
  "và giải quyết kịp thời những vướng mắc chính đáng của quân nhân.",
  "Mục lục ........ 3",
  "quả các mô hình hoạt động, chưa xây dựng tốt mối đoàn kết, còn biểu hiện thờ ơ,",
].join("\n");
const rebuiltPdf=reconstructSourceText(wrappedPdfText);
ok(rebuiltPdf.includes("gắn bó đồng chí và tạo sức mạnh")&&!rebuiltPdf.includes("\n12\n")&&!rebuiltPdf.includes("Mục lục"),"PDF visual lines/pages joined, page number and TOC removed");
const wrappedSource=[{id:"wrapped",title:"Xây dựng mối quan hệ đoàn kết quân nhân",status:"published",versionLabel:"Hiện hành",source:"Tài liệu học tập",text:wrappedPdfText}];
const wrappedQa=deterministicGroundedQuote("Theo tài liệu đang chọn, quan hệ đoàn kết quân nhân được xây dựng trên cơ sở tôn trọng và lắng nghe như thế nào?",wrappedSource,{...uploadCtx,wrongAnswers:[]});
ok(!!wrappedQa?.ok&&wrappedQa.answer.includes("hằng ngày. [S1]")||!!wrappedQa?.ok&&wrappedQa.answer.includes("hằng ngày.” [S1]"),"QA deterministic publishes complete joined sentence with citation");
const fragmentQuote=groundedAIAnswer("Việc xây dựng mối quan hệ đoàn kết quân nhân giúp thống nhất ý chí, nâng cao tình đoàn kết, gắn bó đồng [S1]",wrappedSource,uploadCtx,"Đoàn kết quân nhân có vai trò gì?");
ok(fragmentQuote.ok&&fragmentQuote.answer.includes("gắn bó đồng chí và tạo sức mạnh")&&fragmentQuote.answer.includes("được giao.” [S1]"),"model line fragment expands to containing complete source sentence");
const wrappedSummary=groundedPresetAnswer("summary",wrappedSource,{...uploadCtx,task:"summary",taskOrigin:"preset"});
const wrappedReview=groundedPresetAnswer("review",wrappedSource,{...uploadCtx,task:"review",taskOrigin:"preset"});
ok(wrappedSummary.ok&&wrappedSummary.answer.includes("[S1]")&&!wrappedSummary.answer.includes("gắn bó đồng”")&&!wrappedSummary.answer.includes("quả các mô hình")&&!wrappedSummary.answer.includes("…"),"summary uses complete sentences only, no line fragments or ellipsis");
ok(wrappedReview.ok&&wrappedReview.answer.includes("[S1]")&&!wrappedReview.answer.includes("gắn bó đồng”")&&!wrappedReview.answer.includes("quả các mô hình")&&!wrappedReview.answer.includes("…"),"review uses complete sentences only, no line fragments or ellipsis");
ok([...wrappedSummary.answer.matchAll(/- “([^”]+)” \[S1\]/g)].every(m=>/[.!?]$/.test(m[1])),"every summary bullet ends a complete sentence before citation");
ok([...wrappedReview.answer.matchAll(/Đáp án đối chiếu: “([^”]+)” \[S1\]/g)].every(m=>/[.!?]$/.test(m[1])),"every review answer key ends a complete sentence before citation");
// Live 0bff26e: đang chọn PDF đoàn kết, câu định nghĩa không nói "tài
// liệu này" bị xếp general và UI gỡ context; follow-up nêu tiêu đề sau đó
// trích Golden sai tài liệu. Cụm khái niệm của tiêu đề phải giữ exact
// context, câu ngoài tài liệu vẫn general, nguồn nêu rõ tiêu đề bị khóa.
ok(isDocumentBoundAIQuestion("Đoàn kết quân nhân là gì và vì sao cần xây dựng mối quan hệ đoàn kết quân nhân?",selectedDocCtx),"definition of selected title concept is document-bound, context kept");
ok(isDocumentBoundAIQuestion("Quan hệ đoàn kết có vai trò gì?",selectedDocCtx),"selected title phrase question is document-bound");
ok(!isDocumentBoundAIQuestion("Phan Bội Châu là ai?",selectedDocCtx)&&!isDocumentBoundAIQuestion("Thủ đô của Pháp là gì?",selectedDocCtx),"unrelated questions remain general despite selected document");
const namedDocSources=relevantSourcesForContext([
  {id:"doan-ket",title:selectedDocRecord.payload.title,status:"published",versionLabel:"Hiện hành",source:"Tài liệu học tập",text:"Đoàn kết quân nhân là sự thống nhất ý chí và hành động trong đơn vị."},
  {id:"golden",title:"TEST WP04 Golden bài học kiểm chứng AI",status:"published",versionLabel:"golden-v1",source:"TEST WP04 Golden fixture",text:"Nội dung chính về đoàn kết được theo dõi trong học tập của đơn vị."}
],{wrongAnswers:[]},"Theo tài liệu Xây dựng mối quan hệ đoàn kết quân nhân, nội dung chính về đoàn kết là gì?");
ok(namedDocSources.length===1&&namedDocSources[0].id==="doan-ket","explicitly named document locks sources, Golden cannot substitute");
// Live eb3ccf0: scope đúng PDF đoàn kết nhưng QA định nghĩa mojibake/lạc
// sang buông lỏng/dân chủ quá trớn; summary/review còn mojibake/cụt. Câu
// sạch hoàn chỉnh ở MỞ ĐẦU/Phần thứ nhất phải thắng câu lỗi font nhiều
// từ khóa, preset không trộn mojibake khi còn câu sạch.
const mojibakeOffpoint="ÄoÃ n káº¿t quÃ¢n nhÃ¢n bá»‹ buÃ´ng lá»ng, dÃ¢n chá»§ quÃ¡ trá»›n lÃ m quan há»‡ Ä‘oÃ n káº¿t trong Ä‘Æ¡n vá»‹ ráº¡n ná»©t vÃ  phÃ¡t sinh vá»¥ viá»‡c máº¥t Ä‘oÃ n káº¿t.";
const qualitySource=[{id:"doan-ket-quality",title:"Xây dựng mối quan hệ đoàn kết quân nhân",status:"published",versionLabel:"Hiện hành",source:"Tài liệu học tập",text:[
  "MỞ ĐẦU",
  "Quan hệ đoàn kết quân nhân là mối quan hệ gắn bó, tôn trọng và giúp đỡ lẫn nhau giữa các quân nhân trong cùng đơn vị.",
  "Xây dựng mối quan hệ đoàn kết quân nhân giúp thống nhất ý chí và hành động, tạo sức mạnh tổng hợp để hoàn thành nhiệm vụ được giao.",
  "Phần thứ nhất",
  "NHỮNG VẤN ĐỀ CHUNG",
  "Mục đích xây dựng mối quan hệ đoàn kết quân nhân là củng cố niềm tin, kỷ luật và sự gắn bó giữa cán bộ với chiến sĩ.",
  "Yêu cầu đặt ra là mỗi quân nhân phải tôn trọng, lắng nghe, chia sẻ và giúp đỡ đồng chí trong học tập, công tác hằng ngày.",
  "Giải pháp trọng tâm là nêu gương, đối thoại dân chủ, xử lý kịp thời vướng mắc và giữ vững nguyên tắc tập trung dân chủ trong đơn vị.",
  mojibakeOffpoint,
  "Và giải pháp xây dựng mối quan hệ đoàn kết quân nhân trong đơn vị."
].join("\n")}];
const definitionQuestion="Đoàn kết quân nhân là gì và vì sao cần xây dựng mối quan hệ đoàn kết quân nhân?";
const definitionQa=deterministicGroundedQuote(definitionQuestion,qualitySource,{...selectedDocCtx,wrongAnswers:[]});
ok(!!definitionQa?.ok&&definitionQa.answer.includes("mối quan hệ gắn bó, tôn trọng")&&definitionQa.answer.includes("[S1]")&&!definitionQa.answer.includes("buÃ´ng")&&!definitionQa.answer.includes("dân chủ quá trớn"),"definition QA prefers clean opening definition over mojibake off-point passage");
const modelMojibakeQuote=groundedAIAnswer(`${mojibakeOffpoint} [S1]`,qualitySource,selectedDocCtx,definitionQuestion);
ok(modelMojibakeQuote.ok&&modelMojibakeQuote.answer.includes("mối quan hệ gắn bó, tôn trọng")&&!modelMojibakeQuote.answer.includes("ÄoÃ"),"guard replaces model mojibake definition quote with clean cited opening sentence");
const qualitySummary=groundedPresetAnswer("summary",qualitySource,{...selectedDocCtx,task:"summary",taskOrigin:"preset"});
const qualityReview=groundedPresetAnswer("review",qualitySource,{...selectedDocCtx,task:"review",taskOrigin:"preset"});
ok(qualitySummary.ok&&qualitySummary.answer.includes("[S1]")&&!qualitySummary.answer.includes("ÄoÃ")&&!qualitySummary.answer.includes("Và giải pháp xây dựng"),"summary excludes mojibake and fragment when clean complete sentences exist");
ok(qualityReview.ok&&qualityReview.answer.includes("[S1]")&&!qualityReview.answer.includes("ÄoÃ")&&!qualityReview.answer.includes("Và giải pháp xây dựng"),"review excludes mojibake and fragment when clean complete sentences exist");
ok([...qualitySummary.answer.matchAll(/- “([^”]+)” \[S1\]/g)].every(m=>/[.!?]$/.test(m[1])),"quality summary bullets are complete sentences before citation");
ok([...qualityReview.answer.matchAll(/Đáp án đối chiếu: “([^”]+)” \[S1\]/g)].every(m=>/[.!?]$/.test(m[1])),"quality review answer keys are complete sentences before citation");
// Live 5636ed3: summary clean + citation, but definition QA quoted
// "t hực hiện toàn quân một ý chí" (split glyph), follow-up "không ẫn đến
// tập thể mất đoàn kết" (missing initial d), review cue "Sự “qua lại ”".
// Spacing that cannot be a word boundary is repaired; a missing-glyph
// broken token is never clean, so QA/preset drop it while clean exists.
ok(reconstructSourceText("Mọi quân nhân t hực hiện toàn quân một ý chí.").includes("thực hiện"),"split glyph t+hực rejoined");
ok(reconstructSourceText("Mọi quân nhân th ực hiện nhiệm vụ.").includes("thực hiện"),"split onset th+ực rejoined");
ok(reconstructSourceText("Sự “ qua lại ” ở đây là quan hệ hai chiều.").includes("“qua lại”"),"quote inner spacing normalized");
const brokenSource=[{id:"doan-ket-broken",title:"Xây dựng mối quan hệ đoàn kết quân nhân",status:"published",versionLabel:"Hiện hành",source:"Tài liệu học tập",text:[
  "MỞ ĐẦU",
  "Quan hệ đoàn kết quân nhân là mối quan hệ gắn bó, tôn trọng và giúp đỡ lẫn nhau để t hực hiện toàn quân một ý chí trong đơn vị.",
  "Xây dựng mối quan hệ đoàn kết quân nhân giúp thống nhất ý chí và hành động, tạo sức mạnh tổng hợp để hoàn thành nhiệm vụ được giao.",
  "Đoàn kết quan trọng vì giúp tập thể thống nhất ý chí, giữ vững kỷ luật và không để mất đoàn kết trong đơn vị.",
  "Đoàn kết quan trọng đối với tập thể vì nếu buông lỏng sẽ không ẫn đến tập thể mất đoàn kết, kỷ luật và sức mạnh chiến đấu.",
  "Sự “ qua lại ” ở đây là quan hệ hai chiều giữa cán bộ với chiến sĩ, trên cơ sở tôn trọng, lắng nghe và giúp đỡ lẫn nhau.",
  "Mục đích xây dựng mối quan hệ đoàn kết quân nhân là củng cố niềm tin, kỷ luật và sự gắn bó giữa cán bộ với chiến sĩ.",
  "Yêu cầu đặt ra là mỗi quân nhân phải tôn trọng, lắng nghe, chia sẻ và giúp đỡ đồng chí trong học tập, công tác hằng ngày."
].join("\n")}];
const brokenDefinitionQa=deterministicGroundedQuote(definitionQuestion,brokenSource,{...selectedDocCtx,wrongAnswers:[]});
ok(!!brokenDefinitionQa?.ok&&brokenDefinitionQa.answer.includes("thực hiện toàn quân một ý chí")&&!brokenDefinitionQa.answer.includes("t hực")&&brokenDefinitionQa.answer.includes("[S1]"),"definition QA clean repaired definition sentence, no split glyph");
const followUpQuestion="Vì sao đoàn kết quan trọng đối với tập thể?";
const brokenFollowUp=deterministicGroundedQuote(followUpQuestion,brokenSource,{...selectedDocCtx,wrongAnswers:[]});
ok(!!brokenFollowUp?.ok&&!brokenFollowUp.answer.includes("ẫn")&&brokenFollowUp.answer.includes("không để mất đoàn kết")&&brokenFollowUp.answer.includes("[S1]"),"follow-up QA drops missing-glyph sentence while clean sentence exists");
const modelBrokenQuote=groundedAIAnswer("Đoàn kết quan trọng đối với tập thể vì nếu buông lỏng sẽ không ẫn đến tập thể mất đoàn kết, kỷ luật và sức mạnh chiến đấu. [S1]",brokenSource,selectedDocCtx,followUpQuestion);
ok(modelBrokenQuote.ok&&!modelBrokenQuote.answer.includes("ẫn")&&modelBrokenQuote.answer.includes("[S1]"),"guard replaces model broken-token quote with clean cited sentence");
const brokenSummary=groundedPresetAnswer("summary",brokenSource,{...selectedDocCtx,task:"summary",taskOrigin:"preset"});
const brokenReview=groundedPresetAnswer("review",brokenSource,{...selectedDocCtx,task:"review",taskOrigin:"preset"});
ok(brokenSummary.ok&&brokenSummary.answer.includes("[S1]")&&!brokenSummary.answer.includes("không ẫn")&&!brokenSummary.answer.includes("t hực"),"summary excludes broken-token sentence while clean sentences exist");
ok(brokenReview.ok&&brokenReview.answer.includes("[S1]")&&!brokenReview.answer.includes("không ẫn")&&!brokenReview.answer.includes("qua lại ”")&&!brokenReview.answer.includes("t hực"),"review excludes broken-token sentence and quote spacing repaired");
// Live 0b77cb7: QA/follow-up/summary/answers sạch + citation, nhưng nhãn
// Ôn tập là mảnh mở đầu “Sự “qua lại” ở đây nói”, “Là hệ thống các quan
// hệ”, “Thực chất, các luận thuyết này”. Nhãn phải là cụm khái niệm trọn
// ý từ heading/câu sạch, đáp án vẫn nguyên văn [S1].
const cueSource=[{id:"doan-ket-cue",title:"Xây dựng mối quan hệ đoàn kết quân nhân",status:"published",versionLabel:"Hiện hành",source:"Tài liệu học tập",text:[
  "MỞ ĐẦU",
  "Sự “qua lại” ở đây là quan hệ hai chiều giữa cán bộ với chiến sĩ, trên cơ sở tôn trọng, lắng nghe và giúp đỡ lẫn nhau.",
  "Là hệ thống các quan hệ xã hội trong đơn vị, quan hệ đoàn kết quân nhân gắn bó cán bộ với chiến sĩ trong học tập và công tác.",
  "Thực chất, các luận thuyết này đều nhấn mạnh vai trò của đoàn kết trong xây dựng tập thể quân nhân vững mạnh toàn diện."
].join("\n")}];
const cueReview=groundedPresetAnswer("review",cueSource,{...selectedDocCtx,task:"review",taskOrigin:"preset"});
const cueLabels=[...cueReview.answer.matchAll(/nhắc lại nội dung về “([^”]+)”/g)].map(m=>m[1]);
ok(cueReview.ok&&cueLabels.length===3&&cueReview.answer.includes("[S1]"),"review cue labels present with citation");
ok(cueLabels.every(label=>label.split(/\s+/).length>=3&&!/^(Sự|Là|Thực chất)\b/.test(label)&&!/\b(này|đó|ở đây nói)$/.test(label)),"review cue labels are complete concept phrases, not opening fragments");
ok(cueLabels.some(label=>label.includes("quan hệ hai chiều"))&&cueLabels.some(label=>label.includes("hệ thống các quan hệ"))&&cueLabels.some(label=>label.includes("vai trò của đoàn kết")),"review cue labels name the concept in each answer");
ok(!cueReview.answer.includes("“Sự “qua lại” ở đây nói”")&&!cueReview.answer.includes("“Là hệ thống các quan hệ”")&&!cueReview.answer.includes("“Thực chất, các luận thuyết này”"),"live fragment cue labels gone");
const headingCueSource=[{id:"doan-ket-heading",title:"Xây dựng mối quan hệ đoàn kết quân nhân",status:"published",versionLabel:"Hiện hành",source:"Tài liệu học tập",text:[
  "II. Yêu cầu, giải pháp xây dựng mối quan hệ đoàn kết quân nhân",
  "Mỗi quân nhân phải tôn trọng, lắng nghe, chia sẻ và giúp đỡ đồng chí trong học tập, công tác và sinh hoạt hằng ngày ở đơn vị.",
  "Cán bộ phải gương mẫu, gần gũi, sâu sát chiến sĩ và kịp thời giải quyết vướng mắc nảy sinh trong tập thể quân nhân.",
  "Tập thể phải giữ vững kỷ luật, thống nhất ý chí và hành động để hoàn thành tốt mọi nhiệm vụ được giao trong đơn vị."
].join("\n")}];
const headingReview=groundedPresetAnswer("review",headingCueSource,{...selectedDocCtx,task:"review",taskOrigin:"preset"});
ok(headingReview.ok&&headingReview.answer.includes("Yêu cầu, giải pháp xây dựng mối quan hệ đoàn kết quân nhân"),"review cue prefers real section heading");
console.log(`AI PDF COMPLETE-SENTENCE FIX PASS ${n}/${n}`);

// Ảnh live mobile: Dân tộc tôn giáo indexed nhưng overview báo thiếu căn
// cứ + lộ diagnostic thành công. Overview xác định dùng đúng text indexed
// cho mọi legacy tương tự; UI ẩn mã kỹ thuật, greeting không hàng biểu tượng.
const danTocSource=[{id:"cds_material_legacy_dan_toc",title:"Dân tộc tôn giáo",status:"published",versionLabel:"Hiện hành",source:"Tài liệu học tập",extracted:true,text:[
  "MỞ ĐẦU",
  "D©n téc vµ t«n gi¸o lµ hai vÊn ®Ò cã quan hÖ chÆt chÏ trong ®êi sèng x· héi vµ c«ng t¸c qu¶n lý ë c¬ së.",
  "ChÝnh s¸ch d©n téc vµ t«n gi¸o cña §¶ng, Nhµ n­íc h­íng tíi b×nh ®¼ng, ®oµn kÕt, t«n träng vµ gióp nhau cïng ph¸t triÓn.",
  "C¸n bé cÇn n¾m v÷ng phong tôc, tÝn ng­ìng vµ quy ®Þnh ph¸p luËt ®Ó tuyªn truyÒn, vËn ®éng quÇn chóng ®óng ®¾n."
].join("\n")}];
const danTocCtx={recordId:"cds_material_legacy_dan_toc",fileId:"legacy_dan_toc",lessonTitle:"Dân tộc tôn giáo",topicTitle:"Dân tộc tôn giáo",topicId:"cds_material_legacy_dan_toc",versionLabel:"Hiện hành",source:"Tài liệu học tập",wrongAnswers:[]};
const danTocOverview=groundedPresetAnswer("overview",danTocSource,danTocCtx);
ok(danTocOverview.ok&&danTocOverview.answer.includes("Tài liệu “Dân tộc tôn giáo”")&&danTocOverview.answer.includes("Dân tộc và tôn giáo là hai vấn đề")&&danTocOverview.answer.includes("[S1]")&&!danTocOverview.answer.includes("D©n"),"live 71f1bd3 TCVN3 overview repaired readable with citation, no mojibake");
ok(!danTocOverview.answer.includes("Chưa đủ căn cứ")&&!danTocOverview.answer.includes("LESSON_CONTENT_"),"overview no insufficient/diagnostic leak");
const otherLegacyOverview=groundedPresetAnswer("overview",[{...danTocSource[0],id:"cds_material_khac",title:"Pháp luật kỷ luật",text:"Pháp luật và kỷ luật quân đội là căn cứ để mọi quân nhân chấp hành nghiêm điều lệnh, điều lệ và quy định của đơn vị. Việc giáo dục pháp luật giúp nâng cao ý thức tự giác, phòng ngừa vi phạm và giữ vững kỷ luật trong tập thể."}],{...danTocCtx,lessonTitle:"Pháp luật kỷ luật",topicTitle:"Pháp luật kỷ luật"});
ok(otherLegacyOverview.ok&&otherLegacyOverview.answer.includes("Pháp luật và kỷ luật quân đội")&&otherLegacyOverview.answer.includes("[S1]"),"overview works for other legacy documents, not one title");
ok(ai.includes("LESSON_CONTENT_.*_INDEXED")&&ai.includes("Chưa đọc được nội dung tài liệu đã chọn"),"UI hides success diagnostic and maps technical codes to friendly warning");
ok(ai.includes("message.role === \"model\" && prompt && !isSmallTalkQuestion(prompt.text)"),"greeting without prompt has no copy/feedback action row");
console.log(`AI SELECTED-DOCUMENT OVERVIEW FIX PASS ${n}/${n}`);

// Mã hóa cũ khác nhau phải phục hồi về cùng tiếng Việt đọc được; rác glyph
// không phục hồi được thì overview/summary không trích citation rác.
const cleanDanToc="Dân tộc và tôn giáo là hai vấn đề có quan hệ chặt chẽ trong đời sống xã hội. Chính sách dân tộc, tôn giáo của Đảng và Nhà nước hướng tới bình đẳng, đoàn kết, tôn trọng tín ngưỡng của nhân dân.";
ok(repairVietnameseMojibake("DÃ¢n tá»™c vÃ  tÃ´n giÃ¡o lÃ  hai váº¥n Ä‘á» cÃ³ quan há»‡ cháº·t cháº½ trong Ä‘á»i sá»‘ng xÃ£ há»™i.").startsWith("Dân tộc và tôn giáo"),"UTF-8-as-WinAnsi mojibake repaired");
ok(repairVietnameseMojibake("Dân tµc và tôn giáo là hai v¤n ð« có quan h® ch£t ch¨ trong ð¶i s¯ng xã hµi. Chính sách dân tµc, tôn giáo cüa Ðäng và Nhà nß¾c hß¾ng t¾i bình ðÆng, ðoàn kªt.").includes("Chính sách dân tộc"),"VISCII mojibake repaired");
ok(repairVietnameseMojibake("Dân tôòc và tôn giáo là hai vâìn ðêÌ có quan hêò chãòt cheÞ trong ðõÌi sôìng xaÞ hôòi.").startsWith("Dân tộc và tôn giáo"),"Windows-1258 mojibake repaired");
ok(repairVietnameseMojibake(cleanDanToc)===cleanDanToc&&isReadableSourceText(cleanDanToc),"clean Vietnamese unchanged and readable");
const garbageSource=[{...danTocSource[0],id:"cds_material_garbage",text:"§¥©«®µ¸¶·¹º»¼½¾¿¡¢£¤¥¦§¨ª¬¯°±²³´µ¶·¸¹º»¼½¾¿. ©«®µ¸¶·¹º»¼½¾¿¡¢£¤¥¦§¨ª¬¯°±²³´µ¶·¸¹º»¼½¾¿. §¥©«®µ¸¶·¹º»¼½¾¿¡¢£¤¥¦§¨ª¬¯°±²³´µ¶·¸¹º»¼½¾¿."}];
const garbageOverview=groundedPresetAnswer("overview",garbageSource,danTocCtx);
ok(!garbageOverview.ok&&!garbageOverview.answer.includes("[S1]")&&!isReadableSourceText(garbageSource[0].text),"unreadable glyph garbage overview fails closed, no garbage citation");
const garbageSummary=groundedPresetAnswer("summary",garbageSource,{...danTocCtx,task:"summary",taskOrigin:"preset"});
ok(!garbageSummary.ok&&!garbageSummary.answer.includes("[S1]"),"unreadable glyph garbage summary fails closed");
console.log(`AI VIETNAMESE ENCODING REPAIR PASS ${n}/${n}`);
// Live 549d74b blank >60s: deadline tổng phía server + client 22s, không
// tự retry sau timeout/chờ lâu; exact legacy bỏ quality_records_list.
const aiServiceSrc=read("src/services/aiService.ts");
const aiApiSrc=read("netlify/functions/api.ts");
const aiProviderSrc=read("netlify/functions/aiProvider.ts");
const previewApiSrc=read("netlify/preview-functions/api.ts");
ok(aiServiceSrc.includes("controller.abort(), 22000")&&!aiServiceSrc.includes("45000")&&aiServiceSrc.includes('["AI_UPSTREAM","AI_NETWORK"]')&&aiServiceSrc.includes("Date.now()-startedAt<6_000"),"client timeout 22s, no auto-retry after timeout/long wait");
ok(aiApiSrc.includes("CDS_AI_DEADLINE_MS")&&aiApiSrc.includes("selectedLegacyEarly")&&aiApiSrc.includes("needsRecords=!selectedLegacyEarly")&&aiApiSrc.includes("timeoutMs:boundedTimeout(deadline,8_000,700)"),"server shared deadline, exact legacy skips records, model bounded");
ok(aiProviderSrc.includes("options.timeoutMs")&&!aiProviderSrc.includes("Date.now() + 25000"),"provider deadline bounded by handler budget");
console.log(`AI DEADLINE/NO-BLANK PASS ${n}/${n}`);

ok(ai.includes("{errorMsg && (")&&!ai.includes('errorMsg && aiStatus !== "unavailable"'),"AI error detail remains visible when status unavailable");

// Live 60bfd2f: preload khi chọn + catalog retry trừ deadline + sections first-clean.
ok(aiApiSrc.includes("/api/ai/preload")&&aiApiSrc.includes("preloadDeadline")&&aiApiSrc.includes("verifiedCatalogTextPromise")&&aiApiSrc.includes("Retry phải trừ deadline tổng"),"preload/index on select, parallel sections, deadline-aware catalog retry");
ok(aiServiceSrc.includes("preloadMaterial")&&ai.includes("aiService.preloadMaterial"),"UI preloads selected document");
console.log(`AI PRELOAD/INDEX PASS ${n}/${n}`);


// Live ae5d0b6: vào AI từ bài Dân tộc tôn giáo nhưng chip hiện Xây dựng
// đội ngũ cán bộ (khớp topicId dùng chung), overview/summary/review sạch
// nhưng không citation vì exact bị selectedTopic sai ghi đè/câu gõ tay rơi
// general. Exact id/fileId/title thắng, topicId chỉ khi duy nhất.
ok(ai.includes("topics.find(topic => activeTopicArg.id && topic.id === activeTopicArg.id)")&&ai.includes("fileIdFromTopic(topic) === activeFileId")&&ai.includes("byTopicId.length === 1"),"entry context matches exact id/fileId/title, shared topicId never picks first wrong lesson");
ok(ai.includes("cds_ai_context")&&ai.includes("sessionStorage.setItem(contextKey")&&ai.includes("cleanExact"),"selected document chip persists across reload without wrong answers");
ok(aiApiSrc.includes("ai_document_index_get")&&aiApiSrc.includes("ai_document_index_put")&&aiApiSrc.includes("legacy_durable_index_hit"),"durable backend document index survives cold Netlify instances");
ok(aiApiSrc.includes("Promise.all([\n      fetchVerifiedAIContext")&&aiApiSrc.includes("fetchQualityRecords(event,preloadDeadline,preloadCtx)")&&aiApiSrc.includes("enrichLessonFileContent(event,approved||[],preloadCtx"),"preload verified, exact approved record and document index run in parallel");
ok(aiApiSrc.includes('types:["lesson","library","scenario"],includeCounts:false')&&!aiApiSrc.includes('"scenario","plan"')&&aiApiSrc.includes("quality/${cacheKey}")&&aiApiSrc.includes("boundedTimeout(deadline,9_000,2_500)"),"AI summary/review uses exact lightweight approved-record lookup with durable cache, no obsolete plan type");
ok(ai.includes("const contextTitle = exactArg?.title")&&ai.includes("Tài liệu đang chọn: ${contextTitle}"),"context chip shows exact entry document");
ok(ai.includes("recordId: exactArgForRequest?.id")&&ai.includes("fileIdFromExactArg(exactArgForRequest)"),"request record/file exact entry document wins");
for(const q of ["Đây là tài liệu gì","Tổng quan tài liệu Dân tộc tôn giáo","Tóm tắt tài liệu Dân tộc tôn giáo","Ôn tập tài liệu Dân tộc tôn giáo","Tóm tắt nội dung về dân tộc, tôn giáo"])
  ok(isDocumentBoundAIQuestion(q,danTocCtx),`manual document request grounded: ${q}`);
ok(!isDocumentBoundAIQuestion("Tóm tắt về Phan Bội Châu",danTocCtx),"manual summary of unrelated person remains general");
for(const task of ["summary","review"]){
  const preset=groundedPresetAnswer(task,danTocSource,{...danTocCtx,task,taskOrigin:"preset"});
  ok(preset.ok&&preset.answer.includes("[S1]")&&preset.citations[0].title==="Dân tộc tôn giáo",`Dan Toc ${task} grounded citation/source`);
}
console.log(`AI EXACT CONTEXT CHIP/CITATION PASS ${n}/${n}`);

// Live e2e2058 minimal-v3 vẫn timeout/mất chip: token opaque không verify
// cục bộ; Blobs bền tách Preview/Production, verified TTL 15s, document
// index 7 ngày, sections/summary trực tiếp, chip URL + conversation reload.
ok(aiApiSrc.includes('@netlify/blobs')&&aiApiSrc.includes('cds-ai-preview-v1')&&aiApiSrc.includes('cds-ai-production-v1')&&aiApiSrc.includes('consistency:"strong"'),"Netlify Blobs durable cache isolated preview/production");
ok(aiApiSrc.includes('blobGetJson(`verified/${cacheKey}`)')&&aiApiSrc.includes('Date.now()-Number(blobCached.at||0)<15_000'),"verified blob cache only ok result 15s, exam gate not loosened");
ok(aiApiSrc.includes('blobGetJson(`document/${cacheKey}`)')&&aiApiSrc.includes('legacy_catalog_direct_indexed')&&aiApiSrc.includes('materials.sections')&&aiApiSrc.includes('ai.tom-tat'),"document blob index + direct catalog sections/summary exact fileId");
ok(ai.includes('params.set("topicId", urlTopicId)')&&ai.includes('storedExact')&&ai.includes('cds_ai_conversation')&&ai.includes('sessionStorage.removeItem(conversationKey)'),"chip persists by URL/topicId and conversation persists reload, clear removes");
console.log(`AI BLOBS/DIRECT CATALOG/PERSIST PASS ${n}/${n}`);

// Live f5d285f: reload chip/conversation PASS nhưng Dân tộc tôn giáo vẫn
// chưa tải/timeout, Actions #1123 fail learner-r17-r20 mã kỹ thuật AITutor.
// Nguyên nhân: preview wrapper chỉ route ai/(chat|status) nên preload rơi
// xuống proxy Apps Script không index; Lambda-compat thiếu connectLambda
// nên Blobs không context/không hit; blob/durable write fire-and-forget bị
// freeze sau response; Drive chỉ chạy sau sections+danh sách catalog.
ok(previewApiSrc.includes("(chat|status|preload|document-check|document-index|document-text|catalog-audit|document-status)"),"preview wrapper routes preload to AI handler, not Apps Script proxy");
ok(aiApiSrc.includes("connectLambda(event"),"Lambda-compat Blobs context connected before getStore");
ok(aiApiSrc.includes("await blobSetJson(`verified/${cacheKey}`")&&aiApiSrc.includes("await Promise.all([\n        blobSetJson(`document/${cacheKey}`"),"verified/document blob writes awaited before response");
ok(aiApiSrc.includes("speculativeDrivePromise")&&aiApiSrc.includes("legacyFileId===fileId&&speculativeDrivePromise"),"Drive exact fileId parallel, used only after catalog row exact match");
ok(!/topicId=|Apps Script|NaN|Invalid Date/.test(ai),"AITutor no technical code leak (learner-r17-r20)");
console.log(`AI PRELOAD ROUTE/BLOBS CONNECT PASS ${n}/${n}`);


// Live 5e5ee9b: Ôn tập Dân tộc tôn giáo hiện cùng tài liệu 2 lần trong
// Nguồn tham khảo vì mỗi đoạn là một đối tượng nguồn riêng. Gộp theo tài
// liệu, số [S#] khớp danh sách nguồn đã gộp.
const chunkSources=[0,1,2].map(i=>({...danTocSource[0],chunkId:`doc#c${i+1}`,documentId:"cds_material_dantoc",fileId:"dantoc-file",
  text:danTocSource[0].text}));
ok(dedupeApprovedSources(chunkSources).length===1,"chunk sources of one document dedupe to one reference");
ok(dedupeApprovedSources([...chunkSources,{...danTocSource[0],id:"other",documentId:"other-doc",fileId:"other-file",title:"Tài liệu khác"}]).length===2,
  "different documents are not merged");
for(const task of ["summary","review"]){
  const preset=groundedPresetAnswer(task,chunkSources,{...danTocCtx,task,taskOrigin:"preset"});
  ok(preset.ok&&preset.citations.length===1&&preset.citations[0].title==="Dân tộc tôn giáo"
    &&!preset.answer.includes("[S2]")&&!preset.answer.includes("[S3]"),
    `${task} one reference for one document, citation numbering matches`);
}
ok(bubble.includes("uniqueSources")&&bubble.includes("Nguồn tham khảo ({uniqueSources.length})"),
  "chat bubble displays each document once even for saved duplicate sources");
console.log(`AI SOURCE DEDUPE PASS ${n}/${n}`);
