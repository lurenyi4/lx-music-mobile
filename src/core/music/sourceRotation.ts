/**
 * 音源轮换编排（纯逻辑，直接对齐桌面端 ADR-0003）。
 *
 * 回退链采用「提供方外层、音源内层」：先穷尽当前提供方的所有启用音源（主源 → 备源按序），
 * 再切换到其他提供方（findMusic 同曲候选）并对其重复音源轮换。
 */

export interface SourceRotationEnv {
  /** 主源 api id（可能是内置源 id） */
  primaryApiId: string
  /** 主源服务的提供方列表 */
  primaryServedProviders: string[]
  /** 备源 api id 列表（用户排序，即轮换顺序） */
  backupApiIds: string[]
  /** 已就绪（初始化成功）的自定义源 api id 集合 */
  readyApiIds: string[]
  /** 各备源服务的提供方：apiId -> 提供方列表 */
  servedProviders: Record<string, string[]>
}

export const isProviderChanged = (
  originalSource?: string | null,
  targetSource?: string | null,
): boolean => {
  return Boolean(originalSource && targetSource && originalSource !== targetSource)
}

export const buildBackupApiIds = (env: SourceRotationEnv, provider: string): string[] => {
  const ids: string[] = []
  for (const id of env.backupApiIds) {
    if (id == env.primaryApiId) continue
    if (ids.includes(id)) continue
    if (!env.readyApiIds.includes(id)) continue
    if (!env.servedProviders[id]?.includes(provider)) continue
    ids.push(id)
  }
  return ids
}

export const isProviderServable = (env: SourceRotationEnv, provider: string): boolean => {
  if (env.primaryServedProviders.includes(provider)) return true
  return buildBackupApiIds(env, provider).length > 0
}
