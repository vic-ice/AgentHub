import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { BookOpen, Languages, Moon, Share2, Sun } from "lucide-react"

import {
  createConversation,
  deleteConversation,
  generateTitle,
  getConversationTitle,
  getCurrentUserId,
  getHistory,
  listConversations,
  loadMoreConversations,
  recordRecommendationSignal,
  setConversationTitle,
  setCurrentUserId,
  streamChat,
} from "@/lib/api"
import type {
  ChatMessage,
  CompletedExecutionStep,
  ConversationInDB,
  LocalChatMessage,
  StreamEvent,
  ToolCallEvent,
  ToolCallInfo,
  UserInfo,
} from "@/types"
import { useThinkingMode } from "@/hooks/use-thinking-mode"
import { useTheme } from "@/hooks/use-theme"
import { useModels } from "@/hooks/use-models"
import { useAuth } from "@/contexts/AuthContext"
import {
  ConversationRenameDialog,
  DeleteConversationDialog,
  MemoryManagementDialog,
  ShareDialog,
  TokenStatsPanel,
  TurnDAGSidebar,
} from "@/features/chat/components"
import { ProviderConfigDialog } from "@/features/chat/components/provider-config-workbench-v2"
import { AppProviderConfigDialog } from "@/features/chat/components/app-provider-config-dialog"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import {
  getErrorMessage,
  isDefaultConversationTitle,
  normalizeChatMessage,
  readThreadIdFromUrl,
  writeToUrl,
  sanitizeTitle,
  sortConversationsByUpdatedAt,
  toLocalMessage,
} from "@/features/chat/utils"

import { useI18n } from "@/i18n"
import { HomePage } from "@/pages/home-page"
import { ReadingHome } from "@/pages/reading-home"
import { WorkspaceSidebar, WORKSPACE_LABELS, type WorkspaceView } from "@/features/workspace/workspace-sidebar"
import { DiscoveryWorkspace } from "@/features/workspace/discovery-workspace"
import { Toaster } from "@/components/ui/toaster"
import { formatDiagnosticDetails } from "@/lib/errors"
import {
  findRecentDetailRequestTarget,
  findRecentFollowUpMatch,
  type FollowUpQuestionOption,
  type FollowUpSendContext,
} from "@/features/chat/recommendation-followups"

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const ChatMainPanel = lazy(() =>
  import("@/features/chat/components/chat-main-panel").then(module => ({ default: module.ChatMainPanel })),
)
const ResearchView = lazy(() =>
  import("@/features/research/components/research-view").then(module => ({ default: module.ResearchView })),
)
const BookshelfView = lazy(() =>
  import("@/features/bookshelf/components/bookshelf-view").then(module => ({ default: module.BookshelfView })),
)

function WorkspacePanelFallback() {
  return (
    <div className="flex h-full flex-col gap-4 p-6" aria-label="正在加载工作区">
      <div className="h-10 w-44 animate-pulse rounded-lg bg-muted" />
      <div className="h-20 animate-pulse rounded-xl bg-muted/70" />
      <div className="h-32 animate-pulse rounded-xl bg-muted/50" />
    </div>
  )
}

