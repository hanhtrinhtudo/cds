import React, { useEffect, useMemo, useState } from "react";
import { News } from "../types";
import { ArrowLeft, Calendar, ExternalLink, FileText, Share2, Sparkles, User } from "lucide-react";
import { AppsScriptNews, dedupeNews, dedupePolicyDocs, filterPoliticalNews, filterRelevantNews, filterTodayNews, isNewsSourceUnavailable, NEWS_UNAVAILABLE_MESSAGE, newsService, PolicyDoc } from "../services/newsService";
import { cleanNewsText, formatViDate, formatViDateTime, formatViDateTimeSaigon, friendlySourceName, normalizeSearchText, parseDisplayDateTime } from "../utils/display";
import { scrollAppToTop } from "../utils/scroll";
import { AppContainer, AppPage, AppStack } from "./layout";
import { getNewsImageUrl, NEWS_IMAGE_FALLBACK_URL } from "../utils/newsImage";
import { saigonDateKey, sortNewsByPublishedAtDesc } from "../utils/newsRelevance";
import { sortPolicyDocsByDateDesc } from "../utils/policyDoc";

interface NewsCenterProps {
  news: News[];
  activeNewsArg: News | null;
  onClearNewsArg: () => void;
  onNavigate: (tab: string, arg?: any) => void;
}

const categories = [
  "Tin theo thời gian",
  "Tin trong ngày",
  "Tin chính trị ĐCSVN",
  "Chính sách mới",
  "Tra cứu văn bản chính sách"
] as const;

function NewsImage({ src, alt, className, label = "Tin tức và chính sách" }: { src?: string; alt: string; className: string; label?: string }) {
  const [failedSrc, setFailedSrc] = useState("");
  const resolvedSrc = src || NEWS_IMAGE_FALLBACK_URL;
  // Ảnh nguồn lỗi thì thay bằng ảnh dự phòng của ứng dụng; ảnh dự phòng cũng
  // lỗi mới hiện khối màu có nhãn, không để khung ảnh trống.
  if (failedSrc === resolvedSrc && resolvedSrc !== NEWS_IMAGE_FALLBACK_URL) {
    return <NewsImage src={NEWS_IMAGE_FALLBACK_URL} alt={alt} className={className} label={label} />;
  }
  if (failedSrc === resolvedSrc) {
    return (
      <div className={`${className} flex items-end bg-gradient-to-br from-red-700 via-red-900 to-red-950 p-4 text-white`} role="img" aria-label={label}>
        <span className="text-sm font-bold">{label}</span>
      </div>
    );
  }
  return (
    <img
      src={resolvedSrc}
      alt={alt}
      className={`${className} object-cover object-center`}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(resolvedSrc)}
    />
  );
}

/** Cảnh báo dữ liệu đã lưu: ghi rõ thời điểm kiểm tra và yêu cầu đối chiếu. */
function StaleDataNotice({ kind, checkedAt }: { kind: "news" | "policy"; checkedAt: Date }) {
  return (
    <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-body-s font-semibold leading-relaxed text-amber-950">
      <strong>Chưa cập nhật được {kind === "news" ? "tin mới" : "văn bản mới"} từ nguồn trực tuyến</strong>
      {" "}(kiểm tra lúc {formatViDateTime(checkedAt.toISOString())}). Đang hiển thị dữ liệu đã lưu trong hệ thống,
      nội dung có thể đã cũ; đồng chí đối chiếu nguồn và ngày đăng/ban hành ghi trên từng mục
      {kind === "policy" ? ", mở văn bản chính thức trước khi áp dụng" : " trước khi sử dụng"}.
    </div>
  );
}

