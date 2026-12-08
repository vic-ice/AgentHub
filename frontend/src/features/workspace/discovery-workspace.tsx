import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  BookOpen,
  Heart,
  LoaderCircle,
  Plus,
  Search,
  Sparkles,
  ThumbsDown,
} from "lucide-react";
import {
  getBookshelf,
  getMemoryCurrent,
  invoke,
  recordRecommendationSignal,
  requestJson,
  upsertShelfBook,
} from "@/lib/api";
import { formatErrorForDisplay } from "@/lib/errors";
import {
  BookCover,
  EVALUATION_LABELS,
  ReadingBadge,
  navigateToBook,
} from "./book-presentation";
import { MarkdownContent } from "@/components/ui/markdown-content";
import type { ChatMessage, MemoryAdminFact, ShelfBook } from "@/types";

type CatalogBook = {
  id?: string;
  title: string;
  authors: string[];
  summary?: string;
  cover_url?: string;
  source_url?: string;
  catalog_url?: string;
};
type SearchResult = { status: string; books: CatalogBook[]; error?: string };
type Props = {
  userId: string | null;
  modelId: string | null;
  onOpenModels: () => void;
};

function recommendationItems(message: ChatMessage): CatalogBook[] {
  const published = message.custom_data?.book_recommendations;
  if (Array.isArray(published)) {
    return published
      .filter((item) => item && typeof item.title === "string")
      .map((item) => ({
        ...item,
        authors: Array.isArray(item.authors) ? item.authors : [],
        source_url: item.url,
      }));
  }
  const tools = message.custom_data?.tool_info;
  if (!Array.isArray(tools)) return [];
  const books = new Map<string, CatalogBook>();
  for (const tool of tools) {
    if (!tool || typeof tool !== "object" || typeof tool.output !== "string")
      continue;
    try {
      const payload = JSON.parse(tool.output);
      if (
        payload.result_mode !== "book_evidence" ||
        !Array.isArray(payload.items)
      )
        continue;
      for (const item of payload.items) {
        if (item && typeof item.title === "string")
          books.set(item.title, {
            ...item,
            authors: Array.isArray(item.authors) ? item.authors : [],
          });
      }
    } catch {
      /* Historical tool outputs can be plain text. */
    }
  }
  return [...books.values()];
}

