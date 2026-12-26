import defaultSetting from './defaultSetting'

/**
 * 跨平台（Desktop ↔ Mobile）安全的设置白名单与转换器。
 * 保证不同平台的单位差异字段（如 desktopLyric.width px vs %、desktopLyric.style.fontSize 20 vs 180、
 * sync.enable 服务端/客户端语义、本机随机 user_api_* ID）不会互相污染。
 */

export type ConfigPlatform = 'desktop' | 'mobile' | 'unknown'

export const SENSITIVE_SETTING_KEYS = ['ai.apiKey'] as const

/** Desktop 与 Mobile 语义和取值单位完全一致的设置键（按字典序排列以保证 MD5 稳定）。 */
export const PORTABLE_SETTING_KEYS = [
  'common.langId',
  'common.sourceNameType',
  'desktopLyric.style.lyricPlayedColor',
  'desktopLyric.style.lyricShadowColor',
  'desktopLyric.style.lyricUnplayColor',
  'desktopLyric.style.opacity',
  'download.fileName',
  'list.addMusicLocationType',
  'list.isClickPlayList',
  'list.isSaveScrollLocation',
  'list.isShowAlbumName',
  'list.isShowInterval',
  'list.isShowSource',
  'playDetail.isShowLyricProgressSetting',
  'playDetail.style.align',
  'player.isAutoCleanPlayedList',
  'player.isS2t',
  'player.isSavePlayTime',
  'player.isShowLyricRoma',
  'player.isShowLyricTranslation',
  'player.playQuality',
  'player.playbackRate',
  'player.startupAutoPlay',
  'player.togglePlayMethod',
  'player.volume',
  'recommend.ytm.enable',
  'search.isShowHistorySearch',
  'search.isShowHotSearch',
  'theme.darkId',
  'theme.lightId',
] as const

export type PortableDirectKey = typeof PORTABLE_SETTING_KEYS[number]

/** 跨平台规范化便携设置载荷（键按字典序排列，供 setting:1 同步与跨端备份共用）。 */
export type PortableSetting = Omit<Partial<Pick<LX.AppSetting, PortableDirectKey>>, 'common.langId'> & {
  'common.langId'?: string | null
  autoTheme?: boolean
  themeId?: string
}

const MOBILE_SUPPORTED_LANGS = new Set(['zh_cn', 'zh_tw', 'en_us'])

/** 将本地或跨端语言标识转换为跨端规范格式（BCP-47 小写短横线，如 `zh-cn`），与桌面端保持字节级 MD5 对齐。 */
export const toPortableLangId = (value: unknown): string | null | undefined => {
  if (value === null) return null
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().toLowerCase().replace(/_/g, '-')
  return normalized || null
}

/** 将跨端/备份语言标识转换为移动版受支持的 locale（`zh_cn`/`zh_tw`/`en_us`），不受支持的语言返回 undefined 以安全跳过。 */
export const toMobileLangId = (value: unknown): LX.AppSetting['common.langId'] | undefined => {
  if (value === null) return null
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().toLowerCase().replace(/-/g, '_')
  return MOBILE_SUPPORTED_LANGS.has(normalized) ? (normalized as LX.AppSetting['common.langId']) : undefined
}

const DESKTOP_ONLY_MARKERS = [
  'common.windowSizeId',
  'common.tray.enable',
  'tray.enable',
  'sync.mode',
  'desktopLyric.x',
  'desktopLyric.y',
  'common.sidebarCollapsed',
]

const MOBILE_ONLY_MARKERS = [
  'common.isAutoTheme',
  'common.drawerLayoutPosition',
  'common.homePageScroll',
  'playDetail.vertical.style.lrcFontSize',
  'player.isHandleAudioFocus',
]

export const stripSensitiveSetting = <T extends Record<string, any>>(setting: T): T => {
  const copy: Record<string, any> = { ...setting }
  for (const key of SENSITIVE_SETTING_KEYS) {
    if (key in copy) copy[key] = ''
  }
  return copy as T
}

export const detectSettingPlatform = (raw: Record<string, any>, explicitPlatform?: unknown): ConfigPlatform => {
  if (explicitPlatform === 'desktop' || explicitPlatform === 'mobile') return explicitPlatform
  if (MOBILE_ONLY_MARKERS.some(k => k in raw)) return 'mobile'
  if (DESKTOP_ONLY_MARKERS.some(k => k in raw)) return 'desktop'
  const lyricWidth = raw['desktopLyric.width']
  const lyricFont = raw['desktopLyric.style.fontSize']
  if (typeof lyricWidth === 'number' && lyricWidth > 100) return 'desktop'
  if (typeof lyricFont === 'number' && lyricFont >= 80) return 'mobile'
  if (raw['theme.id'] === 'auto') return 'desktop'
  return 'unknown'
}

const isValidValueForKey = (key: keyof LX.AppSetting, value: unknown): boolean => {
  const defaultVal: unknown = defaultSetting[key]
  if (defaultVal === undefined) return false
  if (defaultVal === null) return value === null || typeof value === 'string'
  if (Array.isArray(defaultVal)) return Array.isArray(value)
  return typeof value === typeof defaultVal
}

