import { useEffect, useState } from 'react'
import { LIST_IDS } from '@/config/constant'
import { SIMILAR_REQUEST_TIMEOUT_MS } from '@/config/recommendationConfig'
import { addListMusics, getListMusics, setTempList } from '@/core/list'
import { playList } from '@/core/player/player'
import { addTempPlayList } from '@/core/player/tempPlayList'
import { getPreferredMusicInfo } from '@/core/music/version'
import { hasDislike } from '@/core/dislikeList'
import listState from '@/store/list/state'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { formatPlayTime, toNewMusicInfo } from '@/utils'
import musicSdk from '@/utils/musicSdk'
import { matchSeed, parseIntervalSec } from '@/utils/musicSdk/seedMatch'
import { postInnerTube, markYtmContextReachable } from '@/utils/musicSdk/ytm/client'
import { parseYtmNextRadio, isYtmRegionBlockedError, isYtmRegionBlockedHtml } from '@/utils/musicSdk/ytm/parser'
import { sharedYtmRegionCache } from '@/utils/musicSdk/ytm/regionCache'
import { getLiveYtmContextKey } from '@/utils/musicSdk/ytm/runtimeContext'
import { rerankCandidatesWithAi } from './aiRerank'
import { getProfileArtistBonus, getRecommendProfileState, initRecommendProfile, recordProfileSignal } from './profile'
import { SimilarCandidateCache } from './similarCache'
import {
  applyArtistDiversity,
  applyProfileAdjustment,
  fuseSimilarCandidates,
  type ProviderBatch,
  type ProviderCandidate,
  type SimilarProviderId,
} from './similarFusion'
import { sameIdentitySimplified, sameWorkSimplified } from './songIdentity'

export interface ExploreTrackItem {
  id: string
  musicInfo: LX.Music.MusicInfoOnline
  alternativeMusicInfos: LX.Music.MusicInfoOnline[]
  providers: SimilarProviderId[]
  score: number
  reason: string
}

export type ExplorePlanMode = 'platform' | 'ai'

export interface ExploreState {
  anchor: LX.Music.MusicInfo | null
  tracks: ExploreTrackItem[]
  loading: boolean
  error: string
  planMode: ExplorePlanMode
  activeProviders: SimilarProviderId[]
  radioMode: boolean
  updatedAt: number
}

const exploreState: ExploreState = {
  anchor: null,
  tracks: [],
  loading: false,
  error: '',
  planMode: 'platform',
  activeProviders: [],
  radioMode: false,
  updatedAt: 0,
}

const listeners = new Set<() => void>()
const emitExploreChange = () => {
  for (const fn of listeners) fn()
}

export const useExploreState = (): ExploreState => {
  const [, setTick] = useState(0)
  useEffect(() => {
    const onUpdate = () => {
      setTick(n => n + 1)
    }
    listeners.add(onUpdate)
    return () => {
      listeners.delete(onUpdate)
    }
  }, [])
  return exploreState
}

const similarCache = new SimilarCandidateCache()
let activeSeq = 0
let activeAbort: AbortController | null = null

const withTimeout = async<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    return await Promise.race([
      promise,
      new Promise<T>(resolve => {
        timer = setTimeout(() => { resolve(fallback) }, ms)
      }),
    ])
  } catch {
    return fallback
  } finally {
    if (timer != null) clearTimeout(timer)
  }
}

const findMatchedSong = (
  anchor: LX.Music.MusicInfo,
  candidates: LX.Music.MusicInfoOnline[],
  simplifyChinese = false,
): LX.Music.MusicInfoOnline | null => {
  const matched = matchSeed(
    {
      title: anchor.name,
      artist: anchor.singer,
      album: anchor.meta.albumName,
      intervalSec: parseIntervalSec(anchor.interval),
    },
    candidates.map(c => ({
      title: c.name,
      artist: c.singer,
      album: c.meta.albumName,
      intervalSec: parseIntervalSec(c.interval),
      musicInfo: c,
    })),
    { simplifyChinese },
  )
  return matched?.musicInfo ?? null
}

export const extractDomesticSeedId = (
  provider: 'wy' | 'tx',
  music: LX.Music.MusicInfo,
): string | null => {
  if (music.source !== provider) return null
  if (provider === 'tx') {
    const numId = String((music.meta as { id?: string | number }).id ?? '').trim()
    return /^\d+$/.test(numId) ? numId : null
  }
  const songId = String(music.meta.songId ?? '').trim()
  return songId || null
}

