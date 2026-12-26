import { LIST_IDS } from '@/config/constant'
import { createList, getListMusics, overwriteList, overwriteListFull, overwriteListMusics } from '@/core/list'
import { setLanguage, updateSetting } from '@/core/common'
import { setApiSource, setApiSourceBackups } from '@/core/apiSource'
import { getLocalUserApiSyncData, importPortableUserApis } from '@/core/userApi'
import { getManualVersionPrefsSnapshot, mergeManualVersionPrefs } from '@/core/music/manualVersionStore'
import { applyTheme } from '@/core/theme'
import { getTheme } from '@/theme/themes'
import { adaptImportedSettingForMobile, stripSensitiveSetting } from '@/config/portableSetting'
import { type PortableUserApiItem, type PortableUserApiSelection } from '@/utils/userApiPortable'
import { filterMusicList, fixNewMusicInfoQuality, toNewMusicInfo } from '@/utils'
import { log } from '@/utils/log'
import { confirmDialog, handleReadFile, handleSaveFile, showImportTip, toast } from '@/utils/tools'
import { state as dislikeState } from '@/store/dislikeList'
import listState from '@/store/list/state'
import settingState from '@/store/setting/state'


const getAllLists = async() => {
  const lists: Array<LX.List.MyDefaultListInfoFull | LX.List.MyLoveListInfoFull | LX.List.UserListInfoFull> = []
  lists.push(await getListMusics(listState.defaultList.id).then(musics => ({ ...listState.defaultList, list: musics })))
  lists.push(await getListMusics(listState.loveList.id).then(musics => ({ ...listState.loveList, list: musics })))

  for await (const list of listState.userList) {
    lists.push(await getListMusics(list.id).then(musics => ({
      ...list,
      cover: list.cover ?? null,
      desc: list.desc ?? null,
      author: list.author ?? null,
      list: musics,
    })))
  }

  return lists
}
const importOldListData = async(lists: any[]) => {
  const allLists = await getAllLists()
  for (const list of lists) {
    try {
      const targetList = allLists.find(l => l.id == list.id)
      if (targetList) {
        targetList.list = filterMusicList((list.list as any[]).map(m => toNewMusicInfo(m)))
      } else {
        const listInfo = {
          name: list.name,
          id: list.id,
          list: filterMusicList((list.list as any[]).map(m => toNewMusicInfo(m))),
          source: list.source,
          sourceListId: list.sourceListId,
          locationUpdateTime: list.locationUpdateTime ?? null,
          cover: list.cover ?? null,
          desc: list.desc ?? null,
          author: list.author ?? null,
        }
        allLists.push(listInfo as LX.List.UserListInfoFull)
      }
    } catch (err) {
      console.log(err)
    }
  }
  const defaultList = allLists.shift()!.list
  const loveList = allLists.shift()!.list
  await overwriteListFull({ defaultList, loveList, userList: allLists as LX.List.UserListInfoFull[] })
}
const importNewListData = async(lists: Array<LX.List.MyDefaultListInfoFull | LX.List.MyLoveListInfoFull | LX.List.UserListInfoFull>) => {
  const allLists = await getAllLists()
  for (const list of lists) {
    try {
      const targetList = allLists.find(l => l.id == list.id)
      if (targetList) {
        targetList.list = filterMusicList(list.list).map(m => fixNewMusicInfoQuality(m))
        if (targetList.id != LIST_IDS.DEFAULT && targetList.id != LIST_IDS.LOVE) {
          const userTarget = targetList as LX.List.UserListInfoFull
          const incoming = list as LX.List.UserListInfoFull
          if (Object.prototype.hasOwnProperty.call(incoming, 'cover')) userTarget.cover = incoming.cover ?? null
          if (Object.prototype.hasOwnProperty.call(incoming, 'desc')) userTarget.desc = incoming.desc ?? null
          if (Object.prototype.hasOwnProperty.call(incoming, 'author')) userTarget.author = incoming.author ?? null
        }
      } else {
        const incoming = list as LX.List.UserListInfoFull
        const data = {
          name: list.name,
          id: list.id,
          list: filterMusicList(list.list).map(m => fixNewMusicInfoQuality(m)),
          source: incoming.source,
          sourceListId: incoming.sourceListId,
          locationUpdateTime: incoming.locationUpdateTime ?? null,
          cover: incoming.cover ?? null,
          desc: incoming.desc ?? null,
          author: incoming.author ?? null,
        }
        allLists.push(data as LX.List.UserListInfoFull)
      }
    } catch (err) {
      console.log(err)
    }
  }
  const defaultList = allLists.shift()!.list
  const loveList = allLists.shift()!.list
  await overwriteListFull({ defaultList, loveList, userList: allLists as LX.List.UserListInfoFull[] })
}

/**
 * 导入单个列表
 * @param listData
 * @param position
 * @returns
 */
