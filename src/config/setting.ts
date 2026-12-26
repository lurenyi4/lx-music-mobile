import { storageDataPrefix, storageDataPrefixOld } from '@/config/constant'
import defaultSetting from '@/config/defaultSetting'
import { getData, removeData, saveData } from '@/plugins/storage'
import { migrateOldSetting, migrateSetting } from './migrateSetting'
import settingState from '@/store/setting/state'
import { migrateMetaData, migrateListData } from './migrate'
import { exitApp, tipDialog } from '@/utils/tools'

import { normalizeApiSourceBackups } from '@/utils/userApi'

// 业务相关工具方法


const primitiveType = ['string', 'boolean', 'number']
const checkPrimitiveType = (val: any): boolean => val === null || primitiveType.includes(typeof val)
const isSameArray = (a: unknown[], b: unknown[]): boolean => a.length === b.length && a.every((item, index) => Object.is(item, b[index]))

export const mergeSetting = (originSetting: LX.AppSetting, targetSetting?: Partial<LX.AppSetting> | null): {
  setting: LX.AppSetting
  updatedSettingKeys: Array<keyof LX.AppSetting>
  updatedSetting: Partial<LX.AppSetting>
} => {
  let originSettingCopy: LX.AppSetting = { ...originSetting }
  // const defaultVersion = targetSettingCopy.version
  const updatedSettingKeys: Array<keyof LX.AppSetting> = []
  const updatedSetting: Partial<LX.AppSetting> = {}

  if (targetSetting) {
    const originSettingKeys = Object.keys(originSettingCopy)
    const targetSettingKeys = Object.keys(targetSetting)
    const keysToCheck = (originSettingKeys.length > targetSettingKeys.length ? targetSettingKeys : originSettingKeys) as Array<keyof LX.AppSetting>

    for (const key of keysToCheck) {
      const originValue: any = originSettingCopy[key]
      if (originValue === undefined) continue
      const targetValue: any = targetSetting[key]
      if (Array.isArray(originValue)) {
        if (!Array.isArray(targetValue) || isSameArray(targetValue, originValue)) continue
        const cloned = [...targetValue]
        updatedSettingKeys.push(key)
        // @ts-expect-error
        updatedSetting[key] = cloned
        // @ts-expect-error
        originSettingCopy[key] = cloned
      } else if (checkPrimitiveType(originValue)) {
        if (!checkPrimitiveType(targetValue) || targetValue == originValue) continue
        updatedSettingKeys.push(key)
        updatedSetting[key] = targetValue
        // @ts-expect-error
        originSettingCopy[key] = targetValue
      }
    }
  }

  const backupKey = 'common.apiSourceBackups'
  const backups = normalizeApiSourceBackups(originSettingCopy['common.apiSource'], originSettingCopy[backupKey])
  if (JSON.stringify(backups) !== JSON.stringify(originSettingCopy[backupKey])) {
    originSettingCopy[backupKey] = backups
    updatedSetting[backupKey] = backups
    if (!updatedSettingKeys.includes(backupKey)) updatedSettingKeys.push(backupKey)
  }

  return {
    setting: originSettingCopy,
    updatedSettingKeys,
    updatedSetting,
  }
}
export const updateSetting = (setting?: Partial<LX.AppSetting> | null, isInit: boolean = false) => {
  let originSetting: LX.AppSetting
  if (isInit) {
    originSetting = { ...defaultSetting }
  } else originSetting = settingState.setting

  const result = mergeSetting(originSetting, setting)

  result.setting.version = defaultSetting.version

  return result
}

export const initSetting = async() => {
  let setting: Partial<LX.AppSetting> | null = await getData(storageDataPrefix.setting)


  // try migrate setting before v1
  if (setting) {
    setting = migrateSetting(setting)
  } else {
    const config = await getData<{ setting?: any }>(storageDataPrefixOld.setting)
    if (config != null) {
      setting = migrateOldSetting(config)
      try {
        await migrateListData()
        await migrateMetaData()
      } catch (err: any) {
        void tipDialog({
          title: '数据迁移失败 (Failed to migrate data)',
          message: `请截图并在 GitHub 反馈。为了防止数据丢失，应用将停止运行。错误信息：\n${(err.stack ?? err.message) as string}`,
          btnText: 'Exit',
          bgClose: false,
        }).then(() => {
          exitApp()
        })
        throw err
      }
      await removeData(storageDataPrefixOld.setting)
    }
  }

  // console.log(setting)
  const updatedSetting = updateSetting(setting, true)
  void saveData(storageDataPrefix.setting, updatedSetting.setting)

  return updatedSetting
}