export const extractSimiSongList = (res: unknown): any[] => {
  if (Array.isArray(res)) return res
  if (res && typeof res === 'object' && Array.isArray((res as { list?: unknown }).list)) {
    return (res as { list: any[] }).list
  }
  return []
}

const resolveDomesticSeedId = async(
  provider: 'wy' | 'tx',
  anchor: LX.Music.MusicInfo,
): Promise<string | null> => {
  if (anchor.source === provider) {
    const direct = extractDomesticSeedId(provider, anchor)
    if (direct) return direct
  }
  const cached = similarCache.getSeed(provider, anchor.id)
  if (cached) return cached
  const query = `${anchor.name} ${anchor.singer}`.trim()
  if (!query) return null
  try {
    const res = await withTimeout(
      (musicSdk[provider].musicSearch.search(query, 1, 10) as Promise<{ list?: any[] }>),
      SIMILAR_REQUEST_TIMEOUT_MS,
      { list: [] },
    )
    const candidates = (Array.isArray(res?.list) ? res.list : []).map(item => toNewMusicInfo(item) as LX.Music.MusicInfoOnline)
    const matched = findMatchedSong(anchor, candidates, true)
    const seedId = matched ? extractDomesticSeedId(provider, matched) : null
    if (seedId) {
      similarCache.setSeed(provider, anchor.id, seedId)
      return seedId
    }
  } catch {}
  return null
}

const recallDomesticSimilar = async(
  provider: 'wy' | 'tx',
  anchor: LX.Music.MusicInfo,
): Promise<ProviderBatch | null> => {
  const seedId = await resolveDomesticSeedId(provider, anchor)
  if (!seedId) return null
  const cached = similarCache.get(provider, seedId)
  if (cached?.items?.length) {
    return {
      provider,
      candidates: cached.items
        .filter((it): it is { musicInfo: LX.Music.MusicInfoOnline, rank: number } => it.musicInfo.source !== 'local')
        .map(it => ({ musicInfo: it.musicInfo, rank: it.rank })),
    }
  }
  const simiApi = (musicSdk[provider] as any)?.simiSong
  if (typeof simiApi?.getSimiSong !== 'function') return null
  try {
    const req = simiApi.getSimiSong(seedId)
    const maybePromise: unknown = req && typeof req.then === 'function'
      ? req
      : req?.promise
    if (typeof (maybePromise as { then?: unknown } | null)?.then !== 'function') return null
    const rawRes = await withTimeout<unknown>(
      maybePromise as Promise<unknown>,
      SIMILAR_REQUEST_TIMEOUT_MS,
      null,
    )
    const rawList = extractSimiSongList(rawRes)
    const candidates: ProviderCandidate[] = []
    rawList.forEach((raw, idx) => {
      try {
        const info = toNewMusicInfo(raw) as LX.Music.MusicInfoOnline
        if (info?.id && info.name) candidates.push({ musicInfo: info, rank: idx + 1 })
      } catch {}
    })
    if (candidates.length) {
      similarCache.set(provider, seedId, candidates)
      return { provider, candidates }
    }
  } catch {}
  return null
}

