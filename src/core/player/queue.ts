import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { notifyQueueSessionChanged, queueSession, resetQueueSession } from '@/store/player/queueSession'
import { getList, setPlayListId, setPlayMusicInfo } from './playInfo'
import { clearPlayedList } from './playedList'
import { clearTempPlayeList } from './tempPlayList'
import { filterList } from './utils'
import { getNextPlayMusicInfo, playQueueMusic, resetRandomNextMusicInfo, stop } from './player'

export interface PlaybackQueueEntry extends LX.Player.PlayMusicInfo {
  /** Object identity distinguishes duplicate pending entries and rejects stale UI actions. */
  pendingEntry?: LX.Player.PlayMusicInfo
}

/** Read the same session source and pending queue consumed by playback. */
export const getPlaybackQueue = async() => {
  const mode = settingState.setting['player.togglePlayMethod']
  const next = await getNextPlayMusicInfo()
  const pending: PlaybackQueueEntry[] = playerState.tempPlayList.map(item => ({ ...item, pendingEntry: item }))
  const listId = playerState.playInfo.playerListId
  if (!listId) return { next, entries: pending, random: false }
  if (mode === 'random') {
    if (!pending.length && next) pending.push(next)
    return { next, entries: pending, random: true }
  }
  const list = getList(listId)
  const { filteredList, playerIndex } = await filterList({
    listId,
    list,
    playedList: [],
    playerMusicInfo: list[playerState.playInfo.playerPlayIndex],
    isNext: true,
  })
  let upcoming: typeof filteredList = []
  if (mode === 'singleLoop') {
    const repeated = filteredList[Math.max(0, playerIndex)]
    if (repeated) upcoming = [repeated]
  } else if (mode === 'list') {
    upcoming = filteredList.slice(Math.max(0, playerIndex + 1))
  } else if (mode === 'listLoop') {
    upcoming = [...filteredList.slice(Math.max(0, playerIndex + 1)), ...filteredList.slice(0, playerIndex + 1)]
  }
  pending.push(...upcoming.map(musicInfo => ({ musicInfo, listId, isTempPlay: false })))
  return { next, entries: pending, random: false }
}

const changed = () => {
  resetRandomNextMusicInfo()
  notifyQueueSessionChanged()
}

const sourceIndex = (entry: PlaybackQueueEntry) => {
  if (entry.pendingEntry != null || entry.listId !== playerState.playInfo.playerListId) return -1
  return getList(playerState.playInfo.playerListId).findIndex(song => song.id === entry.musicInfo.id)
}

export const isPlaybackQueueAnchor = (entry: PlaybackQueueEntry) => {
  const index = sourceIndex(entry)
  return index >= 0 && index === playerState.playInfo.playerPlayIndex
}

const pendingIndex = (entry: PlaybackQueueEntry) => entry.pendingEntry ? playerState.tempPlayList.indexOf(entry.pendingEntry) : -1

const writeSource = (list: Array<LX.Music.MusicInfo | LX.Download.ListItem>) => {
  const listId = playerState.playInfo.playerListId
  const previous = getList(listId)
  const anchor = previous[playerState.playInfo.playerPlayIndex]
  const previousIndex = playerState.playInfo.playerPlayIndex
  queueSession.listId = listId
  queueSession.list = list
  const index = anchor ? list.findIndex(song => song.id === anchor.id) : -1
  playerState.playInfo.playerPlayIndex = index < 0 ? Math.min(previousIndex - 1, list.length - 1) : index
  changed()
}

export const removePlaybackEntry = (entry: PlaybackQueueEntry) => {
  if (entry.pendingEntry) {
    const index = pendingIndex(entry)
    if (index < 0) return
    playerState.tempPlayList.splice(index, 1)
    global.state_event.playTempPlayListChanged([...playerState.tempPlayList])
    changed()
  } else {
    const index = sourceIndex(entry)
    if (index < 0) return
    const list = [...getList(playerState.playInfo.playerListId)]
    list.splice(index, 1)
    writeSource(list)
  }
}

export const playPlaybackEntry = (entry: PlaybackQueueEntry) => {
  if (entry.pendingEntry) {
    if (pendingIndex(entry) < 0) return
    removePlaybackEntry(entry)
  } else if (sourceIndex(entry) < 0) return
  void playQueueMusic(entry)
}

/** Explicit enqueue wins over automatic random/repeat traversal, as existing Play Later does. */
export const enqueuePlaybackEntry = (entry: PlaybackQueueEntry, next: boolean) => {
  if (entry.pendingEntry ? pendingIndex(entry) < 0 : sourceIndex(entry) < 0) return
  const item: LX.Player.PlayMusicInfo = next && entry.pendingEntry
    ? entry.pendingEntry
    : {
        listId: entry.listId,
        musicInfo: entry.musicInfo,
        isTempPlay: true,
      }
  if (next) {
    if (!isPlaybackQueueAnchor(entry)) removePlaybackEntry(entry)
    playerState.tempPlayList.unshift(item)
  } else {
    playerState.tempPlayList.push(item)
  }
  global.state_event.playTempPlayListChanged([...playerState.tempPlayList])
  changed()
}

/** Swap adjacent visible rows, including across the pending/automatic boundary. */
export const movePlaybackEntry = (entry: PlaybackQueueEntry, neighbor: PlaybackQueueEntry) => {
  if (entry === neighbor) return
  const a = pendingIndex(entry)
  const b = pendingIndex(neighbor)
  if (entry.pendingEntry && neighbor.pendingEntry) {
    if (a < 0 || b < 0) return
    ;[playerState.tempPlayList[a], playerState.tempPlayList[b]] = [playerState.tempPlayList[b], playerState.tempPlayList[a]]
    global.state_event.playTempPlayListChanged([...playerState.tempPlayList])
    changed()
  } else if (!entry.pendingEntry && !neighbor.pendingEntry) {
    const x = sourceIndex(entry)
    const y = sourceIndex(neighbor)
    if (x < 0 || y < 0) return
    if (x === playerState.playInfo.playerPlayIndex || y === playerState.playInfo.playerPlayIndex) return
    const list = [...getList(playerState.playInfo.playerListId)]
    ;[list[x], list[y]] = [list[y], list[x]]
    writeSource(list)
  } else {
    const pending = entry.pendingEntry ? entry : neighbor
    const source = entry.pendingEntry ? neighbor : entry
    const index = pendingIndex(pending)
    if (index < 0 || sourceIndex(source) < 0 || isPlaybackQueueAnchor(source)) return
    removePlaybackEntry(source)
    playerState.tempPlayList.splice(index, 0, {
      musicInfo: source.musicInfo,
      listId: source.listId,
      isTempPlay: true,
    })
    global.state_event.playTempPlayListChanged([...playerState.tempPlayList])
    changed()
  }
}

export const clearPlaybackQueue = () => {
  void stop()
  clearTempPlayeList()
  clearPlayedList()
  resetQueueSession()
  setPlayListId(null)
  setPlayMusicInfo(null, null)
  changed()
}
