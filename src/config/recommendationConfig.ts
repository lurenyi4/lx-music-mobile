export const LLM_DEFAULT_CONCURRENCY = 3
export const LLM_MAX_CONCURRENCY = 8

export const normalizeLlmConcurrency = (value: unknown): number => {
  const n = Number(value)
  return Number.isFinite(n) && n >= 1
    ? Math.min(LLM_MAX_CONCURRENCY, Math.floor(n))
    : LLM_DEFAULT_CONCURRENCY
}

export type RecommendEngine = 'platform' | 'ai' | 'local'

export const normalizeRecommendEngine = (value: unknown): RecommendEngine => {
  return value === 'ai' || value === 'local' ? value : 'platform'
}

export const SIMILAR_FUSION_K = 10
export const SIMILAR_REQUEST_TIMEOUT_MS = 10_000
export const SIMILAR_SEED_SEARCH_TIMEOUT_MS = 10_000
export const SIMILAR_CACHE_TTL_MS = 30 * 60 * 1000
export const SIMILAR_CACHE_MAX_ENTRIES = 64
export const SEED_MATCH_DURATION_TOLERANCE_SEC = 15

export const YTM_TOTAL_BUDGET_MS = 12_000
export const YTM_REQUEST_TIMEOUT_MS = 8_000
export const YTM_AGGREGATE_SEARCH_TIMEOUT_MS = 4_000
export const YTM_CONNECTION_TEST_TIMEOUT_MS = 15_000
export const YTM_BRIDGE_CONCURRENCY = 3
export const YTM_BRIDGE_TARGET_EXTRA = 4
export const YTM_MAX_PAGES = 5
export const YTM_BRIDGE_CACHE_MAX_ENTRIES = 256
export const YTM_REGION_CACHE_TTL_MS = 10 * 60 * 1000