const recallYtmSimilar = async(anchor: LX.Music.MusicInfo): Promise<ProviderBatch | null> => {
  if (!settingState.setting['recommend.ytm.enable']) return null
  let videoId = anchor.source === 'ytm' ? String(anchor.meta.songId ?? '').trim() : ''
  if (!videoId) {
    const cachedSeed = similarCache.getSeed('ytm', anchor.id)
    if (cachedSeed) {
      videoId = cachedSeed
    } else {
      const query = `${anchor.name} ${anchor.singer}`.trim()
      if (!query) return null
      try {
        const res = await withTimeout(
          musicSdk.ytm.musicSearch.search(query, 1, 8),
          SIMILAR_REQUEST_TIMEOUT_MS,
          { list: [] as any[], allPage: 1, limit: 8, total: 0, source: 'ytm' as const, hasMore: false, truncated: false },
        )
        const candidates = res.list.map(row => toNewMusicInfo(row) as LX.Music.MusicInfoOnline)
        const matched = findMatchedSong(anchor, candidates, true)
        if (matched?.meta?.songId) {
          videoId = String(matched.meta.songId).trim()
          if (videoId) similarCache.setSeed('ytm', anchor.id, videoId)
        }
      } catch (err) {
        if (isYtmRegionBlockedError(err)) sharedYtmRegionCache.set(getLiveYtmContextKey(), true)
        return null
      }
    }
  }
  if (!videoId) return null

  const cached = similarCache.get('ytm', videoId)
  if (cached?.items?.length) {
    return {
      provider: 'ytm',
      candidates: cached.items
        .filter((it): it is { musicInfo: LX.Music.MusicInfoOnline, rank: number } => it.musicInfo.source !== 'local')
        .map(it => ({ musicInfo: it.musicInfo, rank: it.rank })),
    }
  }

  try {
    const req = postInnerTube('next', {
      videoId,
      playlistId: `RDAMVM${videoId}`,
      isAudioOnly: true,
    })
    const body = await withTimeout<Record<string, any> | null>(req, SIMILAR_REQUEST_TIMEOUT_MS, null)
    if (!body) return null
    if (typeof body === 'string' && isYtmRegionBlockedHtml(body)) {
      sharedYtmRegionCache.set(getLiveYtmContextKey(), true)
      return null
    }
    const page = parseYtmNextRadio(body, videoId)
    if (!page.tracks.length) return null
    markYtmContextReachable(getLiveYtmContextKey())
    const candidates: ProviderCandidate[] = page.tracks.map((track, idx) => ({
      musicInfo: toNewMusicInfo({
        name: track.title,
        singer: track.artist || 'YouTube Music',
        source: 'ytm',
        songmid: track.videoId,
        interval: track.intervalSec != null ? formatPlayTime(track.intervalSec) : null,
        albumName: track.album ?? '',
        img: track.picUrl ?? null,
        types: [{ type: '128k', size: '' }, { type: '320k', size: '' }],
        _types: { '128k': { size: '' }, '320k': { size: '' } },
      }) as LX.Music.MusicInfoOnline,
      rank: idx + 1,
    }))
    if (candidates.length) {
      similarCache.set('ytm', videoId, candidates)
      return { provider: 'ytm', candidates }
    }
  } catch (err) {
    if (isYtmRegionBlockedError(err)) sharedYtmRegionCache.set(getLiveYtmContextKey(), true)
  }
  return null
}

const pickDefaultAnchor = async(): Promise<LX.Music.MusicInfo | null> => {
  const current = playerState.playMusicInfo.musicInfo
  if (current) {
    return 'progress' in current ? current.metadata.musicInfo : current
  }
  const loveList = await getListMusics(LIST_IDS.LOVE)
  if (loveList.length) return loveList[0]
  const defaultList = await getListMusics(LIST_IDS.DEFAULT)
  if (defaultList.length) return defaultList[0]
  return null
}

