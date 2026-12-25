import { useEffect, useState } from 'react'
import {
  MAX_MANUAL_VERSION_TS,
  compareManualVersionChoice,
  decodeManualVersionRecord,
  getVersionUpdatedAt,
  hasExplicitVersionPreference,
  isPlainObject,
  isValidManualVersionTimestamp,
  isValidOnlineVersionTarget,
  mergeVersionPreferences,
  stripNestedVersionPreference,
  type ManualVersionPrefsPayload,
  type ManualVersionRecord,
} from '@/utils/musicVersion'

export { mergeVersionPreferences, type ManualVersionPrefsPayload, type ManualVersionRecord }

export type ConfirmedManualVersion<T extends LX.Music.MusicInfo = LX.Music.MusicInfo> = T & {
  meta: T['meta'] & {
    toggleMusicInfo: LX.Music.MusicInfoOnline | null
    manualVersionPinned: true
    manualVersionUpdatedAt: number
  }
}

const manualVersionPrefs = new Map<string, ManualVersionRecord>()
let manualVersionPrefsRev = 0
const originalPreviewObjects = new WeakSet<object>()
let lastManualVersionTs = 0

const notifyPrefsChanged = () => {
  manualVersionPrefsRev++
  global.state_event?.manualVersionPrefsUpdated?.()
}

export const useManualVersionRev = (): number => {
  const [rev, setRev] = useState(manualVersionPrefsRev)

  useEffect(() => {
    const handleUpdate = () => {
      setRev(manualVersionPrefsRev)
    }
    global.state_event.on('manualVersionPrefsUpdated', handleUpdate)
    return () => {
      global.state_event.off('manualVersionPrefsUpdated', handleUpdate)
    }
  }, [])

  return rev
}

const advanceManualVersionClock = (ts: number): void => {
  if (isValidManualVersionTimestamp(ts) && ts > lastManualVersionTs) {
    lastManualVersionTs = ts
  }
}

const nextManualVersionTimestamp = (): number => {
  const now = Date.now()
  const base = isValidManualVersionTimestamp(now) ? now : 1
  const next = Math.max(base, lastManualVersionTs + 1)
  if (next > MAX_MANUAL_VERSION_TS) throw new Error('manual version timestamp overflow')
  lastManualVersionTs = next
  return next
}

const toRecordFromConfirmed = (updated: ConfirmedManualVersion): ManualVersionRecord => ({
  toggleMusicInfo: updated.meta.toggleMusicInfo == null
    ? null
    : stripNestedVersionPreference(updated.meta.toggleMusicInfo),
  updatedAt: updated.meta.manualVersionUpdatedAt,
})

/** Sort keys deterministically so cross-device MD5 matches byte-for-byte. */
const buildPayloadFromMap = (entries: ReadonlyMap<string, ManualVersionRecord>): ManualVersionPrefsPayload => {
  const records: Record<string, ManualVersionRecord> = {}
  const keys = Array.from(entries.keys()).sort()
  for (const id of keys) {
    const rec = entries.get(id)
    if (rec) records[id] = rec
  }
  return { version: 1, records }
}

export const getOriginalMusicInfo = (music: LX.Music.MusicInfo | LX.Download.ListItem): LX.Music.MusicInfo =>
  'progress' in music ? music.metadata.musicInfo : music

export const hasGlobalManualVersionPref = (music: LX.Music.MusicInfo | LX.Download.ListItem): boolean => {
  const original = getOriginalMusicInfo(music)
  if (!original || typeof original !== 'object') return false
  return manualVersionPrefs.has(original.id)
}

export const isOriginalPreviewVersion = (music: LX.Music.MusicInfo | LX.Download.ListItem): boolean =>
  originalPreviewObjects.has(getOriginalMusicInfo(music))

export const createOriginalPreviewVersion = <T extends LX.Music.MusicInfo>(original: T): T => {
  const meta = { ...original.meta, toggleMusicInfo: null }
  delete meta.manualVersionPinned
  delete meta.manualVersionUpdatedAt
  const preview: T = { ...original, meta }
  originalPreviewObjects.add(preview)
  return preview
}

export const getPreferredMusicInfo = (music: LX.Music.MusicInfo | LX.Download.ListItem): LX.Music.MusicInfo => {
  const original = getOriginalMusicInfo(music)
  if (!original || typeof original !== 'object') return original
  if (originalPreviewObjects.has(original)) return original
  const globalRec = manualVersionPrefs.get(original.id)
  const validRowToggle = original.meta?.toggleMusicInfo != null && isValidOnlineVersionTarget(original.id, original.meta.toggleMusicInfo)
    ? original.meta.toggleMusicInfo
    : null
  if (!globalRec) return validRowToggle ?? original
  if (hasExplicitVersionPreference(original)) {
    const rowRec = {
      toggleMusicInfo: validRowToggle,
      updatedAt: getVersionUpdatedAt(original),
    }
    if (compareManualVersionChoice(rowRec, globalRec) > 0) {
      return validRowToggle ?? original
    }
  }
  return globalRec.toggleMusicInfo ?? original
}

