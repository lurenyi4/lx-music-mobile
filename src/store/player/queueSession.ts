import { useEffect, useState } from 'react'

type Music = LX.Music.MusicInfo | LX.Download.ListItem

/** A lazily created playback-only copy. Queue edits never write the user's saved playlist. */
export const queueSession = {
  listId: null as string | null,
  list: null as Music[] | null,
  revision: 0,
}

export const notifyQueueSessionChanged = () => {
  queueSession.revision++
  global.state_event?.playbackQueueUpdated?.()
}

export const getQueueSource = (listId: string | null, original: Music[]): Music[] =>
  queueSession.list !== null && queueSession.listId === listId ? queueSession.list : original

export const resetQueueSession = () => {
  queueSession.listId = null
  queueSession.list = null
  notifyQueueSessionChanged()
}

/** Metadata follows an authoritative saved-row update; membership/order remain session-owned. */
export const updateQueueSessionMusic = (listId: string, musicInfo: LX.Music.MusicInfo) => {
  if (queueSession.listId !== listId || !queueSession.list?.some(item => item.id === musicInfo.id)) return
  queueSession.list = queueSession.list.map(item => item.id === musicInfo.id ? musicInfo : item)
  notifyQueueSessionChanged()
}

export const useQueueSessionRev = (): number => {
  const [rev, setRev] = useState(queueSession.revision)

  useEffect(() => {
    const handleUpdate = () => {
      setRev(queueSession.revision)
    }
    global.state_event.on('playbackQueueUpdated', handleUpdate)
    return () => {
      global.state_event.off('playbackQueueUpdated', handleUpdate)
    }
  }, [])

  return rev
}
