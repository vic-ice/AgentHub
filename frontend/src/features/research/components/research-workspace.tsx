import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ChevronRight,
  CircleStop,
  Copy,
  ExternalLink,
  FileText,
  FlaskConical,
  RefreshCw,
  Search,
} from "lucide-react";
import {
  cancelResearchRun,
  getResearchState,
  getHistory,
  listResearchRuns,
  requestJson,
} from "@/lib/api";
import { formatErrorForDisplay } from "@/lib/errors";
import { MarkdownContent } from "@/components/ui/markdown-content";
import type { ResearchRun, ResearchStateResult } from "@/types";

type Report = {
  final_answer: string;
  report_status: string;
  sources: {
    evidence_id: string;
    source_title: string;
    source_url: string;
    claim: string;
  }[];
};
type Tab = "overview" | "evidence" | "steps" | "report";
const STATUS: Record<string, string> = {
  active: "进行中",
  completed: "已完成",
  cancelled: "已停止",
  failed: "失败",
};
function date(value: string | null) {
  return value ? new Date(value).toLocaleString("zh-CN") : "—";
}

export function ResearchWorkspace({
  userId,
  onStart,
  modelAvailable,
}: {
  userId: string | null;
  onStart: (objective: string) => void;
  modelAvailable: boolean;
}) {
  const [runs, setRuns] = useState<ResearchRun[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ResearchStateResult | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [objective, setObjective] = useState("");
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState("");
  const [reportError, setReportError] = useState("");
  const [notice, setNotice] = useState("");
  const [stopping, setStopping] = useState(false);
  const loadRuns = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError("");
    try {
      const result = await listResearchRuns({ userId, limit: 100 });
      setRuns(result.runs);
    } catch (caught) {
      setError(formatErrorForDisplay(caught, "无法读取研究任务"));
    } finally {
      setLoading(false);
    }
  }, [userId]);
  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);
  useEffect(() => {
    if (!userId || !selectedId) {
      setDetail(null);
      setReport(null);
      return;
    }
    let active = true;
    setDetail(null);
    setReport(null);
    setDetailLoading(true);
    setReportError("");
    let loading = false;
    let terminal = false;
    async function load() {
      if (loading || terminal) return;
      loading = true;
      try {
        const result = await getResearchState({
          userId: userId!,
          runId: selectedId!,
          limitSteps: 100,
          limitEvidence: 100,
        });
        if (!active) return;
        setDetail(result);
        terminal = ["completed", "failed", "cancelled"].includes(result.run.status);
        if (result.run.status === "completed") {
          try {
            const value = await requestJson<Report>(
              `/research/${selectedId}/report?user_id=${encodeURIComponent(userId!)}&limit_steps=200&limit_evidence=200`,
            );
            if (result.run.thread_id) {
              const history = await getHistory(result.run.thread_id).catch(() => null);
              const published = [...(history?.messages ?? [])].reverse().find(
                (message) => message.type === "ai" && message.custom_data?.research_run_id === selectedId,
              );
              if (published?.content) value.final_answer = published.content;
            }
            if (active) setReport(value);
          } catch (caught) {
            if (active)
              setReportError(formatErrorForDisplay(caught, "报告读取失败"));
          }
        }
      } catch (caught) {
        if (active) setError(formatErrorForDisplay(caught, "无法读取研究详情"));
      } finally {
        loading = false;
        if (active) setDetailLoading(false);
      }
    }
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [userId, selectedId]);
  async function stop() {
    if (!userId || !selectedId || stopping) return;
    setStopping(true);
    setError("");
    try {
      setDetail(await cancelResearchRun({ userId, runId: selectedId }));
      await loadRuns();
    } catch (caught) {
      setError(formatErrorForDisplay(caught, "停止研究失败"));
    } finally {
      setStopping(false);
    }
  }
  async function copyReport() {
    try {
      await navigator.clipboard.writeText(report?.final_answer ?? "");
      setNotice("报告已复制");
    } catch {
      setNotice("浏览器未允许复制，请选择报告内容复制。");
    }
  }
  function start(event: FormEvent) {
    event.preventDefault();
    if (objective.trim() && modelAvailable) onStart(objective.trim());
  }
  const visible = runs.filter((run) => !filter || run.status === filter);
  return (
    <div className="workspace-page research-workspace">
      <div className="workspace-page-heading">
        <div>
          {selectedId && (
            <button
              className="workspace-text-button"
              onClick={() => setSelectedId(null)}
            >
              <ArrowLeft size={15} />
              任务列表
            </button>
          )}
          <h1>{selectedId ? "研究任务详情" : "深度研究"}</h1>
          <p>
            {detail?.run.objective ??
              "围绕研究目标检索来源、核验证据并生成报告"}
          </p>
        </div>
        <button
          className="workspace-secondary"
          onClick={() => void loadRuns()}
          disabled={loading}
        >
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
          刷新任务
        </button>
      </div>
      {error && (
        <div className="workspace-error" role="alert">
          {error}
          <button onClick={() => void loadRuns()}>重试</button>
        </div>
      )}
      {notice && (
        <div className="workspace-notice" role="status">
          {notice}
        </div>
      )}
      {!selectedId ? (
        <>
          <form className="workspace-panel research-start" onSubmit={start}>
            <h2>
              <FlaskConical size={19} />
              发起研究任务
            </h2>
            <label>
              研究目标
              <textarea
                value={objective}
                onChange={(event) => setObjective(event.target.value)}
                maxLength={4000}
                required
                placeholder="例如，为已掌握Python基础的读者规划深度学习入门阅读路线"
              />
            </label>
            <div>
              <p className="muted">由您主动开启，按研究目标独立检索。</p>
              <button
                className="workspace-primary"
                disabled={!objective.trim() || !modelAvailable}
              >
                <Search size={16} />
                发起研究
              </button>
            </div>
            {!modelAvailable && (
              <p className="muted">请先在模型与服务中配置可用的对话模型。</p>
            )}
          </form>
          <section className="workspace-panel research-list">
            <div className="workspace-panel-heading">
              <h2>研究任务列表</h2>
              <span className="muted">{visible.length} 项</span>
            </div>
            <div className="workspace-tabs">
              <button
                className={!filter ? "active" : ""}
                onClick={() => setFilter("")}
              >
                全部
              </button>
              {Object.entries(STATUS).map(([value, label]) => (
                <button
                  key={value}
                  onClick={() => setFilter(value)}
                  className={filter === value ? "active" : ""}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="workspace-table-wrap">
              <table className="workspace-table">
                <thead>
                  <tr>
                    <th>研究目标</th>
                    <th>状态</th>
                    <th>创建时间</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((run) => (
                    <tr key={run.id}>
                      <td>{run.objective}</td>
                      <td>
                        <span
                          className={`research-status status-${run.status}`}
                        >
                          {STATUS[run.status] ?? run.status}
                        </span>
                      </td>
                      <td>{date(run.created_at)}</td>
                      <td>
                        <button
                          className="workspace-text-button"
                          onClick={() => {
                            setSelectedId(run.id);
                            setTab(
                              run.status === "completed"
                                ? "report"
                                : "overview",
                            );
                            setError("");
                          }}
                        >
                          {run.status === "completed" ? "查看报告" : "查看进度"}
                          <ChevronRight size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!visible.length && (
              <div className="workspace-empty">
                <FlaskConical size={28} />
                <p>{loading ? "正在读取任务…" : "暂无研究任务"}</p>
              </div>
            )}
          </section>
        </>
      ) : detailLoading ? (
        <div className="workspace-loading">正在读取研究详情…</div>
      ) : (
        detail && (
          <>
            <div className="research-detail-heading">
              <span className={`research-status status-${detail.run.status}`}>
                {STATUS[detail.run.status]}
              </span>
              <span className="muted">
                更新于 {date(detail.run.updated_at)}
              </span>
              {detail.run.status === "active" && (
                <button
                  className="workspace-secondary"
                  onClick={() => void stop()}
                  disabled={stopping}
                >
                  <CircleStop size={15} />
                  {stopping ? "正在停止…" : "停止研究"}
                </button>
              )}
            </div>
            <div className="workspace-tabs">
              {(
                [
                  ["overview", "概览"],
                  ["evidence", "证据"],
                  ["steps", "执行步骤"],
                  ["report", "报告"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  className={tab === value ? "active" : ""}
                  onClick={() => setTab(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            {tab === "overview" && (
              <div className="research-overview">
                <section className="workspace-panel">
                  <h2>实际执行步骤</h2>
                  <ol className="research-timeline">
                    {detail.steps.slice(-8).map((step, index) => (
                      <li key={step.id ?? index}>
                        <span
                          className={`step-marker ${step.status === "completed" ? "done" : ""}`}
                        >
                          {index + 1}
                        </span>
                        <div>
                          <h3>{step.title || step.step_type}</h3>
                          <p>{step.rationale || step.query || step.status}</p>
                          <small>{date(step.created_at)}</small>
                        </div>
                      </li>
                    ))}
                  </ol>
                  {!detail.steps.length && (
                    <p className="workspace-empty compact">
                      执行步骤尚未产生。
                    </p>
                  )}
                </section>
                <aside>
                  {(
                    [
                      ["已知事实", detail.state.known_facts],
                      ["证据缺口", detail.state.gaps],
                      ["信息冲突", detail.state.conflicts],
                      ["下一步", detail.state.next_actions],
                    ] as const
                  ).map(([title, items]) => (
                    <section
                      className="workspace-panel research-facts"
                      key={title}
                    >
                      <h2>{title}</h2>
                      {items.length ? (
                        <ul>
                          {items.map((text, index) => (
                            <li key={index}>{text}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="muted">暂无记录</p>
                      )}
                    </section>
                  ))}
                </aside>
              </div>
            )}
            {tab === "evidence" && (
              <section className="workspace-panel evidence-list">
                <div className="workspace-panel-heading">
                  <h2>来源与证据</h2>
                  <span className="muted">
                    已加载 {detail.evidence.length} 条
                  </span>
                </div>
                {detail.evidence.map((item, index) => (
                  <article key={item.id ?? index}>
                    <h3>
                      <FileText size={17} />
                      {item.source_title || "未命名来源"}
                    </h3>
                    <p>{item.claim}</p>
                    <div className="book-facts">
                      <span>来源类型 · {item.source_type}</span>
                      <span>
                        证据质量 ·{" "}
                        {
                          {
                            high: "高",
                            medium: "中",
                            low: "低",
                            unknown: "待评估",
                          }[item.quality]
                        }
                      </span>
                    </div>
                    {item.source_url && (
                      <a
                        href={item.source_url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        查看来源 <ExternalLink size={13} />
                      </a>
                    )}
                    <details>
                      <summary>查看证据片段</summary>
                      <p>{item.excerpt || "暂无片段"}</p>
                    </details>
                  </article>
                ))}
                {!detail.evidence.length && (
                  <p className="workspace-empty">暂无来源证据。</p>
                )}
              </section>
            )}
            {tab === "steps" && (
              <section className="workspace-panel">
                <h2 className="panel-padding">执行步骤</h2>
                <div className="workspace-table-wrap">
                  <table className="workspace-table">
                    <thead>
                      <tr>
                        <th>步骤</th>
                        <th>处理内容</th>
                        <th>状态</th>
                        <th>时间</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.steps.map((step, index) => (
                        <tr key={step.id ?? index}>
                          <td>{index + 1}</td>
                          <td>
                            <strong>{step.title || step.step_type}</strong>
                            <p>{step.rationale || step.query}</p>
                            {step.error && (
                              <p className="text-destructive">{step.error}</p>
                            )}
                          </td>
                          <td>{step.status}</td>
                          <td>{date(step.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
            {tab === "report" && (
              <div className="research-report-layout">
                <section className="workspace-panel research-report">
                  <div className="workspace-panel-heading">
                    <h2>研究报告</h2>
                    {report?.final_answer && (
                      <button onClick={() => void copyReport()}>
                        <Copy size={15} />
                        复制报告
                      </button>
                    )}
                  </div>
                  {reportError ? (
                    <div role="alert" className="workspace-error">
                      {reportError}
                    </div>
                  ) : report?.final_answer ? (
                    <MarkdownContent content={report.final_answer} />
                  ) : (
                    <div className="workspace-empty">
                      <FileText size={28} />
                      <p>
                        {detail.run.status === "active"
                          ? "研究进行中，报告将在完成后显示。"
                          : "该任务暂无可展示的最终报告。"}
                      </p>
                    </div>
                  )}
                </section>
                <aside className="workspace-panel report-sources">
                  <h2>来源与证据</h2>
                  {report?.sources.map((source, index) => (
                    <div key={source.evidence_id ?? index}>
                      <h3>
                        <ExternalLink size={15} />
                        {source.source_title || `来源 ${index + 1}`}
                      </h3>
                      {source.claim && <p>{source.claim}</p>}
                      {source.source_url && (
                        <a
                          href={source.source_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          查看来源 ↗
                        </a>
                      )}
                    </div>
                  ))}
                  {!report?.sources.length && (
                    <p className="muted">暂无关联来源</p>
                  )}
                  <button
                    className="workspace-secondary"
                    onClick={() => setTab("steps")}
                  >
                    查看研究过程
                  </button>
                </aside>
              </div>
            )}
          </>
        )
      )}
    </div>
  );
}
