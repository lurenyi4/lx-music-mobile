/**
 * YouTube Music 运行时上下文（移动版依赖 Android 系统网络/VPN，不维护应用内代理）。
 */

import settingState from '@/store/setting/state'
import { sharedYtmRegionCache } from './regionCache'

export interface LiveYtmProxyContext {
  proxyOverride: undefined
  effective: null
  contextKey: string
  lockedProxy: false
}

const DIRECT_CONTEXT: LiveYtmProxyContext = {
  proxyOverride: undefined,
  effective: null,
  contextKey: 'direct',
  lockedProxy: false,
}

export const resolveLiveYtmProxy = (): LiveYtmProxyContext => DIRECT_CONTEXT

/** 聚合搜索（all）是否纳入 YTM：需启用 `recommend.ytm.enable` 且当前出口未缓存为地区受限。 */
export const isYtmAggregateSearchEnabled = (contextKey?: string): boolean => {
  if (!settingState.setting['recommend.ytm.enable']) return false
  const key = contextKey ?? DIRECT_CONTEXT.contextKey
  return sharedYtmRegionCache.get(key) !== true
}

export const getLiveYtmContextKey = (): string => DIRECT_CONTEXT.contextKey
