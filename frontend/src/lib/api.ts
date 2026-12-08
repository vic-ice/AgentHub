import type {
  AppProviderConfigList,
  AppProviderConfig,
  AppProviderConfigUpdate,
  BookEvaluation,
  BookshelfListResponse,
  ChatHistory,
  ChatMessage,
  ConversationInDB,
  ModelInfo,
  ModelCapabilityStatus,
  ModelsResponse,
  ModelCreate,
  ModelUpdate,
  StreamEvent,
  UserInput,
  ProviderInfo,
  ProvidersResponse,
  ProviderUpdate,
  ProviderConnectionInfo,
  ProviderConnectionsResponse,
  ProviderConnectionCreate,
  ProviderConnectionUpdate,
  MemoryAdminCurrentResponse,
  MemoryAdminHistoryResponse,
  MemoryEditRequest,
  MemoryForgetAdminRequest,
  MemoryMutationReceipt,
  ReadingStatus,
  RecommendationEventType,
  RecommendationSignal,
  RecommendationSignalCreate,
  ShelfBook,
  ShelfBookUpdate,
  ShelfBookUpsert,
  ResearchFinishRequest,
  ResearchRunListResult,
  ResearchRunStatus,
  ResearchStateResult,
} from "@/types"
import { ApiError, createClientRequestId, throwApiError } from "@/lib/errors"

const rawBaseUrl = import.meta.env.VITE_API_BASE_URL || "/api/v1"
const apiBaseUrl = rawBaseUrl.replace(/\/$/, "")

export async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json")
  if (!headers.has("X-Request-ID")) headers.set("X-Request-ID", createClientRequestId())
  const response = await fetch(`${apiBaseUrl}${path}`, {
    credentials: "include",
    ...init,
    headers,
  })

  if (!response.ok) {
    if (response.status === 401 && !path.startsWith("/auth/")) {
      window.dispatchEvent(new Event("agenthub:session-expired"))
    }
    await throwApiError(response)
  }

  if (response.status === 204) {
    return undefined as T
  }

  const text = await response.text()
  if (!text) {
    return undefined as T
  }
  return (response.headers.get("content-type")?.includes("application/json") ? JSON.parse(text) : text) as T
}

// ── User scoping helper ───────────────────────────────────────────────────────

let _currentUserId: string | null = null

export function setCurrentUserId(userId: string | null): void {
  _currentUserId = userId
}

export function getCurrentUserId(): string | null {
  return _currentUserId
}

function userIdQuery(): string {
  const id = _currentUserId
  if (!id) throw new Error("No user selected. Please select a user first.")
  return `user_id=${encodeURIComponent(id)}`
}

// ── Conversations ─────────────────────────────────────────────────────────────

export async function listConversations(
  limit = 10,
  offset = 0,
): Promise<{ conversations: ConversationInDB[]; total: number }> {
  const response = await fetch(
    `${apiBaseUrl}/chat/conversations?${userIdQuery()}&limit=${limit}&offset=${offset}`,
    { credentials: "include", headers: { "X-Request-ID": createClientRequestId() } },
  )
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event("agenthub:session-expired"))
    await throwApiError(response)
  }
  const conversations = (await response.json()) as ConversationInDB[]
  // Get total from X-Total-Count header if available, otherwise estimate
  const totalHeader = response.headers.get("X-Total-Count")
  const total = totalHeader ? parseInt(totalHeader, 10) : conversations.length
  return { conversations, total }
}

export async function loadMoreConversations(
  offset: number,
  limit = 10,
): Promise<{ conversations: ConversationInDB[]; total: number }> {
  return listConversations(limit, offset)
}

export async function createConversation(input: {
  thread_id: string
  title: string
}): Promise<ConversationInDB> {
  return requestJson<ConversationInDB>(
    `/chat/conversations?${userIdQuery()}`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  )
}

export async function deleteConversation(
  threadId: string,
): Promise<void> {
  await requestJson<void>(
    `/chat/conversations/${encodeURIComponent(threadId)}?${userIdQuery()}`,
    { method: "DELETE" },
  )
}

// ── Conversation info (model fallback) ────────────────────────────────────────

export type ConversationInfoResponse = {
  model_name: string | null
  model_fallback: boolean
}

export async function getConversationInfo(
  threadId: string,
): Promise<ConversationInfoResponse> {
  return requestJson<ConversationInfoResponse>(
    `/chat/conversations/${encodeURIComponent(threadId)}/info?${userIdQuery()}`,
  )
}

// ── Title ─────────────────────────────────────────────────────────────────────

