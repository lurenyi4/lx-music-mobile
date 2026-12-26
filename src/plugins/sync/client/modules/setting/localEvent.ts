import { SYNC_CLOSE_CODE } from '@/plugins/sync/constants'
import { registerSettingActionEvent } from '../../../settingEvent'

let unregisterLocalAction: (() => void) | null = null

export const registerEvent = (socket: LX.Sync.Socket) => {
  unregisterEvent()
  unregisterLocalAction = registerSettingActionEvent((action) => {
    if (!socket.moduleReadys?.setting) return
    void socket.remoteQueueSetting.onSettingSyncAction(action).catch(err => {
      socket.moduleReadys.setting = false
      socket.close(SYNC_CLOSE_CODE.failed)
      console.log(err.message)
    })
  })
}

export const unregisterEvent = () => {
  unregisterLocalAction?.()
  unregisterLocalAction = null
}