function App() {
  const { t, toggleLocale } = useI18n()
  const { theme, toggleTheme } = useTheme()
  const defaultConversationTitle = t("conversation.defaultTitle")

  const [conversations, setConversations] = useState<ConversationInDB[]>([])
  const [threadId, setThreadId] = useState("")
  // Pagination state for conversations
  const [conversationsOffset, setConversationsOffset] = useState(0)
  const [hasMoreConversations, setHasMoreConversations] = useState(false)
  const [isLoadingMoreConversations, setIsLoadingMoreConversations] = useState(false)

  const {
    user: authUser,
    isAuthenticated,
    isLoading: isAuthLoading,
    logout,
  } = useAuth()
  const effectiveUserId = authUser?.id ?? null
  const isLoggedIn = isAuthenticated
  const currentUser = authUser
    ? { id: authUser.id, name: authUser.display_name, gender: "male" as const }
    : null
  const setUserId = useCallback((id: string | null) => {
    setCurrentUserId(id)
    writeToUrl(id, null)
  }, [])

  // Thinking mode state - persisted per conversation in localStorage
  const { thinkingMode, setThinkingMode } = useThinkingMode(threadId)

  // Model selection state - persisted per conversation in localStorage
  const {
    models,
    setSelectedModel,
    getEffectiveModel,
    getSelectedModelInfo,
    refreshModels,
  } = useModels(threadId, isLoggedIn, effectiveUserId)

  // Handle user switch - go back to home page
  const handleSwitchUser = useCallback(async () => {
    try {
      await logout()
    } catch (error) {
      setAppError(getErrorMessage(error, "退出登录失败，请重试"))
      return
    }
    // Clear cached conversation state after the Cookie session ends.
    setConversations([])
    setThreadId("")
    setMessages([])
    messagesRef.current = []
    conversationDraftsRef.current.clear()
    setConversationTitleState(defaultConversationTitle)
    setDraftTitle(defaultConversationTitle)
    setConversationsOffset(0)
    setHasMoreConversations(false)
    setSelectedRequestId(null)
    setAppError(null)
    setMainView("home")
    for (const controller of streamControllersRef.current.values()) {
      controller.abort()
    }
    streamControllersRef.current.clear()
    setIsStreaming(false)

    setUserId(null)
    setCurrentUserId(null)
  }, [setUserId, logout, defaultConversationTitle])

  // Track if we need to re-initialize after user login
  const [needsReinit, setNeedsReinit] = useState(false)

  // Get the effective model ID (selected or default)
  const effectiveSelectedModel = getEffectiveModel()

  // Auto-sync thinking mode when model changes
  // If the selected model has thinking enabled, automatically turn on thinking mode
  useEffect(() => {
    const selectedModelInfo = getSelectedModelInfo()
    if (selectedModelInfo?.thinking) {
      setThinkingMode(true)
    }
  }, [effectiveSelectedModel, getSelectedModelInfo, setThinkingMode])

  // Get current model info to check if it supports thinking
  const [conversationTitle, setConversationTitleState] = useState(
    defaultConversationTitle,
  )
  const [draftTitle, setDraftTitle] = useState(defaultConversationTitle)

  const [messages, setMessages] = useState<LocalChatMessage[]>([])

  const [appError, setAppError] = useState<string | null>(null)
  const [isInitializing, setIsInitializing] = useState(true)
  const [isLoadingConversation, setIsLoadingConversation] = useState(false)
  const [isSavingTitle, setIsSavingTitle] = useState(false)
  const [isStreaming, setIsStreaming] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false) // Processing, no content received yet
  const [isAgentThinking, setIsAgentThinking] = useState(false)
  const [, setActiveToolCall] = useState<ToolCallEvent | null>(null)
  const [calledTools, setCalledTools] = useState<ToolCallInfo[]>([])
  const [thinkingContent, setThinkingContent] = useState("") // Accumulated thinking content

  // Toggle for showing/hiding the sidebar process panel

  // Selected request_id for viewing historical DAG
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(
    null,
  )
  const [liveExecutionSteps, setLiveExecutionSteps] = useState<
    CompletedExecutionStep[]
  >([])

  const [renameTarget, setRenameTarget] = useState<ConversationInDB | null>(
    null,
  )
  const [deleteTarget, setDeleteTarget] = useState<ConversationInDB | null>(
    null,
  )
  const [showShareDialog, setShowShareDialog] = useState(false)
  const [showMemoryDialog, setShowMemoryDialog] = useState(false)
  const [showProviderConfig, setShowProviderConfig] = useState(false)
  const [showAppProviderConfig, setShowAppProviderConfig] = useState(false)
  const [mainView, setMainView] = useState<WorkspaceView>(() => {
    const hash = window.location.hash.replace(/^#\//, "")
    return hash in WORKSPACE_LABELS
      ? (hash as WorkspaceView)
      : readThreadIdFromUrl()
        ? "chat"
        : "home"
  })
  const [selectedBook, setSelectedBook] = useState<{
    id?: string
    title?: string
  }>({})
  const [settingsTab, setSettingsTab] = useState<"models" | "services">(
    "models",
  )
  const [usageThreadId, setUsageThreadId] = useState("")
  useEffect(() => {
    const url = new URL(window.location.href)
    url.hash = `/${mainView}`
    window.history.replaceState({}, "", url)
  }, [mainView])
  useEffect(() => {
    const navigate = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          view: WorkspaceView
          bookId?: string
          title?: string
        }>
      ).detail
      if (!detail || !(detail.view in WORKSPACE_LABELS)) return
      setSelectedBook({ id: detail.bookId, title: detail.title })
      setMainView(detail.view)
    }
    window.addEventListener("agenthub:navigate", navigate)
    return () => window.removeEventListener("agenthub:navigate", navigate)
  }, [])

  const abortControllerRef = useRef<AbortController | null>(null)
  const streamControllersRef = useRef<Map<string, AbortController>>(new Map())
  const streamingPlaceholderIdsRef = useRef<Map<string, string>>(new Map())
  const streamTokenBuffersRef = useRef<Map<string, string>>(new Map())
  const streamTokenFramesRef = useRef<Map<string, number>>(new Map())
  const conversationDraftsRef = useRef<Map<string, LocalChatMessage[]>>(
    new Map(),
  )
  const activeThreadIdRef = useRef(threadId)
  const messagesRef = useRef<LocalChatMessage[]>(messages)
  const currentRequestIdRef = useRef<string | null>(null)

  useEffect(() => () => {
    for (const frame of streamTokenFramesRef.current.values()) {
      window.cancelAnimationFrame(frame)
    }
    streamTokenFramesRef.current.clear()
    streamTokenBuffersRef.current.clear()
    },
    [],
  )
  const isProcessingRef = useRef(false)
  const thinkingModeRef = useRef(thinkingMode)
  const effectiveModelRef = useRef<string | null>(null)
  const recordedFollowUpSignalsRef = useRef<Set<string>>(new Set())

  // Keep refs in sync with state
  useEffect(() => {
    thinkingModeRef.current = thinkingMode
  }, [thinkingMode])

  useEffect(() => {
    effectiveModelRef.current = effectiveSelectedModel
  }, [effectiveSelectedModel])

  useEffect(() => {
    activeThreadIdRef.current = threadId
  }, [threadId])

  useEffect(() => {
    messagesRef.current = messages
  }, [messages])

  const recordFollowUpSignal = useCallback(
    (
      eventType: "followup_clicked" | "followup_matched" | "detail_requested",
      question: FollowUpQuestionOption,
      targetThreadId: string,
      options?: {
        similarity?: number
        parentMessageId?: string | null
        parentRequestId?: string | null
      },
    ) => {
      const signalUserId = effectiveUserId || getCurrentUserId()
      if (!signalUserId || !UUID_PATTERN.test(signalUserId)) {
        return
      }

      const messageId = options?.parentMessageId || question.messageId || ""
      const requestId =
        options?.parentRequestId ||
        question.requestId ||
        currentRequestIdRef.current ||
        ""
      const dedupeKey = [
        eventType,
        signalUserId,
        targetThreadId,
        messageId,
        question.id,
        question.question,
      ].join(":")

      if (recordedFollowUpSignalsRef.current.has(dedupeKey)) {
        return
      }
      recordedFollowUpSignalsRef.current.add(dedupeKey)

      void recordRecommendationSignal({
        user_id: signalUserId,
        event_type: eventType,
        signal_polarity: "positive",
        signal_strength:
          eventType === "detail_requested"
            ? 0.8
            : eventType === "followup_clicked"
              ? 0.7
              : 0.55,
        book_title: question.bookTitle,
        thread_id: targetThreadId,
        request_id: requestId,
        message_id: messageId,
        source: "followup_question",
        metadata: {
          followup_id: question.id,
          followup_text: question.question,
          followup_reason: question.reason,
          parent_book_title: question.bookTitle,
          parent_tool_call_id: question.toolCallId,
          parent_tool_name: question.toolName,
          similarity: options?.similarity ?? null,
          writes_long_term_memory: false,
        },
      }).catch((error: unknown) => {
        console.warn("Failed to record follow-up recommendation signal", error)
      })
    },
    [effectiveUserId],
  )

  // Check if there are available models (active LLM/VLM)
  const hasAvailableModels = useMemo(() => {
    return models.some(
      (m) => (m.model_type === "llm" || m.model_type === "vlm") && m.is_active,
    )
  }, [models])

  // Write userId and threadId to URL
  // Use effectiveUserId to support both mock users and WeChat users
  const writeUrl = useCallback((nextThreadId: string | null) => {
    writeToUrl(effectiveUserId, nextThreadId)
    },
    [effectiveUserId],
  )

  useEffect(() => {
    setCurrentUserId(effectiveUserId)
  }, [effectiveUserId])

  const refreshConversations = useCallback(async () => {
    const { conversations: latest, total } = await listConversations(10, 0)
    setConversations(sortConversationsByUpdatedAt(latest))
    setConversationsOffset(latest.length)
    setHasMoreConversations(latest.length < total)
  }, [])

  const handleLoadMoreConversations = useCallback(async () => {
    if (isLoadingMoreConversations || !hasMoreConversations) {
      return
    }

    setIsLoadingMoreConversations(true)
    try {
      const { conversations: moreConversations, total } = await loadMoreConversations(
        conversationsOffset,
        10
      )

      if (moreConversations.length > 0) {
        setConversations((prev) => {
          // Remove duplicates based on thread_id
          const existingIds = new Set(prev.map((c) => c.thread_id))
          const uniqueNew = moreConversations.filter(
            (c) => !existingIds.has(c.thread_id),
          )
          return sortConversationsByUpdatedAt([...prev, ...uniqueNew])
        })
        setConversationsOffset((prev) => {
          const newOffset = prev + moreConversations.length
          // Use functional update to ensure we have the latest offset
          setHasMoreConversations(newOffset < total)
          return newOffset
        })
      } else {
        setHasMoreConversations(false)
      }
    } catch (error) {
      console.error("Failed to load more conversations:", error)
    } finally {
      setIsLoadingMoreConversations(false)
    }
  }, [conversationsOffset, hasMoreConversations, isLoadingMoreConversations])

  const ensureConversationExists = useCallback(
    async (targetThreadId: string, title: string) => {
      const exists = conversations.some(
        (conversation) => conversation.thread_id === targetThreadId,
      )

      if (exists) {
        return
      }

      try {
        const created = await createConversation({
          thread_id: targetThreadId,
          title: sanitizeTitle(title) || defaultConversationTitle,
        })

        setConversations((previous) =>
          sortConversationsByUpdatedAt([created, ...previous]),
        )
      } catch {
        await refreshConversations()
      }
    },
    [conversations, refreshConversations, defaultConversationTitle],
  )

  const openConversation = useCallback(
    async (
      targetThreadId: string,
      knownConversations: ConversationInDB[] = conversations,
    ) => {
      if (!targetThreadId) {
        return
      }

      const previousThreadId = activeThreadIdRef.current
      if (previousThreadId) {
        conversationDraftsRef.current.set(previousThreadId, messagesRef.current)
      }
      activeThreadIdRef.current = targetThreadId
      setIsStreaming(streamControllersRef.current.has(targetThreadId))
      setThreadId(targetThreadId)
      writeUrl(targetThreadId)
      setRenameTarget(null)
      setIsLoadingConversation(true)
      setAppError(null)
      setIsProcessing(false)
      isProcessingRef.current = false
      setIsAgentThinking(false)
      setActiveToolCall(null)
      setCalledTools([])
      setThinkingContent("")
      const initialDraft = conversationDraftsRef.current.get(targetThreadId) ?? []
      messagesRef.current = initialDraft
      setMessages(initialDraft)

      try {
        const [historyResult, titleResult] = await Promise.allSettled([
          getHistory(targetThreadId),
          getConversationTitle(targetThreadId),
        ])

        if (activeThreadIdRef.current !== targetThreadId) {
          return
        }

        if (historyResult.status === "fulfilled") {
          const persistedMessages = historyResult.value.messages.map((message) =>
            toLocalMessage(message),
          )
          const draftMessages = conversationDraftsRef.current.get(targetThreadId) ?? []
          const nextMessages =
            draftMessages.length > persistedMessages.length
              ? draftMessages
              : persistedMessages
          conversationDraftsRef.current.set(targetThreadId, nextMessages)
          messagesRef.current = nextMessages
          setMessages(nextMessages)
          // Auto-select the latest request_id (from last AI message)
          const lastAiMessage = historyResult.value.messages
            .filter((m: ChatMessage) => m.type === "ai")
            .pop()
          if (lastAiMessage?.request_id) {
            setSelectedRequestId(lastAiMessage.request_id)
          } else {
            setSelectedRequestId(null)
          }
        } else {
          const draftMessages = conversationDraftsRef.current.get(targetThreadId) ?? []
          messagesRef.current = draftMessages
          setMessages(draftMessages)
          setSelectedRequestId(null)
        }

        if (titleResult.status === "fulfilled" && titleResult.value?.title) {
          const normalized = sanitizeTitle(titleResult.value.title)
          setConversationTitleState(normalized)
          setDraftTitle(normalized)
        } else {
          const fallbackTitle =
            knownConversations.find(
              (conversation) => conversation.thread_id === targetThreadId,
            )?.title ?? defaultConversationTitle
          setConversationTitleState(fallbackTitle)
          setDraftTitle(fallbackTitle)
        }
      } catch (error) {
        if (activeThreadIdRef.current !== targetThreadId) {
          return
        }
        setAppError(
          t("error.loadConversation", {
            details: getErrorMessage(error, t("error.unexpected")),
          }),
        )
        const draftMessages = conversationDraftsRef.current.get(targetThreadId) ?? []
        messagesRef.current = draftMessages
        setMessages(draftMessages)
        setConversationTitleState(defaultConversationTitle)
        setDraftTitle(defaultConversationTitle)
      } finally {
        if (activeThreadIdRef.current === targetThreadId) {
          setIsLoadingConversation(false)
        }
      }
    },
    [conversations, defaultConversationTitle, t, writeUrl],
  )

  const resetToNewConversation = useCallback(() => {
    setMainView("chat")
    const previousThreadId = activeThreadIdRef.current
    if (previousThreadId) {
      conversationDraftsRef.current.set(previousThreadId, messagesRef.current)
    }
    activeThreadIdRef.current = ""
    setIsStreaming(false)

    // Delay thread_id creation until first message is sent
    setThreadId("")
    writeUrl(null)
    setMessages([])
    messagesRef.current = []
    setConversationTitleState(defaultConversationTitle)
    setDraftTitle(defaultConversationTitle)
    setRenameTarget(null)
    setAppError(null)
    setSelectedRequestId(null)
  }, [writeUrl, defaultConversationTitle])

  const updateThreadMessages = useCallback(
    (
      targetThreadId: string,
      update: (previous: LocalChatMessage[]) => LocalChatMessage[],
    ) => {
      if (activeThreadIdRef.current === targetThreadId) {
        setMessages((previous) => {
          const next = update(previous)
          messagesRef.current = next
          conversationDraftsRef.current.set(targetThreadId, next)
          return next
        })
        return
      }

      const previous = conversationDraftsRef.current.get(targetThreadId) ?? []
      conversationDraftsRef.current.set(targetThreadId, update(previous))
    },
    [],
  )

  const createStreamingPlaceholder = useCallback((targetThreadId: string) => {
    const placeholderId = crypto.randomUUID()
    streamingPlaceholderIdsRef.current.set(targetThreadId, placeholderId)

    updateThreadMessages(targetThreadId, (previous) => [
      ...previous,
      toLocalMessage(
        {
          type: "ai",
          content: "",
        },
        { localId: placeholderId, isStreaming: true },
      ),
    ])
    },
    [updateThreadMessages],
  )

  const flushStreamTokenBuffer = useCallback((targetThreadId: string) => {
    const frame = streamTokenFramesRef.current.get(targetThreadId)
    if (frame !== undefined) {
      window.cancelAnimationFrame(frame)
      streamTokenFramesRef.current.delete(targetThreadId)
    }

    const buffered = streamTokenBuffersRef.current.get(targetThreadId) ?? ""
    if (!buffered) return
    streamTokenBuffersRef.current.delete(targetThreadId)

    updateThreadMessages(targetThreadId, (previous) => {
      let placeholderId = streamingPlaceholderIdsRef.current.get(targetThreadId)
      if (!placeholderId) {
        placeholderId = crypto.randomUUID()
        streamingPlaceholderIdsRef.current.set(targetThreadId, placeholderId)
        return [
          ...previous,
          toLocalMessage(
            { type: "ai", content: buffered },
            { localId: placeholderId, isStreaming: true },
          ),
        ]
      }

      return previous.map((message) =>
        message.local_id === placeholderId
            ? {
                ...message,
                content: `${message.content}${buffered}`,
                is_streaming: true,
              }
          : message,
      )
    })
    },
    [updateThreadMessages],
  )

  const addStreamToken = useCallback((token: string, targetThreadId: string) => {
    if (!token) return
    const pending = streamTokenBuffersRef.current.get(targetThreadId) ?? ""
    streamTokenBuffersRef.current.set(targetThreadId, pending + token)
    if (streamTokenFramesRef.current.has(targetThreadId)) return

    const frame = window.requestAnimationFrame(() => {
      streamTokenFramesRef.current.delete(targetThreadId)
      flushStreamTokenBuffer(targetThreadId)
    })
    streamTokenFramesRef.current.set(targetThreadId, frame)
    },
    [flushStreamTokenBuffer],
  )

  const addMessageFromStream = useCallback(
    (message: ChatMessage, targetThreadId: string) => {
      const normalized = normalizeChatMessage(message)

      // The UI already appends the user's text immediately.
      if (normalized.type === "human") {
        return
      }

      // Preserve token order while avoiding a render for every network chunk.
      flushStreamTokenBuffer(targetThreadId)

      updateThreadMessages(targetThreadId, (previous) => {
        if (normalized.type === "ai") {
          const placeholderId = streamingPlaceholderIdsRef.current.get(targetThreadId)
          const hasToolCalls = normalized.tool_calls && normalized.tool_calls.length > 0
          const hasContent = normalized.content && normalized.content.trim().length > 0

          // If we have a placeholder, update it with new content
          if (placeholderId) {
            const existingItem = previous.find(
              (item) => item.local_id === placeholderId,
            )
            const existingContent = existingItem?.content || ""
            const existingToolCalls = existingItem?.tool_calls || []

            // Backend sends both 'token' events (streaming) and 'message' events (complete)
            // Check if content was already streamed via token events
            // If existing content matches or is a prefix of the new content, tokens were already added
            const contentAlreadyStreamed = hasContent &&
              existingContent.length > 0 &&
              (normalized.content === existingContent ||
                normalized.content.startsWith(existingContent))

            // Determine final content:
            // - If content was already streamed via tokens, keep existing content
            // - Otherwise, use the message content (for non-streaming cases like tool calls)
            const finalContent = contentAlreadyStreamed
              ? normalized.content.length >= existingContent.length
                ? normalized.content
                : existingContent
              : hasContent
                ? normalized.content
                : existingContent

            // Merge tool calls: combine existing and new (avoid duplicates by id)
            const mergedToolCalls = hasToolCalls
              ? [
                  ...existingToolCalls,
                  ...normalized.tool_calls.filter(
                    (newTc) =>
                      !existingToolCalls.some(
                        (existingTc) => existingTc.id === newTc.id,
                      ),
                  ),
                ]
              : existingToolCalls

            // Determine if this is the final response
            // Final response: has content AND no tool calls
            const isFinalResponse = hasContent && !hasToolCalls

            // Update the placeholder
            // Don't clear the ref during streaming - let the streaming end handler clear it
            return previous.map((item) =>
              item.local_id === placeholderId
                ? {
                  ...item,
                  content: finalContent,
                  tool_calls: mergedToolCalls,
                  custom_data: {
                    ...item.custom_data,
                    ...normalized.custom_data,
                  },
                  local_id: placeholderId,
                  is_streaming: !isFinalResponse,
                }
                : item,
            )
          }

          // No placeholder - check for duplicates before adding new message
          const duplicatedByRunId =
            normalized.run_id &&
            previous.some(
              (item) =>
                item.type === "ai" &&
                item.run_id === normalized.run_id &&
                item.content === normalized.content,
            )

          const lastMessage = previous[previous.length - 1]
          const duplicatedByContent =
            !normalized.run_id &&
            lastMessage?.type === "ai" &&
            lastMessage.content === normalized.content &&
            normalized.content.length > 0

          if (duplicatedByRunId || duplicatedByContent) {
            return previous
          }

          // If streaming is still in progress and the last message is an AI message,
          // merge the content instead of creating a new bubble.
          // This handles cases where the backend sends multiple intermediate messages
          // (e.g., "Let me check..." followed by the actual response).
          // We merge regardless of whether the last message is still marked as streaming,
          // as long as the overall streaming session is still active.
          const shouldMergeContent = lastMessage?.type === "ai" && hasContent

          if (shouldMergeContent) {
            // Merge content and tool calls into the last message
            const mergedContent = (lastMessage.content || "") + (normalized.content || "")
            const mergedToolCalls = [
              ...(lastMessage.tool_calls || []),
              ...(normalized.tool_calls || []),
            ]
            const mergedThinking = normalized.custom_data?.thinking || lastMessage.custom_data?.thinking
            // Keep request_id from either the existing message or the new normalized message
            const mergedRequestId = normalized.request_id || lastMessage.request_id

            return previous.map((item, index) => {
              if (index === previous.length - 1) {
                return {
                  ...item,
                  content: mergedContent,
                  tool_calls: mergedToolCalls,
                  request_id: mergedRequestId,
                  custom_data: {
                    ...item.custom_data,
                    ...normalized.custom_data,
                    ...(mergedThinking ? { thinking: mergedThinking } : {}),
                  },
                  // Keep streaming state - will be marked as complete when streaming ends
                  is_streaming: true,
                }
              }
              return item
            })
          }
        }

        if (
          normalized.type === "ai" &&
          !normalized.content &&
          !normalized.tool_calls.length
        ) {
          return previous
        }

        return [...previous, toLocalMessage(normalized)]
      })
    },
    [flushStreamTokenBuffer, updateThreadMessages],
  )

  const revealCommittedMessage = useCallback(
    async (
      message: ChatMessage,
      targetThreadId: string,
      signal: AbortSignal,
    ) => {
      const normalized = normalizeChatMessage(message)
      const content = normalized.content || ""
      const placeholderId = streamingPlaceholderIdsRef.current.get(targetThreadId)

      if (normalized.type !== "ai" || !content.trim() || !placeholderId) {
        addMessageFromStream(message, targetThreadId)
        return
      }

      const reduceMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches
      if (reduceMotion || content.length < 48) {
        addMessageFromStream(message, targetThreadId)
        return
      }

      flushStreamTokenBuffer(targetThreadId)
      updateThreadMessages(targetThreadId, (previous) =>
        previous.map((item) =>
          item.local_id === placeholderId
            ? {
              ...item,
              content: "",
              tool_calls: normalized.tool_calls,
              request_id: normalized.request_id || item.request_id,
              run_id: normalized.run_id || item.run_id,
              custom_data: {
                ...item.custom_data,
                ...normalized.custom_data,
              },
              is_streaming: true,
            }
            : item,
        ),
      )

      const targetFrames = Math.min(
        72,
        Math.max(24, Math.ceil(content.length / 9)),
      )
      const chunkSize = Math.max(1, Math.ceil(content.length / targetFrames))
      let visibleLength = 0

      while (visibleLength < content.length && !signal.aborted) {
        visibleLength = Math.min(content.length, visibleLength + chunkSize)
        const visibleContent = content.slice(0, visibleLength)
        updateThreadMessages(targetThreadId, (previous) =>
          previous.map((item) =>
            item.local_id === placeholderId
              ? {
                ...item,
                content: visibleContent,
                is_streaming: visibleLength < content.length,
              }
              : item,
          ),
        )
        await new Promise<void>((resolve) => window.setTimeout(resolve, 18))
      }

      updateThreadMessages(targetThreadId, (previous) =>
        previous.map((item) =>
          item.local_id === placeholderId
            ? { ...item, content, is_streaming: false }
            : item,
        ),
      )
    },
    [addMessageFromStream, flushStreamTokenBuffer, updateThreadMessages],
  )

  const stopStreaming = useCallback(() => {
    streamControllersRef.current.get(activeThreadIdRef.current)?.abort()
    setIsStreaming(false)
    setIsProcessing(false)
    isProcessingRef.current = false
    setIsAgentThinking(false)
    setActiveToolCall(null)
  }, [])

  const maybeGenerateTitle = useCallback(
    (
      userInput: string,
      aiResponse: string,
      targetThreadId: string,
      currentTitle: string,
    ) => {
      // Non-blocking title generation - fire and forget
      // This runs in the background without blocking user interaction
      if (!isDefaultConversationTitle(currentTitle) || !targetThreadId) {
        return
      }

      // Use void to explicitly mark as fire-and-forget
      void (async () => {
        try {
          // Use the lightweight title generation endpoint
          const result = await generateTitle({
            thread_id: targetThreadId,
            user_message: userInput,
            ai_response: aiResponse,
          })

          const generatedTitle = sanitizeTitle(result.title)

          if (!generatedTitle) {
            return
          }

          const updated = await setConversationTitle(
            targetThreadId,
            generatedTitle,
          )

          setConversationTitleState(generatedTitle)
          setDraftTitle(generatedTitle)

          if (updated) {
            setConversations((previous) => {
              const next = previous.filter(
                (conversation) => conversation.thread_id !== updated.thread_id,
              )
              return sortConversationsByUpdatedAt([updated, ...next])
            })
          }
        } catch {
          // Title generation should never block the main chat flow.
          // Silently fail - user won't notice
        }
      })()
    },
    [],
  )

  const handleSendMessage = useCallback(
    async (
      rawInput: string,
      quotedMessageId?: string,
      userContent?: string,
      followUpContext?: FollowUpSendContext,
      researchMode?: boolean,
    ) => {
      const trimmed = rawInput.trim()
      if (
        !trimmed ||
        isStreaming
      ) {
        return
      }

      const activeUserId = effectiveUserId || getCurrentUserId()
      if (!activeUserId || !UUID_PATTERN.test(activeUserId)) {
        setAppError("No valid user is selected. Please select a user first.")
        return
      }

      // Lazy create thread_id if this is a brand new conversation
      let targetThreadId = threadId
      if (!targetThreadId) {
        targetThreadId = crypto.randomUUID()
        activeThreadIdRef.current = targetThreadId
        setThreadId(targetThreadId)
      }

      if (followUpContext?.followUpQuestion) {
        recordFollowUpSignal(
          "followup_clicked",
          followUpContext.followUpQuestion,
          targetThreadId,
          {
            parentMessageId: followUpContext.parentMessageId,
            parentRequestId: followUpContext.parentRequestId,
          },
        )
      } else {
        const match = findRecentFollowUpMatch(trimmed, messages, calledTools)
        if (match) {
          recordFollowUpSignal(
            "followup_matched",
            match.question,
            targetThreadId,
            {
              similarity: match.similarity,
              parentMessageId: match.question.messageId,
              parentRequestId: match.question.requestId,
            },
          )
        } else {
          const detailTarget = findRecentDetailRequestTarget(
            trimmed,
            messages,
            calledTools,
          )
          if (detailTarget) {
            recordFollowUpSignal(
              "detail_requested",
              detailTarget,
              targetThreadId,
              {
                parentMessageId: detailTarget.messageId,
                parentRequestId: detailTarget.requestId,
              },
            )
          }
        }
      }

      setAppError(null)
      setSelectedRequestId(null) // Reset to show latest request after streaming ends
      setLiveExecutionSteps([])
      updateThreadMessages(targetThreadId, (previous) => [
        ...previous,
        toLocalMessage(
          { type: "human", content: trimmed },
          {
            customData: quotedMessageId ? {
              quoted_message_id: quotedMessageId,
              user_content: userContent,
          }
              : undefined,
          },
        ),
      ])

      const currentTitle = conversationTitle
      let controller: AbortController | null = null
      let committedAnswerMessage: ChatMessage | null = null

      try {
        await ensureConversationExists(targetThreadId, currentTitle)

        // Write thread_id to URL for sharing (especially important for new conversations)
        writeUrl(targetThreadId)

        setIsStreaming(true)
        streamingPlaceholderIdsRef.current.delete(targetThreadId)
        createStreamingPlaceholder(targetThreadId)

        controller = new AbortController()
        streamControllersRef.current.set(targetThreadId, controller)
        abortControllerRef.current = controller

        // Reset state for new message
        setIsProcessing(true) // Start processing, no content received yet
        isProcessingRef.current = true
        setIsAgentThinking(false)
        setCalledTools([])
        setThinkingContent("")

        // Use ref to get the latest thinkingMode and model value to avoid stale closure
        const currentThinkingMode = thinkingModeRef.current
        const currentModel = effectiveModelRef.current

        await streamChat(
          {
            content: trimmed,
            thread_id: targetThreadId,
            user_id: activeUserId,
            request_id: crypto.randomUUID(),
            model_uuid: currentModel,
            thinking_mode: currentThinkingMode,
            research_mode: researchMode ? "deep_research" : "chat",
            custom_data: quotedMessageId ? {
              quoted_message_id: quotedMessageId,
              user_content: userContent,
            } : undefined,
          },
          (event: StreamEvent) => {
            const isTargetActive = activeThreadIdRef.current === targetThreadId
            if (event.type === "turn.started") {
              if (isTargetActive) {
                currentRequestIdRef.current = event.request_id
              }
              const placeholderId = streamingPlaceholderIdsRef.current.get(targetThreadId)
              if (placeholderId) {
                updateThreadMessages(targetThreadId, (previous) =>
                  previous.map((item) =>
                    item.local_id === placeholderId
                      ? { ...item, request_id: event.request_id }
                      : item,
                  ),
                )
              }
              return
            }
            if (event.type === "step.completed") {
              if (isTargetActive) {
                setLiveExecutionSteps((previous) => {
                  if (
                    previous.some(
                      (item) => item.step_id === event.content.step.step_id,
                    )
                  ) {
                    return previous
                      .map((item) =>
                        item.step_id === event.content.step.step_id
                          ? event.content.step
                          : item,
                      )
                      .sort((left, right) => left.order - right.order)
                  }
                  return [...previous, event.content.step].sort(
                    (left, right) => left.order - right.order,
                  )
                })
              }
              return
            }
            if (event.type === "graph.snapshot") {
              if (!isTargetActive) {
                return
              }
              if (isProcessingRef.current) {
                setIsProcessing(false)
                isProcessingRef.current = false
              }
              const actionNodes = event.content.graph.nodes.filter(
                (node) => node.kind === "action",
              )
              setCalledTools(
                actionNodes.map((node) => ({
                  name: node.label,
                  id: node.node_id,
                  args: {},
                  status:
                    node.status === "completed"
                      ? ("completed" as const)
                      : ("calling" as const),
                })),
              )
              return
            }

            if (
              event.type === "answer.completed"
              || event.type === "clarification.required"
            ) {
              if (isTargetActive) {
                setIsProcessing(false)
                isProcessingRef.current = false
                setIsAgentThinking(false)
                setActiveToolCall(null)
              }
              committedAnswerMessage = event.content.message
              return
            }

            if (event.type === "turn.failed") {
              const failureMessage = formatDiagnosticDetails({
                message: event.content.message,
                code: event.content.code,
                requestId: event.request_id,
              })
              if (isTargetActive) {
                setIsProcessing(false)
                isProcessingRef.current = false
                setAppError(failureMessage)
              }
              updateThreadMessages(targetThreadId, (previous) => [
                ...previous,
                toLocalMessage({
                  type: "ai",
                  content: failureMessage,
                  request_id: event.request_id,
                }),
              ])
              return
            }

            // Handle request_start event - store request_id for DAG viewing
            if (event.type === "request_start") {
              if (isTargetActive) {
                currentRequestIdRef.current = event.request_id
              }
              // Update the placeholder message with request_id
              const placeholderId = streamingPlaceholderIdsRef.current.get(targetThreadId)
              if (placeholderId) {
                updateThreadMessages(targetThreadId, (previous) =>
                  previous.map((item) =>
                    item.local_id === placeholderId
                      ? { ...item, request_id: event.request_id }
                      : item,
                  ),
                )
              }
              return
            }

            if (event.type === "llm" || event.type === "reasoning") {
              if (!isTargetActive) {
                return
              }
              // Thinking/reasoning content from models like DeepSeek-R1, Qwen3
              // "llm" is legacy event type, "reasoning" is LangChain v3 streaming type
              // Stop showing "processing..." loader when reasoning content arrives
              if (isProcessingRef.current) {
                setIsProcessing(false)
                isProcessingRef.current = false
              }
              setIsAgentThinking(true)
              setActiveToolCall(null)
              // Accumulate thinking content
              setThinkingContent((prev) => prev + event.content)
              return
            }

            if (event.type === "token") {
              // When we start receiving tokens, agent is no longer "thinking"
              // Also stop showing "processing..." loader since content is now arriving
              if (isTargetActive && isProcessingRef.current) {
                setIsProcessing(false)
                isProcessingRef.current = false
              }
              if (isTargetActive) {
                setIsAgentThinking(false)
                setActiveToolCall(null)
              }
              addStreamToken(event.content, targetThreadId)
              return
            }

            if (event.type === "message") {
              const message = event.content
              // Stop loading animation when we receive a message event
              // This handles cases where backend sends message directly without streaming tokens
              if (isTargetActive && isProcessingRef.current) {
                setIsProcessing(false)
                isProcessingRef.current = false
              }
              // When we receive an AI message with actual content (not just tool_calls), 
              // agent is no longer "thinking"
              if (message.type === "ai") {
                const hasContent = message.content && message.content.trim().length > 0
                const hasToolCalls = message.tool_calls && message.tool_calls.length > 0

                // If this is an intermediate message (has tool_calls but no meaningful content),
                // don't add it to messages - just track tool calls
                if (hasToolCalls && !hasContent) {
                  // This is an intermediate AI message for tool calls
                  // Don't add to messages array - tool info is already tracked via calledTools
                  return
                }

                // Only stop thinking if we have content and no pending tool calls
                if (isTargetActive && hasContent && !hasToolCalls) {
                  setIsAgentThinking(false)
                  setActiveToolCall(null)
                }
              }
              addMessageFromStream(message, targetThreadId)
              return
            }

            if (event.type === "tool") {
              if (!isTargetActive) {
                return
              }
              // Agent is calling a tool - stop showing "processing..." loader
              // Content is arriving (tool call is a form of content)
              if (isProcessingRef.current) {
                setIsProcessing(false)
                isProcessingRef.current = false
              }
              setIsAgentThinking(true)
              // Create ToolCallEvent from the new event format
              const toolCallEvent: ToolCallEvent = {
                name: event.content.name,
                id: event.content.tool_id,
                args: event.content.args,
              }
              setActiveToolCall(toolCallEvent)
              // Add tool call info to list
              setCalledTools((prev) => {
                const existing = prev.find(
                  (t) => t.id === event.content.tool_id,
                )
                if (existing) {
                  return prev
                }
                return [
                  ...prev,
                  {
                    name: event.content.name,
                    id: event.content.tool_id,
                    args: event.content.args || {},
                    status: "calling" as const,
                  },
                ]
              })
              return
            }

            if (event.type === "tool_result") {
              if (!isTargetActive) {
                return
              }
              // Tool execution completed, update the tool call info
              // Still keep isProcessing true - more tools may be called or AI response pending
              setCalledTools((prev) =>
                prev.map((t) =>
                  t.id === event.content.id
                    ? {
                        ...t,
                        output: event.content.output,
                        status: "completed" as const,
                      }
                    : t,
                ),
              )
              return
            }

            if (event.type === "usage") {
              // Token usage event from backend - log for debugging
              const usage = event.content.usage
              console.log(
                `[${event.content.node}] Token usage:`,
                `input=${usage.input_tokens ?? "N/A"}, output=${usage.output_tokens ?? "N/A"},`,
                `total=${usage.total_tokens ?? "N/A"}`,
              )
              return
            }

            // error event - TypeScript knows this must be { type: "error"; content: string }
            if (event.type === "error") {
              const streamErrorMessage = formatDiagnosticDetails({
                message: event.content,
                code: event.error_code ?? event.error_type,
                requestId: event.request_id,
                stage: event.stage,
                retryable: event.retryable,
              })
              if (isTargetActive) {
                setAppError(streamErrorMessage)
              }
              updateThreadMessages(targetThreadId, (previous) => [
                ...previous,
                toLocalMessage({
                  type: "ai",
                  content: t("error.streamPrefix", {
                    details: streamErrorMessage,
                  }),
                  request_id: event.request_id,
                }),
              ])
            }
          },
          controller.signal,
        )

        if (committedAnswerMessage) {
          await revealCommittedMessage(
            committedAnswerMessage,
            targetThreadId,
            controller.signal,
          )
        }

        await refreshConversations()

        // Get the last AI message content for title generation
        // Use a callback to get the latest messages state
        let lastAiContent = ""
        const completedMessages = conversationDraftsRef.current.get(targetThreadId) ?? []
        for (let i = completedMessages.length - 1; i >= 0; i--) {
          if (completedMessages[i].type === "ai" && completedMessages[i].content) {
            lastAiContent = completedMessages[i].content
            break
          }
        }

        // Non-blocking title generation - fire and forget
        // User can continue chatting while title is being generated
        maybeGenerateTitle(trimmed, lastAiContent, targetThreadId, currentTitle)
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          const details = getErrorMessage(error, t("error.unexpected"))
          if (activeThreadIdRef.current === targetThreadId) {
            setAppError(t("error.generateResponse", { details }))
          }
          updateThreadMessages(targetThreadId, (previous) => [
            ...previous,
            toLocalMessage({
              type: "ai",
              content: t("error.streamPrefix", { details }),
            }),
          ])
        }
      } finally {
        flushStreamTokenBuffer(targetThreadId)
        if (controller && streamControllersRef.current.get(targetThreadId) === controller) {
          streamControllersRef.current.delete(targetThreadId)
        }
        streamingPlaceholderIdsRef.current.delete(targetThreadId)
        if (controller && abortControllerRef.current === controller) {
          abortControllerRef.current = null
        }

        if (activeThreadIdRef.current === targetThreadId) {
          setIsStreaming(false)
          setIsProcessing(false)
          isProcessingRef.current = false
          setIsAgentThinking(false)
          setActiveToolCall(null)
          // Auto-select the latest request_id from messages
          const currentMessages =
            conversationDraftsRef.current.get(targetThreadId) ?? []
          const lastAiMessage = currentMessages
            .filter((m) => m.type === "ai" && m.request_id)
            .pop()
          if (lastAiMessage?.request_id) {
            setSelectedRequestId(lastAiMessage.request_id)
          }
        }
      }
    },
    [
      addMessageFromStream,
      addStreamToken,
      calledTools,
      conversationTitle,
      createStreamingPlaceholder,
      ensureConversationExists,
      effectiveUserId,
      flushStreamTokenBuffer,
      isStreaming,
      maybeGenerateTitle,
      messages,
      recordFollowUpSignal,
      revealCommittedMessage,
      refreshConversations,
      t,
      threadId,
      updateThreadMessages,
      writeUrl,
    ],
  )

  const handleSaveTitle = useCallback(async () => {
    const targetThreadId = renameTarget?.thread_id ?? threadId
    if (!targetThreadId) {
      return
    }

    const nextTitle = sanitizeTitle(draftTitle)
    if (!nextTitle) {
      setAppError(t("error.titleEmpty"))
      return
    }

    setIsSavingTitle(true)
    setAppError(null)

    try {
      await ensureConversationExists(targetThreadId, nextTitle)

      const updated = await setConversationTitle(targetThreadId, nextTitle)

      if (targetThreadId === threadId) {
        setConversationTitleState(nextTitle)
      }
      setDraftTitle(nextTitle)
      setRenameTarget(null)

      if (updated) {
        setConversations((previous) => {
          const next = previous.filter(
            (conversation) => conversation.thread_id !== updated.thread_id,
          )
          return sortConversationsByUpdatedAt([updated, ...next])
        })
      } else {
        await refreshConversations()
      }
    } catch (error) {
      setAppError(
        t("error.updateTitle", {
          details: getErrorMessage(error, t("error.unexpected")),
        }),
      )
    } finally {
      setIsSavingTitle(false)
    }
  }, [
    draftTitle,
    ensureConversationExists,
    refreshConversations,
    renameTarget,
    t,
    threadId,
  ])

  const startRenameConversation = useCallback((conversation: ConversationInDB) => {
    setRenameTarget(conversation)
      setDraftTitle(
        sanitizeTitle(conversation.title) || defaultConversationTitle,
      )
    },
    [defaultConversationTitle],
  )

  const confirmDeleteConversation = useCallback(async () => {
    if (!deleteTarget) {
      return
    }

    try {
      await deleteConversation(deleteTarget.thread_id)

      setConversations((previous) =>
        previous.filter((item) => item.thread_id !== deleteTarget.thread_id),
      )

      if (deleteTarget.thread_id === threadId) {
        resetToNewConversation()
      }
    } catch (error) {
      setAppError(
        t("error.deleteConversation", {
          details: getErrorMessage(error, t("error.unexpected")),
        }),
      )
    } finally {
      setDeleteTarget(null)
    }
  }, [deleteTarget, resetToNewConversation, t, threadId])

  const handleRenameDialogChange = useCallback(
    (open: boolean) => {
      if (!open) {
        setRenameTarget(null)
        setDraftTitle(defaultConversationTitle)
      }
    },
    [defaultConversationTitle],
  )

  const handleRenameCancel = useCallback(() => {
    setRenameTarget(null)
    setDraftTitle(defaultConversationTitle)
  }, [defaultConversationTitle])

  const handleDeleteDialogChange = useCallback((open: boolean) => {
    if (!open) {
      setDeleteTarget(null)
    }
  }, [])

  // Jump to specified message
  const jumpToMessage = useCallback((localId: string) => {
    const element = document.getElementById(`message-${localId}`)
    if (element) {
      element.scrollIntoView({ behavior: "smooth", block: "center" })
      // Add highlight effect
      element.classList.add("ring-2", "ring-primary/50", "rounded-lg")
      setTimeout(() => {
        element.classList.remove("ring-2", "ring-primary/50", "rounded-lg")
      }, 2000)
    }
  }, [])

  useEffect(() => {
    setConversationTitleState((current) =>
      isDefaultConversationTitle(current) ? defaultConversationTitle : current,
    )
    setDraftTitle((current) =>
      isDefaultConversationTitle(current) ? defaultConversationTitle : current,
    )
  }, [defaultConversationTitle])

  // Use ref to store t function and defaultConversationTitle to avoid re-initialization on language switch
  const tRef = useRef(t)
  const defaultConversationTitleRef = useRef(defaultConversationTitle)
  useEffect(() => {
    tRef.current = t
    defaultConversationTitleRef.current = defaultConversationTitle
  }, [t, defaultConversationTitle])

  useEffect(() => {
    // Only run bootstrap after user logs in
    if (!isLoggedIn) {
      return
    }

    let cancelled = false

    async function bootstrap() {
      setIsInitializing(true)
      setAppError(null)

      try {
        const conversationResult = await listConversations(10, 0)

        if (cancelled) {
          return
        }

        const conversationList = conversationResult.conversations
        const total = conversationResult.total
        const sorted = sortConversationsByUpdatedAt(conversationList)
        // Always replace conversations to prevent data leakage between users.
        // When switching users, handleSwitchUser already clears conversations,
        // but we use replace here as a safety net.
        setConversations(sorted)
        // Update pagination state based on first load
        setConversationsOffset(sorted.length)
        setHasMoreConversations(sorted.length < total)

        const queryThreadId = readThreadIdFromUrl()

        if (queryThreadId) {
          setThreadId(queryThreadId)
          writeUrl(queryThreadId)
          setIsLoadingConversation(true)

          const [historyResult, titleResult] = await Promise.allSettled([
            getHistory(queryThreadId),
            getConversationTitle(queryThreadId),
          ])

          if (cancelled) return

          if (historyResult.status === "fulfilled") {
            setMessages(
              historyResult.value.messages.map((message) =>
                toLocalMessage(message),
              ),
            )
            // Auto-select the latest request_id (from last AI message)
            const lastAiMessage = historyResult.value.messages
              .filter((m: ChatMessage) => m.type === "ai")
              .pop()
            if (lastAiMessage?.request_id) {
              setSelectedRequestId(lastAiMessage.request_id)
            } else {
              setSelectedRequestId(null)
            }
          } else {
            setMessages([])
            setSelectedRequestId(null)
          }

          if (titleResult.status === "fulfilled" && titleResult.value?.title) {
            const normalized = sanitizeTitle(titleResult.value.title)
            setConversationTitleState(normalized)
            setDraftTitle(normalized)
          } else {
            const fallbackTitle =
              sorted.find(
                (conversation) => conversation.thread_id === queryThreadId,
              )?.title ?? defaultConversationTitle
            setConversationTitleState(fallbackTitle)
            setDraftTitle(fallbackTitle)
          }

          setIsLoadingConversation(false)
        } else {
          // New conversation: delay thread_id creation until first message is sent
          setThreadId("")
          setConversationTitleState(defaultConversationTitle)
          setDraftTitle(defaultConversationTitle)
          setMessages([])
          writeUrl(null)
        }
      } catch (error) {
        if (!cancelled) {
          setAppError(
            tRef.current("error.initApp", {
              details: getErrorMessage(error, tRef.current("error.unexpected")),
            }),
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoadingConversation(false)
          setIsInitializing(false)
          // Reset needsReinit flag after bootstrap completes
          setNeedsReinit(false)
        }
      }
    }

    void bootstrap()
    const streamControllers = streamControllersRef.current

    return () => {
      cancelled = true
      for (const controller of streamControllers.values()) {
        controller.abort()
      }
      streamControllers.clear()
    }
  }, [
    writeUrl,
    needsReinit,
    isLoggedIn,
    effectiveUserId,
    defaultConversationTitle,
  ])

  // Handle user login from home page
  const handleUserLogin = useCallback((user: UserInfo) => {
    setMainView("home")
    setUserId(user.id)
    setCurrentUserId(user.id)
    // Trigger re-initialization after login to ensure proper data loading
    setNeedsReinit(true)
    },
    [setUserId],
  )

  // If still loading auth status, show nothing (or loading indicator)
  if (isAuthLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-muted-foreground">正在加载工作区…</div>
      </div>
    )
  }

  // If no user is logged in (neither mock nor WeChat), show the home page
  if (!isLoggedIn) {
    return (
      <>
        <HomePage onSelectUser={handleUserLogin} />
        <Toaster />
      </>
    )
  }

  return (
    <>
      <SidebarProvider
        defaultOpen
        className="reading-app h-screen min-h-0 overflow-hidden"
        data-ui-revision="reading-workspace-2026-11"
      >
        <WorkspaceSidebar
          view={mainView}
          onNavigate={(view) => {
            setSelectedBook({})
            setMainView(view)
          }}
          userName={currentUser?.name ?? "读者"}
          onLogout={() => void handleSwitchUser()}
          conversations={conversations}
          threadId={threadId}
          onCreateConversation={resetToNewConversation}
          onOpenConversation={(conversation) => {
            setMainView("chat")
            void openConversation(conversation.thread_id, conversations)
          }}
          onRenameConversation={startRenameConversation}
          onDeleteConversation={setDeleteTarget}
          hasMore={hasMoreConversations}
          onLoadMore={handleLoadMoreConversations}
          isLoadingMore={isLoadingMoreConversations}
        />
        <SidebarInset className="workspace-inset min-h-0 min-w-0 overflow-hidden flex-1">
          <header className="system-header">
            <div className="flex min-w-0 items-center gap-3">
              <SidebarTrigger className="min-[1100px]:hidden" />
              <BookOpen size={22} className="hidden shrink-0 sm:block" />
              <p>AI大模型图书馆智能书籍管理系统</p>
            </div>
            <div className="system-header-actions">
              <button
                className="icon-button"
                onClick={toggleTheme}
                aria-label="切换主题"
              >
                {theme === "light" ? <Sun size={17} /> : <Moon size={17} />}
              </button>
              <button
                className="icon-button"
                onClick={toggleLocale}
                aria-label="切换语言"
              >
                <Languages size={17} />
              </button>
              <span className="reader-avatar">
                {currentUser?.name.slice(0, 1)}
              </span>
              <span className="hidden sm:inline">{currentUser?.name}</span>
            </div>
          </header>
          <div className="workspace-breadcrumb">
            <button onClick={() => setMainView("home")}>个人阅读空间</button>
            <span>/</span>
            <span>{WORKSPACE_LABELS[mainView]}</span>
          </div>
          <div className="workspace-content">
          <Suspense fallback={<WorkspacePanelFallback />}>
              {mainView === "home" && (
                <ReadingHome
                  modelAvailable={hasAvailableModels}
                  onOpenModels={() => setMainView("settings")}
                  userId={effectiveUserId}
                  onOpenChat={() => setMainView("chat")}
                  onOpenBookshelf={() => setMainView("bookshelf")}
                  onOpenMemory={() => setMainView("memory")}
                  onOpenResearch={() => setMainView("research")}
                  onSend={(text) => {
                    setMainView("chat")
                    void handleSendMessage(text)
                  }}
                />
              )}
              {mainView === "chat" && (
                <div className="chat-workspace">
                  <div className="chat-workspace-heading">
                    <h1>{conversationTitle || "智能对话"}</h1>
                    <div className="workspace-actions">
                      <button
                        className="workspace-secondary"
                        onClick={() => setMainView("execution")}
                      >
                        查看本轮执行
                      </button>
                      <button
                        className="icon-button"
                        disabled={!messages.length}
                        onClick={() => setShowShareDialog(true)}
                        aria-label="分享当前对话"
                      >
                        <Share2 size={17} />
                      </button>
                    </div>
                  </div>
              <ChatMainPanel
              appError={appError}
              onDismissError={() => setAppError(null)}
              isStreaming={isStreaming}
              isInitializing={isInitializing}
              isLoadingConversation={isLoadingConversation}
              isProcessing={isProcessing}
              isAgentThinking={isAgentThinking}
              calledTools={calledTools}
              liveExecutionSteps={liveExecutionSteps}
              thinkingContent={thinkingContent}
              messages={messages}
              onSendMessage={handleSendMessage}
              onStopStreaming={stopStreaming}
              onJumpToMessage={jumpToMessage}
                    onToggleSidebarProcess={() => setMainView("execution")}
              onSelectRequestId={(requestId: string | null) => {
                setSelectedRequestId(requestId)
                      setMainView("execution")
              }}
              models={models}
              selectedModel={effectiveSelectedModel}
              onSelectModel={setSelectedModel}
              onOpenModelConfig={() => setShowProviderConfig(true)}
              hasAvailableModels={hasAvailableModels}
              selectedRequestId={selectedRequestId}
              />
                </div>
              )}
              {mainView === "bookshelf" && (
                <BookshelfView
                  userId={effectiveUserId}
                  initialEntryId={selectedBook.id}
                  initialTitle={selectedBook.title}
                />
              )}
              {mainView === "memory" && (
                <div className="workspace-page">
                  <MemoryManagementDialog
                    embedded
                    open
                    userId={effectiveUserId}
                    onOpenChange={() => setMainView("home")}
                  />
                </div>
              )}
              {(mainView === "search" || mainView === "recommend") && (
                <DiscoveryWorkspace
                  key={mainView}
                  userId={effectiveUserId}
                  modelId={effectiveSelectedModel}
                  recommendation={mainView === "recommend"}
                  onOpenModels={() => setMainView("settings")}
                />
              )}
              {mainView === "research" && (
                <ResearchView
                  userId={effectiveUserId}
                  modelAvailable={hasAvailableModels}
                  onStart={(objective) => {
                    setMainView("chat")
                    void handleSendMessage(
                      objective,
                      undefined,
                      undefined,
                      undefined,
                      true,
                    )
                  }}
                />
              )}
              {mainView === "settings" && (
                <div className="workspace-page settings-workspace">
                  <div className="workspace-page-heading">
                    <div>
                      <h1>模型与服务</h1>
                      <p>管理模型连接、外部搜索与应用服务</p>
                    </div>
                  </div>
                  <div className="workspace-tabs">
                    <button
                      className={settingsTab === "models" ? "active" : ""}
                      onClick={() => setSettingsTab("models")}
                    >
                      模型连接
                    </button>
                    <button
                      className={settingsTab === "services" ? "active" : ""}
                      onClick={() => setSettingsTab("services")}
                    >
                      应用服务
                    </button>
                  </div>
                  {settingsTab === "models" ? (
                    <ProviderConfigDialog
                      embedded
                      open
                      onOpenChange={() => setMainView("home")}
                      onConfigChanged={refreshModels}
                    />
            ) : (
                    <AppProviderConfigDialog
                      embedded
                      open
                      onOpenChange={() => setMainView("home")}
                    />
            )}
                </div>
              )}
              {mainView === "usage" && (
                <div className="workspace-page usage-workspace">
                  <div className="workspace-page-heading">
                    <div>
                      <h1>用量统计</h1>
                      <p>按会话查看实际输入、输出与Token用量</p>
                    </div>
                  </div>
                  <label className="usage-conversation">
                    选择会话
                    <select
                      value={usageThreadId || threadId}
                      onChange={(event) => setUsageThreadId(event.target.value)}
              >
                      <option value="">选择一个会话</option>
                      {conversations.map((conversation) => (
                        <option
                          key={conversation.thread_id}
                          value={conversation.thread_id}
              >
                          {conversation.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <TokenStatsPanel
                    currentConversation={
                      conversations.find(
                        (item) =>
                          item.thread_id === (usageThreadId || threadId),
                      ) ?? null
                    }
                  />
                </div>
                )}
              {mainView === "execution" && (
                <div className="workspace-page execution-workspace">
                  <div className="workspace-page-heading">
                    <div>
                      <h1>本轮执行</h1>
                      <p>{conversationTitle}</p>
                    </div>
                    <button
                      className="workspace-secondary"
                      onClick={() => setMainView("chat")}
              >
                      返回对话
                    </button>
            </div>
              <TurnDAGSidebar
                threadId={threadId || null}
                isStreaming={isStreaming}
                requestId={selectedRequestId}
                liveSteps={liveExecutionSteps}
              />
                </div>
            )}
            </Suspense>
          </div>
        </SidebarInset>
      </SidebarProvider>

      <ConversationRenameDialog
        open={Boolean(renameTarget)}
        draftTitle={draftTitle}
        isSavingTitle={isSavingTitle}
        onOpenChange={handleRenameDialogChange}
        onDraftTitleChange={setDraftTitle}
        onCancel={handleRenameCancel}
        onSave={() => {
          void handleSaveTitle()
        }}
      />

      <DeleteConversationDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget?.title}
        onOpenChange={handleDeleteDialogChange}
        onConfirm={() => {
          void confirmDeleteConversation()
        }}
      />

      <ShareDialog
        open={showShareDialog}
        onOpenChange={setShowShareDialog}
        content={messages
          .filter(
            (message) => message.type === "human" || message.type === "ai",
          )
          .map(
            (message) =>
              `${message.type === "human" ? "用户" : "助手"}\n${message.content}`,
          )
          .join("\n\n")}
      />

      <MemoryManagementDialog
        open={showMemoryDialog}
        onOpenChange={setShowMemoryDialog}
        userId={effectiveUserId}
      />

      {/* Provider Config Dialog */}
      <ProviderConfigDialog
        open={showProviderConfig}
        onConfigChanged={refreshModels}
        onOpenChange={(open) => {
          setShowProviderConfig(open)
          if (!open) {
            void refreshModels()
          }
        }}
      />

      <AppProviderConfigDialog
        open={showAppProviderConfig}
        onOpenChange={setShowAppProviderConfig}
      />

      {/* No Model Dialog */}

      {/* Toast notifications */}
      <Toaster />
    </>
  )
}

export default App