export async function getConversationTitle(
  threadId: string,
): Promise<ConversationInDB | null> {
  return requestJson<ConversationInDB | null>(
    `/chat/conversations/${encodeURIComponent(threadId)}/title?${userIdQuery()}`,
  )
}

export async function setConversationTitle(
  threadId: string,
  title: string,
): Promise<ConversationInDB | null> {
  return requestJson<ConversationInDB | null>(
    `/chat/conversations/${encodeURIComponent(threadId)}/title?${userIdQuery()}`,
    {
      method: "PATCH",
      body: JSON.stringify({ title }),
    },
  )
}

export async function generateTitle(input: {
  thread_id: string
  user_message: string
  ai_response?: string
}): Promise<{ title: string }> {
  return requestJson<{ title: string }>(
    `/chat/conversations/${encodeURIComponent(input.thread_id)}/title/generate`,
    {
      method: "POST",
      body: JSON.stringify({
        user_message: input.user_message,
        ai_response: input.ai_response,
      }),
    },
  )
}

// ── History ───────────────────────────────────────────────────────────────────

export async function getHistory(
  threadId: string,
): Promise<ChatHistory> {
  return requestJson<ChatHistory>(
    `/chat/history/${encodeURIComponent(threadId)}?${userIdQuery()}`,
  )
}

export async function getMemoryCurrent(
  userId: string,
): Promise<MemoryAdminCurrentResponse> {
  return requestJson<MemoryAdminCurrentResponse>(
    `/memory/${encodeURIComponent(userId)}/current`,
  )
}

export async function getMemoryHistory(
  userId: string,
  memoryKey: string,
): Promise<MemoryAdminHistoryResponse> {
  const query = new URLSearchParams({ memory_key: memoryKey })
  return requestJson<MemoryAdminHistoryResponse>(
    `/memory/${encodeURIComponent(userId)}/history?${query.toString()}`,
  )
}

export async function editMemory(
  input: MemoryEditRequest,
): Promise<MemoryMutationReceipt> {
  return requestJson<MemoryMutationReceipt>("/memory/edit", {
    method: "POST",
    body: JSON.stringify(input),
  })
}

export async function forgetMemory(
  input: MemoryForgetAdminRequest,
): Promise<MemoryMutationReceipt> {
  return requestJson<MemoryMutationReceipt>("/memory/forget", {
    method: "POST",
    body: JSON.stringify(input),
  })
}

// ── Invoke / Stream ───────────────────────────────────────────────────────────

export async function recordRecommendationSignal(
  input: RecommendationSignalCreate,
): Promise<RecommendationSignal> {
  return requestJson<RecommendationSignal>("/books/recommendation-events", {
    method: "POST",
    body: JSON.stringify(input),
  })
}

export async function listRecommendationSignals(input: {
  userId: string
  bookTitle?: string
  eventType?: RecommendationEventType[]
  limit?: number
  offset?: number
}): Promise<RecommendationSignal[]> {
  const params = new URLSearchParams({
    limit: String(input.limit ?? 50),
    offset: String(input.offset ?? 0),
  })
  if (input.bookTitle) {
    params.set("book_title", input.bookTitle)
  }
  for (const eventType of input.eventType ?? []) {
    params.append("event_type", eventType)
  }
  return requestJson<RecommendationSignal[]>(
    `/books/recommendation-events/${encodeURIComponent(input.userId)}?${params.toString()}`,
  )
}


// ── Bookshelf（阅读资产书架，frozen v1）───────────────────────────────────────
// 契约权威来源：docs/bookshelf-contract.md；前端只依赖 ShelfBook 类型。

export async function getBookshelf(input: {
  userId: string
  status?: ReadingStatus
  evaluation?: BookEvaluation
  q?: string
  limit?: number
  offset?: number
}): Promise<BookshelfListResponse> {
  const params = new URLSearchParams({
    limit: String(input.limit ?? 5000),
    offset: String(input.offset ?? 0),
  })
  if (input.status) {
    params.set("status", input.status)
  }
  if (input.evaluation) {
    params.set("evaluation", input.evaluation)
  }
  if (input.q) {
    params.set("q", input.q)
  }
  return requestJson<BookshelfListResponse>(
    `/books/shelf/${encodeURIComponent(input.userId)}?${params.toString()}`,
  )
}

export async function upsertShelfBook(input: ShelfBookUpsert): Promise<ShelfBook> {
  return requestJson<ShelfBook>("/books/shelf", {
    method: "POST",
    body: JSON.stringify(input),
  })
}

