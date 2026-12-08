import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  Grid2X2,
  List,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import {
  getBookshelf,
  removeShelfBook,
  updateShelfBook,
  upsertShelfBook,
} from "@/lib/api";
import { formatErrorForDisplay } from "@/lib/errors";
import {
  BookCover,
  EVALUATION_LABELS,
  READING_LABELS,
  ReadingBadge,
} from "@/features/workspace/book-presentation";
import type {
  BookEvaluation,
  ReadingStatus,
  ShelfBook,
  ShelfBookUpdate,
} from "@/types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";

type Props = {
  userId: string | null;
  initialEntryId?: string | null;
  initialTitle?: string | null;
};

function BookEditor({
  entry,
  onSave,
  onClose,
  onRemove,
}: {
  entry: ShelfBook;
  onSave: (value: ShelfBookUpdate) => Promise<void>;
  onClose: () => void;
  onRemove: () => void;
}) {
  const [status, setStatus] = useState(entry.reading_status);
  const [evaluation, setEvaluation] = useState(entry.evaluation ?? "");
  const [note, setNote] = useState(entry.note);
  const [rating, setRating] = useState(
    entry.rating === null ? "" : String(entry.rating),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSave({
        reading_status: status,
        evaluation: (evaluation || null) as BookEvaluation | null,
        note,
        rating: rating ? Number(rating) : null,
      });
    } catch (caught) {
      setError(formatErrorForDisplay(caught, "保存失败，请重试"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="book-detail-layout">
      <form className="workspace-panel book-editor" onSubmit={submit}>
        <div className="book-identity">
          <BookCover title={entry.title} url={entry.cover_url} />
          <div>
            <h2>{entry.title}</h2>
            <p>
              {entry.authors.length
                ? entry.authors.join(" / ")
                : "作者信息待补充"}
            </p>
            <div className="book-facts">
              <ReadingBadge status={entry.reading_status} />
              {entry.evaluation && (
                <span>{EVALUATION_LABELS[entry.evaluation]}</span>
              )}
            </div>
            {entry.source_url && (
              <a href={entry.source_url} target="_blank" rel="noreferrer">
                查看书目来源 ↗
              </a>
            )}
          </div>
        </div>
        <fieldset disabled={busy} className="book-fields">
          <div>
            <label>阅读状态</label>
            <div
              className="workspace-segments"
              role="group"
              aria-label="阅读状态"
            >
              {Object.entries(READING_LABELS).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={status === value}
                  className={status === value ? "active" : ""}
                  onClick={() => setStatus(value as ReadingStatus)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <label>
            阅读评价
            <select
              value={evaluation}
              onChange={(event) =>
                setEvaluation(event.target.value as BookEvaluation | "")
              }
            >
              <option value="">未评价</option>
              {Object.entries(EVALUATION_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            阅读备注
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="阅读目的、关注点或读后感"
              maxLength={10000}
              rows={4}
            />
          </label>
          <label>
            评分（1—5，可留空）
            <input
              type="number"
              min="1"
              max="5"
              step="1"
              value={rating}
              onChange={(event) => setRating(event.target.value)}
            />
          </label>
          {error && (
            <div className="workspace-error" role="alert">
              {error}
            </div>
          )}
          <div className="workspace-actions">
            <button className="workspace-primary" type="submit" disabled={busy}>
              {busy ? "正在保存…" : "保存修改"}
            </button>
            <button
              type="button"
              className="workspace-secondary"
              onClick={onClose}
            >
              返回书架
            </button>
            <button
              type="button"
              className="workspace-danger"
              onClick={onRemove}
            >
              <Trash2 size={15} />
              移出书架
            </button>
          </div>
        </fieldset>
      </form>
      <aside>
        <section className="workspace-panel saved-book">
          <h2>
            <Check size={18} />
            当前已保存信息
          </h2>
          <dl>
            <div>
              <dt>阅读状态</dt>
              <dd>
                <ReadingBadge status={entry.reading_status} />
              </dd>
            </div>
            <div>
              <dt>阅读评价</dt>
              <dd>
                {entry.evaluation
                  ? EVALUATION_LABELS[entry.evaluation]
                  : "未评价"}
              </dd>
            </div>
            <div>
              <dt>阅读备注</dt>
              <dd>{entry.note || "暂无备注"}</dd>
            </div>
            <div>
              <dt>更新时间</dt>
              <dd>{new Date(entry.updated_at).toLocaleString("zh-CN")}</dd>
            </div>
          </dl>
        </section>
        <section className="workspace-panel saved-book">
          <h2>关联阅读记忆</h2>
          <p className="muted">在长期记忆中核对当前阅读事实及历史变化。</p>
          <button
            className="workspace-secondary"
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent("agenthub:navigate", {
                  detail: { view: "memory" },
                }),
              )
            }
          >
            查看当前事实 →
          </button>
        </section>
      </aside>
    </div>
  );
}

export function LibraryWorkspace({
  userId,
  initialEntryId,
  initialTitle,
}: Props) {
  const [items, setItems] = useState<ShelfBook[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialEntryId ?? null,
  );
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [list, setList] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [adding, setAdding] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newStatus, setNewStatus] = useState<ReadingStatus>("want_to_read");
  const [newNote, setNewNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [removal, setRemoval] = useState<ShelfBook | null>(null);
  const revision = useRef(0);
  const load = useCallback(async () => {
    if (!userId) return;
    const request = revision.current += 1;
    setLoading(true);
    setError("");
    try {
      const result = await getBookshelf({ userId });
      if (revision.current === request) setItems(result.items);
    } catch (caught) {
      if (revision.current === request)
        setError(formatErrorForDisplay(caught, "无法读取书架"));
    } finally {
      if (revision.current === request) setLoading(false);
    }
  }, [userId]);
  useEffect(() => {
    void load();
    return () => {
      revision.current += 1;
    };
  }, [load]);
  useEffect(() => {
    if (initialEntryId) setSelectedId(initialEntryId);
  }, [initialEntryId]);
  useEffect(() => {
    if (initialTitle && items.length) {
      const match = items.find((item) => item.title === initialTitle);
      if (match) setSelectedId(match.id);
    }
  }, [initialTitle, items]);
  const selected = items.find((item) => item.id === selectedId);
  const visible = useMemo(
    () =>
      items.filter(
        (item) =>
          (filter === "all" || item.reading_status === filter) &&
          `${item.title} ${item.authors.join(" ")}`
            .toLowerCase()
            .includes(query.toLowerCase()),
      ),
    [items, filter, query],
  );
  async function save(value: ShelfBookUpdate) {
    if (!selected) return;
    const saved = await updateShelfBook(selected.id, value);
    setItems((current) =>
      current.map((item) => (item.id === saved.id ? saved : item)),
    );
    setNotice("阅读记录已保存，可核对右侧当前信息。");
  }
  async function add(event: FormEvent) {
    event.preventDefault();
    if (!userId || !newTitle.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const saved = await upsertShelfBook({
        user_id: userId,
        title: newTitle.trim(),
        reading_status: newStatus,
        note: newNote,
      });
      setItems((current) => [
        saved,
        ...current.filter((item) => item.id !== saved.id),
      ]);
      setAdding(false);
      setNewTitle("");
      setNewNote("");
      setSelectedId(saved.id);
      setNotice("图书已加入书架。");
    } catch (caught) {
      setError(formatErrorForDisplay(caught, "添加失败"));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!removal || busy) return;
    setBusy(true);
    try {
      await removeShelfBook(removal.id);
      setItems((current) => current.filter((item) => item.id !== removal.id));
      setSelectedId(null);
      setRemoval(null);
      setNotice("已移出书架。");
    } catch (caught) {
      setError(formatErrorForDisplay(caught, "移除失败，请重试"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="workspace-page library-workspace">
      <div className="workspace-page-heading">
        <div>
          {selected && (
            <button
              className="workspace-text-button"
              onClick={() => setSelectedId(null)}
            >
              <ArrowLeft size={15} />
              我的书架
            </button>
          )}
          <h1>{selected ? "书籍详情" : "我的书架"}</h1>
          <p>{selected ? selected.title : "管理阅读状态、评价与备注"}</p>
        </div>
        <div className="workspace-actions">
          <button
            className="workspace-secondary"
            onClick={() => void load()}
            disabled={loading}
            aria-label="刷新书架"
          >
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
          </button>
          {!selected && (
            <button
              className="workspace-primary"
              onClick={() => {
                setAdding(true);
                setError("");
              }}
            >
              <Plus size={17} />
              添加图书
            </button>
          )}
        </div>
      </div>
      {error && (
        <div className="workspace-error" role="alert">
          {error}
          <button onClick={() => void load()}>重试</button>
        </div>
      )}
      {notice && (
        <div className="workspace-notice" role="status">
          <Check size={16} />
          {notice}
          <button onClick={() => setNotice("")} aria-label="关闭通知">
            ×
          </button>
        </div>
      )}
      {selected ? (
        <BookEditor
          key={selected.id}
          entry={selected}
          onSave={save}
          onClose={() => setSelectedId(null)}
          onRemove={() => setRemoval(selected)}
        />
      ) : (
        <>
          <section className="workspace-counts">
            <button onClick={() => setFilter("all")}>
              <span>全部</span>
              <strong>{loading ? "—" : items.length}</strong>
            </button>
            {Object.entries(READING_LABELS).map(([value, label]) => (
              <button key={value} onClick={() => setFilter(value)}>
                <span>{label}</span>
                <strong>
                  {loading
                    ? "—"
                    : items.filter((item) => item.reading_status === value)
                        .length}
                </strong>
              </button>
            ))}
          </section>
          <div className="library-toolbar">
            <label className="workspace-search">
              <Search size={17} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="书名或作者"
                aria-label="搜索书架"
              />
            </label>
            <div className="workspace-tabs">
              <button
                className={filter === "all" ? "active" : ""}
                onClick={() => setFilter("all")}
              >
                全部
              </button>
              {Object.entries(READING_LABELS).map(([value, label]) => (
                <button
                  key={value}
                  className={filter === value ? "active" : ""}
                  onClick={() => setFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              className="workspace-secondary"
              onClick={() => setList(!list)}
              aria-label={list ? "切换网格视图" : "切换列表视图"}
            >
              {list ? <Grid2X2 size={17} /> : <List size={17} />}
            </button>
          </div>
          {loading && !items.length ? (
            <div className="workspace-loading">正在读取书架…</div>
          ) : !visible.length ? (
            <section className="workspace-panel workspace-empty">
              <BookOpen size={32} />
              <h2>{items.length ? "没有匹配的图书" : "还没有图书"}</h2>
              <p>
                {items.length
                  ? "调整搜索条件或阅读状态筛选。"
                  : "添加第一本书，开始记录阅读情况。"}
              </p>
              <button
                className="workspace-primary"
                onClick={() => setAdding(true)}
              >
                <Plus size={16} />
                添加图书
              </button>
            </section>
          ) : (
            <div className={`library-grid ${list ? "as-list" : ""}`}>
              {visible.map((book) => (
                <button
                  className="library-book"
                  key={book.id}
                  onClick={() => {
                    setSelectedId(book.id);
                    setNotice("");
                  }}
                >
                  <BookCover title={book.title} url={book.cover_url} />
                  <div className="library-book-info">
                    <h2>{book.title}</h2>
                    <p>{book.authors.join(" / ") || "作者信息待补充"}</p>
                    <div className="book-facts">
                      <ReadingBadge status={book.reading_status} />
                      <span>
                        {book.evaluation
                          ? EVALUATION_LABELS[book.evaluation]
                          : "未评价"}
                      </span>
                    </div>
                    {book.note && (
                      <p className="library-note">备注 · {book.note}</p>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </>
      )}
      <Dialog
        open={adding}
        onOpenChange={(value) => {
          if (!busy) setAdding(value);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>添加图书</DialogTitle>
            <DialogDescription>
              填写书名并保存阅读状态，系统将尝试补充书目信息。
            </DialogDescription>
          </DialogHeader>
          <form className="account-form" onSubmit={add}>
            <label>
              书名
              <input
                required
                maxLength={256}
                value={newTitle}
                onChange={(event) => setNewTitle(event.target.value)}
                disabled={busy}
              />
            </label>
            <label>
              阅读状态
              <select
                value={newStatus}
                onChange={(event) =>
                  setNewStatus(event.target.value as ReadingStatus)
                }
                disabled={busy}
              >
                {Object.entries(READING_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              备注
              <textarea
                value={newNote}
                onChange={(event) => setNewNote(event.target.value)}
                disabled={busy}
              />
            </label>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <button className="workspace-primary" disabled={busy}>
              {busy ? "正在保存…" : "保存图书"}
            </button>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={Boolean(removal)}
        onOpenChange={(value) => {
          if (!busy && !value) setRemoval(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>移出书架</AlertDialogTitle>
            <AlertDialogDescription>
              确认将《{removal?.title}
              》移出当前书架？该书的阅读记录将退出当前书架展示。
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
            <button
              className="workspace-primary"
              onClick={() => void remove()}
              disabled={busy}
            >
              {busy ? "正在移除…" : "确认移出"}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
