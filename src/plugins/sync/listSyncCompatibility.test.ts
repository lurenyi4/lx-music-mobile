// Run directly with: node --test src/plugins/sync/listSyncCompatibility.test.ts
// Requires Node >= 22.15 (uses `module.registerHooks` and native TypeScript type-stripping).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import module from 'node:module'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import type * as MusicVersionModule from '../../utils/musicVersion'
import type * as ListManageModule from '../../utils/listManage'
import type * as CoreListModule from '../../core/list'
import type * as SyncListEventModule from './listEvent'
import type { createListEventHub as CreateListEventHubFn } from '../../event/listEvent'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const srcRoot = path.resolve(__dirname, '../..')

const asyncStorageStore = new Map<string, string>()

const resolveLocalFile = (basePath: string): string | null => {
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.js`,
    path.join(basePath, 'index.ts'),
    path.join(basePath, 'index.js'),
  ]
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate
    }
  }
  return null
}

let hooksRegistered = false
const registerModuleHooks = () => {
  if (hooksRegistered) return
  hooksRegistered = true
  const asyncStorageMockUrl = 'mock://async-storage'
  const logMockUrl = 'mock://log'
  const settingStateMockUrl = 'mock://setting-state'
  const reactMockUrl = 'mock://react'

  ;(globalThis as Record<string, unknown>).__LX_TEST_ASYNC_STORAGE__ = asyncStorageStore

  module.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === 'react') {
        return { url: reactMockUrl, shortCircuit: true }
      }
      if (specifier === '@react-native-async-storage/async-storage') {
        return { url: asyncStorageMockUrl, shortCircuit: true }
      }
      if (specifier === '@/utils/log') {
        return { url: logMockUrl, shortCircuit: true }
      }
      if (specifier === '@/store/setting/state') {
        return { url: settingStateMockUrl, shortCircuit: true }
      }
      if (specifier.startsWith('@/')) {
        const target = resolveLocalFile(path.join(srcRoot, specifier.slice(2)))
        if (target) return { url: pathToFileURL(target).href, shortCircuit: true }
      }
      if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file://')) {
        const parentDir = path.dirname(fileURLToPath(context.parentURL))
        const target = resolveLocalFile(path.resolve(parentDir, specifier))
        if (target) return { url: pathToFileURL(target).href, shortCircuit: true }
      }
      return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
      if (url === reactMockUrl) {
        return {
          format: 'module',
          shortCircuit: true,
          source: 'export const useState = (init) => [typeof init === "function" ? init() : init, () => {}]; export const useEffect = () => {}',
        }
      }
      if (url === asyncStorageMockUrl) {
        return {
          format: 'module',
          shortCircuit: true,
          source: `
            const store = globalThis.__LX_TEST_ASYNC_STORAGE__
            const AsyncStorage = {
              async getItem(key) { return store.has(key) ? store.get(key) : null },
              async setItem(key, val) { store.set(key, val) },
              async removeItem(key) { store.delete(key) },
              async multiGet(keys) { return keys.map(k => [k, store.has(k) ? store.get(k) : null]) },
              async multiSet(pairs) { for (const [k, v] of pairs) store.set(k, v) },
              async multiRemove(keys) { for (const k of keys) store.delete(k) },
              async getAllKeys() { return Array.from(store.keys()) },
              async clear() { store.clear() },
            }
            export const useAsyncStorage = () => AsyncStorage
            export default AsyncStorage
          `,
        }
      }
      if (url === logMockUrl) {
        return {
          format: 'module',
          shortCircuit: true,
          source: 'export const log = { info() {}, warn() {}, error() {} }',
        }
      }
      if (url === settingStateMockUrl) {
        return {
          format: 'module',
          shortCircuit: true,
          source: 'export default { setting: { "list.addMusicLocationType": "bottom" } }',
        }
      }
      if (url.startsWith('file://') && url.endsWith('.ts')) {
        const filePath = fileURLToPath(url)
        const raw = fs.readFileSync(filePath, 'utf8')
        const transpiled = ts.transpileModule(raw, {
          compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ESNext,
            isolatedModules: true,
          },
          fileName: filePath,
        })
        return {
          format: 'module',
          shortCircuit: true,
          source: transpiled.outputText,
        }
      }
      return nextLoad(url, context)
    },
  })
}

const buildSong = (
  id: string,
  extraMeta: Partial<LX.Music.MusicInfoMeta_online> = {},
  overrides: Partial<LX.Music.MusicInfo_online_common> = {},
): LX.Music.MusicInfoOnline => ({
  id,
  name: `Song-${id}`,
  singer: 'Artist',
  source: 'kw',
  interval: '03:30',
  meta: {
    songId: id,
    albumName: 'Album',
    picUrl: null,
    qualitys: [{ type: '128k', size: '3M' }],
    _qualitys: { '128k': { size: '3M' } },
    ...extraMeta,
  },
  ...overrides,
})

const buildDesktopYtmTarget = (id: string): LX.Music.MusicInfoOnline => ({
  id,
  name: `YTM-${id}`,
  singer: 'YTM Artist',
  // Desktop supports 'ytm' as an online source; mobile must preserve it verbatim in sync/merge.
  source: 'ytm',
  interval: '03:45',
  meta: {
    songId: id,
    albumName: 'YTM Album',
    picUrl: 'https://ytm.example/pic.jpg',
    qualitys: [{ type: '128k', size: null }],
    _qualitys: { '128k': { size: null } },
  },
})

void describe('musicVersion helpers - desktop manual source-switch parity', () => {
  let musicVersion: typeof MusicVersionModule

  before(async() => {
    registerModuleHooks()
    musicVersion = await import('@/utils/musicVersion')
  })

  void it('recognizes manual switches, explicit restores, legacy switches, and desktop ytm targets', () => {
    const targetB = buildSong('kw_b')
    const targetYtm = buildDesktopYtmTarget('ytm_v1')

    assert.equal(musicVersion.isValidOnlineVersionTarget('kw_a', targetB), true)
    assert.equal(musicVersion.isValidOnlineVersionTarget('kw_a', targetYtm), true)
    assert.equal(musicVersion.isValidOnlineVersionTarget('kw_a', buildSong('kw_a')), false)
    assert.equal(musicVersion.isValidOnlineVersionTarget('kw_a', { ...targetB, source: 'local' }), false)

    assert.equal(musicVersion.hasExplicitVersionPreference(buildSong('kw_a')), false)
    assert.equal(musicVersion.hasExplicitVersionPreference(buildSong('kw_a', { toggleMusicInfo: targetB })), true)
    assert.equal(musicVersion.hasExplicitVersionPreference(buildSong('kw_a', { toggleMusicInfo: targetYtm, manualVersionPinned: true, manualVersionUpdatedAt: 100 })), true)
    assert.equal(musicVersion.hasExplicitVersionPreference(buildSong('kw_a', { toggleMusicInfo: null, manualVersionPinned: true, manualVersionUpdatedAt: 200 })), true)
    assert.equal(musicVersion.hasExplicitVersionPreference(buildSong('kw_a', { toggleMusicInfo: null })), false)
  })

  void it('preserves existing preferences on metadata-only updates and resolves timestamp conflicts deterministically', () => {
    const targetB = buildSong('kw_b')
    const targetC = buildSong('kw_c')
    const pinnedB = buildSong('kw_a', {
      toggleMusicInfo: targetB,
      manualVersionPinned: true,
      manualVersionUpdatedAt: 500,
    })

    // Metadata-only refresh (missing preference fields) must keep existing preference
    const metaOnly = buildSong('kw_a', { picUrl: 'https://img/new.jpg' }, { interval: '04:00' })
    const mergedMeta = musicVersion.mergeVersionPreferenceItem(metaOnly, pinnedB)
    assert.equal(mergedMeta.interval, '04:00')
    assert.equal(mergedMeta.meta.picUrl, 'https://img/new.jpg')
    assert.equal(mergedMeta.meta.toggleMusicInfo?.id, 'kw_b')
    assert.equal(mergedMeta.meta.manualVersionPinned, true)
    assert.equal(mergedMeta.meta.manualVersionUpdatedAt, 500)

    // Older preference must not revert newer preference
    const staleUpdate = buildSong('kw_a', {
      toggleMusicInfo: targetC,
      manualVersionPinned: true,
      manualVersionUpdatedAt: 300,
    })
    assert.equal(musicVersion.mergeVersionPreferenceItem(staleUpdate, pinnedB).meta.toggleMusicInfo?.id, 'kw_b')

    // Newer explicit restore must overwrite older switch
    const explicitRestore = buildSong('kw_a', {
      toggleMusicInfo: null,
      manualVersionPinned: true,
      manualVersionUpdatedAt: 600,
    })
    const mergedRestore = musicVersion.mergeVersionPreferenceItem(explicitRestore, pinnedB)
    assert.equal(mergedRestore.meta.toggleMusicInfo, null)
    assert.equal(mergedRestore.meta.manualVersionPinned, true)
    assert.equal(mergedRestore.meta.manualVersionUpdatedAt, 600)

    // Equal timestamp tie-breaks by target id (kw_c > kw_b)
    const sameTsC = buildSong('kw_a', {
      toggleMusicInfo: targetC,
      manualVersionPinned: true,
      manualVersionUpdatedAt: 500,
    })
    assert.equal(musicVersion.mergeVersionPreferenceItem(sameTsC, pinnedB).meta.toggleMusicInfo?.id, 'kw_c')
    assert.equal(musicVersion.mergeVersionPreferenceItem(pinnedB, sameTsC).meta.toggleMusicInfo?.id, 'kw_c')
  })

  void it('strips nested preference fields when copying toggleMusicInfo and advances timestamp on old-client remote restore', () => {
    const nestedTarget = buildSong('kw_b', {
      toggleMusicInfo: buildSong('kw_nested'),
      manualVersionPinned: true,
      manualVersionUpdatedAt: 50,
      downloadBoundMusicInfo: buildSong('kw_dl'),
    })
    const existing = buildSong('kw_a', {
      toggleMusicInfo: nestedTarget,
      manualVersionPinned: true,
      manualVersionUpdatedAt: 1000,
    })

    const applied = musicVersion.applyVersionPreferenceFrom(buildSong('kw_a'), existing)
    assert.equal(applied.meta.toggleMusicInfo?.id, 'kw_b')
    assert.equal(applied.meta.toggleMusicInfo?.meta.toggleMusicInfo, undefined)
    assert.equal(applied.meta.toggleMusicInfo?.meta.manualVersionPinned, undefined)
    assert.equal(applied.meta.toggleMusicInfo?.meta.manualVersionUpdatedAt, undefined)
    assert.equal(applied.meta.toggleMusicInfo?.meta.downloadBoundMusicInfo, undefined)

    // Old baseline remote client restores to original reusing manualVersionUpdatedAt=1000
    const oldClientRestore = buildSong('kw_a', {
      toggleMusicInfo: null,
      manualVersionPinned: true,
      manualVersionUpdatedAt: 1000,
    })
    const resolved = musicVersion.resolveRemoteVersionUpdate(oldClientRestore, existing)
    assert.equal(resolved.meta.toggleMusicInfo, null)
    assert.equal(resolved.meta.manualVersionPinned, true)
    assert.equal(resolved.meta.manualVersionUpdatedAt, 1001)
  })

  void it('preserves preferences across full-list refresh via mergeVersionPreferences', () => {
    const ytmTarget = buildDesktopYtmTarget('ytm_123')
    const existingList = [
      buildSong('kw_a', { toggleMusicInfo: ytmTarget, manualVersionPinned: true, manualVersionUpdatedAt: 100 }),
      buildSong('kw_b', { toggleMusicInfo: null, manualVersionPinned: true, manualVersionUpdatedAt: 200 }),
    ]
    const refreshedList = [
      buildSong('kw_a', { picUrl: 'https://img/refreshed.jpg' }),
      buildSong('kw_b', { picUrl: 'https://img/b.jpg' }),
      buildSong('kw_new'),
    ]

    const merged = musicVersion.mergeVersionPreferences(refreshedList, existingList)
    assert.equal(merged[0].meta.picUrl, 'https://img/refreshed.jpg')
    assert.equal(merged[0].meta.toggleMusicInfo?.id, 'ytm_123')
    assert.equal(merged[0].meta.toggleMusicInfo?.source, 'ytm')
    assert.equal(merged[0].meta.manualVersionPinned, true)
    assert.equal(merged[0].meta.manualVersionUpdatedAt, 100)

    assert.equal(merged[1].meta.toggleMusicInfo, null)
    assert.equal(merged[1].meta.manualVersionPinned, true)
    assert.equal(merged[1].meta.manualVersionUpdatedAt, 200)

    assert.equal(merged[2].meta.toggleMusicInfo, undefined)
  })
})

const flushImmediate = async() => {
  await new Promise<void>(resolve => {
    setImmediate(resolve)
  })
}

void describe('mobile sync <-> storage <-> desktop round-trip compatibility', () => {
  let listManage: typeof ListManageModule
  let coreList: typeof CoreListModule
  let syncListEvent: typeof SyncListEventModule
  let createListEventHub: typeof CreateListEventHubFn
  let resetManualVersionPrefs: () => void
  let resetQueueSession: () => void
  let sentActions: LX.Sync.List.ActionList[] = []
  let unregisterSync: (() => void) | null = null

  before(async() => {
    registerModuleHooks()
    ;(globalThis as unknown as { app_event: Record<string, unknown> }).app_event = {
      myListMusicUpdate() {},
    }
    ;(globalThis as unknown as { state_event: Record<string, unknown> }).state_event = {
      mylistUpdated() {},
      mylistToggled() {},
      fetchingListStatusUpdated() {},
      manualVersionPrefsUpdated() {},
      playbackQueueUpdated() {},
    }

    listManage = await import('@/utils/listManage')
    coreList = await import('@/core/list')
    const listEventModule = await import('@/event/listEvent')
    createListEventHub = listEventModule.createListEventHub
    syncListEvent = await import('@/plugins/sync/listEvent')
    const versionModule = await import('@/core/music/version')
    resetManualVersionPrefs = versionModule.resetManualVersionPrefs
    const queueSessionModule = await import('@/store/player/queueSession')
    resetQueueSession = queueSessionModule.resetQueueSession
  })

  beforeEach(async() => {
    await flushImmediate()
    unregisterSync?.()
    asyncStorageStore.clear()
    resetManualVersionPrefs()
    resetQueueSession()
    listManage.allMusicList.clear()
    listManage.userLists.splice(0, listManage.userLists.length)
    sentActions = []
    global.list_event = createListEventHub()
    unregisterSync = syncListEvent.registerListActionEvent((action) => {
      sentActions.push(action)
    })
  })

  void it('preserves manual source-switch fields and UserListInfo metadata losslessly across full desktop -> mobile -> storage -> desktop round-trip with matching JSON/MD5', async() => {
    const targetB = buildSong('tx_b', {}, { source: 'kw' })
    const ytmTarget = buildDesktopYtmTarget('ytm_999')

    const desktopListData: LX.Sync.List.ListData = {
      defaultList: [
        buildSong('kw_1', {
          toggleMusicInfo: targetB,
          manualVersionPinned: true,
          manualVersionUpdatedAt: 1700000001000,
        }),
      ],
      loveList: [
        buildSong('kw_2', {
          toggleMusicInfo: null,
          manualVersionPinned: true,
          manualVersionUpdatedAt: 1700000002000,
        }),
      ],
      userList: [
        {
          id: 'userlist_1',
          name: 'Synced Online Playlist',
          source: 'wy',
          sourceListId: '123456',
          locationUpdateTime: 1700000000000,
          cover: 'https://img.example/cover.jpg',
          desc: 'playlist description',
          author: 'creator',
          list: [
            buildSong('kw_3', {
              toggleMusicInfo: ytmTarget,
              manualVersionPinned: true,
              manualVersionUpdatedAt: 1700000003000,
            }),
          ],
        },
      ],
    }

    // (a) Mobile receives full sync payload from desktop
    await syncListEvent.setLocalListData(desktopListData)
    await flushImmediate()
    assert.equal(sentActions.length, 0, 'remote setLocalListData must not echo back to server')

    // (b) Simulate cold restart: drop in-memory caches and reload from AsyncStorage
    listManage.allMusicList.clear()
    listManage.userLists.splice(0, listManage.userLists.length)
    await listManage.getUserLists()

    // (c) Mobile builds payload for desktop list_sync_get_list_data / list_sync_get_md5
    const mobileRoundTripData = await syncListEvent.getLocalListData()
    assert.equal(JSON.stringify(mobileRoundTripData), JSON.stringify(desktopListData))
    assert.equal(mobileRoundTripData.defaultList[0].meta.toggleMusicInfo?.id, 'tx_b')
    assert.equal(mobileRoundTripData.defaultList[0].meta.manualVersionPinned, true)
    assert.equal(mobileRoundTripData.defaultList[0].meta.manualVersionUpdatedAt, 1700000001000)
    assert.equal(mobileRoundTripData.loveList[0].meta.toggleMusicInfo, null)
    assert.equal(mobileRoundTripData.loveList[0].meta.manualVersionPinned, true)
    assert.equal(mobileRoundTripData.loveList[0].meta.manualVersionUpdatedAt, 1700000002000)
    assert.equal(mobileRoundTripData.userList[0].cover, 'https://img.example/cover.jpg')
    assert.equal(mobileRoundTripData.userList[0].desc, 'playlist description')
    assert.equal(mobileRoundTripData.userList[0].author, 'creator')
    assert.equal(mobileRoundTripData.userList[0].list[0].meta.toggleMusicInfo?.id, 'ytm_999')
    assert.equal(mobileRoundTripData.userList[0].list[0].meta.toggleMusicInfo?.source, 'ytm')
  })

  void it('normalizes omitted upstream UserListInfo cover/desc/author to null for 9-key desktop list:1 MD5 parity', async() => {
    const upstreamData: LX.Sync.List.ListData = {
      defaultList: [buildSong('kw_1')],
      loveList: [],
      userList: [
        {
          id: 'userlist_upstream',
          name: 'Upstream List',
          source: 'kw',
          sourceListId: '999',
          locationUpdateTime: null,
          list: [buildSong('kw_2')],
        },
      ],
    }

    await syncListEvent.setLocalListData(upstreamData)
    const roundTrip = await syncListEvent.getLocalListData()
    assert.deepEqual(Object.keys(roundTrip.userList[0]), [
      'id',
      'name',
      'source',
      'sourceListId',
      'locationUpdateTime',
      'cover',
      'desc',
      'author',
      'list',
    ])
    assert.equal(roundTrip.userList[0].cover, null)
    assert.equal(roundTrip.userList[0].desc, null)
    assert.equal(roundTrip.userList[0].author, null)
    assert.equal(roundTrip.userList[0].list[0].id, 'kw_2')
  })

  void it('preserves version preferences on cold-start online playlist refresh and emits preserveVersionPreference=true with effective merged rows', async() => {
    const targetB = buildSong('kw_target_b')
    const desktopData: LX.Sync.List.ListData = {
      defaultList: [],
      loveList: [],
      userList: [
        {
          id: 'userlist_online',
          name: 'Subscribed List',
          source: 'wy',
          sourceListId: '777',
          locationUpdateTime: 100,
          cover: null,
          desc: null,
          author: null,
          list: [
            buildSong('kw_song_1', {
              toggleMusicInfo: targetB,
              manualVersionPinned: true,
              manualVersionUpdatedAt: 1700000010000,
            }),
            buildSong('kw_song_2', {
              toggleMusicInfo: null,
              manualVersionPinned: true,
              manualVersionUpdatedAt: 1700000020000,
            }),
          ],
        },
      ],
    }

    await syncListEvent.setLocalListData(desktopData)
    await flushImmediate()
    // Simulate cold start where list is only in AsyncStorage (not cached in allMusicList)
    listManage.allMusicList.clear()

    // Mobile refreshes online playlist via syncSourceList -> core/list overwriteListMusics(..., true)
    const freshOnlineRows = [
      buildSong('kw_song_1', { picUrl: 'https://img/updated1.jpg' }, { interval: '04:01' }),
      buildSong('kw_song_2', { picUrl: 'https://img/updated2.jpg' }),
      buildSong('kw_song_3'),
    ]
    await coreList.overwriteListMusics('userlist_online', freshOnlineRows, true)
    await flushImmediate()

    // Verify local storage preserved all version preference fields
    const saved = await listManage.getListMusics('userlist_online')
    assert.equal(saved.length, 3)
    assert.equal(saved[0].interval, '04:01')
    assert.equal(saved[0].meta.toggleMusicInfo?.id, 'kw_target_b')
    assert.equal(saved[0].meta.manualVersionPinned, true)
    assert.equal(saved[0].meta.manualVersionUpdatedAt, 1700000010000)
    assert.equal(saved[1].meta.toggleMusicInfo, null)
    assert.equal(saved[1].meta.manualVersionPinned, true)
    assert.equal(saved[1].meta.manualVersionUpdatedAt, 1700000020000)
    assert.equal(saved[2].meta.toggleMusicInfo, undefined)

    // Verify outbound sync action carries preserveVersionPreference=true and the merged effective rows
    assert.equal(sentActions.length, 1)
    const overwriteAction = sentActions[0]
    if (overwriteAction.action !== 'list_music_overwrite') {
      assert.fail(`Expected list_music_overwrite, got ${overwriteAction.action}`)
    }
    assert.equal(overwriteAction.data.preserveVersionPreference, true)
    assert.equal(overwriteAction.data.musicInfos[0].meta.toggleMusicInfo?.id, 'kw_target_b')
    assert.equal(overwriteAction.data.musicInfos[0].meta.manualVersionUpdatedAt, 1700000010000)
    assert.equal(overwriteAction.data.musicInfos[1].meta.toggleMusicInfo, null)
    assert.equal(overwriteAction.data.musicInfos[1].meta.manualVersionPinned, true)
  })

  void it('handles incoming remote list_music_overwrite with omitted, true, and false preserveVersionPreference', async() => {
    const targetB = buildSong('kw_b')
    await syncListEvent.setLocalListData({
      defaultList: [
        buildSong('kw_a', {
          toggleMusicInfo: targetB,
          manualVersionPinned: true,
          manualVersionUpdatedAt: 1000,
        }),
      ],
      loveList: [],
      userList: [],
    })

    // Legacy remote client omits preserveVersionPreference -> defaults to true (preserves preference)
    await syncListEvent.handleRemoteListAction({
      action: 'list_music_overwrite',
      data: {
        listId: 'default',
        musicInfos: [buildSong('kw_a', { picUrl: 'https://img/legacy.jpg' })],
      },
    })
    let list = await listManage.getListMusics('default')
    assert.equal(list[0].meta.picUrl, 'https://img/legacy.jpg')
    assert.equal(list[0].meta.toggleMusicInfo?.id, 'kw_b')
    assert.equal(list[0].meta.manualVersionUpdatedAt, 1000)

    // Remote explicitly passes preserveVersionPreference: false -> replaces completely
    await syncListEvent.handleRemoteListAction({
      action: 'list_music_overwrite',
      data: {
        listId: 'default',
        musicInfos: [buildSong('kw_a', { picUrl: 'https://img/reset.jpg' })],
        preserveVersionPreference: false,
      },
    })
    list = await listManage.getListMusics('default')
    assert.equal(list[0].meta.picUrl, 'https://img/reset.jpg')
    assert.equal(list[0].meta.toggleMusicInfo, undefined)
    assert.equal(list[0].meta.manualVersionPinned, undefined)
    assert.equal(list[0].meta.manualVersionUpdatedAt, undefined)
  })

  void it('protects version preferences against stale local metadata updates and resolves remote list_music_update actions', async() => {
    const targetB = buildSong('kw_b')
    const targetC = buildSong('kw_c')
    await syncListEvent.setLocalListData({
      defaultList: [
        buildSong('kw_a', {
          toggleMusicInfo: targetB,
          manualVersionPinned: true,
          manualVersionUpdatedAt: 2000,
        }),
      ],
      loveList: [],
      userList: [],
    })
    await flushImmediate()

    // Local stale metadata update (e.g. async picUrl/interval writeback lacking version preference fields)
    await global.list_event.list_music_update([
      {
        id: 'default',
        musicInfo: buildSong('kw_a', { picUrl: 'https://img/pic.jpg' }, { interval: '03:55' }),
      },
    ])
    await flushImmediate()

    let list = await listManage.getListMusics('default')
    assert.equal(list[0].interval, '03:55')
    assert.equal(list[0].meta.picUrl, 'https://img/pic.jpg')
    assert.equal(list[0].meta.toggleMusicInfo?.id, 'kw_b')
    assert.equal(list[0].meta.manualVersionPinned, true)
    assert.equal(list[0].meta.manualVersionUpdatedAt, 2000)

    // Outbound list_music_update must carry the merged effective preference fields, not the stale payload
    assert.equal(sentActions.length, 1)
    const updateAction = sentActions[0]
    if (updateAction.action !== 'list_music_update') {
      assert.fail(`Expected list_music_update, got ${updateAction.action}`)
    }
    assert.equal(updateAction.data[0].musicInfo.meta.toggleMusicInfo?.id, 'kw_b')
    assert.equal(updateAction.data[0].musicInfo.meta.manualVersionPinned, true)
    assert.equal(updateAction.data[0].musicInfo.meta.manualVersionUpdatedAt, 2000)

    // Remote desktop switches source with newer timestamp
    await syncListEvent.handleRemoteListAction({
      action: 'list_music_update',
      data: [
        {
          id: 'default',
          musicInfo: buildSong('kw_a', {
            toggleMusicInfo: targetC,
            manualVersionPinned: true,
            manualVersionUpdatedAt: 3000,
          }),
        },
      ],
    })
    list = await listManage.getListMusics('default')
    assert.equal(list[0].meta.toggleMusicInfo?.id, 'kw_c')
    assert.equal(list[0].meta.manualVersionUpdatedAt, 3000)

    // Remote old-baseline client restores original reusing existing timestamp 3000 -> bumped to 3001
    await syncListEvent.handleRemoteListAction({
      action: 'list_music_update',
      data: [
        {
          id: 'default',
          musicInfo: buildSong('kw_a', {
            toggleMusicInfo: null,
            manualVersionPinned: true,
            manualVersionUpdatedAt: 3000,
          }),
        },
      ],
    })
    list = await listManage.getListMusics('default')
    assert.equal(list[0].meta.toggleMusicInfo, null)
    assert.equal(list[0].meta.manualVersionPinned, true)
    assert.equal(list[0].meta.manualVersionUpdatedAt, 3001)
  })

  void it('preserves version preferences across incremental list_music_add and list_music_move', async() => {
    const targetB = buildSong('kw_b')
    const songWithPref = buildSong('kw_a', {
      toggleMusicInfo: targetB,
      manualVersionPinned: true,
      manualVersionUpdatedAt: 4000,
    })

    await syncListEvent.handleRemoteListAction({
      action: 'list_music_add',
      data: {
        id: 'default',
        musicInfos: [songWithPref],
        addMusicLocationType: 'bottom',
      },
    })
    await flushImmediate()

    await global.list_event.list_music_move('default', 'love', [songWithPref], 'bottom')
    await flushImmediate()

    const defaultList = await listManage.getListMusics('default')
    const loveList = await listManage.getListMusics('love')
    assert.equal(defaultList.length, 0)
    assert.equal(loveList.length, 1)
    assert.equal(loveList[0].meta.toggleMusicInfo?.id, 'kw_b')
    assert.equal(loveList[0].meta.manualVersionPinned, true)
    assert.equal(loveList[0].meta.manualVersionUpdatedAt, 4000)

    assert.equal(sentActions.length, 1)
    const moveAction = sentActions[0]
    if (moveAction.action !== 'list_music_move') {
      assert.fail(`Expected list_music_move, got ${moveAction.action}`)
    }
    assert.equal(moveAction.data.musicInfos[0].meta.toggleMusicInfo?.id, 'kw_b')
    assert.equal(moveAction.data.musicInfos[0].meta.manualVersionUpdatedAt, 4000)
  })

  void it('preserves UserListInfo cover/desc/author across incremental list_create and list_update sync actions', async() => {
    await syncListEvent.handleRemoteListAction({
      action: 'list_create',
      data: {
        position: 0,
        listInfos: [
          {
            id: 'userlist_meta',
            name: 'Initial',
            locationUpdateTime: 100,
            cover: 'https://img/1.jpg',
            desc: 'desc 1',
            author: 'author 1',
          },
        ],
      },
    })

    let data = await syncListEvent.getLocalListData()
    assert.equal(data.userList[0].cover, 'https://img/1.jpg')
    assert.equal(data.userList[0].desc, 'desc 1')
    assert.equal(data.userList[0].author, 'author 1')

    // Rename without cover/desc/author preserves existing metadata
    await syncListEvent.handleRemoteListAction({
      action: 'list_update',
      data: [
        {
          id: 'userlist_meta',
          name: 'Renamed',
          locationUpdateTime: 200,
        },
      ],
    })
    data = await syncListEvent.getLocalListData()
    assert.equal(data.userList[0].name, 'Renamed')
    assert.equal(data.userList[0].cover, 'https://img/1.jpg')
    assert.equal(data.userList[0].desc, 'desc 1')
    assert.equal(data.userList[0].author, 'author 1')

    // Explicit update with new cover/desc/author applies cleanly
    await syncListEvent.handleRemoteListAction({
      action: 'list_update',
      data: [
        {
          id: 'userlist_meta',
          name: 'Renamed',
          locationUpdateTime: 200,
          cover: 'https://img/2.jpg',
          desc: null,
          author: 'author 2',
        },
      ],
    })
    data = await syncListEvent.getLocalListData()
    assert.equal(data.userList[0].cover, 'https://img/2.jpg')
    assert.equal(data.userList[0].desc, null)
    assert.equal(data.userList[0].author, 'author 2')
  })
})
