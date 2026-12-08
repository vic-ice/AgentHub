import { useState } from "react";
import {
  BarChart3,
  BookOpen,
  Brain,
  ChevronRight,
  ChevronsLeft,
  FlaskConical,
  Home,
  LogOut,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Settings,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenuButton,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ConversationInDB } from "@/types";

export type WorkspaceView =
  | "home"
  | "chat"
  | "bookshelf"
  | "memory"
  | "search"
  | "recommend"
  | "research"
  | "settings"
  | "usage"
  | "execution";
export const WORKSPACE_LABELS: Record<WorkspaceView, string> = {
  home: "阅读工作台",
  chat: "智能对话",
  bookshelf: "我的书架",
  memory: "长期记忆",
  search: "图书查找",
  recommend: "个性化推荐",
  research: "深度研究",
  settings: "模型与服务",
  usage: "用量统计",
  execution: "本轮执行",
};
const destinations = [
  { view: "home", icon: Home },
  { view: "chat", icon: MessageSquare },
  { view: "bookshelf", icon: BookOpen },
  { view: "memory", icon: Brain },
  { view: "search", icon: Search },
  { view: "recommend", icon: Sparkles },
  { view: "research", icon: FlaskConical },
] as const;

type Props = {
  view: WorkspaceView;
  onNavigate: (view: WorkspaceView) => void;
  userName: string;
  onLogout: () => void;
  conversations: ConversationInDB[];
  threadId: string;
  onOpenConversation: (conversation: ConversationInDB) => void;
  onRenameConversation: (conversation: ConversationInDB) => void;
  onDeleteConversation: (conversation: ConversationInDB) => void;
  onCreateConversation: () => void;
  hasMore: boolean;
  onLoadMore: () => void;
  isLoadingMore: boolean;
};

export function WorkspaceSidebar(props: Props) {
  const { state, toggleSidebar, isMobile, setOpenMobile } = useSidebar();
  const [search, setSearch] = useState("");
  const collapsed = state === "collapsed" && !isMobile;
  function navigate(view: WorkspaceView) {
    props.onNavigate(view);
    if (isMobile) setOpenMobile(false);
  }
  return (
    <Sidebar variant="floating" collapsible="icon" className="reading-sidebar">
      <SidebarHeader className="p-4">
        <div className="workspace-brand">
          <BookOpen size={30} strokeWidth={1.6} />
          {!collapsed && (
            <div>
              <strong>智能书籍管理</strong>
              <small>个人阅读空间</small>
            </div>
          )}
          {!collapsed && (
            <button
              className="icon-button ml-auto"
              onClick={toggleSidebar}
              aria-label="收起导航"
            >
              <ChevronsLeft size={16} />
            </button>
          )}
        </div>
        {collapsed && (
          <button
            onClick={toggleSidebar}
            className="icon-button"
            aria-label="展开导航"
          >
            <ChevronRight size={18} />
          </button>
        )}
      </SidebarHeader>
      <SidebarContent className="px-3 pt-4">
        <nav aria-label="主要功能导航" className="workspace-nav">
          {destinations.map(({ view, icon: Icon }) => (
            <SidebarMenuButton
              key={view}
              tooltip={WORKSPACE_LABELS[view]}
              isActive={
                props.view === view ||
                (view === "chat" && props.view === "execution")
              }
              onClick={() => navigate(view)}
              className="h-11 rounded-lg px-3 text-[14px]"
            >
              <Icon size={18} />
              <span>{WORKSPACE_LABELS[view]}</span>
            </SidebarMenuButton>
          ))}
        </nav>
        {!collapsed && props.view === "chat" && (
          <section className="conversation-nav">
            <div className="flex items-center justify-between">
              <h2>最近对话</h2>
              <button
                className="icon-button"
                onClick={props.onCreateConversation}
                aria-label="新建对话"
              >
                <Plus size={17} />
              </button>
            </div>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="搜索对话"
              aria-label="搜索对话"
            />
            {props.conversations
              .filter((item) =>
                item.title.toLowerCase().includes(search.toLowerCase()),
              )
              .map((item) => (
                <div
                  key={item.thread_id}
                  className={`conversation-nav-row ${props.threadId === item.thread_id ? "active" : ""}`}
                >
                  <button
                    onClick={() => {
                      props.onOpenConversation(item);
                      if (isMobile) setOpenMobile(false);
                    }}
                    title={item.title}
                  >
                    {item.title}
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        className="icon-button"
                        aria-label={`管理对话 ${item.title}`}
                      >
                        <MoreHorizontal size={16} />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onClick={() => props.onRenameConversation(item)}
                      >
                        <Pencil size={14} />
                        重命名
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => props.onDeleteConversation(item)}
                      >
                        <Trash2 size={14} />
                        删除对话
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              ))}
            {!props.conversations.length && (
              <p className="muted py-3 text-sm">
                还没有对话，开始记录阅读情况。
              </p>
            )}
            {props.hasMore && (
              <button
                className="workspace-text-button"
                onClick={props.onLoadMore}
                disabled={props.isLoadingMore}
              >
                {props.isLoadingMore ? "正在加载…" : "加载更多对话"}
              </button>
            )}
          </section>
        )}
      </SidebarContent>
      <SidebarFooter className="border-t border-border px-3 py-4">
        <SidebarMenuButton
          tooltip="模型与服务"
          isActive={props.view === "settings"}
          onClick={() => navigate("settings")}
        >
          <Settings size={18} />
          <span>模型与服务</span>
        </SidebarMenuButton>
        <SidebarMenuButton
          tooltip="用量统计"
          isActive={props.view === "usage"}
          onClick={() => navigate("usage")}
        >
          <BarChart3 size={18} />
          <span>用量统计</span>
        </SidebarMenuButton>
        <div className="workspace-user">
          <span className="reader-avatar">{props.userName.slice(0, 1)}</span>
          {!collapsed && (
            <span className="min-w-0 flex-1 truncate">{props.userName}</span>
          )}
          <button
            className="icon-button"
            onClick={props.onLogout}
            aria-label="退出登录"
            title="退出登录"
          >
            <LogOut size={17} />
          </button>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
