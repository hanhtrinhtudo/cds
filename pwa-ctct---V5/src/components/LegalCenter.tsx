import React, { useState } from "react";
import { User, LearningTopic, TopicCategory } from "../types";
import { BookOpen, Search, Scale, ShieldAlert, MessageSquare, HelpCircle, ChevronRight, AlertCircle, Bookmark } from "lucide-react";
import { normalizeSearchText } from "../utils/display";
import { scrollAppToTop } from "../utils/scroll";
import { AUDIENCE_FIT_LABELS, classifyAudienceFit, sortByAudiencePriority, SOURCE_DATA_LABEL } from "../utils/audience";

interface LegalCenterProps {
  user: User;
  topics: LearningTopic[];
  onNavigate: (tab: string, arg?: any) => void;
}

interface LegalScenario {
  id: string;
  title: string;
  situation: string;
  question: string;
  lawCitation: string;
  correctBehavior: string;
}

export default function LegalCenter({ user, topics, onNavigate }: LegalCenterProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedScenario, setSelectedScenario] = useState<LegalScenario | null>(null);

  // Filter legal-related topics
  const legalTopics = topics.filter(t => 
    t.category === TopicCategory.LEGAL || 
    t.category === TopicCategory.PUBLIC_LEGAL ||
    t.tags.includes("Pháp luật")
  );

  // Common scenarios in military units / grassroots
  const mockScenarios: LegalScenario[] = [
    {
      id: "sc1",
      title: "Tạm hoãn nghĩa vụ quân sự khi đang học Đại học?",
      situation: "Anh Lê Văn Hải nhận được giấy gọi sơ tuyển nghĩa vụ quân sự ở quê nhà. Anh Hải hiện đang học năm thứ 2 hệ đại học chính quy của một trường Đại học tại Hà Nội và muốn tạm hoãn thực hiện nghĩa vụ quân sự để tập trung học tập.",
      question: "Trường hợp của anh Hải xử lý như thế nào theo đúng pháp luật?",
      lawCitation: "Khoản 1 Điều 41 Luật Nghĩa vụ quân sự năm 2015.",
      correctBehavior: "Anh Hải được quyền tạm hoãn gọi nhập ngũ trong thời bình do đang học tập tại cơ sở giáo dục đại học chính quy. Tuy nhiên, anh Hải KHÔNG ĐƯỢC tự ý bỏ qua lệnh khám sức khỏe sơ tuyển. Anh Hải cần xin giấy xác nhận sinh viên của nhà trường và nộp về Ban Chỉ huy Quân sự cấp xã ở quê nhà để hoàn thành hồ sơ xin tạm hoãn theo đúng thủ tục hành chính."
    },
    {
      id: "sc2",
      title: "Hành vi cản trở người khác thực hiện nghĩa vụ quân sự?",
      situation: "Bà Nguyễn Thị M có con trai trong độ tuổi gọi nhập ngũ đã nhận lệnh gọi. Vì thương con và sợ con đi vất vả, bà M đã chủ động giấu lệnh gọi nhập ngũ của con, khóa cửa phòng không cho con đi tham gia tập trung tuyển quân theo thời gian quy định.",
      question: "Hành vi của bà M vi phạm điều khoản nào và có bị xử lý hình sự hay không?",
      lawCitation: "Nghị định 37/2022/NĐ-CP và Điều 332 Bộ luật Hình sự.",
      correctBehavior: "Hành vi của bà M là hành vi cản trở việc thực hiện nghĩa vụ quân sự. Theo Nghị định 37/2022/NĐ-CP, hành vi cản trở công dân thực hiện nghĩa vụ quân sự có thể bị phạt hành chính từ 8.000.000đ đến 10.000.000đ. Nếu gây hậu quả nghiêm trọng hoặc đã bị xử lý hành chính mà còn tái phạm thì có thể bị truy cứu trách nhiệm hình sự về tội cản trở thực hiện nghĩa vụ quân sự."
    },
    {
      id: "sc3",
      title: "Quyền lợi trợ cấp của Dân quân tự vệ khi huấn luyện?",
      situation: "Anh Trịnh Văn Ba là dân quân tại chỗ thôn Tân Sỏi. Anh được triệu tập tham gia tuần tra giữ gìn trật tự và huấn luyện quân sự tập trung 15 ngày tại xã. Anh Ba băn khoăn về quyền lợi kinh tế của gia đình trong những ngày anh không đi làm nương rẫy được.",
      question: "Quyền lợi kinh tế của anh Ba được luật dân quân tự vệ bảo vệ thế nào?",
      lawCitation: "Điều 34 Luật Dân quân tự vệ năm 2019.",
      correctBehavior: "Khi được điều động làm nhiệm vụ huấn luyện, tuần tra, anh Ba sẽ được hưởng trợ cấp ngày công lao động (mức trợ cấp do UBND cấp tỉnh trình HĐND cùng cấp quyết định, nhưng không thấp hơn hệ số 0,08 mức lương cơ sở cho một ngày công). Đồng thời, anh được bảo đảm tiền ăn tương đương chế độ tiền ăn của chiến sĩ bộ binh, và được thanh toán chi phí đi lại nếu làm nhiệm vụ cách xa nơi cư trú."
    }
  ];

  const needle = normalizeSearchText(searchQuery);
  const filteredTopics = sortByAudiencePriority(
    legalTopics.filter(t =>
      !needle || normalizeSearchText(`${t.title} ${t.description} ${t.category} ${t.tags.join(" ")}`).includes(needle)
    ),
    topic => classifyAudienceFit(topic.title, topic.description, topic.category, topic.tags, topic.objective, topic.content)
  );
  const filteredScenarios = sortByAudiencePriority(
    mockScenarios.filter(scenario =>
      !needle || normalizeSearchText(`${scenario.title} ${scenario.situation} ${scenario.question} ${scenario.lawCitation}`).includes(needle)
    ),
    scenario => classifyAudienceFit(scenario.title, scenario.situation, scenario.question, scenario.lawCitation)
  );

  return (
    <div className="space-y-4" id="legal-center-tab-content">
      
      <header>
        <h2 className="text-2xl font-bold text-[var(--app-color-text-primary)]">Pháp luật</h2>
        <p className="mt-1 text-sm text-[var(--app-color-text-muted)]">Ưu tiên pháp luật dân quân tự vệ, Ban CHQS xã và quốc phòng địa phương.</p>
        <p className="mt-1 text-[13px] text-[var(--app-color-text-muted)]">{SOURCE_DATA_LABEL}; tình huống/văn bản cần đối chiếu nguồn chính thức trước khi áp dụng.</p>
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
              <h4 className="text-xs font-extrabold text-blue-900 line-clamp-3">{selectedScenario.title}</h4>
            </div>
            <button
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

            <div className="space-y-1.5">
              <p className="text-caption font-extrabold uppercase tracking-wider text-[var(--app-color-text-muted)] flex items-center gap-1">
                <span>Căn cứ áp dụng chính thức</span>
                <span className="px-1.5 py-0.5 bg-blue-100 text-blue-900 font-extrabold rounded text-caption">
                  {selectedScenario.lawCitation}
                </span>
              </p>
              <div className="bg-white p-3.5 rounded-2xl border border-blue-100/50 leading-relaxed">
                <p className="font-bold text-[var(--app-color-brand-primary)] text-body-s mb-1">Cách giải quyết thấu lý đạt tình:</p>
                <p className="text-[var(--app-color-text-secondary)] font-medium text-body-s">{selectedScenario.correctBehavior}</p>
              </div>
            </div>

            {/* AI Call to Action Trigger */}
            <div className="flex flex-col gap-2 pt-1.5">
              <button
                onClick={() => onNavigate("aitutor", {
                  title: `Tình huống: ${selectedScenario.title}`,
                  category: TopicCategory.LEGAL,
                  description: selectedScenario.situation
                })}
                className="w-full py-3 px-4 bg-[var(--app-color-brand-primary)] hover:bg-[var(--app-color-brand-primary-dark)] text-white font-extrabold text-xs rounded-xl transition app-shadow-low flex items-center justify-center gap-1.5 cursor-pointer min-h-[44px]"
              >
                <MessageSquare size={13} />
                <span>Hỏi AI</span>
              </button>
              
              <button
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
              <button
                key={sc.id}
                onClick={() => { setSelectedScenario(sc); scrollAppToTop(); }}
                className={`w-full p-3.5 rounded-2xl text-left text-xs transition border cursor-pointer min-h-[50px] flex items-center justify-between gap-2 active:scale-98 ${
                  selectedScenario?.id === sc.id
                    ? "bg-blue-50 border-blue-300 text-blue-950 font-bold app-shadow-low"
                    : "bg-slate-50 border-[var(--app-color-divider)] text-[var(--app-color-text-secondary)] hover:bg-slate-100/50"
                }`}
              >
                <span className="leading-snug pr-2"><span className="mb-1 block text-[13px] font-bold text-[var(--app-color-text-muted)]">{AUDIENCE_FIT_LABELS[classifyAudienceFit(sc.title, sc.situation, sc.question, sc.lawCitation)]}</span>{sc.title}</span>
                <ChevronRight size={14} className="text-[var(--app-color-text-muted)] shrink-0" />
              </button>
            ))}
          </div>
          {filteredScenarios.length === 0 && <p className="rounded-[10px] bg-[var(--app-color-section)] p-3 text-center text-xs font-semibold text-[var(--app-color-text-muted)]">Chưa có tình huống phù hợp với từ khóa. Đồng chí thử từ khóa ngắn hơn hoặc xóa tìm kiếm.</p>}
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
                  {AUDIENCE_FIT_LABELS[classifyAudienceFit(t.title, t.description, t.category, t.tags, t.objective, t.content)]}{t.description ? ` · ${t.description}` : ""}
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
