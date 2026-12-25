import type {
  RecommendLlmMessage,
  RecommendLlmParams,
  RecommendLlmProtocol,
  RecommendLlmResult,
} from '@/config/recommendation'
import { normalizeLlmConcurrency } from '@/config/recommendationConfig'
import settingState from '@/store/setting/state'
import { parseHttpUrl } from '@/utils/url'
import { validateLlmParams } from './llmValidate'

const LLM_TIMEOUT_MS = 90_000
const DEFAULT_MAX_TOKENS = 4096
const TOKEN_LIMIT_LADDER = [4096, 2048, 1024] as const

const DEFAULT_BASE_URLS: Record<RecommendLlmProtocol, string> = {
  'openai-compatible': 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
}

const normalizeBaseUrl = (baseUrl?: string): string => {
  return String(baseUrl ?? '').trim().replace(/\/+$/, '')
}

export const resolveLlmProtocol = (
  protocol: RecommendLlmProtocol | undefined,
  baseUrl: string,
): RecommendLlmProtocol => {
  if (protocol === 'anthropic') return 'anthropic'
  if (protocol === 'openai-compatible') return 'openai-compatible'
  if (baseUrl) {
    const parsed = parseHttpUrl(baseUrl)
    const host = parsed?.hostname.toLowerCase() ?? ''
    if (host === 'anthropic.com' || host.endsWith('.anthropic.com')) return 'anthropic'
  }
  return 'openai-compatible'
}

export const redactApiKeyFromText = (text: string, apiKey?: string): string => {
  const secret = apiKey?.trim()
  if (!secret) return text
  return text.split(secret).join('[REDACTED]')
}

const assertOk = (statusCode: number, bodyText: string, apiKey?: string): void => {
  if (statusCode >= 200 && statusCode < 300) return
  const snippet = redactApiKeyFromText(bodyText, apiKey).slice(0, 260)
  throw new Error(`${statusCode} ${snippet}`)
}

const extractContentText = (content: unknown): string => {
  if (typeof content === 'string') return content.trim()
  if (Array.isArray(content)) {
    return content
      .filter((item: any) => item?.type === 'text')
      .map((item: any) => String(item?.text ?? ''))
      .join('\n')
      .trim()
  }
  return ''
}

const postJsonWithTimeout = async(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  timeoutMs: number,
  apiKey: string,
  signal?: AbortSignal,
): Promise<any> => {
  const controller = new AbortController()
  const onExternalAbort = () => {
    controller.abort()
  }
  if (signal?.aborted) throw new Error('request cancelled')
  signal?.addEventListener('abort', onExternalAbort)
  const timer = setTimeout(() => {
    controller.abort()
  }, timeoutMs)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    const text = await res.text()
    assertOk(res.status, text, apiKey)
    try {
      return JSON.parse(text)
    } catch {
      throw new Error('LLM returned non-JSON response')
    }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onExternalAbort)
  }
}

const completeOpenAI = async(
  baseUrl: string,
  apiKey: string,
  model: string,
  messages: RecommendLlmMessage[],
  maxTokens: number,
  signal?: AbortSignal,
): Promise<string> => {
  const data = await postJsonWithTimeout(
    `${baseUrl}/chat/completions`,
    {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    {
      model,
      temperature: 0.25,
      max_tokens: maxTokens,
      messages,
    },
    LLM_TIMEOUT_MS,
    apiKey,
    signal,
  )
  const choice = data?.choices?.[0]
  const content = extractContentText(choice?.message?.content)
  if (content && choice?.finish_reason !== 'length') return content
  throw new Error(
    choice?.finish_reason === 'length'
      ? `LLM output truncated (max_tokens=${maxTokens})`
      : 'LLM returned empty content',
  )
}

const completeAnthropic = async(
  baseUrl: string,
  apiKey: string,
  model: string,
  messages: RecommendLlmMessage[],
  maxTokens: number,
  signal?: AbortSignal,
): Promise<string> => {
  const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n')
  const rest = messages.filter(m => m.role !== 'system')
  const payload: Record<string, unknown> = {
    model,
    max_tokens: maxTokens,
    temperature: 0.25,
    messages: rest,
  }
  if (system) payload.system = system
  const data = await postJsonWithTimeout(
    `${baseUrl}/messages`,
    {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    payload,
    LLM_TIMEOUT_MS,
    apiKey,
    signal,
  )
  const blocks = Array.isArray(data?.content) ? data.content : []
  const text = blocks
    .filter((item: any) => item?.type === 'text')
    .map((item: any) => String(item?.text ?? ''))
    .join('\n')
    .trim()
  if (data?.stop_reason === 'max_tokens') throw new Error('LLM output truncated (max_tokens)')
  if (text) return text
  throw new Error('LLM returned empty content')
}

let activeCount = 0
const waitQueue: Array<() => void> = []

const acquireSlot = async(): Promise<void> => {
  const limit = normalizeLlmConcurrency(settingState.setting['ai.maxConcurrentRequests'])
  if (activeCount < limit) {
    activeCount++
    return
  }
  await new Promise<void>(resolve => {
    waitQueue.push(resolve)
  })
}

const releaseSlot = (): void => {
  activeCount = Math.max(0, activeCount - 1)
  const limit = normalizeLlmConcurrency(settingState.setting['ai.maxConcurrentRequests'])
  while (activeCount < limit && waitQueue.length > 0) {
    const next = waitQueue.shift()
    if (!next) break
    activeCount++
    next()
  }
}

export const llmComplete = async(
  params: RecommendLlmParams,
  options?: { signal?: AbortSignal },
): Promise<RecommendLlmResult> => {
  validateLlmParams(params)
  const baseUrl = normalizeBaseUrl(params.baseUrl) || DEFAULT_BASE_URLS[resolveLlmProtocol(params.protocol, '')]
  const protocol = resolveLlmProtocol(params.protocol, baseUrl)
  const initialMax = params.maxTokens ?? DEFAULT_MAX_TOKENS

  await acquireSlot()
  try {
    let currentMax = initialMax
    let lastError: unknown = null
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const content = protocol === 'anthropic'
          ? await completeAnthropic(baseUrl, params.apiKey, params.model, params.messages, currentMax, options?.signal)
          : await completeOpenAI(baseUrl, params.apiKey, params.model, params.messages, currentMax, options?.signal)
        return { content }
      } catch (err) {
        lastError = err
        const msg = String(err instanceof Error ? err.message : err).toLowerCase()
        const isTokenErr = /400|422/.test(msg) && /max_(?:completion_)?tokens/.test(msg)
        const nextStep = TOKEN_LIMIT_LADDER.find(step => step < currentMax)
        if (isTokenErr && nextStep) {
          currentMax = nextStep
          continue
        }
        break
      }
    }
    throw (lastError instanceof Error ? lastError : new Error(String(lastError ?? 'LLM request failed')))
  } finally {
    releaseSlot()
  }
}

export const testLlmConnection = async(config?: {
  protocol?: RecommendLlmProtocol
  baseUrl?: string
  apiKey?: string
  model?: string
}): Promise<string> => {
  const protocol = config?.protocol ?? settingState.setting['ai.provider']
  const baseUrl = config?.baseUrl ?? settingState.setting['ai.baseUrl']
  const apiKey = config?.apiKey ?? settingState.setting['ai.apiKey']
  const model = config?.model ?? settingState.setting['ai.model']
  const res = await llmComplete({
    protocol,
    baseUrl,
    apiKey,
    model,
    maxTokens: 32,
    messages: [{ role: 'user', content: 'Reply with OK.' }],
  })
  return res.content
}
