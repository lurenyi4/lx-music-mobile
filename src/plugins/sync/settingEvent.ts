import {
  applyPortableSettingToMobile,
  extractPortableSetting,
  PORTABLE_SETTING_KEYS,
  toPortableLangId,
  type PortableSetting,
} from '@/config/portableSetting'
import { onLocalSettingUpdated, setLanguage, updateSetting } from '@/core/common'
import { applyTheme } from '@/core/theme'
import { getTheme } from '@/theme/themes'
import settingState from '@/store/setting/state'

const PORTABLE_KEY_SET = new Set<string>(PORTABLE_SETTING_KEYS)

export const getLocalSettingData = async(): Promise<LX.Sync.Setting.SyncData> => {
  return {
    version: 1,
    portable: extractPortableSetting(settingState.setting),
  }
}

const applyPortablePatch = async(portable: Partial<PortableSetting>) => {
  const patch = applyPortableSettingToMobile(portable)
  if (!Object.keys(patch).length) return
  const nextLang = patch['common.langId']
  const themeChanged = 'theme.id' in patch || 'common.isAutoTheme' in patch || 'theme.lightId' in patch || 'theme.darkId' in patch
  const restPatch: Partial<LX.AppSetting> = { ...patch }
  delete restPatch['common.langId']
  if (Object.keys(restPatch).length) updateSetting(restPatch, true)
  if (nextLang !== undefined && nextLang != null && nextLang !== settingState.setting['common.langId']) {
    setLanguage(nextLang, true)
  }
  if (themeChanged) {
    applyTheme(await getTheme())
  }
}

export const setLocalSettingData = async(data: LX.Sync.Setting.SyncData) => {
  if (!data || typeof data.portable !== 'object' || data.portable == null) return
  await applyPortablePatch(data.portable)
}

export const registerSettingActionEvent = (sendAction: (action: LX.Sync.Setting.ActionSetting) => (void | Promise<void>)) => {
  return onLocalSettingUpdated((updatedSetting) => {
    const delta: Record<string, any> = {}
    let hasPortable = false
    const nextAutoTheme = typeof updatedSetting['common.isAutoTheme'] === 'boolean'
      ? updatedSetting['common.isAutoTheme']
      : Boolean(settingState.setting['common.isAutoTheme'])
    for (const [key, val] of Object.entries(updatedSetting)) {
      if (key === 'common.langId') {
        const portableLang = toPortableLangId(val)
        if (portableLang !== undefined) {
          delta[key] = portableLang
          hasPortable = true
        }
      } else if (PORTABLE_KEY_SET.has(key)) {
        delta[key] = val
        hasPortable = true
      } else if (key === 'common.isAutoTheme' && typeof val === 'boolean') {
        delta.autoTheme = val
        const resolvedThemeId = val ? settingState.setting['theme.lightId'] : settingState.setting['theme.id']
        if (resolvedThemeId && resolvedThemeId !== 'auto') {
          delta.themeId = resolvedThemeId
        }
        hasPortable = true
      } else if (key === 'theme.id' && typeof val === 'string' && val && val !== 'auto') {
        if (!nextAutoTheme) {
          delta.themeId = val
          hasPortable = true
        }
      }
    }
    if (!hasPortable) return
    void sendAction({ action: 'setting_update', data: delta as Partial<PortableSetting> })
  })
}

export const handleRemoteSettingAction = async(event: LX.Sync.Setting.ActionSetting) => {
  switch (event.action) {
    case 'setting_overwrite':
      await setLocalSettingData(event.data)
      break
    case 'setting_update':
      await applyPortablePatch(event.data)
      break
    default:
      throw new Error('unknown setting sync action')
  }
}
