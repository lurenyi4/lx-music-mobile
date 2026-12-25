import { LIST_IDS } from '@/config/constant'
import { getPreferredMusicInfo } from '@/core/music/version'
import { CatalogError, type createCatalogAdapter } from './adapter'
import { type CatalogState } from './controller'
import { type CatalogTarget } from './types'

export const MAX_CATALOG_PLAY_ALL_PAGES = 10

export const getCatalogTempListId = (target: CatalogTarget): string =>
  `catalog__${target.kind}__${target.source}__${target.id}`

const isSameTarget = (a: CatalogTarget | null, b: CatalogTarget | null): boolean =>
  Boolean(a && b && a.kind === b.kind && a.source === b.source && a.id === b.id)

export const appendUniqueToQueueSession = (
  session: { listId: string | null, list: Array<LX.Music.MusicInfo | LX.Download.ListItem> | null, revision: number },
  additions: LX.Music.MusicInfoOnline[],
  onChanged?: () => void,
): boolean => {
  if (session.listId !== LIST_IDS.TEMP || !session.list || !additions.length) return false
  const existingIds = new Set(session.list.map(item => item.id))
  const unique = additions.filter(item => {
    if (existingIds.has(item.id)) return false
    existingIds.add(item.id)
    return true
  })
  if (!unique.length) return false
  session.list = [...session.list, ...unique]
  session.revision++
  onChanged?.()
  return true
}

export interface CatalogPlaybackDeps {
  state: CatalogState
  adapter: ReturnType<typeof createCatalogAdapter>
  setTempList: (id: string, list: LX.Music.MusicInfoOnline[]) => Promise<void>
  playList: (listId: string, index: number) => Promise<void> | void
  getTempListId: () => string | undefined
  getPlayerListId: () => string | null
  assertPlaybackSupport: (source: LX.Source) => boolean
  appendToQueueSession?: (additions: LX.Music.MusicInfoOnline[]) => void
  onChange?: () => void
}

type AppendStatus = 'appended' | 'duplicate' | 'inactive' | 'error'