export const handleImportListPart = async(listData: LX.ConfigFile.MyListInfoPart['data'], position: number = listState.userList.length) => {
  const targetList = listState.allList.find(l => l.id === listData.id)
  if (targetList) {
    const confirm = await confirmDialog({
      message: global.i18n.t('list_import_part_confirm', { importName: listData.name, localName: targetList.name }),
      cancelButtonText: global.i18n.t('list_import_part_button_cancel'),
      confirmButtonText: global.i18n.t('list_import_part_button_confirm'),
      bgClose: false,
    })
    if (confirm) {
      listData.name = targetList.name
      void overwriteList(listData).then(() => {
        toast(global.i18n.t('setting_backup_part_import_list_tip_success'))
      }).catch((err) => {
        log.error(err)
        toast(global.i18n.t('setting_backup_part_import_list_tip_error'))
      })
      return
    }
    listData.id += `__${Date.now()}`
  }
  const userList = listData as LX.List.UserListInfoFull
  void createList({
    name: userList.name,
    id: userList.id,
    list: userList.list,
    source: userList.source,
    sourceListId: userList.sourceListId,
    position: Math.max(position, -1),
    cover: userList.cover ?? null,
    desc: userList.desc ?? null,
    author: userList.author ?? null,
  }).then(() => {
    toast(global.i18n.t('setting_backup_part_import_list_tip_success'))
  }).catch((err) => {
    log.error(err)
    toast(global.i18n.t('setting_backup_part_import_list_tip_error'))
  })
}

const applyImportedSettingData = async(
  rawSetting: Record<string, any> | undefined,
  explicitPlatform?: unknown,
  remappedApi?: { apiSource?: string, apiSourceBackups?: string[] },
) => {
  if (!rawSetting || typeof rawSetting !== 'object') return
  const patch = adaptImportedSettingForMobile(rawSetting, explicitPlatform, remappedApi)
  const keys = Object.keys(patch) as Array<keyof LX.AppSetting>
  if (!keys.length) return
  const nextApiSource = patch['common.apiSource']
  const nextBackups = patch['common.apiSourceBackups']
  const nextLang = patch['common.langId']
  const themeChanged = 'theme.id' in patch || 'common.isAutoTheme' in patch || 'theme.lightId' in patch || 'theme.darkId' in patch
  const restPatch: Partial<LX.AppSetting> = { ...patch }
  delete restPatch['common.apiSource']
  delete restPatch['common.apiSourceBackups']
  delete restPatch['common.langId']
  if (Object.keys(restPatch).length) updateSetting(restPatch)
  if (nextLang !== undefined && nextLang != null) setLanguage(nextLang)
  if (nextApiSource !== undefined) setApiSource(nextApiSource)
  if (nextBackups !== undefined) setApiSourceBackups(nextBackups)
  if (themeChanged) {
    applyTheme(await getTheme())
  }
}

const applyExtendedBackupPayload = async(configData: any): Promise<{ apiSource?: string, apiSourceBackups?: string[] } | undefined> => {
  let remappedApi: { apiSource?: string, apiSourceBackups?: string[] } | undefined
  const incomingApis = Array.isArray(configData.userApis) ? configData.userApis as PortableUserApiItem[] : []
  const hasRefs = configData.apiSourceRefs != null && typeof configData.apiSourceRefs === 'object'
  if (incomingApis.length || hasRefs) {
    const selection: PortableUserApiSelection | undefined = hasRefs
      ? {
          primaryHash: typeof configData.apiSourceRefs.primaryHash === 'string' ? configData.apiSourceRefs.primaryHash : null,
          backupHashes: Array.isArray(configData.apiSourceRefs.backupHashes) ? configData.apiSourceRefs.backupHashes : [],
        }
      : undefined
    remappedApi = await importPortableUserApis(incomingApis, selection, 'merge')
  }
  const dislikeRules: unknown = configData.dislikeRules
  if (typeof dislikeRules === 'string') {
    await global.dislike_event.dislike_data_overwrite(dislikeRules)
  }
  if (configData.manualVersionPrefs && typeof configData.manualVersionPrefs === 'object') {
    await mergeManualVersionPrefs(configData.manualVersionPrefs)
  }
  return remappedApi
}

