/**
 * YouTube Music 原生音频流与封面解析引擎（InnerTube /youtubei/v1/player，React Native 适配版）。
 * 主路径使用 ANDROID 客户端豁免 PO Token 的渐进式 MP4 音频流（itag 18，AAC-LC），
 * 缺失时回退 IOS 自适应音频并做开放 Range（bytes=0-）响应头探测，拦截 403 坏链。
 */

import BackgroundTimer from 'react-native-background-timer'
import { YTM_REQUEST_TIMEOUT_MS } from '@/config/constant'
import {
  markYtmContextReachable,
  postInnerTubeWithClient,
  resolveLiveYtmProxy,
  YTM_ANDROID_CLIENT,
  YTM_ANDROID_FALLBACK_CLIENT,
  YTM_ANDROID_FALLBACK_HEADERS,
  YTM_ANDROID_HEADERS,
  YTM_HEADERS,
  YTM_IOS_CLIENT,
  YTM_IOS_HEADERS,
  type YtmHttpProxyOption,
} from './client'
import { isYtmRegionBlockedError } from './parser'
export { BUILTIN_YTM_QUALITIES, isYtmStreamUrlExpired } from './streamUtils'

export interface YtmAudioFormat {
  url: string
  itag: number
  mimeType: string
  bitrate: number
  contentLength: number | null
  isProgressive?: boolean
}

export interface YtmResolvedAudioStream {
  url: string
  type: LX.Quality
  mimeType: string
  bitrate: number
  itag: number
  ext: 'm4a' | 'webm'
}

export interface YtmStreamProbeResult {
  ok: boolean
  statusCode?: number
  reason?: string
}

export type YtmStreamProbeFn = (
  url: string,
  proxyOption: YtmHttpProxyOption,
  timeoutMs: number,
) => { promise: Promise<YtmStreamProbeResult>, cancel: () => void }

export interface YtmMusicUrlOptions {
  preferMp4?: boolean
  verifyOpenRange?: boolean
  timeoutMs?: number
  probeStreamUrl?: YtmStreamProbeFn
}

const VALID_VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,32}$/
const PROGRESSIVE_AUDIO_ITAGS = new Set([18, 22])

const isProgressivePlayableMp4 = (item: Record<string, any>, mimeType: string, itag: number): boolean => {
  const lower = mimeType.toLowerCase()
  if (!lower.startsWith('video/mp4')) return false
  if (PROGRESSIVE_AUDIO_ITAGS.has(itag)) return true
  if (lower.includes('mp4a')) return true
  return Number(item.audioChannels) > 0
}

