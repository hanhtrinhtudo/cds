import React, { useEffect, useState } from "react";
import { User, LearningTopic, TopicCategory } from "../types";
import { BookOpen, Search, Scale, ShieldAlert, MessageSquare, HelpCircle, ChevronRight, AlertCircle, Bookmark } from "lucide-react";
import { normalizeSearchText } from "../utils/display";
import { scrollAppToTop } from "../utils/scroll";
import { classifyAudienceFit, sortByAudiencePriority } from "../utils/audience";
import { educationQualityService } from "../services/educationQualityService";
import { learnerVisibleScenarios, scenarioOptions } from "../utils/cdsV2";

interface LegalCenterProps {
  user: User;
  topics: LearningTopic[];
  onNavigate: (tab: string, arg?: any) => void;
}

interface LegalScenario {
  id: string;
  title: string;
  topic: string;
  situation: string;
  question: string;
  options: string[];
  lawCitation: string;
  correctBehavior: string;
  explanation: string;
  source: string;
  versionLabel: string;
}

export default function LegalCenter({ user, topics, onNavigate }: LegalCenterProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedScenario, setSelectedScenario] = useState<LegalScenario | null>(null);
  const [scenarioChoice, setScenarioChoice] = useState("");
  const [scenarioRevealed, setScenarioRevealed] = useState(false);

  topics = topics.filter((topic, index) =>
    topic.editorialStatus === "published" &&
    topics.findIndex(item => item.id === topic.id && String((item as any).version || "") === String((topic as any).version || "")) === index);
  // Filter legal-related topics
  const legalTopics = topics.filter(t => 
    t.category === TopicCategory.LEGAL || 
    t.category === TopicCategory.PUBLIC_LEGAL ||
    t.tags.includes("Pháp luật")
  );

  // Common scenarios in military units / grassroots
  const [approvedScenarios, setApprovedScenarios] = useState<LegalScenario[]>([]);
  const [scenariosLoading, setScenariosLoading] = useState(true);
  const [scenariosError, setScenariosError] = useState(false);
  const [scenariosReload, setScenariosReload] = useState(0);
  useEffect(() => {
    let active = true; setScenariosLoading(true);
    educationQualityService.loadRemoteRecords()
      .then(records => {
        if (!active) return;
        const seen = new Set<string>();
        setApprovedScenarios(learnerVisibleScenarios(records as any[])
          .filter(r => { const k = String(r.payload.title).trim().toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
          .map(r => ({ id: r.id, title: r.payload.title, topic: r.payload.topic || "",
            situation: r.payload.context, question: r.payload.question, options: scenarioOptions(r),
            lawCitation: r.payload.basis, correctBehavior: r.payload.guidance,
            explanation: r.payload.explanation, source: r.payload.source, versionLabel: r.payload.versionLabel })));
        setScenariosError(false);
      })
      .catch(() => { if (active) setScenariosError(true); })
      .finally(() => { if (active) setScenariosLoading(false); });
    return () => { active = false; };
  }, [scenariosReload]);

  const needle = normalizeSearchText(searchQuery);
  const filteredTopics = sortByAudiencePriority(
    legalTopics.filter(t =>
      !needle || normalizeSearchText(`${t.title} ${t.description} ${t.category} ${t.tags.join(" ")}`).includes(needle)
    ),
    topic => classifyAudienceFit(topic.title, topic.description, topic.category, topic.tags, topic.objective, topic.content)
  );
  const filteredScenarios = sortByAudiencePriority(
    approvedScenarios.filter(scenario =>
      !needle || normalizeSearchText(`${scenario.title} ${scenario.situation} ${scenario.question} ${scenario.lawCitation}`).includes(needle)
    ),
    scenario => classifyAudienceFit(scenario.title, scenario.situation, scenario.question, scenario.lawCitation)
  );

  return (
    <div className="space-y-4" id="legal-center-tab-content">
      
      <header>
        <h2 className="text-2xl font-bold text-[var(--app-color-text-primary)]">Pháp luật</h2>
        <p className="mt-1 text-sm text-[var(--app-color-text-muted)]">Chuyên đề, tình huống và văn bản.</p>
        <p className="mt-1 text-[13px] text-[var(--app-color-text-muted)]">Đối chiếu văn bản chính thức trước khi áp dụng.</p>
      </header>
      <div className="relative">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-[var(--app-color-text-muted)]">
            <Search size={14} />
          </span>
          <input
            type="search"
            aria-label="Tìm kiếm văn bản và tình huống pháp luật"
            placeholder="Tìm chuyên đề hoặc tình huống"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="min-h-11 w-full rounded-[10px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] py-2.5 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--app-color-brand-primary)]"
          />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1" role="status" aria-live="polite">
        {searchQuery.trim() && <button type="button" onClick={() => { setSearchQuery(""); setSelectedScenario(null); }} className="min-h-11 px-2 text-xs font-extrabold text-[var(--app-color-brand-primary)] hover:underline">Xóa tìm kiếm</button>}
      </div>

      {/* Embedded interactive accordion detail */}
      {selectedScenario && (
        <div className="motion-fade-in space-y-3 rounded-[var(--app-radius-card)] border border-blue-100 bg-blue-50/75 p-4 app-shadow-low" id="scenario-detail-box">
          <div className="flex items-start justify-between gap-2 border-b border-blue-100 pb-2">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="text-blue-700 shrink-0" size={16} />
              <h3 className="text-xs font-extrabold text-blue-900 line-clamp-3">{selectedScenario.title}</h3>
            </div>
            <button type="button"
              onClick={() => { setSelectedScenario(null); scrollAppToTop(); }}
              className="text-caption font-extrabold uppercase text-blue-800 hover:text-blue-950 p-1"
            >
              Đóng
            </button>
          </div>

          <div className="space-y-3 text-xs text-[var(--app-color-text-secondary)]">
            <div>
              <p className="text-caption font-extrabold uppercase tracking-wider text-[var(--app-color-text-muted)]">Tình huống thực tế</p>
              <p className="mt-1 bg-white p-3 rounded-2xl border border-[var(--app-color-divider)] leading-relaxed text-[var(--app-color-text-secondary)] font-medium">
                {selectedScenario.situation}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2 lg:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3">
              <span className="text-caption font-extrabold uppercase tracking-wider text-[var(--app-color-text-muted)]">Câu hỏi pháp lý</span>
              <p className="font-bold text-[var(--app-color-text-primary)] bg-white/60 p-2.5 rounded-xl border border-[var(--app-color-divider)]">
                {selectedScenario.question}
              </p>
            </div>

            <p className="rounded-xl bg-amber-50 p-3 font-semibold">Bài tập tình huống tự luyện, không phải thi thử hay kiểm tra chính thức và không ghi điểm chính thức. Chủ đề: {selectedScenario.topic} · Nguồn: {selectedScenario.source} · Phiên bản {selectedScenario.versionLabel}.</p>
            <div className="space-y-2" role="radiogroup" aria-label="Phương án xử lý">
              {selectedScenario.options.map((option, index) => (
                <label key={index} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border bg-white p-3">
                  <input type="radio" name="legal-scenario-option" checked={scenarioChoice === option}
                    onChange={() => { setScenarioChoice(option); setScenarioRevealed(false); }} />
                  <span>{option}</span>
                </label>
              ))}
            </div>
            <button type="button" disabled={!scenarioChoice} onClick={() => setScenarioRevealed(true)}
              className="min-h-11 w-full rounded-xl bg-[var(--app-color-brand-primary)] px-4 font-extrabold text-white disabled:opacity-50">
              Xem hướng xử lý và giải thích
            </button>
            {scenarioRevealed && (
            <div className="space-y-1.5">
              <p className="text-caption font-extrabold uppercase tracking-wider text-[var(--app-color-text-muted)]">
                Căn cứ áp dụng: {selectedScenario.lawCitation}
              </p>
              <div className="bg-white p-3.5 rounded-2xl border border-blue-100/50 leading-relaxed">
                <p className="font-bold text-[var(--app-color-brand-primary)] text-body-s mb-1">Hướng xử lý:</p>
                <p className="text-[var(--app-color-text-secondary)] font-medium text-body-s">{selectedScenario.correctBehavior}</p>
                <p className="mt-2 text-[var(--app-color-text-secondary)] font-medium text-body-s"><strong>Giải thích:</strong> {selectedScenario.explanation}</p>
              </div>
            </div>
            )}

            {/* AI Call to Action Trigger */}
            <div className="flex flex-col gap-2 pt-1.5">
              <button type="button"
                onClick={() => onNavigate("aitutor", {
                  title: selectedScenario.title, topicTitle: selectedScenario.topic,
                  versionLabel: selectedScenario.versionLabel, source: selectedScenario.source,
                  questionText: selectedScenario.question, chosenAnswer: scenarioChoice,
                  correctAnswer: scenarioRevealed ? selectedScenario.correctBehavior : "",
                  explanation: scenarioRevealed ? selectedScenario.explanation : "",
                  description: selectedScenario.situation
                })}
                className="w-full py-3 px-4 bg-[var(--app-color-brand-primary)] hover:bg-[var(--app-color-brand-primary-dark)] text-white font-extrabold text-xs rounded-xl transition app-shadow-low flex items-center justify-center gap-1.5 cursor-pointer min-h-[44px]"
              >
                <MessageSquare size={13} />
                <span>Hỏi AI</span>
              </button>
              
              <button type="button"
                onClick={() => onNavigate("quiz")}
                className="w-full py-2.5 px-4 bg-white hover:bg-slate-50 text-[var(--app-color-text-secondary)] border border-[var(--app-color-border)] font-bold text-xs rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer min-h-11"
              >
                <HelpCircle size={13} />
                <span>Luyện tập</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Scenario-Based Learning List */}
      <div className="space-y-2">
        <h3 className="text-base font-extrabold text-[var(--app-color-text-primary)] flex items-center gap-1.5">
          <ShieldAlert size={14} className="text-blue-800" />
          <span>Tình huống</span>
        </h3>

        <div className="pixel-surface space-y-2 p-3.5">

          <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            {filteredScenarios.map(sc => (
              <button type="button"
                key={sc.id}
                onClick={() => { setSelectedScenario(sc); setScenarioChoice(""); setScenarioRevealed(false); scrollAppToTop(); }}
                className={`w-full p-3.5 rounded-2xl text-left text-xs transition border cursor-pointer min-h-[50px] flex items-center justify-between gap-2 active:scale-98 ${
                  selectedScenario?.id === sc.id
                    ? "bg-blue-50 border-blue-300 text-blue-950 font-bold app-shadow-low"
                    : "bg-slate-50 border-[var(--app-color-divider)] text-[var(--app-color-text-secondary)] hover:bg-slate-100/50"
                }`}
              >
                <span className="leading-snug pr-2">{sc.title}</span>
                <ChevronRight size={14} className="text-[var(--app-color-text-muted)] shrink-0" />
              </button>
            ))}
          </div>
          {scenariosLoading && <p role="status" className="rounded-[10px] bg-[var(--app-color-section)] p-3 text-center text-xs font-semibold text-[var(--app-color-text-muted)]">Đang tải tình huống đã công bố…</p>}
          {!scenariosLoading && scenariosError && <p role="alert" className="rounded-[10px] bg-amber-50 p-3 text-center text-xs font-semibold text-amber-950">Chưa tải được tình huống. Đây là lỗi tải, không phải chưa có tình huống. <button type="button" onClick={() => setScenariosReload(key => key + 1)} className="ml-2 min-h-11 rounded-[9px] border bg-white px-3 font-extrabold">Tải lại</button></p>}
          {!scenariosLoading && !scenariosError && filteredScenarios.length === 0 && <p className="rounded-[10px] bg-[var(--app-color-section)] p-3 text-center text-xs font-semibold text-[var(--app-color-text-muted)]">{searchQuery.trim() ? "Chưa có tình huống phù hợp với tìm kiếm." : "Chưa có tình huống đã phát hành đủ chủ đề, phương án, giải thích, căn cứ, nguồn và phiên bản."}</p>}
        </div>
      </div>

      <section className="pixel-surface flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between" aria-label="Tra cứu văn bản chính thức">
        <h3 className="text-base font-extrabold text-[var(--app-color-text-primary)]">Văn bản chính thức</h3>
        <button type="button" onClick={() => onNavigate("news", { category: "Tra cứu văn bản chính sách" })} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-[10px] bg-[var(--app-color-brand-primary)] px-4 text-xs font-extrabold text-white hover:bg-[var(--app-color-brand-primary-dark)]">
          Tra cứu văn bản <ChevronRight size={15} />
        </button>
      </section>

      {/* Legal topics */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-base font-extrabold text-[var(--app-color-text-primary)]">Chuyên đề</h3>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filteredTopics.map(t => (
            <button
              type="button"
              key={t.id}
              onClick={() => onNavigate("learning", t)}
              className="pixel-surface flex min-h-11 cursor-pointer flex-col justify-between p-4 text-left transition hover:border-blue-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)]"
            >
              <div className="space-y-1.5">
                <h4 className="text-sm font-bold text-[var(--app-color-text-primary)] leading-snug line-clamp-3">
                  {t.title}
                </h4>
                <p className="text-caption text-[var(--app-color-text-muted)] line-clamp-2 leading-relaxed font-medium">
                  {t.description || t.category}
                </p>
              </div>

              <span className="mt-3 inline-flex items-center gap-0.5 text-sm font-bold text-[var(--app-color-brand-primary)]">Mở bài <ChevronRight size={14} /></span>
            </button>
          ))}
        </div>
        {filteredTopics.length === 0 && <div className="pixel-surface p-5 text-center"><p className="text-xs font-bold text-[var(--app-color-text-secondary)]">Chưa có chuyên đề pháp luật phù hợp.</p><button type="button" onClick={() => setSearchQuery("")} className="mt-2 min-h-11 rounded-[10px] bg-[var(--app-color-brand-primary)] px-4 text-xs font-extrabold text-white">Xem tất cả chuyên đề</button></div>}
      </div>

    </div>
  );
}