const showConfirm = async() => {
  return confirmDialog({
    message: global.i18n.t('list_import_part_confirm_tip'),
    cancelButtonText: global.i18n.t('dialog_cancel'),
    confirmButtonText: global.i18n.t('confirm_button_text'),
    bgClose: false,
  })
}
const importPlayList = async(path: string) => {
  let configData: any
  try {
    configData = await handleReadFile(path)
  } catch (error: any) {
    log.error(error.stack)
    throw error
  }

  switch (configData.type) {
    case 'defautlList': // 兼容0.6.2及以前版本的列表数据
      if (!await showConfirm()) return true
      await overwriteListMusics(LIST_IDS.DEFAULT, filterMusicList((configData.data as LX.List.MyDefaultListInfoFull).list.map(m => toNewMusicInfo(m))))
      break
    case 'playList':
      if (!await showConfirm()) return true
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      await importOldListData(configData.data)
      break
    case 'playList_v2':
      if (!await showConfirm()) return true
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      await importNewListData(configData.data)
      break
    case 'setting':
    case 'setting_v2': {
      const remapped = await applyExtendedBackupPayload(configData)
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      await applyImportedSettingData(configData.data, configData.platform, remapped)
      break
    }
    case 'allData': {
      if (!await showConfirm()) return true
      // 兼容0.6.2及以前版本的列表数据
      if (configData.defaultList) await overwriteListMusics(LIST_IDS.DEFAULT, filterMusicList((configData.defaultList as LX.List.MyDefaultListInfoFull).list.map(m => toNewMusicInfo(m))))
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      else if (configData.playList) await importOldListData(configData.playList)
      const remapped = await applyExtendedBackupPayload(configData)
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      await applyImportedSettingData(configData.setting, configData.platform, remapped)
      break
    }
    case 'allData_v2': {
      if (!await showConfirm()) return true
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      if (Array.isArray(configData.playList)) await importNewListData(configData.playList)
      const remapped = await applyExtendedBackupPayload(configData)
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      await applyImportedSettingData(configData.setting, configData.platform, remapped)
      break
    }
    case 'playListPart':
      configData.data.list = filterMusicList((configData.data as LX.ConfigFile.MyListInfoPart['data']).list.map(m => toNewMusicInfo(m)))
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      void handleImportListPart(configData.data)
      return true
    case 'playListPart_v2':
      configData.data.list = filterMusicList((configData.data as LX.ConfigFile.MyListInfoPart['data']).list).map(m => fixNewMusicInfoQuality(m))
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      void handleImportListPart(configData.data)
      return true
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    default: showImportTip(configData.type)
  }
}

export const handleImportList = (path: string) => {
  console.log(path)
  toast(global.i18n.t('setting_backup_part_import_list_tip_unzip'))
  void importPlayList(path).then((skipTip) => {
    if (skipTip) return
    toast(global.i18n.t('setting_backup_part_import_list_tip_success'))
  }).catch((err) => {
    log.error(err)
    toast(global.i18n.t('setting_backup_part_import_list_tip_error'))
  })
}


const exportAllList = async(path: string) => {
  const data = JSON.parse(JSON.stringify({
    type: 'playList_v2',
    data: await getAllLists(),
  }))

  try {
    await handleSaveFile(path + '/lx_list.lxmc', data)
  } catch (error: any) {
    log.error(error.stack)
    throw error
  }
}
export const handleExportList = (path: string) => {
  toast(global.i18n.t('setting_backup_part_export_list_tip_zip'))
  void exportAllList(path).then(() => {
    toast(global.i18n.t('setting_backup_part_export_list_tip_success'))
  }).catch((err: any) => {
    log.error(err.message)
    toast(global.i18n.t('setting_backup_part_export_list_tip_failed') + ': ' + (err.message as string))
  })
}

const exportSettingData = async(path: string) => {
  const userApiData = await getLocalUserApiSyncData()
  const data = JSON.parse(JSON.stringify({
    type: 'setting_v2',
    platform: 'mobile',
    data: stripSensitiveSetting(settingState.setting),
    userApis: userApiData.apis,
    apiSourceRefs: {
      primaryHash: userApiData.primaryHash,
      backupHashes: userApiData.backupHashes,
    },
  }))
  await handleSaveFile(path + '/lx_setting_v2.lxmc', data)
}
export const handleExportSetting = (path: string) => {
  toast(global.i18n.t('setting_backup_part_export_list_tip_zip'))
  void exportSettingData(path).then(() => {
    toast(global.i18n.t('setting_backup_part_export_list_tip_success'))
  }).catch((err: any) => {
    log.error(err.message)
    toast(global.i18n.t('setting_backup_part_export_list_tip_failed') + ': ' + (err.message as string))
  })
}

const exportAllData = async(path: string) => {
  const [playList, userApiData] = await Promise.all([
    getAllLists(),
    getLocalUserApiSyncData(),
  ])
  const data = JSON.parse(JSON.stringify({
    type: 'allData_v2',
    platform: 'mobile',
    setting: stripSensitiveSetting(settingState.setting),
    playList,
    dislikeRules: dislikeState.dislikeInfo.rules,
    manualVersionPrefs: getManualVersionPrefsSnapshot(),
    userApis: userApiData.apis,
    apiSourceRefs: {
      primaryHash: userApiData.primaryHash,
      backupHashes: userApiData.backupHashes,
    },
  }))
  await handleSaveFile(path + '/lx_datas_v2.lxmc', data)
}
export const handleExportAllData = (path: string) => {
  toast(global.i18n.t('setting_backup_part_export_list_tip_zip'))
  void exportAllData(path).then(() => {
    toast(global.i18n.t('setting_backup_part_export_list_tip_success'))
  }).catch((err: any) => {
    log.error(err.message)
    toast(global.i18n.t('setting_backup_part_export_list_tip_failed') + ': ' + (err.message as string))
  })
}
