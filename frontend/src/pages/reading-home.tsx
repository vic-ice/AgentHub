import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  BookOpen,
  Brain,
  Clock3,
  FlaskConical,
  MessageSquare,
  RefreshCw,
} from "lucide-react";
import { getBookshelf, listResearchRuns } from "@/lib/api";
import { formatErrorForDisplay } from "@/lib/errors";
import {
  BookCover,
  EVALUATION_LABELS,
  ReadingBadge,
  navigateToBook,
} from "@/features/workspace/book-presentation";
import type { ResearchRun, ShelfBook } from "@/types";

type Props = {
  userId: string | null;
  modelAvailable: boolean;
  onOpenModels: () => void;
  onOpenChat: () => void;
  onOpenBookshelf: () => void;
  onOpenMemory: () => void;
  onOpenResearch: () => void;
  onSend: (text: string) => void;
};

export function ReadingHome(props: Props) {
  const [books, setBooks] = useState<ShelfBook[]>([]);
  const [research, setResearch] = useState<ResearchRun[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [input, setInput] = useState("");
  useEffect(() => {
    if (!props.userId) return;
    let active = true;
    setLoading(true);
    setError("");
    Promise.allSettled([
      getBookshelf({ userId: props.userId }),
      listResearchRuns({ userId: props.userId, limit: 3 }),
    ]).then(([shelf, runs]) => {
      if (!active) return;
      if (shelf.status === "fulfilled") setBooks(shelf.value.items);
      else setError(formatErrorForDisplay(shelf.reason, "无法读取书架"));
      if (runs.status === "fulfilled") setResearch(runs.value.runs);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [props.userId, revision]);
  const counts = [
    ["全部", books.length],
    [
      "想读",
      books.filter((book) => book.reading_status === "want_to_read").length,
    ],
    ["在读", books.filter((book) => book.reading_status === "reading").length],
    ["已读", books.filter((book) => book.reading_status === "read").length],
    ["弃读", books.filter((book) => book.reading_status === "dropped").length],
  ];
  const current = books
    .filter((book) => book.reading_status === "reading")
    .slice(0, 3);
  const recent = [...books]
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
    .slice(0, 2);
  function send(event: FormEvent) {
    event.preventDefault();
    if (input.trim()) props.onSend(input.trim());
  }
  return (
    <div className="workspace-page">
      <div className="workspace-page-heading">
        <div>
          <h1>阅读工作台</h1>
          <p>阅读资产、最近更新与研究记录</p>
        </div>
        <button
          className="workspace-secondary"
          onClick={() => setRevision(revision + 1)}
          disabled={loading}
        >
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
          刷新
        </button>
      </div>
      {error && (
        <div className="workspace-error" role="alert">
          {error}
          <button onClick={() => setRevision(revision + 1)}>重试</button>
        </div>
      )}
      <div className="overview-grid">
        <div className="overview-main">
          <section className="workspace-counts" aria-label="书架阅读状态统计">
            {counts.map(([label, value]) => (
              <button key={label} onClick={props.onOpenBookshelf}>
                <span>{label}</span>
                <strong>{loading ? "—" : value}</strong>
              </button>
            ))}
          </section>
          <section className="workspace-panel">
            <div className="workspace-panel-heading">
              <h2>
                <BookOpen size={19} />
                正在阅读
              </h2>
              <button onClick={props.onOpenBookshelf}>
                查看书架 <ArrowRight size={15} />
              </button>
            </div>
            {loading ? (
              <div className="workspace-loading">正在读取书架…</div>
            ) : current.length ? (
              current.map((book) => (
                <div className="overview-book" key={book.id}>
                  <BookCover title={book.title} url={book.cover_url} />
                  <div className="min-w-0 flex-1">
                    <h3>{book.title}</h3>
                    <div className="book-facts">
                      <ReadingBadge status={book.reading_status} />
                      <span>
                        {book.evaluation
                          ? EVALUATION_LABELS[book.evaluation]
                          : "未评价"}
                      </span>
                    </div>
                    <p className="muted">{book.note || "暂无阅读备注"}</p>
                  </div>
                  <button
                    className="workspace-secondary"
                    onClick={() => navigateToBook(book.id)}
                  >
                    继续管理 <ArrowRight size={15} />
                  </button>
                </div>
              ))
            ) : (
              <div className="workspace-empty">
                <BookOpen size={28} />
                <p>当前没有在读图书</p>
                <button
                  className="workspace-secondary"
                  onClick={props.onOpenBookshelf}
                >
                  去书架选择图书
                </button>
              </div>
            )}
          </section>
          <section className="workspace-panel">
            <div className="workspace-panel-heading">
              <h2>
                <FlaskConical size={19} />
                最近研究
              </h2>
              <button onClick={props.onOpenResearch}>
                全部研究 <ArrowRight size={15} />
              </button>
            </div>
            {research.length ? (
              research.map((run) => (
                <button
                  className="overview-research"
                  key={run.id}
                  onClick={props.onOpenResearch}
                >
                  <span>{run.objective}</span>
                  <span className="muted">
                    {run.status === "completed"
                      ? "已完成"
                      : run.status === "failed"
                        ? "失败"
                        : run.status === "cancelled"
                          ? "已停止"
                          : "进行中"}
                  </span>
                  <ArrowRight size={16} />
                </button>
              ))
            ) : (
              <div className="workspace-empty compact">
                <p>还没有研究记录</p>
                <button
                  className="workspace-text-button"
                  onClick={props.onOpenChat}
                >
                  前往对话开启深度研究
                </button>
              </div>
            )}
          </section>
        </div>
        <div className="overview-aside">
          <section className="workspace-panel">
            <div className="workspace-panel-heading">
              <h2>
                <Clock3 size={19} />
                最近更新
              </h2>
            </div>
            {recent.length ? (
              recent.map((book) => (
                <div className="recent-update" key={book.id}>
                  <BookOpen size={17} />
                  <div>
                    <h3>{book.title}</h3>
                    <div className="book-facts">
                      <ReadingBadge status={book.reading_status} />
                      {book.evaluation && (
                        <span>{EVALUATION_LABELS[book.evaluation]}</span>
                      )}
                    </div>
                    {book.note && <p>{book.note}</p>}
                    <time>
                      {new Date(book.updated_at).toLocaleString("zh-CN")}
                    </time>
                  </div>
                </div>
              ))
            ) : (
              <p className="workspace-empty">图书更新后会在这里显示。</p>
            )}
          </section>
          <section className="workspace-panel quick-record">
            <h2>
              <MessageSquare size={19} />
              记录阅读情况
            </h2>
            <form onSubmit={send}>
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                aria-label="阅读管理指令"
                placeholder="例如，把《必然》设为在读，并记下我的阅读评价…"
              />
              <button className="workspace-primary" disabled={!input.trim() || !props.modelAvailable}>
                发送 <ArrowRight size={16} />
              </button>
            </form>
            {!props.modelAvailable && <button type="button" className="workspace-text-button px-5" onClick={props.onOpenModels}>配置模型后可发送阅读指令 →</button>}
            <div className="quick-record-links">
              <button onClick={props.onOpenMemory}>
                <Brain size={17} />
                长期记忆
              </button>
              <button onClick={props.onOpenResearch}>
                <FlaskConical size={17} />
                深度研究
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
