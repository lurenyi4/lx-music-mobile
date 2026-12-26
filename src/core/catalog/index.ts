import { useEffect, useState } from 'react'
import { setTempList } from '@/core/list'
import listState from '@/store/list/state'
import { playList } from '@/core/player/player'
import playerState from '@/store/player/state'
import { notifyQueueSessionChanged, queueSession } from '@/store/player/queueSession'
import { assertApiSupport } from '@/utils/tools'
import { createCatalogController, createCatalogState, type CatalogState } from './controller'
import { appendUniqueToQueueSession, createCatalogPlayback } from './playback'
import { catalogAdapter } from './sdk'
import { type CatalogKind, type CatalogTarget } from './types'

export const catalogState: CatalogState = createCatalogState()

const listeners = new Set<() => void>()
const emitCatalogChange = () => {
  for (const fn of listeners) fn()
}

export const useCatalogState = (): CatalogState => {
  const [, setTick] = useState(0)
  useEffect(() => {
    const onUpdate = () => {
      setTick(n => n + 1)
    }
    listeners.add(onUpdate)
    return () => {
      listeners.delete(onUpdate)
    }
  }, [])
  return catalogState
}

const catalogPlayback = createCatalogPlayback({
  state: catalogState,
  adapter: catalogAdapter,
  setTempList,
  playList,
  getTempListId: () => listState.tempListMeta.id,
  getPlayerListId: () => playerState.playInfo.playerListId,
  assertPlaybackSupport: assertApiSupport,
  appendToQueueSession: (additions) => {
    appendUniqueToQueueSession(queueSession, additions, notifyQueueSessionChanged)
  },
  onChange: emitCatalogChange,
})

export const catalogActions = createCatalogController(catalogState, catalogAdapter, {
  onPageAppended: (target, additions) => {
    catalogPlayback.syncAppendedPage(target, additions)
  },
  onStateReset: () => {
    catalogPlayback.clearRetry()
  },
  onChange: emitCatalogChange,
})

export const openMusicCatalog = (kind: CatalogKind, music: LX.Music.MusicInfo) => {
  void catalogActions.open(kind, music)
}

export const openCatalogTarget = (target: CatalogTarget) => {
  void catalogActions.openTarget(target)
}

export const playCatalogAt = catalogPlayback.playAt
export const playCatalogAll = catalogPlayback.playAll

export const retryCatalogAction = async() => {
  const { handled } = await catalogPlayback.retry()
  if (handled) return
  await catalogActions.retry()
}