export async function updateShelfBook(
  entryId: string,
  input: ShelfBookUpdate,
): Promise<ShelfBook> {
  return requestJson<ShelfBook>(`/books/shelf/${encodeURIComponent(entryId)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  })
}

export async function removeShelfBook(
  entryId: string,
): Promise<void> {
  await requestJson<void>(`/books/shelf/${encodeURIComponent(entryId)}`, {
    method: "DELETE",
  })
}

export async function listResearchRuns(input: {
  userId: string
  status?: ResearchRunStatus | ""
  limit?: number
  offset?: number
}): Promise<ResearchRunListResult> {
  const params = new URLSearchParams({
    user_id: input.userId,
    limit: String(input.limit ?? 50),
    offset: String(input.offset ?? 0),
  })
  if (input.status) {
    params.set("status", input.status)
  }
  return requestJson<ResearchRunListResult>(`/research/runs?${params.toString()}`)
}

export async function getResearchState(input: {
  userId: string
  runId: string
  limitSteps?: number
  limitEvidence?: number
}): Promise<ResearchStateResult> {
  const params = new URLSearchParams({
    user_id: input.userId,
    limit_steps: String(input.limitSteps ?? 100),
    limit_evidence: String(input.limitEvidence ?? 100),
  })
  return requestJson<ResearchStateResult>(
    `/research/${encodeURIComponent(input.runId)}?${params.toString()}`,
  )
}

export async function finishResearch(
  input: ResearchFinishRequest,
): Promise<ResearchStateResult> {
  return requestJson<ResearchStateResult>("/research/finish", {
    method: "POST",
    body: JSON.stringify(input),
  })
}

export async function cancelResearchRun(input: {
  userId: string
  runId: string
  reason?: string
}): Promise<ResearchStateResult> {
  return finishResearch({
    user_id: input.userId,
    run_id: input.runId,
    status: "cancelled",
    conclusion: input.reason || "Research run cancelled from research view.",
    metadata: {
      cancelled_from: "research_view",
    },
  })
}

export async function getAppProviderConfigs(): Promise<AppProviderConfigList> {
  return requestJson<AppProviderConfigList>("/provider-configs")
}

export async function updateAppProviderConfig(
  providerKey: string,
  input: AppProviderConfigUpdate,
): Promise<AppProviderConfig> {
  return requestJson<AppProviderConfig>(
    `/provider-configs/${encodeURIComponent(providerKey)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  )
}

export async function checkAppProviderHealth(
  providerKey: string,
): Promise<AppProviderConfig> {
  return requestJson<AppProviderConfig>(
    `/provider-configs/${encodeURIComponent(providerKey)}/health`,
    { method: "POST" },
  )
}

export async function invoke(input: UserInput): Promise<ChatMessage> {
  return requestJson<ChatMessage>("/chat/invoke", {
    method: "POST",
    body: JSON.stringify(input),
  })
}

function parseStreamChunk(
  chunk: string,
  onEvent: (event: StreamEvent) => void,
  requestId: string,
): boolean {
  const lines = chunk.split("\n")
  for (const line of lines) {
    if (!line.startsWith("data: ")) {
      continue
    }

    const raw = line.slice(6).trim()
    if (!raw) {
      continue
    }

    if (raw === "[DONE]") {
      return true
    }

    let parsed: StreamEvent
    try {
      parsed = JSON.parse(raw) as StreamEvent
    } catch {
      throw new ApiError({
        message: "响应流数据格式异常，请重试本次请求",
        code: "stream_protocol_invalid",
        requestId,
        stage: "stream_decode",
        retryable: true,
      })
    }
    onEvent(parsed)
  }
  return false
}

export async function streamChat(
  input: UserInput,
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(`${apiBaseUrl}/chat/stream`, {
    credentials: "include",
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Request-ID": input.request_id,
    },
    body: JSON.stringify(input),
    signal,
  })

  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event("agenthub:session-expired"))
    await throwApiError(response)
  }

  if (!response.body) {
    throw new ApiError({
      message: "服务未返回响应流，请重试本次请求",
      code: "stream_body_missing",
      requestId: input.request_id,
      stage: "stream_open",
      retryable: true,
    })
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()

  let buffer = ""
  while (true) {
    const { value, done } = await reader.read()
    if (done) {
      if (buffer.trim()) {
        parseStreamChunk(buffer, onEvent, input.request_id)
      }
      break
    }

    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n")

    let separatorIndex = buffer.indexOf("\n\n")
    while (separatorIndex >= 0) {
      const chunk = buffer.slice(0, separatorIndex)
      buffer = buffer.slice(separatorIndex + 2)
      const isDone = parseStreamChunk(chunk, onEvent, input.request_id)
      if (isDone) {
        return
      }
      separatorIndex = buffer.indexOf("\n\n")
    }
  }
}

