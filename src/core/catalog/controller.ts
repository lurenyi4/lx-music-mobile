import { CatalogError, getCatalogSourceLabel, type createCatalogAdapter } from './adapter'
import { type CatalogKind, type CatalogTarget } from './types'

export const createCatalogState = () => ({
  show: false,
  title: '',
  targets: [] as CatalogTarget[],
  target: null as CatalogTarget | null,
  list: [] as LX.Music.MusicInfoOnline[],
  page: 0,
  limit: 50,
  total: null as number | null,
  hasMore: false,
  loading: false,
  error: '',
})

export type CatalogState = ReturnType<typeof createCatalogState>

export const createCatalogController = (
  state: CatalogState,
  adapter: ReturnType<typeof createCatalogAdapter>,
  options?: {
    onPageAppended?: (target: CatalogTarget, additions: LX.Music.MusicInfoOnline[]) => void
    onStateReset?: () => void
    onChange?: () => void
  },
) => {
  let revision = 0
  let origin: { kind: CatalogKind, music: LX.Music.MusicInfo } | null = null
  const notify = () => {
    options?.onChange?.()
  }
  const reportError = (error: unknown) => {
    state.error = error instanceof CatalogError ? error.message : global.i18n.t('catalog__load_error')
  }
  const loadMore = async() => {
    if (!state.show || !state.target || state.loading || !state.hasMore) return
    options?.onStateReset?.()
    const target = state.target
    const requestRevision = ++revision
    state.loading = true
    state.error = ''
    notify()
    try {
      const result = await adapter.load(target, state.page + 1, state.limit)
      if (requestRevision !== revision || !state.show) return
      const ids = new Set(state.list.map(item => item.id))
      const additions = result.list.filter(item => {
        if (ids.has(item.id)) return false
        ids.add(item.id)
        return true
      })
      if (!additions.length && result.hasMore) throw new CatalogError('response', global.i18n.t('catalog__no_new_songs'))
      state.list = [...state.list, ...additions]
      state.page = result.page
      state.limit = result.limit
      state.total = result.total
      state.hasMore = result.hasMore
      if (result.page > 1 && additions.length) {
        options?.onPageAppended?.(target, additions)
      }
    } catch (error) {
      if (requestRevision === revision && state.show) reportError(error)
    } finally {
      if (requestRevision === revision) {
        state.loading = false
        notify()
      }
    }
  }
  const select = async(target: CatalogTarget) => {
    ++revision
    options?.onStateReset?.()
    state.target = target
    state.title = global.i18n.t(target.kind === 'artist' ? 'catalog__artist_title' : 'catalog__album_title', { name: target.name }) + ` · ${getCatalogSourceLabel(target.source)}`
    state.loading = false
    state.error = ''
    state.list = []
    state.page = 0
    state.limit = 50
    state.total = null
    state.hasMore = true
    notify()
    await loadMore()
  }
  const openTarget = async(target: CatalogTarget) => {
    ++revision
    options?.onStateReset?.()
    origin = null
    Object.assign(state, createCatalogState(), {
      show: true,
      targets: [target],
      title: global.i18n.t(target.kind === 'artist' ? 'catalog__artist_title' : 'catalog__album_title', { name: target.name }) + ` · ${getCatalogSourceLabel(target.source)}`,
    })
    notify()
    await select(target)
  }
  const open = async(kind: CatalogKind, music: LX.Music.MusicInfo) => {
    const requestRevision = ++revision
    options?.onStateReset?.()
    origin = { kind, music }
    Object.assign(state, createCatalogState(), {
      show: true,
      loading: true,
      title: global.i18n.t(kind === 'artist' ? 'catalog__artist_title' : 'catalog__album_title', { name: kind === 'artist' ? music.singer : music.meta.albumName }),
    })
    notify()
    try {
      const targets = await adapter.resolve(kind, music)
      if (requestRevision !== revision || !state.show) return
      state.targets = targets
      state.loading = false
      notify()
      if (targets.length === 1) await select(targets[0])
    } catch (error) {
      if (requestRevision === revision && state.show) reportError(error)
    } finally {
      if (requestRevision === revision) {
        state.loading = false
        notify()
      }
    }
  }
  const retry = async() => {
    if (state.target) await loadMore()
    else if (origin) await open(origin.kind, origin.music)
  }
  const close = () => {
    ++revision
    options?.onStateReset?.()
    state.show = false
    state.loading = false
    notify()
  }
  return { open, openTarget, select, loadMore, retry, close }
}
