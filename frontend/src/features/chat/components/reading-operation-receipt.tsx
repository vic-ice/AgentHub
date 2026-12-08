import { useMemo, useState } from "react";
import { ArrowRight, BookOpen, CheckCircle2, RefreshCw } from "lucide-react";
import { getBookshelf, getCurrentUserId } from "@/lib/api";
import { formatErrorForDisplay } from "@/lib/errors";
import {
  BookCover,
  EVALUATION_LABELS,
  READING_LABELS,
  ReadingBadge,
  navigateToBook,
} from "@/features/workspace/book-presentation";
import type { ShelfBook, ToolCallInfo } from "@/types";

type Change = {
  title: string;
  reading_status?: string | null;
  evaluation?: string | null;
  note?: string | null;
};
type Receipt = {
  id: string;
  changes: Change[];
  partial: boolean;
  clarification: string;
};

export function ReadingOperationReceipt({
  tools,
  publishedReceipts,
}: {
  tools: ToolCallInfo[];
  publishedReceipts?: unknown;
}) {
  const [current, setCurrent] = useState<ShelfBook[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [checked, setChecked] = useState(false);
  const receipts = useMemo(() => {
    const results: Receipt[] = [];
    const receiptTools =
      Array.isArray(publishedReceipts) && publishedReceipts.length
        ? publishedReceipts.map((payload, index) => ({
            id: `reading-${index}`,
            output: JSON.stringify(payload),
          }))
        : tools;
    for (const tool of receiptTools) {
      if (!tool.output) continue;
      try {
        const payload = JSON.parse(tool.output);
        if (
          !["committed", "partial", "noop_duplicate"].includes(
            payload.status,
          ) ||
          !Array.isArray(payload.reading_changes)
        )
          continue;
        const changes = payload.reading_changes.filter(
          (item: unknown): item is Change =>
            Boolean(
              item &&
              typeof item === "object" &&
              "title" in item &&
              typeof item.title === "string",
            ),
        );
        if (changes.length)
          results.push({
            id: tool.id,
            changes,
            partial: payload.status === "partial",
            clarification:
              typeof payload.clarification_question === "string"
                ? payload.clarification_question
                : "",
          });
      } catch {
        /* Only structured committed business receipts are rendered. */
      }
    }
    return results;
  }, [tools, publishedReceipts]);
  async function verify() {
    const userId = getCurrentUserId();
    if (!userId || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await getBookshelf({ userId });
      setCurrent(result.items);
      setChecked(true);
    } catch (caught) {
      setError(formatErrorForDisplay(caught, "书架核验失败"));
    } finally {
      setBusy(false);
    }
  }
  if (!receipts.length) return null;
  return (
    <div className="reading-receipt-layout">
      <div>
        {receipts.map((receipt) => (
          <section
            className="reading-operation-receipt"
            key={receipt.id}
            aria-label="阅读操作回执"
          >
            <h3>
              <CheckCircle2 size={20} />
              {receipt.partial ? "已保存的阅读更新" : "阅读记录已更新"}
            </h3>
            {receipt.changes.map((change, index) => (
              <div className="receipt-book" key={`${change.title}-${index}`}>
                <h4>
                  <BookOpen size={17} />
                  {change.title}
                </h4>
                <table>
                  <thead>
                    <tr>
                      <th>更新字段</th>
                      <th>保存结果</th>
                      <th>处理状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {change.reading_status && (
                      <tr>
                        <td>阅读状态</td>
                        <td>
                          {READING_LABELS[change.reading_status] ??
                            change.reading_status}
                        </td>
                        <td>
                          <CheckCircle2 size={14} />
                          已保存
                        </td>
                      </tr>
                    )}
                    {change.evaluation && (
                      <tr>
                        <td>阅读评价</td>
                        <td>
                          {EVALUATION_LABELS[change.evaluation] ??
                            change.evaluation}
                        </td>
                        <td>
                          <CheckCircle2 size={14} />
                          已保存
                        </td>
                      </tr>
                    )}
                    {typeof change.note === "string" && (
                      <tr>
                        <td>阅读备注</td>
                        <td>{change.note || "已清空"}</td>
                        <td>
                          <CheckCircle2 size={14} />
                          已保存
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
                <button
                  className="workspace-text-button"
                  onClick={() => navigateToBook(undefined, change.title)}
                >
                  查看书架详情 <ArrowRight size={14} />
                </button>
              </div>
            ))}
            {receipt.clarification && (
              <p className="receipt-clarification">
                待确认 · {receipt.clarification}
              </p>
            )}
            <div className="workspace-actions">
              <button
                className="workspace-secondary"
                onClick={() => void verify()}
                disabled={busy}
              >
                <RefreshCw size={15} className={busy ? "animate-spin" : ""} />
                {busy ? "正在读取…" : "核对当前书架"}
              </button>
              <button
                className="workspace-text-button"
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent("agenthub:navigate", {
                      detail: { view: "memory" },
                    }),
                  )
                }
              >
                查看关联记忆
              </button>
            </div>
          </section>
        ))}
      </div>
      {checked && (
        <aside className="receipt-current">
          <h3>书架当前记录</h3>
          {receipts
            .flatMap((receipt) => receipt.changes)
            .map((change) => {
              const book = current.find((item) => item.title === change.title);
              return (
                <div key={change.title}>
                  {book ? (
                    <>
                      <BookCover title={book.title} url={book.cover_url} />
                      <h4>{book.title}</h4>
                      <ReadingBadge status={book.reading_status} />
                      <dl>
                        <dt>阅读评价</dt>
                        <dd>
                          {book.evaluation
                            ? EVALUATION_LABELS[book.evaluation]
                            : "未评价"}
                        </dd>
                        <dt>阅读备注</dt>
                        <dd>{book.note || "暂无备注"}</dd>
                      </dl>
                      <small>已从书架接口读取当前状态</small>
                    </>
                  ) : (
                    <p>当前书架中未找到《{change.title}》，可进入书架核对。</p>
                  )}
                </div>
              );
            })}
        </aside>
      )}
      {error && (
        <div className="workspace-error" role="alert">
          {error}
          <button onClick={() => void verify()}>重试</button>
        </div>
      )}
    </div>
  );
}