// ── Thinking mode ─────────────────────────────────────────────────────────────

export async function getThinkingModeStatus(): Promise<{ available: boolean }> {
  return requestJson<{ available: boolean }>("/models/thinking-mode")
}

// ── Model API ─────────────────────────────────────────────────────────────────

/**
 * Get available models (for frontend dropdown)
 * Only returns models with API key configured
 */
export async function getAvailableModels(): Promise<ModelsResponse> {
  return requestJson<ModelsResponse>("/models")
}

/**
 * Get all models (for configuration page)
 */
export async function getAllModels(): Promise<ModelsResponse> {
  return requestJson<ModelsResponse>("/models?include_inactive=true")
}

/**
 * Create a new model
 * Note: model_id should be the model name WITHOUT provider prefix.
 * If user provides "provider/model_name", it will be automatically normalized to "model_name".
 */
export async function createModel(data: ModelCreate): Promise<ModelInfo> {
  // Normalize model_id: strip provider prefix if present
  let normalizedModelId = data.model_id
  if (data.provider && normalizedModelId.startsWith(`${data.provider}/`)) {
    normalizedModelId = normalizedModelId.slice(data.provider.length + 1)
  }

  return requestJson<ModelInfo>("/models", {
    method: "POST",
    body: JSON.stringify({
      ...data,
      model_id: normalizedModelId,
    }),
  })
}

/**
 * Update model configuration
 */
export async function updateModel(id: string, data: ModelUpdate): Promise<ModelInfo> {
  return requestJson<ModelInfo>(`/models/${id}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  })
}

/**
 * Run a real model capability check.
 */
export async function validateModel(
  id: string,
  checkThinking = true,
): Promise<ModelCapabilityStatus> {
  return requestJson<ModelCapabilityStatus>(`/models/${id}/validate`, {
    method: "POST",
    body: JSON.stringify({ check_thinking: checkThinking }),
  })
}

/**
 * Get the latest model capability check.
 */
export async function getModelCapability(
  id: string,
): Promise<ModelCapabilityStatus | null> {
  return requestJson<ModelCapabilityStatus | null>(`/models/${id}/capabilities`)
}

/**
 * Delete a model
 */
export async function deleteModel(id: string): Promise<void> {
  await requestJson<void>(`/models/${id}`, {
    method: "DELETE",
  })
}

/**
 * Set default model
 */
export async function setDefaultModel(id: string): Promise<ModelInfo> {
  return requestJson<ModelInfo>(`/models/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ is_default: true }),
  })
}

/**
 * Set default thinking model
 * Note: Backend does not have a dedicated endpoint for this.
 * This sets the model as default and assumes the backend handles thinking mode appropriately.
 */
export async function setDefaultThinkingModel(modelId: string): Promise<ModelInfo> {
  // Backend doesn't have a separate thinking-model endpoint
  // We'll set it as default with thinking mode enabled
  return requestJson<ModelInfo>(`/models/${modelId}`, {
    method: "PATCH",
    body: JSON.stringify({ is_default: true, thinking: true }),
  })
}

/**
 * Get all providers with their configuration
 */
export async function getProviders(): Promise<ProvidersResponse> {
  return requestJson<ProvidersResponse>("/models/providers")
}

export async function getProviderConnections(
  providerKey?: string,
): Promise<ProviderConnectionsResponse> {
  const query = providerKey ? `?provider_key=${encodeURIComponent(providerKey)}` : ""
  return requestJson<ProviderConnectionsResponse>(`/models/connections${query}`)
}

export async function createProviderConnection(
  data: ProviderConnectionCreate,
): Promise<ProviderConnectionInfo> {
  return requestJson<ProviderConnectionInfo>("/models/connections", {
    method: "POST",
    body: JSON.stringify(data),
  })
}

export async function updateProviderConnection(
  connectionId: string,
  data: ProviderConnectionUpdate,
): Promise<ProviderConnectionInfo> {
  return requestJson<ProviderConnectionInfo>(`/models/connections/${connectionId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  })
}

export async function deleteProviderConnection(connectionId: string): Promise<void> {
  await requestJson<void>(`/models/connections/${connectionId}`, {
    method: "DELETE",
  })
}

/**
 * Update provider configuration (API key and/or base URL)
 */
export async function updateProvider(data: ProviderUpdate): Promise<ProviderInfo> {
  return requestJson<ProviderInfo>(`/models/providers/${data.provider}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  })
}