export const startExploreFromAnchor = async(anchorInput?: LX.Music.MusicInfo | null): Promise<ExploreTrackItem[]> => {
  await initRecommendProfile()
  const anchorRaw = anchorInput ?? exploreState.anchor ?? await pickDefaultAnchor()
  if (!anchorRaw) {
    exploreState.anchor = null
    exploreState.tracks = []
    exploreState.loading = false
    exploreState.error = global.i18n.t('explore__no_anchor_tip')
    emitExploreChange()
    return []
  }

  const anchor = getPreferredMusicInfo(anchorRaw)
  const seq = ++activeSeq
  activeAbort?.abort()
  const controller = new AbortController()
  activeAbort = controller

  exploreState.anchor = anchor
  exploreState.loading = true
  exploreState.error = ''
  exploreState.radioMode = settingState.setting['recommend.radio']
  emitExploreChange()

  try {
    const tasks: Array<Promise<ProviderBatch | null>> = []
    if (settingState.setting['recommend.providers.wy']) tasks.push(recallDomesticSimilar('wy', anchor))
    if (settingState.setting['recommend.providers.tx']) tasks.push(recallDomesticSimilar('tx', anchor))
    if (settingState.setting['recommend.ytm.enable']) tasks.push(recallYtmSimilar(anchor))

    const rawBatches = await Promise.all(tasks)
    if (seq !== activeSeq) return exploreState.tracks

    const batches = rawBatches.filter((b): b is ProviderBatch => b !== null && b.candidates.length > 0)
    const activeProviders = batches.map(b => b.provider)
    const fused = fuseSimilarCandidates(batches)
      .filter(item => {
        if (hasDislike(item.musicInfo)) return false
        if (sameIdentitySimplified({ musicInfo: item.musicInfo }, { musicInfo: anchor }, true)) return false
        if (sameWorkSimplified({ artist: item.musicInfo.singer, title: item.musicInfo.name }, { artist: anchor.singer, title: anchor.name })) return false
        return true
      })

    const adjusted = applyProfileAdjustment(fused, artist => getProfileArtistBonus(artist))
    const diversified = applyArtistDiversity(adjusted, 2).slice(0, 30)

    let items: ExploreTrackItem[] = diversified.map(c => ({
      id: c.musicInfo.id,
      musicInfo: c.musicInfo as LX.Music.MusicInfoOnline,
      alternativeMusicInfos: c.alternativeMusicInfos.filter((m): m is LX.Music.MusicInfoOnline => m.source !== 'local'),
      providers: c.sources.map(s => s.provider),
      score: c.fusionScore,
      reason: c.sources.map(s => s.provider.toUpperCase()).join(' + '),
    }))

    let planMode: ExplorePlanMode = 'platform'
    const shouldTryAi =
      (settingState.setting['ai.enable'] || settingState.setting['recommend.engine'] === 'ai') &&
      Boolean(settingState.setting['ai.apiKey'].trim()) &&
      Boolean(settingState.setting['ai.model'].trim())

    if (shouldTryAi && items.length > 1) {
      try {
        const reranked = await rerankCandidatesWithAi({
          anchor: { name: anchor.name, singer: anchor.singer, albumName: anchor.meta.albumName },
          candidates: items.map(it => ({
            id: it.id,
            name: it.musicInfo.name,
            singer: it.musicInfo.singer,
            albumName: it.musicInfo.meta.albumName,
            source: it.musicInfo.source,
            providers: it.providers,
          })),
          profile: getRecommendProfileState(),
          aiConfig: {
            protocol: settingState.setting['ai.provider'],
            baseUrl: settingState.setting['ai.baseUrl'],
            apiKey: settingState.setting['ai.apiKey'],
            model: settingState.setting['ai.model'],
          },
          signal: controller.signal,
        })
        if (seq !== activeSeq) return exploreState.tracks
        if (reranked?.length) {
          const byId = new Map(items.map(it => [it.id, it]))
          const ordered: ExploreTrackItem[] = []
          const used = new Set<string>()
          for (const rr of reranked) {
            const match = byId.get(rr.id)
            if (!match) continue
            used.add(rr.id)
            ordered.push({
              ...match,
              reason: rr.reason || match.reason,
            })
          }
          for (const it of items) {
            if (!used.has(it.id)) ordered.push(it)
          }
          items = ordered
          planMode = 'ai'
        }
      } catch (aiErr) {
        console.warn('[explore] AI rerank fallback to platform fusion:', aiErr)
      }
    }

    exploreState.tracks = items
    exploreState.planMode = planMode
    exploreState.activeProviders = activeProviders
    exploreState.updatedAt = Date.now()
    exploreState.error = items.length ? '' : global.i18n.t('explore__empty_tip')
    return items
  } catch (err) {
    if (seq === activeSeq) {
      exploreState.error = err instanceof Error ? err.message : global.i18n.t('explore__load_error')
    }
    return []
  } finally {
    if (seq === activeSeq) {
      exploreState.loading = false
      emitExploreChange()
    }
  }
}

export const exploreActions = {
  startFromAnchor: startExploreFromAnchor,
  async refresh() {
    return startExploreFromAnchor(exploreState.anchor)
  },
  async reAnchorFromCurrent() {
    const current = playerState.playMusicInfo.musicInfo
    const target = current ? ('progress' in current ? current.metadata.musicInfo : current) : null
    return startExploreFromAnchor(target)
  },
  async playAt(index: number) {
    if (!exploreState.tracks.length || index < 0 || index >= exploreState.tracks.length) return
    const list = exploreState.tracks.map(t => t.musicInfo)
    const tempId = `explore__${exploreState.anchor?.id ?? 'radio'}`
    await setTempList(tempId, list)
    await playList(LIST_IDS.TEMP, index)
  },
  async playAll() {
    await exploreActions.playAt(0)
  },
  enqueueNext(item: ExploreTrackItem) {
    addTempPlayList([{ listId: LIST_IDS.PLAY_LATER, musicInfo: item.musicInfo, isTop: true }])
  },
  async favorite(item: ExploreTrackItem) {
    await addListMusics(LIST_IDS.LOVE, [item.musicInfo], settingState.setting['list.addMusicLocationType'])
    void recordProfileSignal({ kind: 'love', artist: item.musicInfo.singer, title: item.musicInfo.name })
  },
  getLoveListCount() {
    return listState.loveList ? 1 : 0
  },
}
