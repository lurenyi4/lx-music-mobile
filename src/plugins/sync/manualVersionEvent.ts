import {
  getManualVersionPrefsSnapshot,
  initManualVersionPrefs,
  mergeManualVersionPrefs,
  onManualVersionPrefsChanged,
} from '@/core/music/manualVersionStore'

export const getLocalManualVersionData = async(): Promise<LX.Sync.ManualVersion.SyncData> => {
  await initManualVersionPrefs()
  return getManualVersionPrefsSnapshot()
}

export const setLocalManualVersionData = async(data: LX.Sync.ManualVersion.SyncData) => {
  // Timestamp-monotonic merge protects newer local manual pins from being wiped by older peer snapshots.
  await mergeManualVersionPrefs(data, true)
}

export const registerManualVersionActionEvent = (sendAction: (action: LX.Sync.ManualVersion.ActionManualVersion) => (void | Promise<void>)) => {
  return onManualVersionPrefsChanged((payload, isRemote) => {
    if (isRemote) return
    void sendAction({ action: 'manual_version_merge', data: payload })
  })
}

export const handleRemoteManualVersionAction = async(event: LX.Sync.ManualVersion.ActionManualVersion) => {
  switch (event.action) {
    case 'manual_version_overwrite':
    case 'manual_version_merge':
      await setLocalManualVersionData(event.data)
      break
    default:
      throw new Error('unknown manualVersion sync action')
  }
}
