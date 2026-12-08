/**
 * Email/password form adapted from Sub2API LoginView.vue, LGPL-3.0-or-later.
 * Revision 15871f904056f548dd874a1d069ffc6cdf777b78.
 * React and Cookie API adaptation. See /licenses/sub2api/NOTICE.txt.
 */
import { useEffect, useState, type FormEvent } from "react";
import {
  BookOpen,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
  UserRound,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { requestJson } from "@/lib/api";
import { buildAuthErrorMessage } from "./sub2api-auth-error";
import { WeixinQRCode } from "@/channels/weixin/WeixinQRCode";
import type { UserInfo } from "@/types";

type Options = {
  registration: boolean;
  demo_login: boolean;
  wechat_login: boolean;
};
type DemoUser = { id: string; display_name: string };

export function LoginPage({
  onSelectUser,
}: {
  onSelectUser: (user: UserInfo) => void;
}) {
  const auth = useAuth();
  const [mode, setMode] = useState<"login" | "register" | "demo" | "wechat">(
    "login",
  );
  const [options, setOptions] = useState<Options | null>(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [demoUsers, setDemoUsers] = useState<DemoUser[]>([]);

  useEffect(() => {
    let active = true;
    requestJson<Options>("/auth/options")
      .then((value) => {
        if (active) setOptions(value);
        return value.demo_login
          ? requestJson<DemoUser[]>("/auth/mock-users")
          : [];
      })
      .then((value) => {
        if (active) setDemoUsers(value);
      })
      .catch(() => {
        if (active) setError("暂时无法连接登录服务，请检查后重试。");
      });
    return () => {
      active = false;
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (mode === "register" && password !== confirmation) {
      setError("两次输入的密码不一致");
      return;
    }
    setBusy(true);
    try {
      const credentials = { email: email.trim(), password };
      if (mode === "register")
        await auth.register({ ...credentials, display_name: name.trim() });
      else await auth.loginWithPassword(credentials);
    } catch (caught) {
      setError(
        buildAuthErrorMessage(caught, { fallback: "登录失败，请稍后重试" }),
      );
    } finally {
      setBusy(false);
    }
  }

  async function enterDemo(user: DemoUser) {
    setError("");
    setBusy(true);
    try {
      await auth.loginDemo(user.id);
      onSelectUser({ id: user.id, name: user.display_name, gender: "male" });
    } catch (caught) {
      setError(buildAuthErrorMessage(caught, { fallback: "无法进入演示空间" }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <header className="login-header">
        <BookOpen size={27} />
        <span>AI大模型图书馆智能书籍管理系统</span>
      </header>
      <div className="login-layout">
        <section className="login-intro">
          <BookOpen
            className="login-book"
            strokeWidth={1.2}
            aria-hidden="true"
          />
          <h1>个人阅读空间</h1>
          <p>管理阅读状态，保存长期偏好，发现下一本书。</p>
          <div className="login-capabilities">
            <span>阅读资产管理</span>
            <span>版本化长期记忆</span>
            <span>个性化推荐</span>
            <span>深度研究</span>
          </div>
        </section>
        <section className="login-panel" aria-label="账号登录">
          <div className="workspace-tabs">
            <button
              className={
                mode === "login" || mode === "register" ? "active" : ""
              }
              onClick={() => {
                setMode("login");
                setError("");
              }}
            >
              账号登录
            </button>
            {options?.demo_login && (
              <button
                className={mode === "demo" ? "active" : ""}
                onClick={() => {
                  setMode("demo");
                  setError("");
                }}
              >
                演示身份
              </button>
            )}
            {options?.wechat_login && (
              <button
                className={mode === "wechat" ? "active" : ""}
                onClick={() => {
                  setMode("wechat");
                  setError("");
                }}
              >
                微信扫码
              </button>
            )}
          </div>
          <h2>
            {mode === "register"
              ? "创建阅读账号"
              : mode === "demo"
                ? "选择演示身份"
                : mode === "wechat"
                  ? "微信扫码登录"
                  : "登录阅读空间"}
          </h2>
          <p className="muted">会话、书架与长期记忆归属于您的账号。</p>
          {error && (
            <div className="workspace-error" role="alert">
              {error}
            </div>
          )}
          {mode === "wechat" ? (
            <div className="login-qr">
              <WeixinQRCode />
            </div>
          ) : mode === "demo" ? (
            <div className="demo-users">
              {demoUsers.map((user) => (
                <button
                  disabled={busy}
                  key={user.id}
                  onClick={() => void enterDemo(user)}
                >
                  <UserRound size={22} />
                  <span>
                    {user.display_name}
                    <small>本地演示阅读空间</small>
                  </span>
                  <span>进入 →</span>
                </button>
              ))}
              {!demoUsers.length && <p>暂无可用演示身份，请使用账号注册。</p>}
            </div>
          ) : (
            <form onSubmit={submit} className="account-form">
              {mode === "register" && (
                <label>
                  姓名或昵称
                  <input
                    autoComplete="nickname"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    required
                    maxLength={64}
                    disabled={busy}
                  />
                </label>
              )}
              <label htmlFor="email">
                邮箱地址
                <div className="auth-input">
                  <Mail size={17} />
                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    maxLength={254}
                    placeholder="请输入邮箱地址"
                    disabled={busy}
                  />
                </div>
              </label>
              <label htmlFor="password">
                密码
                <div className="auth-input">
                  <LockKeyhole size={17} />
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete={
                      mode === "register" ? "new-password" : "current-password"
                    }
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    minLength={mode === "register" ? 8 : 1}
                    maxLength={128}
                    required
                    placeholder={
                      mode === "register" ? "至少8个字符" : "请输入密码"
                    }
                    disabled={busy}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "隐藏密码" : "显示密码"}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </label>
              {mode === "register" && (
                <label>
                  确认密码
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                    required
                    minLength={8}
                    maxLength={128}
                    disabled={busy}
                  />
                </label>
              )}
              <button
                className="workspace-primary"
                type="submit"
                disabled={busy}
              >
                {busy ? (
                  <LoaderCircle className="animate-spin" size={17} />
                ) : (
                  <LockKeyhole size={17} />
                )}
                {busy
                  ? "正在处理…"
                  : mode === "register"
                    ? "创建账号并进入"
                    : "登录工作台"}
              </button>
              {options?.registration && (
                <p className="auth-mode-switch">
                  {mode === "register" ? "已有账号？" : "首次使用？"}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setMode(mode === "register" ? "login" : "register");
                      setError("");
                      setPassword("");
                      setConfirmation("");
                    }}
                  >
                    {mode === "register" ? "返回登录" : "创建账号"}
                  </button>
                </p>
              )}
            </form>
          )}
        </section>
      </div>
      <footer className="login-footer">
        <a href="/licenses/sub2api/NOTICE.txt" target="_blank" rel="noreferrer">
          开源组件与许可
        </a>
      </footer>
    </main>
  );
}