export default function NewsCenter({ news, activeNewsArg, onClearNewsArg, onNavigate }: NewsCenterProps) {
  const [selectedNews, setSelectedNews] = useState<AppsScriptNews | null>(activeNewsArg as AppsScriptNews | null);
  const [newsCategory, setNewsCategory] = useState<(typeof categories)[number]>("Tin theo thời gian");
  const [onlineNews, setOnlineNews] = useState<AppsScriptNews[]>(news as AppsScriptNews[]);
  const [loading, setLoading] = useState(() => news.length === 0);
  // Thời điểm phát hiện phải dùng dữ liệu đã lưu; null nghĩa là dữ liệu trực tuyến.
  const [newsStaleAt, setNewsStaleAt] = useState<Date | null>(null);
  const [policyStaleAt, setPolicyStaleAt] = useState<Date | null>(null);
  const [newsLoadError, setNewsLoadError] = useState("");
  const [policyLoadError, setPolicyLoadError] = useState("");
  const [q, setQ] = useState("");
  const [type, setType] = useState("all");
  const [range, setRange] = useState("all");
  const [limit, setLimit] = useState(20);
  const [policyDocs, setPolicyDocs] = useState<PolicyDoc[]>([]);
  const [lastPolicySearchKey, setLastPolicySearchKey] = useState("");
  const [policyLoading, setPolicyLoading] = useState(false);
  const [newsQuery, setNewsQuery] = useState("");

  useEffect(() => {
    if (!activeNewsArg) return;
    const requestedCategory = (activeNewsArg as AppsScriptNews & { category?: string }).category;
    if (requestedCategory === "Tra cứu văn bản chính sách") {
      setSelectedNews(null);
      setNewsCategory("Tra cứu văn bản chính sách");
      onClearNewsArg();
      scrollAppToTop();
      return;
    }
    setSelectedNews(activeNewsArg as AppsScriptNews);
    scrollAppToTop();
  }, [activeNewsArg, onClearNewsArg]);

  useEffect(() => {
    if (news.length) setOnlineNews(dedupeNews(news as AppsScriptNews[]));
  }, [news]);

  useEffect(() => {
    let active = true;
    if (news.length) return () => { active = false; };
    setLoading(true);
    newsService.getLatestNews()
      .then(items => {
        if (!active) return;
        setOnlineNews(dedupeNews(items));
        setNewsStaleAt(newsService.wasFallbackUsed() ? new Date() : null);
        setNewsLoadError("");
      })
      .catch(error => {
        if (!active) return;
        setNewsLoadError(isNewsSourceUnavailable(error)
          ? NEWS_UNAVAILABLE_MESSAGE
          : "Chưa tải được tin tức. Đồng chí kiểm tra kết nối rồi thử lại.");
      })
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, []);

  const loadCategory = async (category: (typeof categories)[number]) => {
    setNewsCategory(category);
    setSelectedNews(null);
    scrollAppToTop();
    if (category === "Tra cứu văn bản chính sách") {
      // Chưa có kết quả thì đang tìm ngay từ khung hình đầu, không hiện
      // trạng thái trống trước khi effect tra cứu kịp chạy.
      if (policyDocs.length === 0 && newsCategory !== "Tra cứu văn bản chính sách") setPolicyLoading(true);
      return;
    }
    // Không giữ tin chuyên mục trước dưới tên chuyên mục mới khi đang tải.
    setOnlineNews([]);
    setLoading(true);
    try {
      let items: AppsScriptNews[];
      let usedFallback = false;
      if (category === "Tin trong ngày") {
        // Hôm nay theo Asia/Saigon, gộp mọi nguồn đã phê duyệt — không
        // cố định một nguồn và không để tin ngày cũ mang nhãn hôm nay.
        items = await newsService.getTodayNews();
        usedFallback = newsService.wasFallbackUsed();
      } else if (category === "Chính sách mới") {
        items = await newsService.getNewsBySource("chinhphu");
        usedFallback = newsService.wasFallbackUsed();
      } else if (category === "Tin chính trị ĐCSVN") {
        // Một yêu cầu Nhân Dân, lọc nội dung chính trị thật ở cả máy
        // chủ TEST lẫn tại đây; tin chung của cùng nguồn bị loại.
        items = await newsService.getPoliticalNews();
        usedFallback = newsService.wasFallbackUsed();
      } else {
        items = await newsService.getLatestNews();
        usedFallback = newsService.wasFallbackUsed();
      }
      setOnlineNews(dedupeNews(items));
      setNewsStaleAt(usedFallback ? new Date() : null);
      setNewsLoadError("");
    } catch (error) {
      // Không giữ tin của chuyên mục trước dưới tên chuyên mục mới.
      setOnlineNews([]);
      setNewsStaleAt(null);
      setNewsLoadError(isNewsSourceUnavailable(error)
        ? NEWS_UNAVAILABLE_MESSAGE
        : "Chưa tải được tin trong chuyên mục này. Đồng chí kiểm tra kết nối rồi thử lại.");
    } finally {
      setLoading(false);
    }
  };

  const searchPolicy = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setPolicyLoading(true);
    try {
      const docs = await newsService.getPolicyDocs({ q, type, range, limit });
      setPolicyDocs(docs);
      setLastPolicySearchKey(JSON.stringify({ q, type, range, limit }));
      setPolicyStaleAt(newsService.wasFallbackUsed() ? new Date() : null);
      setPolicyLoadError("");
    } catch (error) {
      // Giữ kết quả lần tìm trước nhưng phải nói rõ đó là dữ liệu cũ.
      if (policyDocs.length > 0) setPolicyStaleAt(new Date());
      setPolicyLoadError(
        isNewsSourceUnavailable(error)
          ? NEWS_UNAVAILABLE_MESSAGE
          : policyDocs.length > 0
            ? "Chưa cập nhật được văn bản mới; đang hiển thị kết quả của lần tìm trước, có thể đã cũ."
            : "Chưa tải được văn bản chính sách. Đồng chí kiểm tra kết nối rồi thử lại."
      );
    } finally {
      setPolicyLoading(false);
    }
  };

  useEffect(() => {
    if (newsCategory === "Tra cứu văn bản chính sách" && policyDocs.length === 0) void searchPolicy();
    // The initial policy query runs only when the search tab is first opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newsCategory]);

  const displayedNews = useMemo(
    () => {
      const valid = dedupeNews(onlineNews).filter(item =>
        String(item.title || "").trim() && String(item.source || "").trim() &&
        parseDisplayDateTime(item.publishedAt) !== null);
      // Chặn tại màn hình: dữ liệu từ App/bộ nhớ đệm cũng phải đúng
      // chuyên mục đang mở, không chỉ dữ liệu vừa tải theo chuyên mục.
      const inCategory = newsCategory === "Tin trong ngày"
        ? filterTodayNews(valid)
        : newsCategory === "Tin chính trị ĐCSVN"
          ? filterPoliticalNews(valid)
          : filterRelevantNews(valid);
      const relevant = sortNewsByPublishedAtDesc(inCategory);
      const needle = normalizeSearchText(newsQuery);
      return needle
        ? relevant.filter(item => normalizeSearchText(`${item.title} ${item.summary || ""} ${item.category || ""} ${item.source || ""}`).includes(needle))
        : relevant;
    },
    [onlineNews, newsQuery, newsCategory]
  );

  const displayedPolicyDocs = useMemo(
    () => sortPolicyDocsByDateDesc(dedupePolicyDocs(policyDocs)),
    [policyDocs]
  );

  const latestNewsTimestamp = displayedNews.reduce<number | null>((latest, item) => {
    const timestamp = parseDisplayDateTime(item.publishedAt);
    return timestamp !== null && (latest === null || timestamp > latest) ? timestamp : latest;
  }, null);
  const newsLooksStale =
    !loading && !newsStaleAt && latestNewsTimestamp !== null &&
    Date.now() - latestNewsTimestamp > 7 * 24 * 60 * 60 * 1000;
  const policyCriteriaChanged =
    policyDocs.length > 0 && lastPolicySearchKey !== "" &&
    lastPolicySearchKey !== JSON.stringify({ q, type, range, limit });

  const handleBackToList = () => {
    setSelectedNews(null);
    onClearNewsArg();
    scrollAppToTop();
  };

  if (selectedNews) {
    const selectedImageUrl = getNewsImageUrl(selectedNews);
    const detailTitle = cleanNewsText(selectedNews.title, selectedNews.source);
    const detailSummaryRaw = cleanNewsText(selectedNews.summary, selectedNews.source);
    const detailSummary = normalizeSearchText(detailSummaryRaw) === normalizeSearchText(detailTitle)
      ? "" : detailSummaryRaw;
    const detailContentRaw = cleanNewsText(selectedNews.content, selectedNews.source);
    // Nội dung trùng tóm tắt/tiêu đề (dữ liệu cũ sao chép tóm tắt thành
    // nội dung) chỉ hiển thị một lần.
    const detailContent = normalizeSearchText(detailContentRaw) === normalizeSearchText(detailSummary) ||
      normalizeSearchText(detailContentRaw) === normalizeSearchText(detailTitle) ? "" : detailContentRaw;
    return (
      <AppPage variant="plain" id="news-detail-view-layout">
        <AppContainer bleed>
          <AppStack gap="md" className="motion-fade-in mx-auto w-full max-w-[920px] lg:max-w-[1040px]">
        <div className="pixel-surface-flat flex min-h-11 items-center justify-between p-3">
          <button onClick={handleBackToList} className="flex min-h-11 items-center gap-1.5 text-xs font-extrabold text-red-800 hover:text-red-950 transition cursor-pointer">
            <ArrowLeft size={16} />
            <span>Quay lại</span>
          </button>
        </div>

        <div className="pixel-surface overflow-hidden">
          <div className="relative aspect-[16/9] max-h-[420px] w-full bg-slate-900">
            <NewsImage src={selectedImageUrl} alt="" label={newsCategory} className="h-full w-full" />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-4 pb-3 pt-10">
              <h1 className="text-base font-extrabold text-white leading-snug line-clamp-3 lg:text-xl">{detailTitle}</h1>
            </div>
          </div>

          <div className="p-3 space-y-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-[var(--app-color-text-muted)] pb-1 font-extrabold uppercase">
              <span className="flex items-center gap-1"><Calendar size={11} />Ngày đăng: {formatViDateTimeSaigon(selectedNews.publishedAt)}</span>
              <span className="flex items-center gap-1"><User size={11} />Nguồn: {friendlySourceName(selectedNews.source)}</span>
            </div>
            {newsStaleAt && <StaleDataNotice kind="news" checkedAt={newsStaleAt} />}
            {detailSummary && <p className="text-body-s font-bold text-[var(--app-color-text-secondary)] bg-slate-50 p-3 rounded-xl leading-relaxed">{detailSummary}</p>}
            {detailContent
              ? <div className="text-body-s text-[var(--app-color-text-secondary)] leading-relaxed whitespace-pre-line font-medium">{detailContent}</div>
              : !detailSummary && <div className="text-body-s text-[var(--app-color-text-secondary)] leading-relaxed font-medium">Nội dung chi tiết được cung cấp tại nguồn tin.</div>}
            {selectedNews.link && (
              <a href={selectedNews.link} target="_blank" rel="noopener noreferrer" className="w-full py-2.5 bg-red-50 text-red-800 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 min-h-11">
                <ExternalLink size={13} /> Mở bài viết nguồn
              </a>
            )}
            <div className="pt-1 flex flex-col gap-1.5">
              <button onClick={() => onNavigate("aitutor", { title: cleanNewsText(selectedNews.title, selectedNews.source), topicTitle: selectedNews.category || newsCategory, source: friendlySourceName(selectedNews.source), description: detailSummary })} className="w-full py-2.5 bg-red-800 hover:bg-red-900 text-white font-extrabold text-xs rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer min-h-[44px]">
                <Sparkles size={13} className="text-yellow-300 fill-current" /> Hỏi AI
              </button>
              <button type="button" onClick={() => void navigator.clipboard?.writeText(selectedNews.link || window.location.href)} className="w-full py-2.5 bg-white hover:bg-slate-50 text-[var(--app-color-text-secondary)] border border-[var(--app-color-border)] font-bold text-xs rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer min-h-11">
                <Share2 size={13} /> Sao chép liên kết bản tin
              </button>
            </div>
          </div>
        </div>
          </AppStack>
        </AppContainer>
      </AppPage>
    );
  }

  return (
    <AppPage variant="plain" id="news-center-tab-content">
      <AppContainer bleed>
        <AppStack gap="md">
      <header><h2 className="text-2xl font-bold text-[var(--app-color-text-primary)]">Tin tức</h2><p className="mt-1 text-sm text-[var(--app-color-text-muted)]">Tin mới nhất xếp trước; văn bản ghi rõ nguồn và ngày ban hành.</p></header>
      <div>
        <div className="app-chip-scroll flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          {categories.map(category => (
            <button key={category} type="button" aria-pressed={newsCategory === category} onClick={() => void loadCategory(category)} className={`px-3 py-1.5 rounded-full text-caption font-bold whitespace-nowrap shrink-0 transition cursor-pointer min-h-11 ${newsCategory === category ? "bg-red-800 text-white" : "bg-slate-50 text-[var(--app-color-text-muted)] hover:bg-slate-100"}`}>
              {category}
            </button>
          ))}
        </div>
      </div>

      {newsCategory !== "Tra cứu văn bản chính sách" && newsStaleAt && (
        <StaleDataNotice kind="news" checkedAt={newsStaleAt} />
      )}
      {newsCategory !== "Tra cứu văn bản chính sách" && newsLooksStale && latestNewsTimestamp !== null && (
        <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-body-s font-semibold leading-relaxed text-amber-950">
          Tin mới nhất đang hiển thị đăng lúc {formatViDateTimeSaigon(new Date(latestNewsTimestamp).toISOString())},
          có thể chưa cập nhật tin mới hơn. Đồng chí kiểm tra ngày đăng và nguồn trên từng tin trước khi sử dụng.
        </div>
      )}
      {newsCategory !== "Tra cứu văn bản chính sách" && newsLoadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-200 bg-red-50 p-3 text-body-s font-bold text-red-900">
          <span>{newsLoadError}</span>
          <button type="button" onClick={() => void loadCategory(newsCategory)} className="min-h-11 rounded-[9px] bg-white px-3 font-extrabold text-red-900">Thử lại</button>
        </div>
      )}

      {newsCategory !== "Tra cứu văn bản chính sách" && (
        <div className="pixel-surface-flat space-y-2 p-3">
          <div className="flex gap-2">
            <input id="news-local-search" type="search" value={newsQuery} onChange={event => setNewsQuery(event.target.value)} placeholder="Tìm tin tức" aria-label="Tìm tin tức" className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--app-color-border)] bg-white px-3 text-xs outline-none focus:border-red-700" />
            {newsQuery.trim() && <button type="button" onClick={() => setNewsQuery("")} className="min-h-11 shrink-0 rounded-xl border border-[var(--app-color-border)] bg-white px-3 text-xs font-extrabold text-[var(--app-color-brand-primary)]">Xóa</button>}
          </div>
        </div>
      )}

      {newsCategory === "Tra cứu văn bản chính sách" ? (
        <section className="space-y-3" aria-label="Tra cứu văn bản chính sách">
          <form onSubmit={searchPolicy} className="pixel-surface-flat space-y-2.5 p-3">
            <div className="text-base font-extrabold text-[var(--app-color-text-primary)]">Tra cứu văn bản</div>
            <input value={q} onChange={event => setQ(event.target.value)} type="search" placeholder="Số hoặc tên văn bản" aria-label="Số hoặc tên văn bản" className="w-full min-h-11 rounded-xl border border-[var(--app-color-border)] px-3 text-xs outline-none focus:border-red-700" />
            <div className="grid grid-cols-2 gap-2">
              <select value={type} onChange={event => setType(event.target.value)} className="min-h-11 rounded-xl border border-[var(--app-color-border)] px-2 text-xs bg-white">
                <option value="all">Tất cả loại</option><option value="NGHI_DINH">Nghị định</option><option value="THONG_TU">Thông tư</option><option value="QUYET_DINH">Quyết định</option><option value="CONG_VAN">Công văn</option>
              </select>
              <select value={range} onChange={event => setRange(event.target.value)} className="min-h-11 rounded-xl border border-[var(--app-color-border)] px-2 text-xs bg-white">
                <option value="all">Tất cả thời gian</option><option value="month">30 ngày qua</option><option value="year">12 tháng qua</option>
              </select>
            </div>
            {policyLoading && <p className="text-sm text-[var(--app-color-text-muted)]" role="status">Đang tìm…</p>}
            <div className="flex gap-2">
              <select aria-label="Số kết quả" value={limit} onChange={event => setLimit(Number(event.target.value))} className="min-h-11 rounded-xl border border-[var(--app-color-border)] px-2 text-xs bg-white">
                <option value={10}>10 kết quả</option><option value={20}>20 kết quả</option><option value={50}>50 kết quả</option>
              </select>
              <button disabled={policyLoading} type="submit" className="flex-1 min-h-11 rounded-xl bg-red-800 text-white text-xs font-extrabold disabled:opacity-60">{policyLoading ? "Đang tìm..." : "Tìm kiếm"}</button>
              {(q.trim() || type !== "all" || range !== "all") && <button type="button" onClick={() => { setQ(""); setType("all"); setRange("all"); }} className="min-h-11 rounded-xl border border-[var(--app-color-border)] bg-white px-3 text-xs font-extrabold text-[var(--app-color-brand-primary)]">Đặt lại</button>}
            </div>
          </form>

          {policyCriteriaChanged && (
            <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-body-s font-semibold leading-relaxed text-amber-950">
              Tiêu chí tra cứu đã thay đổi. Kết quả bên dưới là của lần tìm trước; đồng chí bấm “Tìm kiếm” để cập nhật.
            </div>
          )}
          {policyStaleAt && <StaleDataNotice kind="policy" checkedAt={policyStaleAt} />}
          {policyLoadError && (
            <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-3 text-body-s font-bold text-red-900">
              {policyLoadError}
            </div>
          )}

          {([
            { kind: "official" as const, title: "Văn bản chính thức", description: "Văn bản có số hiệu hoặc tệp văn bản để đối chiếu. Mới ban hành xếp trước." },
            { kind: "related" as const, title: "Tin liên quan", description: "Bài viết, tin tức liên quan đến chính sách; không phải văn bản chính thức và không thay thế văn bản gốc. Mới đăng xếp trước." }
          ]).map(group => {
            const groupDocs = displayedPolicyDocs.filter(doc => doc.documentKind === group.kind);
            if (!groupDocs.length) return null;
            return (
              <div key={group.kind} className="space-y-3">
                <div className="flex flex-wrap items-end justify-between gap-2 px-1">
                  <div>
                    <h3 className="text-sm font-extrabold text-[var(--app-color-text-primary)]">{group.title} ({groupDocs.length})</h3>
                    <p className="mt-0.5 text-[13px] font-medium text-[var(--app-color-text-muted)]">{group.description}</p>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {groupDocs.map((doc, index) => {
                    const isOfficial = group.kind === "official";
                    const issuedDate = formatViDate(doc.date) || (isOfficial ? "Chưa ghi ngày ban hành" : "Chưa ghi ngày đăng");
                    const sourceLabel = doc.sourceLabel || (isOfficial ? doc.coquan : "") || "Chưa ghi nguồn trong dữ liệu đã lưu";
                    // Bài liên quan không mang siêu dữ liệu văn bản suy từ
                    // tiêu đề (số hiệu/loại/cơ quan ban hành/ngày ban hành).
                    const metaRows = (isOfficial ? [
                      ["Số hiệu", doc.so],
                      ["Loại", doc.loai],
                      ["Cơ quan", doc.coquan],
                      ["Ngày ban hành", issuedDate],
                      ["Lĩnh vực", doc.linhvuc],
                      ["Nguồn dữ liệu", sourceLabel]
                    ] : [
                      ["Ngày đăng", issuedDate],
                      ["Lĩnh vực", doc.linhvuc],
                      ["Nguồn dữ liệu", sourceLabel]
                    ]).filter(([, value]) => Boolean(value));
                    return (
                      <article key={`${doc.so}-${doc.link}-${index}`} className="pixel-surface-flat flex flex-col space-y-2.5 p-3.5">
                        <div className="flex items-start gap-2">
                          <FileText size={16} className="mt-0.5 shrink-0 text-red-800" aria-hidden="true" />
                          <div className="min-w-0">
                            <h4 className="text-sm font-bold leading-snug text-[var(--app-color-text-primary)] line-clamp-3">{cleanNewsText(doc.title, doc.sourceLabel)}</h4>
                          </div>
                        </div>
                        <p className="text-[13px] font-semibold leading-relaxed text-[var(--app-color-text-muted)]">
                          Nguồn: {sourceLabel} · {isOfficial ? "Ngày ban hành" : "Ngày đăng"}: {issuedDate}
                        </p>
                        {metaRows.length > 0 && (
                          <details><summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">{isOfficial ? "Thông tin văn bản" : "Thông tin bài viết"}</summary>
                          <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-sm leading-relaxed">
                            {metaRows.map(([label, value]) => (
                              <React.Fragment key={label}>
                                <dt className="font-extrabold text-[var(--app-color-text-muted)]">{label}:</dt>
                                <dd className="min-w-0 font-semibold text-[var(--app-color-text-secondary)]">{value}</dd>
                              </React.Fragment>
                            ))}
                          </dl></details>
                        )}
                        {doc.summary && normalizeSearchText(doc.summary) !== normalizeSearchText(doc.title) && <p className="text-body-s leading-relaxed text-[var(--app-color-text-secondary)] line-clamp-3">{cleanNewsText(doc.summary, doc.sourceLabel)}</p>}
                        {(doc.link || doc.pdf) && (
                          <div className="mt-auto flex flex-wrap gap-2 pt-1">
                            {doc.link && <a href={doc.link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 rounded-[9px] border border-[var(--app-color-border)] bg-white px-3 text-caption font-extrabold text-red-800 hover:bg-red-50"><ExternalLink size={12} /> {group.kind === "official" ? "Mở văn bản" : "Mở bài viết"}</a>}
                            {doc.pdf && <a href={doc.pdf} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 rounded-[9px] border border-[var(--app-color-border)] bg-white px-3 text-caption font-extrabold text-red-800 hover:bg-red-50"><FileText size={12} /> Mở PDF</a>}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {!policyLoading && policyDocs.length === 0 && !policyLoadError && <div className="bg-white border border-dashed border-[var(--app-color-border)] rounded-2xl p-6 text-center text-xs text-[var(--app-color-text-muted)]">Không tìm thấy văn bản hoặc tin liên quan phù hợp. Đồng chí thử từ khóa ngắn hơn, bỏ dấu hoặc chọn “Tất cả loại”.</div>}
        </section>
      ) : (
        <>
        {!loading && <p role="status" className="text-sm font-semibold text-[var(--app-color-text-muted)]">Hiển thị {displayedNews.length} tin{newsQuery.trim() ? " phù hợp với tìm kiếm" : ""} trong chuyên mục “{newsCategory}”{newsCategory === "Tin trong ngày" ? ` ngày ${saigonDateKey(new Date()).split("-").reverse().join("/")} (giờ Việt Nam)` : ""}, mới nhất xếp trước. Mỗi tin ghi nguồn và ngày đăng để đối chiếu.</p>}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3" id="news-grid-list">
          {loading && <div className="pixel-surface-flat p-5 text-center text-xs text-[var(--app-color-text-muted)]" role="status" aria-live="polite" aria-busy="true">Đang tải tin tức…</div>}
          {!loading && displayedNews.map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => { setSelectedNews(item); scrollAppToTop(); }}
              className="pixel-surface-flat flex h-full flex-col gap-2.5 p-3.5 text-left transition hover:border-[var(--app-color-brand-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)]"
            >
              <NewsImage
                src={getNewsImageUrl(item)}
                alt=""
                label={newsCategory}
                className="aspect-[16/9] max-h-44 w-full rounded-[8px] bg-[var(--app-color-surface-soft)]"
              />
              <span className="min-w-0">
                <span className="line-clamp-2 text-[16px] font-bold leading-snug text-[var(--app-color-text-primary)]">
                  {cleanNewsText(item.title, item.source)}
                </span>
                {cleanNewsText(item.summary, item.source) &&
                  normalizeSearchText(item.summary) !== normalizeSearchText(item.title) && (
                  <span className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-[var(--app-color-text-secondary)]">
                    {cleanNewsText(item.summary, item.source)}
                  </span>
                )}
                <span className="mt-1.5 block text-[13px] font-semibold text-[var(--app-color-text-muted)]">
                  Nguồn: {friendlySourceName(item.source)} · {formatViDateTimeSaigon(item.publishedAt)}
                </span>
              </span>
            </button>
          ))}
          {!loading && displayedNews.length === 0 && !newsLoadError && <div className="app-surface-soft p-5 text-center text-xs text-[var(--app-color-text-muted)]"><p>{newsQuery.trim() ? "Chưa có tin phù hợp với từ khóa trong chuyên mục này." : newsCategory === "Tin trong ngày" ? "Hôm nay (giờ Việt Nam) chưa có tin từ các nguồn đã phê duyệt." : newsCategory === "Tin chính trị ĐCSVN" ? "Chưa có tin chính trị phù hợp từ nguồn đã phê duyệt." : "Hiện chưa có tin tức trong chuyên mục này."}</p>{newsQuery.trim() && <button type="button" onClick={() => setNewsQuery("")} className="mt-2 min-h-11 rounded-[10px] bg-[var(--app-color-brand-primary)] px-4 font-extrabold text-white">Xem tất cả tin trong chuyên mục</button>}</div>}
        </div>
        </>
      )}
        </AppStack>
      </AppContainer>
    </AppPage>
  );
}