export function DiscoveryWorkspace({
  userId,
  modelId,
  onOpenModels,
  recommendation = false,
}: Props & { recommendation?: boolean }) {
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [shelf, setShelf] = useState<ShelfBook[]>([]);
  const [facts, setFacts] = useState<MemoryAdminFact[]>([]);
  const [books, setBooks] = useState<CatalogBook[]>([]);
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [contextError, setContextError] = useState("");
  const [notice, setNotice] = useState("");
  const [actionKey, setActionKey] = useState("");
  const [selected, setSelected] = useState<CatalogBook | null>(null);
  const version = useRef(0);
  useEffect(() => {
    let active = true;
    if (!userId) return;
    setContextError("");
    Promise.allSettled([
      getBookshelf({ userId }),
      getMemoryCurrent(userId),
    ]).then(([assets, memory]) => {
      if (!active) return;
      if (assets.status === "fulfilled") setShelf(assets.value.items);
      else setContextError("书架暂时无法读取，请刷新页面后重试。");
      if (memory.status === "fulfilled")
        setFacts(
          memory.value.facts.filter((fact) => fact.category_key !== "reading"),
        );
    });
    return () => {
      active = false;
      version.current += 1;
    };
  }, [userId, recommendation]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!userId || !query.trim() || busy) return;
    const current = version.current += 1;
    setBusy(true);
    setError("");
    setNotice("");
    setAnswer("");
    setBooks([]);
    setSelected(null);
    setSubmitted(query.trim());
    try {
      if (recommendation) {
        const result = await invoke({
          content: `请根据我的当前书架和长期阅读偏好推荐新书。我的具体需求是：${query.trim()}`,
          user_id: userId,
          thread_id: crypto.randomUUID(),
          request_id: crypto.randomUUID(),
          model_uuid: modelId,
          research_mode: "chat",
        });
        if (current !== version.current) return;
        setAnswer(result.content);
        setBooks(recommendationItems(result));
      } else {
        const result = await requestJson<SearchResult>(
          `/books/search?query=${encodeURIComponent(query.trim())}&limit=8`,
        );
        if (current !== version.current) return;
        setBooks(result.books);
        setSelected(result.books[0] ?? null);
        if (result.error) setError(result.error);
      }
    } catch (caught) {
      if (current === version.current)
        setError(formatErrorForDisplay(caught, "请求失败，请重试"));
    } finally {
      if (current === version.current) setBusy(false);
    }
  }
  async function act(
    book: CatalogBook,
    action: "want_to_read" | "liked" | "not_interested",
  ) {
    if (!userId || actionKey) return;
    setActionKey(book.title);
    setError("");
    setNotice("");
    try {
      if (action === "want_to_read") {
        const saved = await upsertShelfBook({
          user_id: userId,
          book_id: book.id ?? null,
          title: book.title,
          reading_status: "want_to_read",
        });
        setShelf((current) => [
          saved,
          ...current.filter((item) => item.id !== saved.id),
        ]);
        setNotice(`《${book.title}》已加入想读。`);
      } else {
        await recordRecommendationSignal({
          user_id: userId,
          book_title: book.title,
          event_type: action,
          source: "book_feedback",
        });
        setNotice(`已记录对《${book.title}》的反馈。`);
      }
    } catch (caught) {
      setError(formatErrorForDisplay(caught, "操作失败"));
    } finally {
      setActionKey("");
    }
  }
  const existing = (book: CatalogBook) =>
    shelf.find(
      (item) =>
        (item.book_id && item.book_id === book.id) || item.title === book.title,
    );
  return (
    <div className="workspace-page">
      <div className="workspace-page-heading">
        <div>
          <h1>{recommendation ? "个性化推荐" : "图书查找"}</h1>
          <p>
            {recommendation
              ? "结合当前阅读资产与长期偏好，发现下一本书"
              : "按书名、作者或主题查找图书"}
          </p>
        </div>
      </div>
      <form className="discovery-query workspace-panel" onSubmit={submit}>
        <label htmlFor="discovery-query">
          {recommendation ? "本次阅读需求" : "查找条件"}
        </label>
        <div>
          <input
            id="discovery-query"
            value={query}
            maxLength={recommendation ? 4000 : 256}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={
              recommendation
                ? "例如，适合Python基础读者的深度学习实践书籍"
                : "输入书名、作者或主题"
            }
            disabled={busy}
          />
          <button
            className="workspace-primary"
            disabled={busy || !query.trim() || (recommendation && !modelId)}
          >
            {busy ? (
              <LoaderCircle size={17} className="animate-spin" />
            ) : recommendation ? (
              <Sparkles size={17} />
            ) : (
              <Search size={17} />
            )}
            {busy ? "正在处理…" : recommendation ? "获取推荐" : "查找图书"}
          </button>
        </div>
        {recommendation && !modelId && (
          <p className="muted">
            请先
            <button
              type="button"
              className="workspace-text-button"
              onClick={onOpenModels}
            >
              配置可用模型
            </button>
            。
          </p>
        )}
      </form>
      {error && (
        <div className="workspace-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="workspace-notice" role="status">
          {notice}
        </div>
      )}
      <div
        className={`discovery-layout ${recommendation ? "is-recommendation" : ""}`}
      >
        {recommendation && (
          <aside className="workspace-panel recommendation-context">
            <h2>本次参考</h2>
            {contextError && <p className="text-destructive">{contextError}</p>}
            <h3>当前阅读资产</h3>
            {[...shelf]
              .sort((a, b) => Number(b.reading_status === "reading") - Number(a.reading_status === "reading"))
              .slice(0, 4)
              .map((book) => (
              <button
                className="reference-book"
                key={book.id}
                onClick={() => navigateToBook(book.id)}
              >
                <BookCover title={book.title} url={book.cover_url} />
                <span>
                  {book.title}
                  <small>
                    <ReadingBadge status={book.reading_status} />
                    {book.evaluation
                      ? EVALUATION_LABELS[book.evaluation]
                      : "未评价"}
                  </small>
                </span>
              </button>
            ))}
            {!shelf.length && <p className="muted">书架暂无图书</p>}
            <h3>长期偏好与事实</h3>
            {facts.slice(0, 4).map((fact) => (
              <p key={fact.memory_key}>{fact.display_value}</p>
            ))}
            {!facts.length && <p className="muted">暂无可展示的长期偏好</p>}
            <h3>推荐约束</h3>
            <p>按现有推荐服务排除当前书架中的图书。</p>
          </aside>
        )}
        <section className="workspace-panel discovery-results">
          <div className="workspace-panel-heading">
            <h2>{recommendation ? "推荐结果" : "查找结果"}</h2>
            {submitted && !busy && (
              <span className="muted">
                {books.length ? `${books.length} 本已核验书目` : "阅读建议"}
              </span>
            )}
          </div>
          {busy ? (
            <div className="workspace-loading">
              <LoaderCircle size={22} className="animate-spin" />
              {recommendation ? "正在结合书架和偏好生成推荐…" : "正在查找图书…"}
            </div>
          ) : !submitted ? (
            <div className="workspace-empty">
              <BookOpen size={30} />
              <p>
                {recommendation
                  ? "填写阅读需求，获取个性化建议。"
                  : "输入条件开始查找，已在书架的图书也会显示。"}
              </p>
            </div>
          ) : (
            <>
              {answer && (
                <div className="recommendation-answer">
                  <MarkdownContent content={answer} />
                </div>
              )}
              {books.map((book) => {
                const onShelf = existing(book);
                return (
                  <article className="catalog-book" key={book.id ?? book.title}>
                    <button
                      className="catalog-identity"
                      onClick={() => setSelected(book)}
                    >
                      <BookCover title={book.title} url={book.cover_url} />
                      <span>
                        <h3>{book.title}</h3>
                        <p>{book.authors.join(" / ") || "作者信息待补充"}</p>
                        {onShelf && (
                          <small>
                            已在书架 ·{" "}
                            {onShelf.reading_status && (
                              <ReadingBadge status={onShelf.reading_status} />
                            )}
                          </small>
                        )}
                        {book.summary && (
                          <p className="catalog-summary">{book.summary}</p>
                        )}
                      </span>
                    </button>
                    <div className="catalog-actions">
                      {onShelf ? (
                        <button
                          className="workspace-secondary"
                          onClick={() => navigateToBook(onShelf.id)}
                        >
                          查看书架 <ArrowRight size={14} />
                        </button>
                      ) : (
                        <button
                          className="workspace-secondary"
                          disabled={Boolean(actionKey)}
                          onClick={() => void act(book, "want_to_read")}
                        >
                          <Plus size={15} />
                          加入想读
                        </button>
                      )}
                      {recommendation && (
                        <>
                          <button
                            className="workspace-secondary"
                            disabled={Boolean(actionKey)}
                            onClick={() => void act(book, "liked")}
                          >
                            <Heart size={14} />
                            感兴趣
                          </button>
                          <button
                            className="workspace-text-button"
                            disabled={Boolean(actionKey)}
                            onClick={() => void act(book, "not_interested")}
                          >
                            <ThumbsDown size={14} />
                            不感兴趣
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
              {!books.length && !answer && (
                <div className="workspace-empty">
                  未找到可展示的图书，请调整条件后重试。
                </div>
              )}
            </>
          )}
        </section>
        {!recommendation && selected && (
          <aside className="workspace-panel selected-catalog">
            <BookCover title={selected.title} url={selected.cover_url} />
            <h2>{selected.title}</h2>
            <p>{selected.authors.join(" / ") || "作者信息待补充"}</p>
            <p>{selected.summary || "暂无图书简介"}</p>
            {selected.source_url && (
              <a href={selected.source_url} target="_blank" rel="noreferrer">
                查看书目来源 ↗
              </a>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
