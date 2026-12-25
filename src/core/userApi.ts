import { action, state } from '@/store/userApi'
import {
  addUserApi,
  getUserApiScript,
  getUserApisWithScripts,
  overwriteUserApis,
  removeUserApi as removeUserApiFromStore,
  setUserApiAllowShowUpdateAlert as setUserApiAllowShowUpdateAlertFromStore,
} from '@/utils/data'
import { destroyAll, destroyById, loadScript, loadScriptById } from '@/utils/nativeModules/userApi'
import { log as writeLog } from '@/utils/log'
import { toMD5 } from '@/utils/tools'
import settingState from '@/store/setting/state'
import {
  buildPortableUserApiSyncData,
  mergePortableUserApis,
  remapApiSelectionToLocal,
  type PortableUserApiItem,
  type PortableUserApiSelection,
  type PortableUserApiSyncData,
} from '@/utils/userApiPortable'

type LocalUserApiChangeListener = (event: {
  type: 'add' | 'remove' | 'overwrite' | 'selection'
  apis?: PortableUserApiItem[]
  removedHashes?: string[]
  syncData?: PortableUserApiSyncData
  selection?: PortableUserApiSelection
}) => void

const localUserApiListeners = new Set<LocalUserApiChangeListener>()

export const onLocalUserApiChanged = (listener: LocalUserApiChangeListener): () => void => {
  localUserApiListeners.add(listener)
  return () => {
    localUserApiListeners.delete(listener)
  }
}

const emitLocalUserApiChange = (event: Parameters<LocalUserApiChangeListener>[0]) => {
  for (const listener of localUserApiListeners) {
    try {
      listener(event)
    } catch (err) {
      console.warn('[userApi] local change listener error', err)
    }
  }
}

export const notifyLocalApiSelectionChanged = async() => {
  const data = await getLocalUserApiSyncData()
  emitLocalUserApiChange({
    type: 'selection',
    selection: {
      primaryHash: data.primaryHash,
      backupHashes: data.backupHashes,
    },
  })
}

export const getLocalUserApiSyncData = async(): Promise<PortableUserApiSyncData> => {
  const items = await getUserApisWithScripts()
  return buildPortableUserApiSyncData(
    items,
    settingState.setting['common.apiSource'],
    settingState.setting['common.apiSourceBackups'],
    toMD5,
  )
}

export const importPortableUserApis = async(
  incomingApis: PortableUserApiItem[],
  selection?: PortableUserApiSelection,
  mode: 'merge' | 'overwrite' = 'merge',
  isRemote: boolean = false,
): Promise<{ apiSource?: string, apiSourceBackups: string[] }> => {
  const localItems = await getUserApisWithScripts()
  const nextItems = mode === 'overwrite'
    ? mergePortableUserApis([], incomingApis, toMD5)
    : mergePortableUserApis(localItems, incomingApis, toMD5)
  const list = await overwriteUserApis(nextItems)
  action.setUserApiList(list)
  const effectiveSelection = selection ?? {
    primaryHash: null,
    backupHashes: [],
  }
  const remapped = remapApiSelectionToLocal(nextItems, effectiveSelection, toMD5)
  if (!isRemote) {
    const data = buildPortableUserApiSyncData(
      nextItems,
      remapped.apiSource ?? settingState.setting['common.apiSource'],
      remapped.apiSourceBackups,
      toMD5,
    )
    emitLocalUserApiChange({ type: 'overwrite', syncData: data })
  }
  return remapped
}

export const removeUserApisByHashes = async(hashes: string[], isRemote: boolean = false): Promise<string[]> => {
  if (!hashes.length) return []
  const hashSet = new Set(hashes)
  const items = await getUserApisWithScripts()
  const idsToRemove = items.filter(item => hashSet.has(toMD5(item.script))).map(item => item.id)
  if (idsToRemove.length) {
    const list = await removeUserApiFromStore(idsToRemove)
    action.setUserApiList(list)
  }
  if (!isRemote && hashes.length) {
    emitLocalUserApiChange({ type: 'remove', removedHashes: hashes })
  }
  return idsToRemove
}

export const loadUserApiById = async(apiId: string) => {
  action.setApiRuntimeStatus(apiId, false, 'initing')
  const target = state.list.find(api => api.id === apiId)
  if (!target) throw new Error('api not found')
  const script = await getUserApiScript(target.id)
  loadScriptById({ ...target, script })
}

export const setUserApi = async(apiId: string) => {
  global.lx.qualityList = {}
  setUserApiStatus(false, 'initing')
  action.setApiRuntimeStatus(apiId, false, 'initing')

  const target = state.list.find(api => api.id === apiId)
  if (!target) throw new Error('api not found')
  const script = await getUserApiScript(target.id)
  loadScript({ ...target, script })
}

export const destroyUserApiById = (apiId: string) => {
  destroyById(apiId)
}

export const destroyUserApi = () => {
  destroyAll()
  action.clearAllApiRuntimes()
}


export const setUserApiStatus: typeof action['setStatus'] = (status, message) => {
  action.setStatus(status, message)
}

export const setUserApiRuntimeStatus: typeof action['setApiRuntimeStatus'] = (apiId, status, message) => {
  action.setApiRuntimeStatus(apiId, status, message)
}

export const setUserApiRuntimeSources: typeof action['setApiRuntimeSources'] = (apiId, qualityList, apis) => {
  action.setApiRuntimeSources(apiId, qualityList, apis)
}

export const clearUserApiRuntime: typeof action['clearApiRuntime'] = (apiId) => {
  action.clearApiRuntime(apiId)
}

export const setUserApiList: typeof action['setUserApiList'] = (list) => {
  action.setUserApiList(list)
}

export const importUserApi = async(script: string, isRemote: boolean = false) => {
  const info = await addUserApi(script)
  action.addUserApi(info)
  if (!isRemote) {
    emitLocalUserApiChange({
      type: 'add',
      apis: [{
        ...info,
        hash: toMD5(script),
        script,
      }],
    })
  }
}

export const removeUserApi = async(ids: string[], isRemote: boolean = false) => {
  const removedHashes: string[] = []
  if (!isRemote) {
    for (const id of ids) {
      const script = await getUserApiScript(id)
      if (script) removedHashes.push(toMD5(script))
    }
  }
  const list = await removeUserApiFromStore(ids)
  action.setUserApiList(list)
  if (!isRemote && removedHashes.length) {
    emitLocalUserApiChange({ type: 'remove', removedHashes })
  }
}

export const setUserApiAllowShowUpdateAlert = async(id: string, enable: boolean) => {
  await setUserApiAllowShowUpdateAlertFromStore(id, enable)
  action.setUserApiAllowShowUpdateAlert(id, enable)
}

export const log = {
  r_info(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    writeLog.info(...params)
  },
  r_warn(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    writeLog.warn(...params)
  },
  r_error(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    writeLog.error(...params)
  },
  log(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    if (global.lx.isEnableUserApiLog) writeLog.info(...params)
  },
  info(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    if (global.lx.isEnableUserApiLog) writeLog.info(...params)
  },
  warn(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    if (global.lx.isEnableUserApiLog) writeLog.warn(...params)
  },
  error(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    if (global.lx.isEnableUserApiLog) writeLog.error(...params)
  },
}
