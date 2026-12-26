import musicSdk from '@/utils/musicSdk'
import { updateSetting } from './common'
import settingState from '@/store/setting/state'
import { state as userApiState } from '@/store/userApi'
import {
  clearUserApiRuntime,
  destroyUserApiById,
  loadUserApiById,
  notifyLocalApiSelectionChanged,
  setUserApiRuntimeStatus,
  setUserApiStatus,
} from './userApi'
import apiSourceInfo from '@/utils/musicSdk/api-source-info'
import { normalizeApiSourceBackups, USER_API_INIT_TIMEOUT_MS } from '@/utils/userApi'

let switchSeq = 0
const loadedCustomApiIds = new Set<string>()
const backupInitTimers = new Map<string, ReturnType<typeof setTimeout>>()

export const clearBackupInitTimer = (apiId: string) => {
  const t = backupInitTimers.get(apiId)
  if (t != null) {
    clearTimeout(t)
    backupInitTimers.delete(apiId)
  }
}

const syncCustomBackups = (primaryId: string, backups: string[]) => {
  const desired = new Set<string>()
  if (/^user_api/.test(primaryId)) desired.add(primaryId)
  for (const id of backups) {
    if (/^user_api/.test(id) && userApiState.list.some(item => item.id === id)) {
      desired.add(id)
    }
  }

  for (const loadedId of Array.from(loadedCustomApiIds)) {
    if (desired.has(loadedId)) continue
    clearBackupInitTimer(loadedId)
    destroyUserApiById(loadedId)
    clearUserApiRuntime(loadedId)
    loadedCustomApiIds.delete(loadedId)
  }

  for (const backupId of backups) {
    if (!desired.has(backupId) || backupId === primaryId) continue
    if (loadedCustomApiIds.has(backupId) && userApiState.statusMap[backupId]?.status) continue
    loadedCustomApiIds.add(backupId)
    clearBackupInitTimer(backupId)
    const timer = setTimeout(() => {
      backupInitTimers.delete(backupId)
      const st = userApiState.statusMap[backupId]
      if (!st?.status && st?.message === 'initing') {
        setUserApiRuntimeStatus(backupId, false, 'init timeout')
      }
    }, USER_API_INIT_TIMEOUT_MS)
    backupInitTimers.set(backupId, timer)
    void loadUserApiById(backupId).catch(err => {
      clearBackupInitTimer(backupId)
      loadedCustomApiIds.delete(backupId)
      setUserApiRuntimeStatus(backupId, false, err instanceof Error ? err.message : String(err))
    })
  }
}

export const setApiSource = (apiId: string, isRemote: boolean = false) => {
  if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](false)
  const token = ++switchSeq
  const isCurrent = () => switchSeq === token
  global.lx.apiInitPromise[1] = false
  global.lx.apiInitPromise[0] = new Promise<boolean>(resolve => {
    const timer = setTimeout(() => {
      if (isCurrent() && !global.lx.apiInitPromise[1]) {
        setUserApiStatus(false, 'init timeout')
        if (/^user_api/.test(apiId)) setUserApiRuntimeStatus(apiId, false, 'init timeout')
        global.lx.apiInitPromise[2](false)
      }
    }, USER_API_INIT_TIMEOUT_MS)
    global.lx.apiInitPromise[2] = (result: boolean) => {
      clearTimeout(timer)
      resolve(result)
      if (!isCurrent()) return
      global.lx.apiInitPromise[1] = true
      global.lx.apiInitPromise[0] = Promise.resolve(result)
    }
  })

  const normalizedBackups = normalizeApiSourceBackups(apiId, settingState.setting['common.apiSourceBackups'])

  if (/^user_api/.test(apiId)) {
    const alreadyReady = loadedCustomApiIds.has(apiId) && userApiState.statusMap[apiId]?.status && userApiState.apisById[apiId]
    if (alreadyReady) {
      global.lx.qualityList = userApiState.qualityLists[apiId] ?? {}
      global.lx.apis = (userApiState.apisById[apiId] ?? {}) as any
      setUserApiStatus(true, userApiState.statusMap[apiId]?.message)
      if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](true)
    } else {
      global.lx.qualityList = {}
      setUserApiStatus(false, 'initing')
      loadedCustomApiIds.add(apiId)
      loadUserApiById(apiId).catch(err => {
        if (!isCurrent()) return
        loadedCustomApiIds.delete(apiId)
        if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](false)
        console.log(err)
        let api = apiSourceInfo.find(api => !api.disabled)
        if (!api) return
        if (api.id != settingState.setting['common.apiSource']) setApiSource(api.id, isRemote)
      })
    }
  } else {
    // @ts-expect-error
    global.lx.qualityList = musicSdk.supportQuality[apiId] ?? {}
    global.lx.apis = {}
    if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](true)
  }

  syncCustomBackups(apiId, normalizedBackups)

  const settingPatch: Partial<LX.AppSetting> = {}
  if (apiId != settingState.setting['common.apiSource']) {
    settingPatch['common.apiSource'] = apiId
  }
  if (JSON.stringify(normalizedBackups) !== JSON.stringify(settingState.setting['common.apiSourceBackups'])) {
    settingPatch['common.apiSourceBackups'] = normalizedBackups
  }
  if (Object.keys(settingPatch).length) {
    updateSetting(settingPatch, isRemote)
    if (!isRemote) void notifyLocalApiSelectionChanged()
    requestAnimationFrame(() => {
      global.state_event.apiSourceUpdated(apiId)
    })
  }
}

export const setApiSourceBackups = (backupIds: string[], isRemote: boolean = false) => {
  const primaryId = settingState.setting['common.apiSource']
  const normalized = normalizeApiSourceBackups(primaryId, backupIds)
  syncCustomBackups(primaryId, normalized)
  if (JSON.stringify(normalized) !== JSON.stringify(settingState.setting['common.apiSourceBackups'])) {
    updateSetting({ 'common.apiSourceBackups': normalized }, isRemote)
    if (!isRemote) void notifyLocalApiSelectionChanged()
    requestAnimationFrame(() => {
      global.state_event.apiSourceUpdated(primaryId)
    })
  }
}

