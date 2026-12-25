import apiSourceInfo from './api-source-info'
import { getYtmMusicUrl } from './ytm/player'

import settingState from '@/store/setting/state'

const allApi = {
  ytm_builtin_ytm: {
    getMusicUrl(songInfo, type, options) {
      return getYtmMusicUrl(songInfo, type, options)
    },
  },
}

const apiList = {}
const supportQuality = {}

for (const api of apiSourceInfo) {
  supportQuality[api.id] = api.supportQualitys
  for (const source of Object.keys(api.supportQualitys)) {
    apiList[`${api.id}_api_${source}`] = allApi[`${api.id}_${source}`]
  }
}

const getAPI = source => apiList[`${settingState.setting['common.apiSource']}_api_${source}`]

const apis = source => {
  if (/^user_api/.test(settingState.setting['common.apiSource'])) return global.lx.apis[source]
  const api = getAPI(source)
  if (api) return api
  throw new Error('Api is not found')
}

export { apis, supportQuality }
