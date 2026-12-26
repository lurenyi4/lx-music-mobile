import { setApiSource, setApiSourceBackups } from '@/core/apiSource'
import {
  getLocalUserApiSyncData as getLocalData,
  importPortableUserApis,
  onLocalUserApiChanged,
  removeUserApisByHashes,
} from '@/core/userApi'
import settingState from '@/store/setting/state'
import { state as userApiState } from '@/store/userApi'
import { getUserApisWithScripts } from '@/utils/data'
import apiSourceInfo from '@/utils/musicSdk/api-source-info'
import { toMD5 } from '@/utils/tools'
import { remapApiSelectionToLocal } from '@/utils/userApiPortable'

export const getLocalUserApiData = async(): Promise<LX.Sync.UserApi.SyncData> => {
  return getLocalData()
}

const applySelection = (remapped: { apiSource?: string, apiSourceBackups: string[] }) => {
  if (remapped.apiSource !== undefined && remapped.apiSource !== settingState.setting['common.apiSource']) {
    setApiSource(remapped.apiSource, true)
  }
  if (JSON.stringify(remapped.apiSourceBackups) !== JSON.stringify(settingState.setting['common.apiSourceBackups'])) {
    setApiSourceBackups(remapped.apiSourceBackups, true)
  }
}

export const setLocalUserApiData = async(data: LX.Sync.UserApi.SyncData) => {
  const remapped = await importPortableUserApis(
    Array.isArray(data.apis) ? data.apis : [],
    { primaryHash: data.primaryHash ?? null, backupHashes: Array.isArray(data.backupHashes) ? data.backupHashes : [] },
    'merge',
    true,
  )
  applySelection(remapped)
}

export const registerUserApiActionEvent = (sendAction: (action: LX.Sync.UserApi.ActionUserApi) => (void | Promise<void>)) => {
  return onLocalUserApiChanged((event) => {
    switch (event.type) {
      case 'add':
        if (event.apis?.length) void sendAction({ action: 'user_api_add', data: event.apis })
        break
      case 'remove':
        if (event.removedHashes?.length) void sendAction({ action: 'user_api_remove', data: event.removedHashes })
        break
      case 'overwrite':
        if (event.syncData) void sendAction({ action: 'user_api_overwrite', data: event.syncData })
        break
      case 'selection':
        if (event.selection) void sendAction({ action: 'user_api_set_selection', data: event.selection })
        break
    }
  })
}

export const handleRemoteUserApiAction = async(event: LX.Sync.UserApi.ActionUserApi) => {
  switch (event.action) {
    case 'user_api_overwrite':
      await setLocalUserApiData(event.data)
      break
    case 'user_api_add': {
      await importPortableUserApis(event.data, undefined, 'merge', true)
      break
    }
    case 'user_api_remove': {
      const removedIds = await removeUserApisByHashes(event.data, true)
      if (removedIds.length) {
        const removedSet = new Set(removedIds)
        const currentBackups = settingState.setting['common.apiSourceBackups']
        const nextBackups = currentBackups.filter(id => !removedSet.has(id))
        if (nextBackups.length !== currentBackups.length) {
          setApiSourceBackups(nextBackups, true)
        }
        if (removedSet.has(settingState.setting['common.apiSource'])) {
          const fallback = nextBackups[0] ?? apiSourceInfo.find(api => !api.disabled)?.id ?? userApiState.list[0]?.id ?? ''
          setApiSource(fallback, true)
        }
      }
      break
    }
    case 'user_api_set_selection': {
      const localItems = await getUserApisWithScripts()
      const remapped = remapApiSelectionToLocal(localItems, event.data, toMD5)
      applySelection(remapped)
      break
    }
    default:
      throw new Error('unknown userApi sync action')
  }
}