/** 从 InnerTube player 响应提取全部未加密直链音频流（兼容渐进式 MP4 formats 与纯音频 adaptiveFormats）。 */
export const extractYtmAudioFormats = (body: Record<string, any>): YtmAudioFormat[] => {
  const streamingData = body?.streamingData
  if (!streamingData || typeof streamingData !== 'object') return []
  const seen = new Set<string>()
  const formats: YtmAudioFormat[] = []

  const pushItems = (rawList: unknown, fromProgressiveFormats: boolean) => {
    if (!Array.isArray(rawList)) return
    for (const rawItem of rawList) {
      if (!rawItem || typeof rawItem !== 'object') continue
      const item = rawItem as Record<string, any>
      const url: string = typeof item.url === 'string' ? item.url.trim() : ''
      const mimeType: string = typeof item.mimeType === 'string' ? item.mimeType : ''
      if (!url || !/^https?:\/\//i.test(url)) continue
      const itag = Number(item.itag) || 0
      const lowerMime = mimeType.toLowerCase()
      const isAudioOnly = lowerMime.startsWith('audio/')
      const isProgressiveMp4 = fromProgressiveFormats && isProgressivePlayableMp4(item, mimeType, itag)
      if (!isAudioOnly && !isProgressiveMp4) continue
      if (seen.has(url)) continue
      seen.add(url)
      const bitrate = Number(item.averageBitrate || item.bitrate) || 0
      const lenNum = Number(item.contentLength)
      formats.push({
        url,
        itag,
        mimeType,
        bitrate,
        contentLength: Number.isFinite(lenNum) && lenNum > 0 ? lenNum : null,
        isProgressive: isProgressiveMp4,
      })
    }
  }

  pushItems(streamingData.formats, true)
  pushItems(streamingData.adaptiveFormats, false)
  return formats
}

const isMp4Audio = (f: YtmAudioFormat): boolean => {
  const lower = f.mimeType.toLowerCase()
  return lower.startsWith('audio/mp4') || (Boolean(f.isProgressive) && lower.startsWith('video/mp4'))
}

export const selectYtmAudioStream = (
  formats: YtmAudioFormat[],
  requestedQuality: LX.Quality = '128k',
  options?: { preferMp4?: boolean, preferProgressive?: boolean },
): YtmResolvedAudioStream | null => {
  if (!formats.length) return null
  const progressiveMp4 = formats.filter(f => Boolean(f.isProgressive) && isMp4Audio(f))
  const byBitrateDesc = [...formats].sort((a, b) => b.bitrate - a.bitrate)
  const adaptiveOnlyDesc = byBitrateDesc.filter(f => !f.isProgressive)
  const adaptiveMp4Desc = adaptiveOnlyDesc.filter(isMp4Audio)
  const allMp4Desc = byBitrateDesc.filter(isMp4Audio)

  let chosen: YtmAudioFormat | undefined
  if (options?.preferProgressive) {
    chosen = progressiveMp4.find(f => f.itag === 18) ??
      progressiveMp4.find(f => f.itag === 22) ??
      progressiveMp4[0]
  } else if (options?.preferMp4) {
    chosen = adaptiveMp4Desc.find(f => f.itag === 141) ??
      adaptiveMp4Desc.find(f => f.itag === 140) ??
      progressiveMp4.find(f => f.itag === 18) ??
      allMp4Desc[0]
  } else if (requestedQuality === '128k') {
    chosen = adaptiveMp4Desc.find(f => f.itag === 140) ??
      adaptiveMp4Desc[0] ??
      progressiveMp4.find(f => f.itag === 18) ??
      adaptiveOnlyDesc.find(f => f.itag === 251) ??
      byBitrateDesc[0]
  } else {
    chosen = adaptiveOnlyDesc.find(f => f.itag === 774) ??
      adaptiveOnlyDesc.find(f => f.itag === 141) ??
      adaptiveOnlyDesc.find(f => f.itag === 251) ??
      adaptiveOnlyDesc[0] ??
      progressiveMp4.find(f => f.itag === 18) ??
      byBitrateDesc[0]
  }
  if (!chosen) return null
  const ext: 'm4a' | 'webm' = isMp4Audio(chosen) ? 'm4a' : 'webm'
  const resolvedType: LX.Quality = requestedQuality === '128k' ? '128k' : '320k'
  return {
    url: chosen.url,
    type: resolvedType,
    mimeType: chosen.mimeType,
    bitrate: chosen.bitrate,
    itag: chosen.itag,
    ext,
  }
}

/**
 * React Native 开放范围探测（`Range: bytes=0-`）：收到响应头立即 abort 连接避免下载正文。
 */
export const probeYtmOpenRangeStream: YtmStreamProbeFn = (url, _proxyOption, timeoutMs) => {
  const controller = new AbortController()
  let cancelled = false
  const safeTimeout = Math.max(1000, timeoutMs || YTM_REQUEST_TIMEOUT_MS)
  let timer: number | null = BackgroundTimer.setTimeout(() => {
    timer = null
    controller.abort()
  }, safeTimeout)

  const clearTimer = () => {
    if (timer != null) {
      BackgroundTimer.clearTimeout(timer)
      timer = null
    }
  }

  const promise = (async(): Promise<YtmStreamProbeResult> => {
    if (!/^https?:\/\//i.test(url)) return { ok: false, reason: 'non-http url' }
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Range: 'bytes=0-',
          'User-Agent': YTM_HEADERS['User-Agent'],
          Accept: '*/*',
        },
        signal: controller.signal,
      })
      const statusCode = res.status
      const contentLength = String(res.headers.get('content-length') ?? '').trim()
      const contentType = String(res.headers.get('content-type') ?? '').trim().toLowerCase()
      controller.abort()
      if (cancelled) throw new Error('request cancelled')
      if (statusCode === 200 || statusCode === 206) {
        if (contentLength === '0') {
          return { ok: false, statusCode, reason: `empty response (HTTP ${statusCode})` }
        }
        if (contentType.startsWith('text/')) {
          return { ok: false, statusCode, reason: `unexpected content-type (${contentType})` }
        }
        return { ok: true, statusCode }
      }
      return { ok: false, statusCode, reason: `HTTP ${statusCode || 'unknown'}` }
    } catch (err: any) {
      if (cancelled) throw new Error('request cancelled')
      return { ok: false, reason: err instanceof Error ? err.message : String(err) }
    } finally {
      clearTimer()
    }
  })()

  return {
    promise,
    cancel: () => {
      cancelled = true
      clearTimer()
      controller.abort()
    },
  }
}

