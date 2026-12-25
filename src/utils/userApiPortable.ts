import { inflate } from 'pako'
import { normalizeApiSourceBackups } from './userApi'

export interface PortableUserApiItem {
  id: string
  hash: string
  name: string
  description: string
  version: string
  author: string
  homepage: string
  allowShowUpdateAlert: boolean
  script: string
}

export interface PortableUserApiSelection {
  primaryHash: string | null
  backupHashes: string[]
}

export interface PortableUserApiSyncData {
  apis: PortableUserApiItem[]
  primaryHash: string | null
  backupHashes: string[]
}

export const BUILTIN_YTM_API_ID = 'ytm_builtin'

/** 兼容桌面端 `gz_<base64>` 压缩存储格式与原始 JS 文本。 */
export const decodePortableUserApiScript = (rawScript: unknown): string => {
  if (typeof rawScript !== 'string' || !rawScript) return ''
  if (rawScript.startsWith('gz_')) {
    try {
      const b64 = rawScript.substring(3)
      const buf = Buffer.from(b64, 'base64')
      const inflated = inflate(buf)
      return Buffer.from(inflated).toString('utf8')
    } catch {
      return ''
    }
  }
  return rawScript
}

export const buildPortableUserApiItems = (
  items: Array<LX.UserApi.UserApiInfo & { script: string }>,
  hashFn: (text: string) => string,
): PortableUserApiItem[] => {
  const byHash = new Map<string, PortableUserApiItem>()
  for (const item of items) {
    const script = decodePortableUserApiScript(item.script)
    if (!script) continue
    const hash = hashFn(script)
    if (byHash.has(hash)) continue
    byHash.set(hash, {
      id: item.id,
      hash,
      name: item.name ?? '',
      description: item.description ?? '',
      version: item.version ?? '',
      author: item.author ?? '',
      homepage: item.homepage ?? '',
      allowShowUpdateAlert: item.allowShowUpdateAlert ?? true,
      script,
    })
  }
  return Array.from(byHash.values()).sort((a, b) => a.hash.localeCompare(b.hash))
}

export const buildPortableUserApiSyncData = (
  items: Array<LX.UserApi.UserApiInfo & { script: string }>,
  primaryId: string,
  backupIds: string[],
  hashFn: (text: string) => string,
): PortableUserApiSyncData => {
  const apis = buildPortableUserApiItems(items, hashFn)
  const idToHash = new Map<string, string>()
  for (const item of items) {
    const script = decodePortableUserApiScript(item.script)
    if (!script) continue
    idToHash.set(item.id, hashFn(script))
  }
  const primaryHash = primaryId === BUILTIN_YTM_API_ID
    ? BUILTIN_YTM_API_ID
    : (idToHash.get(primaryId) ?? null)
  const normalizedBackups = normalizeApiSourceBackups(primaryId, backupIds)
  const backupHashes = [...new Set(
    normalizedBackups
      .map(id => idToHash.get(id))
      .filter((h): h is string => Boolean(h && h !== primaryHash)),
  )]
  return {
    apis,
    primaryHash,
    backupHashes,
  }
}

/** 根据跨端 script hash 映射回本地已安装脚本的 id（或 ytm_builtin）。 */
export const remapApiSelectionToLocal = (
  localItems: Array<LX.UserApi.UserApiInfo & { script: string }>,
  selection: PortableUserApiSelection,
  hashFn: (text: string) => string,
): { apiSource?: string, apiSourceBackups: string[] } => {
  const hashToLocalId = new Map<string, string>()
  for (const item of localItems) {
    const script = decodePortableUserApiScript(item.script)
    if (!script) continue
    const hash = hashFn(script)
    if (!hashToLocalId.has(hash)) hashToLocalId.set(hash, item.id)
  }
  let apiSource: string | undefined
  if (selection.primaryHash === BUILTIN_YTM_API_ID) {
    apiSource = BUILTIN_YTM_API_ID
  } else if (selection.primaryHash && hashToLocalId.has(selection.primaryHash)) {
    apiSource = hashToLocalId.get(selection.primaryHash)
  }
  const backupIds = (Array.isArray(selection.backupHashes) ? selection.backupHashes : [])
    .map(h => hashToLocalId.get(h))
    .filter((id): id is string => Boolean(id))
  return {
    apiSource,
    apiSourceBackups: normalizeApiSourceBackups(apiSource ?? '', backupIds),
  }
}

/** 合并本地与远端/备份脚本（按内容 hash 去重，保留本地已有 id，新脚本按 deterministic/provided id 补齐）。 */
export const mergePortableUserApis = (
  localItems: Array<LX.UserApi.UserApiInfo & { script: string }>,
  incomingItems: PortableUserApiItem[],
  hashFn: (text: string) => string,
): Array<LX.UserApi.UserApiInfo & { script: string }> => {
  const result: Array<LX.UserApi.UserApiInfo & { script: string }> = []
  const seenHashes = new Set<string>()
  const usedIds = new Set<string>()
  for (const item of localItems) {
    const script = decodePortableUserApiScript(item.script)
    if (!script) continue
    const hash = hashFn(script)
    if (seenHashes.has(hash)) continue
    seenHashes.add(hash)
    usedIds.add(item.id)
    result.push({ ...item, script })
  }
  let seq = 0
  for (const incoming of incomingItems) {
    const script = decodePortableUserApiScript(incoming.script)
    if (!script) continue
    const hash = hashFn(script)
    if (seenHashes.has(hash)) continue
    seenHashes.add(hash)
    const preferredId = typeof incoming.id === 'string' && incoming.id.startsWith('user_api_') && !usedIds.has(incoming.id)
      ? incoming.id
      : `user_api_${hash.substring(0, 8)}_${Date.now()}_${seq++}`
    usedIds.add(preferredId)
    result.push({
      id: preferredId,
      name: incoming.name || `user_api_${hash.substring(0, 6)}`,
      description: incoming.description ?? '',
      version: incoming.version ?? '',
      author: incoming.author ?? '',
      homepage: incoming.homepage ?? '',
      allowShowUpdateAlert: incoming.allowShowUpdateAlert ?? true,
      script,
    })
  }
  return result
}