/** 从移动版 AppSetting 提取规范化、键排序的便携设置快照（用于跨端同步与 MD5 对比）。 */
export const extractPortableSetting = (setting: LX.AppSetting): PortableSetting => {
  const raw: Record<string, any> = {}
  const isAutoTheme = Boolean(setting['common.isAutoTheme'])
  raw.autoTheme = isAutoTheme
  for (const key of PORTABLE_SETTING_KEYS) {
    if (setting[key] === undefined) continue
    if (key === 'common.langId') {
      const portableLang = toPortableLangId(setting[key])
      if (portableLang !== undefined) raw[key] = portableLang
    } else {
      raw[key] = setting[key]
    }
  }
  const resolvedThemeId = isAutoTheme ? setting['theme.lightId'] : setting['theme.id']
  if (resolvedThemeId && resolvedThemeId !== 'auto') {
    raw.themeId = resolvedThemeId
  }
  const sorted: Record<string, any> = {}
  for (const key of Object.keys(raw).sort()) {
    sorted[key] = raw[key]
  }
  return sorted as PortableSetting
}

/** 将规范化便携设置映射回移动版 Partial<LX.AppSetting>。 */
export const applyPortableSettingToMobile = (
  portable: Record<string, any>,
): Partial<LX.AppSetting> => {
  const patch: Partial<LX.AppSetting> = {}
  const patchRecord = patch as Record<string, any>
  for (const key of PORTABLE_SETTING_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(portable, key)) continue
    const val = portable[key]
    if (key === 'common.langId') {
      const mobileLang = toMobileLangId(val)
      if (mobileLang !== undefined) patch['common.langId'] = mobileLang
      continue
    }
    if (!isValidValueForKey(key, val)) continue
    patchRecord[key] = val
  }
  if (typeof portable.autoTheme === 'boolean') {
    patch['common.isAutoTheme'] = portable.autoTheme
  }
  if (typeof portable.themeId === 'string' && portable.themeId && portable.themeId !== 'auto') {
    patch['theme.id'] = portable.themeId
  }
  return patch
}

export interface ApiSourceRemapResult {
  apiSource?: string
  apiSourceBackups?: string[]
}

/**
 * 将导入的原始 setting 对象适配为安全的移动版 Partial<LX.AppSetting>：
 * - 同端（mobile）备份：保留全部合法移动版设置（不降级 isAgreePact，不覆盖本地同步开关为空）；
 * - 跨端（desktop / unknown）备份：仅导入跨端白名单与主题自动模式映射，跳过单位冲突键（desktopLyric.width/fontSize、sync.enable 等）。
 */
export const adaptImportedSettingForMobile = (
  rawSetting: Record<string, any>,
  explicitPlatform?: unknown,
  remappedApi?: ApiSourceRemapResult,
): Partial<LX.AppSetting> => {
  const sanitized = stripSensitiveSetting(rawSetting)
  const platform = detectSettingPlatform(sanitized, explicitPlatform)
  const patch: Partial<LX.AppSetting> = {}
  const patchRecord = patch as Record<string, any>

  if (platform === 'mobile') {
    const sensitiveSet = new Set<string>(SENSITIVE_SETTING_KEYS)
    for (const [k, val] of Object.entries(sanitized)) {
      const key = k as keyof LX.AppSetting
      if (key === 'version' || key === 'common.isAgreePact') continue
      if (key === 'common.apiSource' || key === 'common.apiSourceBackups') continue
      if (sensitiveSet.has(k)) continue
      if (key === 'common.langId') {
        const mobileLang = toMobileLangId(val)
        if (mobileLang !== undefined) patch['common.langId'] = mobileLang
        continue
      }
      if (!isValidValueForKey(key, val)) continue
      patchRecord[key] = Array.isArray(val) ? [...val] : val
    }
  } else {
    for (const key of PORTABLE_SETTING_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(sanitized, key)) continue
      const val = sanitized[key]
      if (key === 'common.langId') {
        const mobileLang = toMobileLangId(val)
        if (mobileLang !== undefined) patch['common.langId'] = mobileLang
        continue
      }
      if (!isValidValueForKey(key, val)) continue
      patchRecord[key] = val
    }
    if (sanitized['theme.id'] === 'auto') {
      patch['common.isAutoTheme'] = true
      if (typeof sanitized['theme.lightId'] === 'string' && sanitized['theme.lightId']) {
        patch['theme.id'] = sanitized['theme.lightId']
      }
    } else if (typeof sanitized['theme.id'] === 'string' && sanitized['theme.id']) {
      patch['common.isAutoTheme'] = false
      patch['theme.id'] = sanitized['theme.id']
    }
  }

  if (remappedApi?.apiSource !== undefined) {
    patch['common.apiSource'] = remappedApi.apiSource
  } else if (sanitized['common.apiSource'] === 'ytm_builtin') {
    patch['common.apiSource'] = 'ytm_builtin'
  }
  if (remappedApi?.apiSourceBackups !== undefined) {
    patch['common.apiSourceBackups'] = remappedApi.apiSourceBackups
  }

  return patch
}
