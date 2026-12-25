/**
 * 推荐引擎与 LLM 通道共享类型（与桌面端 src/common/recommendation.ts 对齐）。
 */

export interface RecommendLlmMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export type RecommendLlmProtocol = 'openai-compatible' | 'anthropic'

export interface RecommendLlmParams {
  protocol?: RecommendLlmProtocol
  baseUrl?: string
  apiKey: string
  model: string
  maxTokens?: number
  messages: RecommendLlmMessage[]
}

export interface RecommendLlmResult {
  content: string
}
