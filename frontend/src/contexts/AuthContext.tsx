import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { requestJson, setCurrentUserId } from "@/lib/api";

export interface User {
  id: string;
  display_name: string;
  is_mock_user: boolean;
}
type AuthStatus = { authenticated: boolean; user?: User | null };
type Credentials = { email: string; password: string };
interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (token: string) => Promise<void>;
  loginWithPassword: (credentials: Credentials) => Promise<void>;
  register: (input: Credentials & { display_name: string }) => Promise<void>;
  loginDemo: (userId: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}
const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setLoading] = useState(true);
  const requestVersion = useRef(0);
  const applyUser = useCallback((next: User | null) => {
    setCurrentUserId(next?.id ?? null);
    setUser(next);
    setLoading(false);
  }, []);
  const refreshUser = useCallback(async () => {
    const version = requestVersion.current += 1;
    try {
      const result = await requestJson<AuthStatus>("/auth/status");
      if (version === requestVersion.current)
        applyUser(result.authenticated ? (result.user ?? null) : null);
    } catch {
      if (version === requestVersion.current) applyUser(null);
    }
  }, [applyUser]);
  const authenticate = useCallback(
    async (path: string, payload: object) => {
      requestVersion.current += 1;
      const result = await requestJson<AuthStatus>(path, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (!result.authenticated || !result.user)
        throw new Error("登录未完成，请重试");
      applyUser(result.user);
      localStorage.setItem("agenthub_session_changed", String(Date.now()));
    },
    [applyUser],
  );
  const logout = useCallback(async () => {
    await requestJson("/auth/logout", { method: "POST" });
    requestVersion.current += 1;
    applyUser(null);
    localStorage.removeItem("agenthub_user_id");
    localStorage.setItem("agenthub_session_changed", String(Date.now()));
  }, [applyUser]);
  useEffect(() => {
    void refreshUser();
    const expired = () => {
      requestVersion.current += 1;
      applyUser(null);
    };
    const sync = (event: StorageEvent) => {
      if (event.key === "agenthub_session_changed") void refreshUser();
    };
    window.addEventListener("agenthub:session-expired", expired);
    window.addEventListener("storage", sync);
    return () => {
      requestVersion.current += 1;
      window.removeEventListener("agenthub:session-expired", expired);
      window.removeEventListener("storage", sync);
    };
  }, [applyUser, refreshUser]);
  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        isLoading,
        login: refreshUser,
        refreshUser,
        logout,
        loginWithPassword: (credentials) =>
          authenticate("/auth/login", credentials),
        register: (input) => authenticate("/auth/register", input),
        loginDemo: (userId) =>
          authenticate("/auth/mock-login", { user_id: userId }),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
}
