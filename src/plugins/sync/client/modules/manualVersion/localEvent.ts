import { SYNC_CLOSE_CODE } from '@/plugins/sync/constants'
import { registerManualVersionActionEvent } from '../../../manualVersionEvent'

let unregisterLocalAction: (() => void) | null = null

export const registerEvent = (socket: LX.Sync.Socket) => {
  unregisterEvent()
  unregisterLocalAction = registerManualVersionActionEvent((action) => {
    if (!socket.moduleReadys?.manualVersion) return
    void socket.remoteQueueManualVersion.onManualVersionSyncAction(action).catch(err => {
      socket.moduleReadys.manualVersion = false
      socket.close(SYNC_CLOSE_CODE.failed)
      console.log(err.message)
    })
  })
}

export const unregisterEvent = () => {
  unregisterLocalAction?.()
  unregisterLocalAction = null
}
