/** Upper bound allowing safe monotonic +1 increments across restarts and clock skews. */
export const MAX_MANUAL_VERSION_TS = Number.MAX_SAFE_INTEGER - 1_000_000

export const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export const isValidManualVersionTimestamp = (value: unknown): value is number => {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= MAX_MANUAL_VERSION_TS
}

/**
 * Validate a switched-source target record.
 * Accepts any non-empty online source (including desktop-only sources like 'ytm')
 * so mobile never drops valid desktop source-switch targets during sync/merge.
 */
export const isValidOnlineVersionTarget = (originalId: string, candidate: unknown): candidate is LX.Music.MusicInfoOnline => {
  if (!isPlainObject(candidate)) return false
  if (typeof candidate.id !== 'string' || !candidate.id.length || candidate.id === originalId) return false
  if (typeof candidate.name !== 'string' || typeof candidate.singer !== 'string') return false
  if (typeof candidate.source !== 'string' || !candidate.source.length || candidate.source === 'local') return false
  if (!isPlainObject(candidate.meta)) return false
  if (typeof candidate.meta.songId !== 'string' && typeof candidate.meta.songId !== 'number') return false
  if (!Array.isArray(candidate.meta.qualitys)) return false
  if (!isPlainObject(candidate.meta._qualitys)) return false
  return true
}

export const hasExplicitVersionPreference = (music: LX.Music.MusicInfo | null | undefined): boolean => {
  if (!music?.meta) return false
  if (music.meta.toggleMusicInfo != null) {
    return isValidOnlineVersionTarget(music.id, music.meta.toggleMusicInfo)
  }
  return music.meta.manualVersionPinned === true
}

export const getVersionUpdatedAt = (music: LX.Music.MusicInfo | null | undefined): number => {
  const ts = music?.meta?.manualVersionUpdatedAt
  return isValidManualVersionTimestamp(ts) ? ts : 0
}

export const stripNestedVersionPreference = <T extends LX.Music.MusicInfoOnline>(selected: T): T => {
  const meta = { ...selected.meta }
  delete meta.toggleMusicInfo
  delete meta.manualVersionPinned
  delete meta.manualVersionUpdatedAt
  delete meta.downloadBoundMusicInfo
  return { ...selected, meta }
}

/** Deterministic cross-device comparator: newer timestamp wins; equal timestamp breaks ties by target id. */
export const compareManualVersionChoice = (
  a: { readonly toggleMusicInfo?: LX.Music.MusicInfoOnline | null, readonly updatedAt: number },
  b: { readonly toggleMusicInfo?: LX.Music.MusicInfoOnline | null, readonly updatedAt: number },
): number => {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt - b.updatedAt
  const aKey = a.toggleMusicInfo?.id ?? ''
  const bKey = b.toggleMusicInfo?.id ?? ''
  if (aKey === bKey) return 0
  return aKey > bKey ? 1 : -1
}

export const applyVersionPreferenceFrom = <T extends LX.Music.MusicInfo>(target: T, source: LX.Music.MusicInfo): T => {
  const meta = { ...target.meta }
  if (source.meta.toggleMusicInfo !== undefined) {
    meta.toggleMusicInfo = source.meta.toggleMusicInfo == null
      ? null
      : stripNestedVersionPreference(source.meta.toggleMusicInfo)
  } else {
    delete meta.toggleMusicInfo
  }
  if (source.meta.manualVersionPinned !== undefined) {
    meta.manualVersionPinned = source.meta.manualVersionPinned
  } else {
    delete meta.manualVersionPinned
  }
  if (isValidManualVersionTimestamp(source.meta.manualVersionUpdatedAt)) {
    meta.manualVersionUpdatedAt = source.meta.manualVersionUpdatedAt
  } else {
    delete meta.manualVersionUpdatedAt
  }
  return { ...target, meta }
}

/** Merge persisted version preference from an existing row onto an incoming update/refresh row. */
export const mergeVersionPreferenceItem = <T extends LX.Music.MusicInfo>(incoming: T, existing: LX.Music.MusicInfo | undefined): T => {
  if (!existing || !hasExplicitVersionPreference(existing)) return incoming
  if (hasExplicitVersionPreference(incoming)) {
    const cmp = compareManualVersionChoice(
      { toggleMusicInfo: incoming.meta.toggleMusicInfo ?? null, updatedAt: getVersionUpdatedAt(incoming) },
      { toggleMusicInfo: existing.meta.toggleMusicInfo ?? null, updatedAt: getVersionUpdatedAt(existing) },
    )
    if (cmp >= 0) return incoming
  }
  return applyVersionPreferenceFrom(incoming, existing)
}

/**
 * Resolve a live remote list_music_update against an existing row:
 * older baseline clients spread `...original.meta` when confirming restore/switch,
 * reusing the existing `manualVersionUpdatedAt`. Advance the timestamp strictly above
 * `existingTs` so the explicit remote change wins consistently with desktop.
 */
export const resolveRemoteVersionUpdate = <T extends LX.Music.MusicInfo>(incoming: T, existing: LX.Music.MusicInfo | undefined): T => {
  if (
    existing &&
    incoming.meta?.manualVersionPinned === true &&
    existing.meta?.manualVersionPinned === true &&
    hasExplicitVersionPreference(incoming)
  ) {
    const incomingTs = getVersionUpdatedAt(incoming)
    const existingTs = getVersionUpdatedAt(existing)
    const incomingTargetId = incoming.meta.toggleMusicInfo?.id ?? null
    const existingTargetId = existing.meta.toggleMusicInfo?.id ?? null
    if (incomingTs > 0 && incomingTs === existingTs && incomingTargetId !== existingTargetId) {
      const nextTs = Math.min(MAX_MANUAL_VERSION_TS, existingTs + 1)
      return {
        ...incoming,
        meta: {
          ...incoming.meta,
          manualVersionUpdatedAt: nextTs,
        },
      }
    }
  }
  return mergeVersionPreferenceItem(incoming, existing)
}

/** Preserve existing manual/legacy version preferences by song id across a full-list refresh. */
export const mergeVersionPreferences = <T extends LX.Music.MusicInfo>(
  incomingList: T[],
  existingList: readonly LX.Music.MusicInfo[],
): T[] => {
  const existingById = new Map<string, LX.Music.MusicInfo>()
  for (const item of existingList) {
    if (hasExplicitVersionPreference(item)) existingById.set(item.id, item)
  }
  if (!existingById.size) return incomingList
  return incomingList.map(item => mergeVersionPreferenceItem(item, existingById.get(item.id)))
}
