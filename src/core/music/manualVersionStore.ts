import { getManualVersionPrefs, saveManualVersionPrefs } from '@/utils/data'
import {
  buildSnapshotWithManualVersion,
  commitManualVersionRecords,
  createManualVersion,
  exportManualVersionPrefsSnapshot,
  hydrateManualVersionPrefs,
  planPayloadManualVersionMerge,
  planRemoteManualVersionReconcile,
  type ConfirmedManualVersion,
  type ManualVersionPrefsPayload,
} from './version'

export interface ManualVersionStorage {
  load: () => Promise<unknown>
  save: (payload: ManualVersionPrefsPayload) => Promise<void>
}

type ManualVersionSyncListener = (payload: ManualVersionPrefsPayload, isRemote: boolean) => void
const syncListeners = new Set<ManualVersionSyncListener>()

export const onManualVersionPrefsChanged = (listener: ManualVersionSyncListener): () => void => {
  syncListeners.add(listener)
  return () => {
    syncListeners.delete(listener)
  }
}

const emitManualVersionSync = (payload: ManualVersionPrefsPayload, isRemote: boolean) => {
  for (const listener of syncListeners) {
    try {
      listener(payload, isRemote)
    } catch (err) {
      console.warn('[manualVersionStore] sync listener error', err)
    }
  }
}

export const createManualVersionStore = (storage: ManualVersionStorage) => {
  let hydrated = false
  let hydrateFailed = false
  let initPromise: Promise<void> | null = null
  let writeChain: Promise<void> = Promise.resolve()
  const inFlightLocalKeys = new Set<string>()

  const initManualVersionPrefs = async(): Promise<void> => {
    if (hydrated) return
    initPromise ??= (async() => {
      try {
        const raw = await storage.load()
        hydrateManualVersionPrefs(raw)
        hydrated = true
      } catch (err) {
        hydrateFailed = true
        hydrated = true
        console.warn('[manualVersionStore] 读取全局换源偏好失败，本次会话进入只读降级态以保护磁盘历史', err)
      } finally {
        initPromise = null
      }
    })()
    await initPromise
  }

  const confirmManualVersion = async<T extends LX.Music.MusicInfo>(
    listId: string,
    original: T,
    selected: LX.Music.MusicInfo,
    updateList: (items: LX.List.ListActionMusicUpdate) => Promise<void>,
  ): Promise<ConfirmedManualVersion<T>> => {
    await initManualVersionPrefs()
    if (hydrateFailed) {
      throw new Error('manual version prefs store is degraded')
    }
    const task = writeChain.then(async(): Promise<ConfirmedManualVersion<T>> => {
      const prevPayload = exportManualVersionPrefsSnapshot()
      const updated = createManualVersion(original, selected)
      const { payload, record } = buildSnapshotWithManualVersion(updated)
      const flightKey = `${updated.id}@${updated.meta.manualVersionUpdatedAt}`
      inFlightLocalKeys.add(flightKey)
      try {
        await storage.save(payload)
        try {
          await updateList([{ id: listId, musicInfo: updated }])
        } catch (err) {
          await storage.save(prevPayload).catch(rollbackErr => {
            console.warn('[manualVersionStore] 回滚全局换源偏好失败', rollbackErr)
          })
          throw err
        }
        commitManualVersionRecords(new Map([[updated.id, record]]))
        emitManualVersionSync({ version: 1, records: { [updated.id]: record } }, false)
        return updated
      } finally {
        inFlightLocalKeys.delete(flightKey)
      }
    })
    writeChain = task.then(() => {}, () => {})
    return task
  }

  const reconcileSyncedManualVersions = async(musicInfos: readonly LX.Music.MusicInfo[]): Promise<void> => {
    const candidates = musicInfos.filter(item => {
      if (!item || item.meta?.manualVersionPinned !== true) return false
      const ts = item.meta.manualVersionUpdatedAt
      if (typeof ts !== 'number') return false
      return !inFlightLocalKeys.has(`${item.id}@${ts}`)
    })
    if (!candidates.length) return
    await initManualVersionPrefs()
    if (hydrateFailed) return
    const task = writeChain.then(async() => {
      const plan = planRemoteManualVersionReconcile(candidates)
      if (!plan) return
      await storage.save(plan.payload)
      commitManualVersionRecords(plan.updates)
    })
    writeChain = task.catch((err) => {
      console.warn('[manualVersionStore] 归并同步换源偏好失败', err)
    })
    await task.catch(() => {})
  }

  const mergeManualVersionPrefs = async(rawPayload: unknown, isRemote: boolean = false): Promise<ManualVersionPrefsPayload> => {
    await initManualVersionPrefs()
    if (hydrateFailed) return exportManualVersionPrefsSnapshot()
    const task = writeChain.then(async() => {
      const plan = planPayloadManualVersionMerge(rawPayload)
      if (!plan) return exportManualVersionPrefsSnapshot()
      await storage.save(plan.payload)
      commitManualVersionRecords(plan.updates)
      const deltaRecords: Record<string, ManualVersionPrefsPayload['records'][string]> = {}
      for (const [id, rec] of plan.updates) deltaRecords[id] = rec
      emitManualVersionSync({ version: 1, records: deltaRecords }, isRemote)
      return plan.payload
    })
    writeChain = task.then(() => {}, () => {})
    return task
  }

  const overwriteManualVersionPrefs = async(rawPayload: unknown, isRemote: boolean = false): Promise<ManualVersionPrefsPayload> => {
    await initManualVersionPrefs()
    if (hydrateFailed) return exportManualVersionPrefsSnapshot()
    const task = writeChain.then(async() => {
      hydrateManualVersionPrefs(rawPayload)
      const normalized = exportManualVersionPrefsSnapshot()
      await storage.save(normalized)
      emitManualVersionSync(normalized, isRemote)
      return normalized
    })
    writeChain = task.then(() => {}, () => {})
    return task
  }

  return {
    initManualVersionPrefs,
    confirmManualVersion,
    reconcileSyncedManualVersions,
    mergeManualVersionPrefs,
    overwriteManualVersionPrefs,
    getManualVersionPrefsSnapshot: exportManualVersionPrefsSnapshot,
    isDegraded: () => hydrateFailed,
    isHydrated: () => hydrated,
  }
}

const defaultStore = createManualVersionStore({
  load: async() => getManualVersionPrefs(),
  save: async(payload) => saveManualVersionPrefs(payload),
})

export const initManualVersionPrefs = defaultStore.initManualVersionPrefs
export const confirmManualVersion = defaultStore.confirmManualVersion
export const reconcileSyncedManualVersions = defaultStore.reconcileSyncedManualVersions
export const mergeManualVersionPrefs = defaultStore.mergeManualVersionPrefs
export const overwriteManualVersionPrefs = defaultStore.overwriteManualVersionPrefs
export const getManualVersionPrefsSnapshot = defaultStore.getManualVersionPrefsSnapshot
