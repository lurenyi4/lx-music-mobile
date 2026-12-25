import type { RecommendLlmParams } from '@/config/recommendation'
import { parseLooseJson } from './json'
import { llmComplete } from './llmClient'
import type { ProfileState } from './profile-core'

export interface AiRerankCandidate {
  id: string
  name: string
  singer: string
  albumName?: string
  source: string
  providers: string[]
}

export interface AiRerankItem {
  id: string
  reason: string
}

const SYSTEM_PROMPT = [
  'You are a music recommendation reranker.',
  'Given an anchor track, optional listener taste summary, and candidate tracks, return a JSON object:',
  '{"items":[{"id":"<candidate id>","reason":"<concise <=18 char reason matching user language>"}]}',
  'Only pick IDs from the provided candidates. Order from best match to least. Output strictly JSON.',
].join('\n')

export const buildAiRerankMessages = (
  anchor: { name: string, singer: string, albumName?: string },
  candidates: AiRerankCandidate[],
  profile?: ProfileState | null,
): RecommendLlmParams['messages'] => {
  const topArtists = profile
    ? Object.entries(profile.artistCounts)
      .sort((a, b) => (b[1].love * 4 + b[1].complete - b[1].skip * 3) - (a[1].love * 4 + a[1].complete - a[1].skip * 3))
      .slice(0, 10)
      .map(([artist]) => artist)
    : []
  const userPayload = {
    anchor: {
      name: anchor.name,
      singer: anchor.singer,
      album: anchor.albumName ?? '',
    },
    profile: {
      summary: profile?.summary?.text ?? '',
      topArtists,
    },
    candidates: candidates.slice(0, 30).map(c => ({
      id: c.id,
      name: c.name,
      singer: c.singer,
      album: c.albumName ?? '',
      sources: c.providers,
    })),
  }
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify(userPayload) },
  ]
}

export const parseAiRerankOutput = (
  rawContent: string,
  validIds: ReadonlySet<string>,
): AiRerankItem[] => {
  const parsed = parseLooseJson(rawContent) as any
  const list: unknown[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.items)
      ? parsed.items
      : Array.isArray(parsed?.recommendations)
        ? parsed.recommendations
        : []
  const out: AiRerankItem[] = []
  const seen = new Set<string>()
  for (const row of list) {
    if (!row || typeof row !== 'object') continue
    const id = String((row as any).id ?? '').trim()
    if (!id || !validIds.has(id) || seen.has(id)) continue
    seen.add(id)
    const reason = String((row as any).reason ?? '').trim().slice(0, 40)
    out.push({ id, reason })
  }
  return out
}

export const rerankCandidatesWithAi = async(args: {
  anchor: { name: string, singer: string, albumName?: string }
  candidates: AiRerankCandidate[]
  profile?: ProfileState | null
  aiConfig: {
    protocol: 'openai-compatible' | 'anthropic'
    baseUrl: string
    apiKey: string
    model: string
  }
  signal?: AbortSignal
  completeFn?: (params: RecommendLlmParams, options?: { signal?: AbortSignal }) => Promise<{ content: string }>
}): Promise<AiRerankItem[] | null> => {
  const { anchor, candidates, profile, aiConfig, signal } = args
  if (!candidates.length || !aiConfig.apiKey.trim() || !aiConfig.model.trim()) return null
  const messages = buildAiRerankMessages(anchor, candidates, profile)
  const complete = args.completeFn ?? llmComplete
  const res = await complete({
    protocol: aiConfig.protocol,
    baseUrl: aiConfig.baseUrl,
    apiKey: aiConfig.apiKey,
    model: aiConfig.model,
    maxTokens: 2048,
    messages,
  }, { signal })
  const validIds = new Set(candidates.map(c => c.id))
  const parsed = parseAiRerankOutput(res.content, validIds)
  return parsed.length ? parsed : null
}