const bestPlayerThumbnail = (body: Record<string, any>): string | null => {
  const thumbs = body?.videoDetails?.thumbnail?.thumbnails
  if (!Array.isArray(thumbs) || !thumbs.length) return null
  let bestUrl: string | null = null
  let bestWidth = -1
  for (const item of thumbs) {
    const raw: string = typeof item?.url === 'string' ? item.url.trim() : ''
    if (!raw) continue
    const normalized = raw.startsWith('//') ? `https:${raw}` : raw
    if (!/^https?:\/\//i.test(normalized)) continue
    const width = Number(item?.width) || 0
    if (bestUrl === null || width >= bestWidth) {
      bestUrl = normalized
      bestWidth = width
    }
  }
  return bestUrl
}

const PLAYER_PROFILES = [
  {
    name: 'ANDROID',
    client: YTM_ANDROID_CLIENT,
    headers: YTM_ANDROID_HEADERS,
    contextExtra: undefined as Record<string, unknown> | undefined,
    preferProgressive: true,
    requireOpenRangeProbe: false,
  },
  {
    name: 'ANDROID_FALLBACK',
    client: YTM_ANDROID_FALLBACK_CLIENT,
    headers: YTM_ANDROID_FALLBACK_HEADERS,
    contextExtra: undefined as Record<string, unknown> | undefined,
    preferProgressive: true,
    requireOpenRangeProbe: false,
  },
  {
    name: 'IOS_VERIFIED',
    client: YTM_IOS_CLIENT,
    headers: YTM_IOS_HEADERS,
    contextExtra: undefined as Record<string, unknown> | undefined,
    preferProgressive: false,
    requireOpenRangeProbe: true,
  },
] as const

const extractVideoId = (songInfo: any): string => {
  const raw = songInfo?.songmid ?? songInfo?.meta?.songId ?? ''
  return String(raw).trim()
}

export const getYtmMusicUrl = (
  songInfo: any,
  type: LX.Quality = '128k',
  options?: YtmMusicUrlOptions,
): { promise: Promise<{ type: LX.Quality, url: string, ext?: 'm4a' | 'webm' }>, cancelHttp: () => void } => {
  const videoId = extractVideoId(songInfo)
  if (!videoId || !VALID_VIDEO_ID_RE.test(videoId)) {
    return {
      promise: Promise.reject(new Error('invalid YouTube Music videoId')),
      cancelHttp: () => {},
    }
  }
  const ctx = resolveLiveYtmProxy()
  const timeoutMs = options?.timeoutMs ?? Math.max(YTM_REQUEST_TIMEOUT_MS, 10_000)
  const probeFn = options?.probeStreamUrl ?? probeYtmOpenRangeStream
  let cancelled = false
  let activeCancel: (() => void) | null = null

  const promise = (async() => {
    let lastError: Error | null = null
    for (const profile of PLAYER_PROFILES) {
      if (cancelled) throw new Error('request cancelled')
      try {
        const req = postInnerTubeWithClient(
          'player',
          {
            videoId,
            contentCheckOk: true,
            racyCheckOk: true,
          },
          {
            client: profile.client,
            headers: profile.headers,
            contextExtra: profile.contextExtra,
            proxyOption: ctx.lockedProxy,
            timeoutMs,
            contextKey: ctx.contextKey,
          },
        )
        const cancelReq = () => { req.cancel?.() }
        activeCancel = cancelReq
        let body: Record<string, any>
        try {
          body = await req
        } finally {
          if (activeCancel === cancelReq) activeCancel = null
        }
        if (cancelled) throw new Error('request cancelled')

        const playStatus = body?.playabilityStatus?.status
        const formats = extractYtmAudioFormats(body)
        if (playStatus === 'OK' && formats.length) {
          const selected = selectYtmAudioStream(formats, type, {
            preferMp4: options?.preferMp4,
            preferProgressive: profile.preferProgressive,
          })
          if (selected) {
            if (profile.requireOpenRangeProbe || options?.verifyOpenRange) {
              const probe = probeFn(selected.url, ctx.lockedProxy, timeoutMs)
              activeCancel = probe.cancel
              let probeRes: YtmStreamProbeResult
              try {
                probeRes = await probe.promise
              } finally {
                if (activeCancel === probe.cancel) activeCancel = null
              }
              if (cancelled) throw new Error('request cancelled')
              if (!probeRes.ok) {
                lastError = new Error(`YouTube Music stream rejected (${profile.name}): ${probeRes.reason ?? `HTTP ${probeRes.statusCode ?? 'unknown'}`}`)
                continue
              }
            }
            markYtmContextReachable(ctx.contextKey)
            return {
              type: selected.type,
              url: selected.url,
              ext: selected.ext,
            }
          }
        }
        const reason = body?.playabilityStatus?.reason ||
          (playStatus === 'OK'
            ? (profile.preferProgressive
                ? 'no progressive mp4 stream'
                : options?.preferMp4 ? 'no audio/mp4 stream' : 'no playable audio stream')
            : playStatus) ||
          'no playable audio stream'
        lastError = new Error(`YouTube Music unavailable (${profile.name}): ${String(reason)}`)
      } catch (err: any) {
        if (cancelled || (err instanceof Error && /cancel/i.test(err.message))) throw err
        if (isYtmRegionBlockedError(err)) throw err
        lastError = err instanceof Error ? err : new Error(String(err))
      }
    }
    throw lastError ?? new Error('YouTube Music audio stream unavailable')
  })()

  return {
    promise,
    cancelHttp: () => {
      cancelled = true
      activeCancel?.()
    },
  }
}

export const getYtmTrackPic = async(songInfo: any): Promise<string> => {
  const videoId = extractVideoId(songInfo)
  if (!videoId || !VALID_VIDEO_ID_RE.test(videoId)) {
    throw new Error('invalid YouTube Music videoId')
  }
  const ctx = resolveLiveYtmProxy()
  let lastError: Error | null = null
  for (const profile of PLAYER_PROFILES) {
    try {
      const body = await postInnerTubeWithClient(
        'player',
        { videoId, contentCheckOk: true, racyCheckOk: true },
        {
          client: profile.client,
          headers: profile.headers,
          contextExtra: profile.contextExtra,
          proxyOption: ctx.lockedProxy,
          timeoutMs: YTM_REQUEST_TIMEOUT_MS,
          contextKey: ctx.contextKey,
        },
      )
      const thumb = bestPlayerThumbnail(body)
      if (thumb) {
        markYtmContextReachable(ctx.contextKey)
        return thumb
      }
      lastError = new Error(`YouTube Music cover not found (${profile.name})`)
    } catch (err: any) {
      if (isYtmRegionBlockedError(err)) throw err
      lastError = err instanceof Error ? err : new Error(String(err))
    }
  }
  throw lastError ?? new Error('YouTube Music cover not found')
}