export const getVersionPreference = (music: LX.Music.MusicInfo | LX.Download.ListItem): 'manual' | 'legacy' | 'original' => {
  const original = getOriginalMusicInfo(music)
  if (!original || typeof original !== 'object') return 'original'
  if (originalPreviewObjects.has(original)) return 'original'
  const globalRec = manualVersionPrefs.get(original.id)
  const validRowToggle = original.meta?.toggleMusicInfo != null && isValidOnlineVersionTarget(original.id, original.meta.toggleMusicInfo)
    ? original.meta.toggleMusicInfo
    : null
  if (!globalRec) {
    if (!hasExplicitVersionPreference(original)) return 'original'
    return original.meta?.manualVersionPinned ? 'manual' : validRowToggle ? 'legacy' : 'original'
  }
  if (hasExplicitVersionPreference(original)) {
    const rowRec = {
      toggleMusicInfo: validRowToggle,
      updatedAt: getVersionUpdatedAt(original),
    }
    if (compareManualVersionChoice(rowRec, globalRec) > 0) {
      return original.meta?.manualVersionPinned ? 'manual' : 'legacy'
    }
  }
  return 'manual'
}

export const createManualVersion = <T extends LX.Music.MusicInfo>(original: T, selected: LX.Music.MusicInfo): ConfirmedManualVersion<T> => {
  advanceManualVersionClock(getVersionUpdatedAt(original))
  const manualVersionUpdatedAt = nextManualVersionTimestamp()
  if (selected.id === original.id) {
    return {
      ...original,
      meta: {
        ...original.meta,
        toggleMusicInfo: null,
        manualVersionPinned: true,
        manualVersionUpdatedAt,
      },
    }
  }
  if (selected.source === 'local') throw new Error('selected version must be online')
  const preferred = stripNestedVersionPreference(selected)
  return {
    ...original,
    meta: {
      ...original.meta,
      toggleMusicInfo: preferred,
      manualVersionPinned: true,
      manualVersionUpdatedAt,
    },
  }
}

export const hydrateManualVersionPrefs = (raw: unknown): void => {
  manualVersionPrefs.clear()
  if (isPlainObject(raw) && raw.version === 1 && isPlainObject(raw.records)) {
    for (const [originalId, entry] of Object.entries(raw.records)) {
      const decoded = decodeManualVersionRecord(originalId, entry)
      if (!decoded) continue
      manualVersionPrefs.set(originalId, decoded)
      advanceManualVersionClock(decoded.updatedAt)
    }
  }
  notifyPrefsChanged()
}

export const buildSnapshotWithManualVersion = (
  updated: ConfirmedManualVersion,
): { payload: ManualVersionPrefsPayload, record: ManualVersionRecord } => {
  const record = toRecordFromConfirmed(updated)
  advanceManualVersionClock(record.updatedAt)
  const existing = manualVersionPrefs.get(updated.id)
  if (existing && compareManualVersionChoice(record, existing) <= 0) {
    return {
      payload: buildPayloadFromMap(manualVersionPrefs),
      record: existing,
    }
  }
  const next = new Map(manualVersionPrefs)
  next.set(updated.id, record)
  return {
    payload: buildPayloadFromMap(next),
    record,
  }
}

export const planRemoteManualVersionReconcile = (
  musicInfos: readonly LX.Music.MusicInfo[],
): { payload: ManualVersionPrefsPayload, updates: Map<string, ManualVersionRecord> } | null => {
  const updates = new Map<string, ManualVersionRecord>()
  for (const item of musicInfos) {
    if (!item || item.meta?.manualVersionPinned !== true) continue
    const decoded = decodeManualVersionRecord(item.id, {
      toggleMusicInfo: item.meta.toggleMusicInfo ?? null,
      updatedAt: item.meta.manualVersionUpdatedAt,
    })
    if (!decoded) continue
    advanceManualVersionClock(decoded.updatedAt)
    const current = updates.get(item.id) ?? manualVersionPrefs.get(item.id)
    if (!current || compareManualVersionChoice(decoded, current) > 0) {
      updates.set(item.id, decoded)
    }
  }
  if (!updates.size) return null
  const next = new Map(manualVersionPrefs)
  for (const [id, rec] of updates) next.set(id, rec)
  return {
    payload: buildPayloadFromMap(next),
    updates,
  }
}

export const planPayloadManualVersionMerge = (
  raw: unknown,
): { payload: ManualVersionPrefsPayload, updates: Map<string, ManualVersionRecord> } | null => {
  if (!isPlainObject(raw) || raw.version !== 1 || !isPlainObject(raw.records)) return null
  const updates = new Map<string, ManualVersionRecord>()
  for (const [originalId, entry] of Object.entries(raw.records)) {
    const decoded = decodeManualVersionRecord(originalId, entry)
    if (!decoded) continue
    advanceManualVersionClock(decoded.updatedAt)
    const current = updates.get(originalId) ?? manualVersionPrefs.get(originalId)
    if (!current || compareManualVersionChoice(decoded, current) > 0) {
      updates.set(originalId, decoded)
    }
  }
  if (!updates.size) return null
  const next = new Map(manualVersionPrefs)
  for (const [id, rec] of updates) next.set(id, rec)
  return {
    payload: buildPayloadFromMap(next),
    updates,
  }
}

export const commitManualVersionRecords = (updates: ReadonlyMap<string, ManualVersionRecord>): void => {
  if (!updates.size) return
  for (const [id, rec] of updates) {
    manualVersionPrefs.set(id, rec)
    advanceManualVersionClock(rec.updatedAt)
  }
  notifyPrefsChanged()
}

export const setManualVersionPreference = (updated: ConfirmedManualVersion): ManualVersionRecord => {
  const record = toRecordFromConfirmed(updated)
  commitManualVersionRecords(new Map([[updated.id, record]]))
  return record
}

export const exportManualVersionPrefsSnapshot = (): ManualVersionPrefsPayload => {
  return buildPayloadFromMap(manualVersionPrefs)
}

export const resetManualVersionPrefs = (): void => {
  manualVersionPrefs.clear()
  lastManualVersionTs = 0
  notifyPrefsChanged()
}