export const createCatalogPlayback = (deps: CatalogPlaybackDeps) => {
  let playSeq = 0
  let activeListId: string | null = null
  let activeList: LX.Music.MusicInfoOnline[] = []
  let activeIds = new Set<string>()
  let writeChain: Promise<void> = Promise.resolve()
  let lastFailedRetry: { target: CatalogTarget, action: () => Promise<boolean> } | null = null

  const enqueueWrite = async<T>(task: () => Promise<T>): Promise<T> => {
    const run = writeChain.then(task, task)
    writeChain = run.then(() => undefined, () => undefined)
    return run
  }

  const isQueueOwned = (listId: string) =>
    activeListId === listId &&
    deps.getTempListId() === listId &&
    deps.getPlayerListId() === LIST_IDS.TEMP

  const clearRetry = () => {
    lastFailedRetry = null
  }

  const clearModalError = (target: CatalogTarget) => {
    if (deps.state.show && isSameTarget(deps.state.target, target)) {
      deps.state.error = ''
      deps.onChange?.()
    }
    if (lastFailedRetry && isSameTarget(lastFailedRetry.target, target)) {
      lastFailedRetry = null
    }
  }

  const reportModalError = (target: CatalogTarget, error: unknown, retryAction?: () => Promise<boolean>) => {
    if (!deps.state.show || !isSameTarget(deps.state.target, target)) return
    deps.state.error = error instanceof CatalogError ? error.message : global.i18n.t('catalog__load_error')
    lastFailedRetry = retryAction ? { target, action: retryAction } : null
    deps.onChange?.()
  }

  const startSnapshot = async(
    target: CatalogTarget,
    rawList: LX.Music.MusicInfoOnline[],
    index: number,
    retryAction: () => Promise<boolean>,
  ): Promise<{ started: boolean, seq: number, listId: string }> => {
    const listId = getCatalogTempListId(target)
    if (!rawList.length || index < 0 || index >= rawList.length) {
      return { started: false, seq: playSeq, listId }
    }
    const targetMusic = rawList[index]
    const preferred = getPreferredMusicInfo(targetMusic)
    if (!deps.assertPlaybackSupport(preferred.source)) {
      return { started: false, seq: playSeq, listId }
    }
    const seq = ++playSeq
    let wrote = false
    try {
      await enqueueWrite(async() => {
        if (seq !== playSeq) return
        await deps.setTempList(listId, rawList)
        wrote = true
      })
    } catch (error) {
      console.error(error)
      if (seq === playSeq) reportModalError(target, error, retryAction)
      return { started: false, seq, listId }
    }
    if (!wrote || seq !== playSeq || deps.getTempListId() !== listId) {
      return { started: false, seq, listId }
    }
    clearModalError(target)
    activeListId = listId
    activeList = [...rawList]
    activeIds = new Set(rawList.map(item => item.id))
    void deps.playList(LIST_IDS.TEMP, index)
    return { started: true, seq, listId }
  }

  const appendToActiveQueue = async(
    target: CatalogTarget,
    additions: LX.Music.MusicInfoOnline[],
    customRetry?: () => Promise<boolean>,
  ): Promise<AppendStatus> => {
    const listId = getCatalogTempListId(target)
    if (!additions.length) return 'duplicate'
    try {
      let status: AppendStatus = 'inactive'
      await enqueueWrite(async() => {
        if (!isQueueOwned(listId)) {
          status = 'inactive'
          return
        }
        const seen = new Set<string>()
        const unique = additions.filter(item => {
          if (activeIds.has(item.id) || seen.has(item.id)) return false
          seen.add(item.id)
          return true
        })
        if (!unique.length) {
          status = 'duplicate'
          return
        }
        const nextList = [...activeList, ...unique]
        await deps.setTempList(listId, nextList)
        if (!isQueueOwned(listId)) {
          status = 'inactive'
          return
        }
        activeList.push(...unique)
        for (const item of unique) activeIds.add(item.id)
        deps.appendToQueueSession?.(unique)
        clearModalError(target)
        status = 'appended'
      })
      return status
    } catch (error) {
      console.error(error)
      if (isQueueOwned(listId)) {
        reportModalError(target, error, customRetry ?? (async() => {
          const retried = await appendToActiveQueue(target, additions)
          return retried === 'appended' || retried === 'duplicate'
        }))
      }
      return 'error'
    }
  }

  const syncConsecutiveModalPage = (
    target: CatalogTarget,
    page: number,
    limit: number,
    total: number | null,
    hasMore: boolean,
    rawPageList: LX.Music.MusicInfoOnline[],
  ) => {
    if (
      !deps.state.show ||
      !isSameTarget(deps.state.target, target) ||
      deps.state.loading ||
      page !== deps.state.page + 1
    ) {
      return
    }
    const uiIds = new Set(deps.state.list.map(item => item.id))
    const uiAdditions = rawPageList.filter(item => {
      if (uiIds.has(item.id)) return false
      uiIds.add(item.id)
      return true
    })
    if (uiAdditions.length) {
      deps.state.list = [...deps.state.list, ...uiAdditions]
    }
    deps.state.page = page
    deps.state.limit = limit
    deps.state.total = total
    deps.state.hasMore = hasMore
    deps.onChange?.()
  }

  const continuePlayAll = async(
    target: CatalogTarget,
    seq: number,
    listId: string,
    startNextPage: number,
    startLimit: number,
    startHasMore: boolean,
    startExtraPages: number,
    playAllSeenIds: Set<string>,
  ): Promise<void> => {
    let nextPage = startNextPage
    let limit = startLimit
    let hasMore = startHasMore
    let extraPages = startExtraPages
    const isStillActive = () => seq === playSeq && isQueueOwned(listId)

    while (hasMore && extraPages < MAX_CATALOG_PLAY_ALL_PAGES && isStillActive()) {
      if (deps.state.show && isSameTarget(deps.state.target, target) && deps.state.page >= nextPage) {
        const modalRaw = [...deps.state.list]
        const modalPage = deps.state.page
        const modalLimit = deps.state.limit
        const modalHasMore = deps.state.hasMore
        const syncStatus = await appendToActiveQueue(target, modalRaw)
        if (syncStatus === 'inactive' || syncStatus === 'error') break
        for (const item of modalRaw) playAllSeenIds.add(item.id)
        nextPage = modalPage + 1
        limit = modalLimit
        hasMore = modalHasMore
        continue
      }

      extraPages++
      let pageData
      try {
        pageData = await deps.adapter.load(target, nextPage, limit)
      } catch (error) {
        if (isStillActive()) reportModalError(target, error)
        break
      }
      if (!isStillActive()) break

      const rawPageList = pageData.list
      const hasNewForLoop = rawPageList.some(item => !playAllSeenIds.has(item.id))
      if (!hasNewForLoop) {
        if (pageData.hasMore) {
          reportModalError(target, new CatalogError('response', global.i18n.t('catalog__no_new_songs')))
        } else {
          syncConsecutiveModalPage(target, pageData.page, pageData.limit, pageData.total, false, [])
        }
        break
      }

      const retryPage = pageData
      const retryExtraPages = extraPages
      const retryFromPage = async(): Promise<boolean> => {
        if (!isStillActive()) return false
        const retried = await appendToActiveQueue(target, rawPageList, retryFromPage)
        if (retried === 'inactive' || retried === 'error') return false
        for (const item of rawPageList) playAllSeenIds.add(item.id)
        syncConsecutiveModalPage(target, retryPage.page, retryPage.limit, retryPage.total, retryPage.hasMore, rawPageList)
        await continuePlayAll(
          target,
          seq,
          listId,
          retryPage.page + 1,
          retryPage.limit,
          retryPage.hasMore,
          retryExtraPages,
          playAllSeenIds,
        )
        return true
      }
      const appendStatus = await appendToActiveQueue(target, rawPageList, retryFromPage)
      if (appendStatus === 'inactive' || appendStatus === 'error') break
      for (const item of rawPageList) playAllSeenIds.add(item.id)

      nextPage = pageData.page + 1
      limit = pageData.limit
      hasMore = pageData.hasMore
      syncConsecutiveModalPage(target, pageData.page, pageData.limit, pageData.total, pageData.hasMore, rawPageList)
    }
  }

  const playAt = async(index: number): Promise<boolean> => {
    const target = deps.state.target
    if (!target) return false
    const rawList = [...deps.state.list]
    const { started } = await startSnapshot(target, rawList, index, async() => playAt(index))
    return started
  }

  const playAll = async(): Promise<boolean> => {
    const target = deps.state.target
    if (!target || !deps.state.list.length) return false
    const initialList = [...deps.state.list]
    const nextPage = deps.state.page + 1
    const limit = deps.state.limit
    const hasMore = deps.state.hasMore

    const { started, seq, listId } = await startSnapshot(target, initialList, 0, async() => playAll())
    if (!started) return false

    const playAllSeenIds = new Set(initialList.map(item => item.id))
    await continuePlayAll(target, seq, listId, nextPage, limit, hasMore, 0, playAllSeenIds)
    return true
  }

  const syncAppendedPage = (target: CatalogTarget, additions: LX.Music.MusicInfoOnline[]) => {
    void appendToActiveQueue(target, additions)
  }

  const retry = async(): Promise<{ handled: boolean, succeeded: boolean }> => {
    if (!lastFailedRetry || !isSameTarget(lastFailedRetry.target, deps.state.target)) {
      return { handled: false, succeeded: false }
    }
    const action = lastFailedRetry.action
    lastFailedRetry = null
    const succeeded = await action()
    return { handled: true, succeeded }
  }

  return {
    playAt,
    playAll,
    syncAppendedPage,
    retry,
    clearRetry,
  }
}
