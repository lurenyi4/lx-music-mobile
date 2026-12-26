// import { getPlayInfo } from '@/utils/data'
// import { log } from '@/utils/log'
import { init as musicSdkInit } from '@/utils/musicSdk'
import { getUserLists, setUserList } from '@/core/list'
import { setNavActiveId } from '../common'
import { getViewPrevState } from '@/utils/data'
import { bootLog } from '@/utils/bootLog'
import { getDislikeInfo, setDislikeInfo } from '@/core/dislikeList'
import { unlink } from '@/utils/fs'
import { TEMP_FILE_PATH } from '@/utils/tools'
import { initManualVersionPrefs } from '@/core/music/manualVersionStore'
import { initRecommendProfile } from '@/core/recommend/profile'

export default async(appSetting: LX.AppSetting) => {
  void musicSdkInit() // 初始化音乐sdk
  bootLog('User list init...')
  await Promise.all([
    initManualVersionPrefs(),
    initRecommendProfile(),
  ])
  setUserList(await getUserLists()) // 获取用户列表
  setDislikeInfo(await getDislikeInfo()) // 获取不喜欢列表
  bootLog('User list inited.')
  setNavActiveId((await getViewPrevState()).id)
  void unlink(TEMP_FILE_PATH)
}
