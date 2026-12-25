import musicSdk from '@/utils/musicSdk'
import { updateSetting } from './common'
import settingState from '@/store/setting/state'
import { destroyUserApi, notifyLocalApiSelectionChanged, setUserApi, setUserApiStatus } from './userApi'
import apiSourceInfo from '@/utils/musicSdk/api-source-info'
import { USER_API_INIT_TIMEOUT_MS } from '@/utils/userApi'

let switchSeq = 0

export const setApiSource = (apiId: string, isRemote: boolean = false) => {
  if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](false)
  const token = ++switchSeq
  const isCurrent = () => switchSeq === token
  global.lx.apiInitPromise[1] = false
  global.lx.apiInitPromise[0] = new Promise<boolean>(resolve => {
    const timer = setTimeout(() => {
      if (isCurrent() && !global.lx.apiInitPromise[1]) {
        setUserApiStatus(false, 'init timeout')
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

  if (/^user_api/.test(apiId)) {
    setUserApi(apiId).catch(err => {
      if (!isCurrent()) return
      if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](false)
      console.log(err)
      let api = apiSourceInfo.find(api => !api.disabled)
      if (!api) return
      if (api.id != settingState.setting['common.apiSource']) setApiSource(api.id, isRemote)
    })
  } else {
    // @ts-expect-error
    global.lx.qualityList = musicSdk.supportQuality[apiId] ?? {}
    destroyUserApi()
    if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](true)
  }

  if (apiId != settingState.setting['common.apiSource']) {
    updateSetting({ 'common.apiSource': apiId }, isRemote)
    if (!isRemote) void notifyLocalApiSelectionChanged()
    requestAnimationFrame(() => {
      global.state_event.apiSourceUpdated(apiId)
    })
  }
}

