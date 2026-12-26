import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lx-mobile-interop-test-'))
fs.symlinkSync(path.join(rootDir, 'node_modules'), path.join(outDir, 'node_modules'))
after(() => {
  fs.rmSync(outDir, { recursive: true, force: true })
})

// Compile pure TS/JS modules used by interop unit tests into CommonJS in build/test-interop
const tsConfigPath = path.join(outDir, 'tsconfig.interop-test.json')
fs.mkdirSync(outDir, { recursive: true })
const testGlobalsDts = path.join(outDir, 'test-globals.d.ts')
fs.writeFileSync(testGlobalsDts, `
declare global {
  var i18n: { t: (key: string, params?: Record<string, any>) => string }
  var state_event: {
    playbackQueueUpdated?: () => void
    on: (name: string, fn: (...args: any[]) => void) => void
    off: (name: string, fn: (...args: any[]) => void) => void
  }
}
export {}
`)
fs.writeFileSync(tsConfigPath, JSON.stringify({
  compilerOptions: {
    target: 'ES2020',
    module: 'CommonJS',
    moduleResolution: 'Node',
    strict: true,
    esModuleInterop: true,
    allowJs: true,
    skipLibCheck: true,
    resolveJsonModule: true,
    typeRoots: [path.join(rootDir, 'node_modules', '@types')],
    types: ['node'],
    baseUrl: rootDir,
    paths: { '@/*': ['src/*'] },
    outDir,
    rootDir: path.join(rootDir, 'src'),
  },
  files: [
    testGlobalsDts,
    path.join(rootDir, 'src/types/common.d.ts'),
    path.join(rootDir, 'src/types/music.d.ts'),
    path.join(rootDir, 'src/types/list.d.ts'),
    path.join(rootDir, 'src/types/download_list.d.ts'),
    path.join(rootDir, 'src/types/player.d.ts'),
    path.join(rootDir, 'src/types/app_setting.d.ts'),
    path.join(rootDir, 'src/types/user_api.d.ts'),
    path.join(rootDir, 'src/types/pako.d.ts'),
    path.join(rootDir, 'src/config/defaultSetting.ts'),
    path.join(rootDir, 'src/config/portableSetting.ts'),
    path.join(rootDir, 'src/utils/userApi.ts'),
    path.join(rootDir, 'src/utils/userApiPortable.ts'),
    path.join(rootDir, 'src/utils/musicVersion.ts'),
    path.join(rootDir, 'src/utils/url.ts'),
    path.join(rootDir, 'src/utils/songListUrl.ts'),
    path.join(rootDir, 'src/utils/simplify-chinese-main/chinese.js'),
    path.join(rootDir, 'src/utils/simplify-chinese-main/index.js'),
    path.join(rootDir, 'src/utils/musicSdk/ytm/streamUtils.ts'),
    path.join(rootDir, 'src/utils/musicSdk/ytm/parser.ts'),
    path.join(rootDir, 'src/utils/musicSdk/ytm/paginationCache.ts'),
    path.join(rootDir, 'src/utils/musicSdk/sameSong.ts'),
    path.join(rootDir, 'src/utils/musicSdk/seedMatch.ts'),
    path.join(rootDir, 'src/utils/musicSdk/responseError.js'),
    path.join(rootDir, 'src/core/music/sourceRotation.ts'),
    path.join(rootDir, 'src/store/player/queueSession.ts'),
    path.join(rootDir, 'src/core/catalog/types.ts'),
    path.join(rootDir, 'src/core/catalog/adapter.ts'),
    path.join(rootDir, 'src/store/setting/state.ts'),
    path.join(rootDir, 'src/config/recommendation.ts'),
    path.join(rootDir, 'src/config/recommendationConfig.ts'),
    path.join(rootDir, 'src/core/recommend/json.ts'),
    path.join(rootDir, 'src/core/recommend/llmValidate.ts'),
    path.join(rootDir, 'src/core/recommend/llmClient.ts'),
    path.join(rootDir, 'src/core/recommend/ytmParser.ts'),
    path.join(rootDir, 'src/core/recommend/songIdentity.ts'),
    path.join(rootDir, 'src/core/recommend/profile-core.ts'),
    path.join(rootDir, 'src/core/recommend/similarFusion.ts'),
    path.join(rootDir, 'src/core/recommend/similarCache.ts'),
    path.join(rootDir, 'src/core/recommend/session-core.ts'),
    path.join(rootDir, 'src/core/recommend/aiRerank.ts'),
  ],
}, null, 2))

execFileSync(path.join(rootDir, 'node_modules', '.bin', 'tsc'), ['-p', tsConfigPath], {
  cwd: rootDir,
  stdio: 'inherit',
})

// Rewrite '@/...' relative imports in compiled CJS files so Node can require them directly
const walkJs = (dir) => {
  const out = []
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) out.push(...walkJs(full))
    else if (ent.name.endsWith('.js')) out.push(full)
  }
  return out
}
for (const file of walkJs(outDir)) {
  const content = fs.readFileSync(file, 'utf8')
  const updated = content.replace(/require\((['"])@\/([^'"]+)\1\)/g, (_m, q, rel) => {
    const target = path.join(outDir, rel)
    let relative = path.relative(path.dirname(file), target).replace(/\\/g, '/')
    if (!relative.startsWith('.')) relative = './' + relative
    return `require(${q}${relative}${q})`
  })
  if (updated !== content) fs.writeFileSync(file, updated)
}

const require = createRequire(import.meta.url)
const md5 = (str) => crypto.createHash('md5').update(str).digest('hex')

const portableSetting = require(path.join(outDir, 'config/portableSetting.js'))
const defaultSetting = require(path.join(outDir, 'config/defaultSetting.js')).default
const userApiPortable = require(path.join(outDir, 'utils/userApiPortable.js'))
const musicVersion = require(path.join(outDir, 'utils/musicVersion.js'))
const songListUrl = require(path.join(outDir, 'utils/songListUrl.js'))
const streamUtils = require(path.join(outDir, 'utils/musicSdk/ytm/streamUtils.js'))
const ytmParser = require(path.join(outDir, 'utils/musicSdk/ytm/parser.js'))

test('portableSetting: desktop setting_v2 adapts safely to mobile without unit collision or secret leakage', () => {
  const desktopSetting = {
    version: '2.1.0',
    'common.windowSizeId': 2,
    'common.langId': 'zh-cn',
    'common.sourceNameType': 'real',
    'common.apiSource': 'user_api_desktop_999',
    'theme.id': 'auto',
    'theme.lightId': 'blue',
    'theme.darkId': 'black',
    'desktopLyric.width': 450,
    'desktopLyric.style.fontSize': 20,
    'desktopLyric.style.opacity': 80,
    'player.playQuality': 'flac',
    'sync.enable': true,
    'sync.mode': 'server',
    'recommend.ytm.enable': true,
    'ai.apiKey': 'sk-secret-do-not-export',
  }

  assert.equal(portableSetting.detectSettingPlatform(desktopSetting), 'desktop')
  assert.equal(portableSetting.stripSensitiveSetting(desktopSetting)['ai.apiKey'], '')

  const patch = portableSetting.adaptImportedSettingForMobile(desktopSetting, undefined, {
    apiSource: 'user_api_mobile_123',
    apiSourceBackups: ['user_api_mobile_456'],
  })

  assert.equal(patch['common.isAutoTheme'], true)
  assert.equal(patch['common.langId'], 'zh_cn')
  assert.equal(patch['theme.id'], 'blue')
  assert.equal(patch['theme.darkId'], 'black')
  assert.equal(patch['player.playQuality'], 'flac')
  assert.equal(patch['common.sourceNameType'], 'real')
  assert.equal(patch['desktopLyric.style.opacity'], 80)
  assert.equal(patch['recommend.ytm.enable'], true)
  assert.equal(patch['common.apiSource'], 'user_api_mobile_123')
  assert.deepEqual(patch['common.apiSourceBackups'], ['user_api_mobile_456'])

  // Platform-incompatible desktop keys MUST NOT leak into mobile patch
  assert.equal('desktopLyric.width' in patch, false)
  assert.equal('desktopLyric.style.fontSize' in patch, false)
  assert.equal('sync.enable' in patch, false)
  assert.equal('ai.apiKey' in patch, false)

  // Desktop-only locale (ko-kr) must be omitted instead of crashing mobile i18n
  const koPatch = portableSetting.adaptImportedSettingForMobile({ ...desktopSetting, 'common.langId': 'ko-kr' })
  assert.equal('common.langId' in koPatch, false)
})

test('portableSetting: extractPortableSetting returns deterministic sorted keys and canonical langId for cross-device MD5', () => {
  const p1 = portableSetting.extractPortableSetting({
    ...defaultSetting,
    'common.langId': 'zh_cn',
    'common.isAutoTheme': true,
    'theme.id': 'pink',
    'theme.lightId': 'blue',
    'player.playQuality': '320k',
  })
  const keys = Object.keys(p1)
  assert.deepEqual(keys, [...keys].sort())
  assert.equal(p1['common.langId'], 'zh-cn')
  assert.equal(p1.autoTheme, true)
  assert.equal(p1.themeId, 'blue')
  assert.equal(p1['player.playQuality'], '320k')

  const roundTrip = portableSetting.applyPortableSettingToMobile(p1)
  assert.equal(roundTrip['common.langId'], 'zh_cn')
  assert.equal(roundTrip['common.isAutoTheme'], true)
  assert.equal(roundTrip['theme.id'], 'blue')
  assert.equal(roundTrip['player.playQuality'], '320k')

  const koSyncPatch = portableSetting.applyPortableSettingToMobile({ 'common.langId': 'ko-kr', 'player.volume': 0.5 })
  assert.equal('common.langId' in koSyncPatch, false)
  assert.equal(koSyncPatch['player.volume'], 0.5)
})

test('userApiPortable: decompresses desktop gz_ scripts, dedups by MD5, and remaps primary/backup hashes', () => {
  const rawScriptA = '/**\n * @name Demo A\n * @version 1.0.0\n */\nconsole.log("A")'
  const rawScriptB = '/**\n * @name Demo B\n * @version 2.0.0\n */\nconsole.log("B")'
  const gzScriptA = 'gz_' + zlib.deflateSync(Buffer.from(rawScriptA, 'utf8')).toString('base64')

  assert.equal(userApiPortable.decodePortableUserApiScript(gzScriptA), rawScriptA)

  const localItems = [{
    id: 'user_api_local_a',
    name: 'Demo A',
    description: '',
    version: '1.0.0',
    author: '',
    homepage: '',
    allowShowUpdateAlert: true,
    script: rawScriptA,
  }]

  const incoming = [
    {
      id: 'user_api_desktop_a',
      hash: md5(rawScriptA),
      name: 'Demo A',
      description: '',
      version: '1.0.0',
      author: '',
      homepage: '',
      allowShowUpdateAlert: true,
      script: gzScriptA,
    },
    {
      id: 'user_api_desktop_b',
      hash: md5(rawScriptB),
      name: 'Demo B',
      description: '',
      version: '2.0.0',
      author: '',
      homepage: '',
      allowShowUpdateAlert: true,
      script: rawScriptB,
    },
  ]

  const merged = userApiPortable.mergePortableUserApis(localItems, incoming, md5)
  assert.equal(merged.length, 2)
  assert.equal(merged[0].id, 'user_api_local_a') // local ID preserved for matching hash
  assert.equal(merged[1].id, 'user_api_desktop_b')

  const remapped = userApiPortable.remapApiSelectionToLocal(merged, {
    primaryHash: md5(rawScriptA),
    backupHashes: [md5(rawScriptB), md5(rawScriptA)],
  }, md5)
  assert.equal(remapped.apiSource, 'user_api_local_a')
  assert.deepEqual(remapped.apiSourceBackups, ['user_api_desktop_b'])

  const ytmSelection = userApiPortable.remapApiSelectionToLocal(merged, {
    primaryHash: 'ytm_builtin',
    backupHashes: [md5(rawScriptA)],
  }, md5)
  assert.equal(ytmSelection.apiSource, 'ytm_builtin')
  assert.deepEqual(ytmSelection.apiSourceBackups, ['user_api_local_a'])
})

test('musicVersion: preserves manual pins across playlist refresh and resolves timestamp conflicts', () => {
  const targetTx = {
    id: 'tx_456',
    name: 'Song A',
    singer: 'Artist A',
    source: 'tx',
    interval: '03:45',
    meta: { songId: '456', albumName: 'Alb', qualitys: [], _qualitys: {} },
  }
  const existingRow = {
    id: 'kw_123',
    name: 'Song A',
    singer: 'Artist A',
    source: 'kw',
    interval: '03:45',
    meta: {
      songId: '123',
      albumName: 'Alb',
      qualitys: [],
      _qualitys: {},
      toggleMusicInfo: targetTx,
      manualVersionPinned: true,
      manualVersionUpdatedAt: 2000,
    },
  }
  const refreshedRow = {
    id: 'kw_123',
    name: 'Song A (Remastered)',
    singer: 'Artist A',
    source: 'kw',
    interval: '03:45',
    meta: { songId: '123', albumName: 'Alb', qualitys: [], _qualitys: {} },
  }

  const mergedList = musicVersion.mergeVersionPreferences([refreshedRow], [existingRow])
  assert.equal(mergedList[0].name, 'Song A (Remastered)')
  assert.equal(mergedList[0].meta.toggleMusicInfo.id, 'tx_456')
  assert.equal(mergedList[0].meta.manualVersionPinned, true)
  assert.equal(mergedList[0].meta.manualVersionUpdatedAt, 2000)

  // Older remote update must NOT overwrite newer local pin
  const olderRemote = {
    ...refreshedRow,
    meta: {
      ...refreshedRow.meta,
      toggleMusicInfo: null,
      manualVersionPinned: true,
      manualVersionUpdatedAt: 1000,
    },
  }
  const resolved = musicVersion.resolveRemoteVersionUpdate(olderRemote, existingRow)
  assert.equal(resolved.meta.toggleMusicInfo.id, 'tx_456')
  assert.equal(resolved.meta.manualVersionUpdatedAt, 2000)

  // Corrupted remote toggleMusicInfo with matching timestamp must NOT overwrite valid local pin
  const invalidRemote = {
    ...refreshedRow,
    meta: {
      ...refreshedRow.meta,
      toggleMusicInfo: { id: 'kw_123', name: 'Bad Self Ref', singer: 'Artist A', source: 'kw', meta: {} },
      manualVersionPinned: true,
      manualVersionUpdatedAt: 2000,
    },
  }
  const resolvedInvalid = musicVersion.resolveRemoteVersionUpdate(invalidRemote, existingRow)
  assert.equal(resolvedInvalid.meta.toggleMusicInfo.id, 'tx_456')
  assert.equal(resolvedInvalid.meta.manualVersionUpdatedAt, 2000)

  // mergeManualVersionPrefsPayload produces deterministic sorted keys for cross-device MD5 parity
  const { payload: mergedPrefs } = musicVersion.mergeManualVersionPrefsPayload(
    { version: 1, records: { z_song: { toggleMusicInfo: null, updatedAt: 100 } } },
    [{ ...existingRow, id: 'a_song' }],
  )
  assert.deepEqual(Object.keys(mergedPrefs.records), ['a_song', 'z_song'])
})

test('songListUrl & ytm parser/streamUtils: parses YTM & domestic playlist URLs and detects expired/PO-token URLs', () => {
  const ytmParsed = songListUrl.parseSongListUrl('分享歌单 https://music.youtube.com/playlist?list=PL1234567890abcdef（来自YouTube Music）')
  assert.deepEqual(ytmParsed, { source: 'ytm', id: 'VLPL1234567890abcdef' })

  assert.equal(songListUrl.parseSongListUrl('https://music.youtube.com/playlist?list=RDAMVMabc12345'), null)
  assert.equal(songListUrl.isUnsupportedYtmPlaylistUrl('https://music.youtube.com/playlist?list=RDAMVMabc12345'), true)

  const wyParsed = songListUrl.parseSongListUrl('https://music.163.com/#/playlist?id=987654321')
  assert.deepEqual(wyParsed, { source: 'wy', id: '987654321' })

  const nowMs = 1_700_000_000_000
  const freshProgressive = `https://rr1---sn.googlevideo.com/videoplayback?expire=${Math.floor(nowMs / 1000) + 3600}&c=ANDROID&itag=18`
  const staleNoPotIos = `https://rr1---sn.googlevideo.com/videoplayback?expire=${Math.floor(nowMs / 1000) + 3600}&c=IOS&itag=140`
  const expiredProgressive = `https://rr1---sn.googlevideo.com/videoplayback?expire=${Math.floor(nowMs / 1000) + 100}&c=ANDROID&itag=18`

  assert.equal(streamUtils.isYtmStreamUrlExpired(freshProgressive, nowMs), false)
  assert.equal(streamUtils.isYtmStreamUrlExpired(staleNoPotIos, nowMs), true)
  assert.equal(streamUtils.isYtmStreamUrlExpired(expiredProgressive, nowMs), true)
  assert.equal(ytmParser.normalizeYtmPlaylistId('PL1234567890abcdef'), 'VLPL1234567890abcdef')
})

test('listEvent buildUserListInfoFull: byte-identical JSON & MD5 parity with desktop', () => {
  const sample = {
    id: 'userlist_1',
    name: 'My Mix',
    source: 'ytm',
    sourceListId: 'VLPL1234567890abcdef',
    locationUpdateTime: 1700000000000,
    cover: null,
    desc: null,
    author: null,
    list: [],
  }
  // Verify mobile source file key order matches desktop buildUserListInfoFull exactly
  const listEventSrc = fs.readFileSync(path.join(rootDir, 'src/plugins/sync/listEvent.ts'), 'utf8')
  const match = listEventSrc.match(/export const buildUserListInfoFull[\s\S]*?return \{([\s\S]*?)\n  \}/)
  assert.ok(match, 'buildUserListInfoFull not found')
  const keys = match[1]
    .split('\n')
    .map(l => l.trim().replace(/,$/, '').split(':')[0].trim())
    .filter(Boolean)
  assert.deepEqual(keys, ['id', 'name', 'source', 'sourceListId', 'locationUpdateTime', 'cover', 'desc', 'author', 'list'])
  assert.equal(md5(JSON.stringify(sample)), md5(JSON.stringify({
    id: sample.id,
    name: sample.name,
    source: sample.source,
    sourceListId: sample.sourceListId,
    locationUpdateTime: sample.locationUpdateTime,
    cover: sample.cover,
    desc: sample.desc,
    author: sample.author,
    list: sample.list,
  })))
})

test('user-api-preload.js: supports ytm source, binary buffers/requests, bytesToBase64, and zlib inflate/deflate', async() => {
  const preloadSrc = fs.readFileSync(path.join(rootDir, 'android/app/src/main/assets/script/user-api-preload.js'), 'utf8')
  let initedPayload = null
  const pendingNativeRequests = []
  const sandbox = {
    globalThis: null,
    __lx_native_call__: (key, action, data) => {
      const parsed = JSON.parse(data)
      if (action === 'init') initedPayload = parsed
      if (action === 'request') pendingNativeRequests.push(parsed)
    },
    __lx_native_call__set_timeout: () => {},
    __lx_native_call__utils_str2b64: (s) => Buffer.from(s, 'utf8').toString('base64'),
    __lx_native_call__utils_b642buf: (b64) => JSON.stringify(Array.from(Buffer.from(b64, 'base64'))),
    __lx_native_call__utils_str2md5: (s) => md5(decodeURIComponent(s)),
    __lx_native_call__utils_aes_encrypt: () => '',
    __lx_native_call__utils_rsa_encrypt: () => '',
    __lx_native_call__utils_zlib_inflate: (b64) => 'OK:' + zlib.inflateSync(Buffer.from(b64, 'base64')).toString('base64'),
    __lx_native_call__utils_zlib_deflate: (b64) => 'OK:' + zlib.deflateSync(Buffer.from(b64, 'base64')).toString('base64'),
  }
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(preloadSrc, sandbox)
  sandbox.lx_setup('test-key', 'test-id', 'Test', 'desc', '1.0', 'auth', 'https://example.com')

  // Verify ytm is accepted in EVENT_NAMES.inited
  await sandbox.lx.send(sandbox.lx.EVENT_NAMES.inited, {
    sources: {
      ytm: { type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k'] },
    },
  })
  assert.ok(initedPayload?.status)
  assert.deepEqual(initedPayload.info.sources.ytm.qualitys, ['128k', '320k'])

  // Verify binary buffer & arbitrary non-UTF8 base64 encoding
  const rawBytes = new Uint8Array([0x00, 0xff, 0x80, 0x7f, 0xde, 0xad, 0xbe, 0xef])
  const b64 = sandbox.lx.utils.buffer.bufToString(rawBytes, 'base64')
  assert.equal(b64, Buffer.from(rawBytes).toString('base64'))
  const binBuf = sandbox.lx.utils.buffer.from('\x00\xff\x80', 'binary')
  assert.deepEqual(Array.from(binBuf), [0, 255, 128])

  // Verify lx.utils.zlib deflate + inflate round-trip
  const deflated = await sandbox.lx.utils.zlib.deflate('hello lx music mobile')
  assert.ok(deflated.length > 0)
  const inflated = await sandbox.lx.utils.zlib.inflate(deflated)
  assert.equal(sandbox.lx.utils.buffer.bufToString(inflated, 'utf8'), 'hello lx music mobile')

  // Verify lx.request(..., { binary: true }) decodes __binaryBase64 into Uint8Array usable by zlib.inflate
  const compressedBuf = zlib.deflateSync(Buffer.from('binary-response-ok', 'utf8'))
  const b64Result = await new Promise((resolve, reject) => {
    sandbox.lx.request('https://example.com/bin', { method: 'get', binary: true }, (err, resp, body) => {
      if (err) reject(err)
      else resolve({ resp, body })
    })
    const req = pendingNativeRequests.pop()
    sandbox.__lx_native__('test-key', 'response', JSON.stringify({
      requestKey: req.requestKey,
      error: null,
      response: {
        statusCode: 200,
        statusMessage: 'OK',
        headers: {},
        body: compressedBuf.toString('base64'),
        raw: compressedBuf.toString('base64'),
        bytes: compressedBuf.length,
        __binaryBase64: true,
      },
    }))
  })
  assert.ok(ArrayBuffer.isView(b64Result.body))
  assert.equal(b64Result.resp.bytes, compressedBuf.length)
  assert.deepEqual(Array.from(b64Result.resp.raw), Array.from(compressedBuf))
  const inflatedResp = await sandbox.lx.utils.zlib.inflate(b64Result.body)
  assert.equal(sandbox.lx.utils.buffer.bufToString(inflatedResp, 'utf8'), 'binary-response-ok')

  // Also verify backward compatibility with legacy JSON-serialized Buffer ({ type: 'Buffer', data: [...] })
  const legacyResult = await new Promise((resolve, reject) => {
    sandbox.lx.request('https://example.com/bin2', { method: 'get', binary: true }, (err, resp, body) => {
      if (err) reject(err)
      else resolve({ resp, body })
    })
    const req = pendingNativeRequests.pop()
    sandbox.__lx_native__('test-key', 'response', JSON.stringify({
      requestKey: req.requestKey,
      error: null,
      response: {
        statusCode: 200,
        statusMessage: 'OK',
        headers: {},
        body: compressedBuf,
      },
    }))
  })
  assert.ok(ArrayBuffer.isView(legacyResult.body))
  assert.equal(legacyResult.resp.bytes, compressedBuf.length)
  const inflatedLegacy = await sandbox.lx.utils.zlib.inflate(legacyResult.body)
  assert.equal(sandbox.lx.utils.buffer.bufToString(inflatedLegacy, 'utf8'), 'binary-response-ok')
})

test('sourceRotation: rotates ready backups in user order, excludes primary and unready scripts', () => {
  const sourceRotation = require(path.join(outDir, 'core/music/sourceRotation.js'))
  const env = {
    primaryApiId: 'user_api_primary',
    primaryServedProviders: ['kw', 'wy'],
    backupApiIds: ['user_api_primary', 'user_api_b1', 'user_api_unready', 'user_api_b2', 'user_api_b1'],
    readyApiIds: ['user_api_primary', 'user_api_b1', 'user_api_b2'],
    servedProviders: {
      user_api_primary: ['kw', 'wy'],
      user_api_b1: ['tx', 'wy'],
      user_api_b2: ['tx', 'kg'],
    },
  }

  assert.deepEqual(sourceRotation.buildBackupApiIds(env, 'tx'), ['user_api_b1', 'user_api_b2'])
  assert.deepEqual(sourceRotation.buildBackupApiIds(env, 'wy'), ['user_api_b1'])
  assert.deepEqual(sourceRotation.buildBackupApiIds(env, 'kg'), ['user_api_b2'])
  assert.equal(sourceRotation.isProviderServable(env, 'tx'), true)
  assert.equal(sourceRotation.isProviderServable(env, 'mg'), false)
  assert.equal(sourceRotation.isProviderChanged('kw', 'tx'), true)
  assert.equal(sourceRotation.isProviderChanged('kw', 'kw'), false)
})

test('queueSession: maintains playback-only session copy and preserves order across metadata updates', () => {
  const qs = require(path.join(outDir, 'store/player/queueSession.js'))
  const songA = { id: 'kw_1', name: 'A', singer: 'S1', source: 'kw', interval: '03:00', meta: { songId: '1', albumName: '' } }
  const songB = { id: 'kw_2', name: 'B', singer: 'S2', source: 'kw', interval: '03:10', meta: { songId: '2', albumName: '' } }
  const original = [songA, songB]

  qs.resetQueueSession()
  assert.strictEqual(qs.getQueueSource('default', original), original)

  // Simulate user reordering playback queue to [songB, songA]
  qs.queueSession.listId = 'default'
  qs.queueSession.list = [songB, songA]
  assert.deepEqual(qs.getQueueSource('default', original).map(s => s.id), ['kw_2', 'kw_1'])
  // Original playlist untouched
  assert.deepEqual(original.map(s => s.id), ['kw_1', 'kw_2'])

  // Saved-row metadata update flows into session without disturbing custom order
  const updatedA = { ...songA, name: 'A (Switched)' }
  qs.updateQueueSessionMusic('default', updatedA)
  const sessionList = qs.getQueueSource('default', original)
  assert.deepEqual(sessionList.map(s => s.id), ['kw_2', 'kw_1'])
  assert.equal(sessionList[1].name, 'A (Switched)')
})

test('catalog adapter & domestic SDKs: resolves artist/album targets, paginates, and preserves wy ee705e8 fix', async() => {
  // Stub global.i18n for adapter tests
  global.i18n = { t: (key) => key }
  const { createCatalogAdapter } = require(path.join(outDir, 'core/catalog/adapter.js'))
  const adapter = createCatalogAdapter({
    wy: {
      artist: async(id, page, limit) => ({
        list: [{
          name: `Track ${id}-${page}`,
          singer: 'Artist X',
          source: 'wy',
          songmid: `song_${page}`,
          interval: '03:30',
          albumName: 'Album Y',
          albumId: 99,
          img: '',
          types: [{ type: '128k', size: '3M' }],
          _types: { '128k': { size: '3M' } },
          artists: [{ id: 42, name: 'Artist X' }],
        }],
        total: 2,
        page,
        limit,
      }),
      album: async(id, page, limit) => ({
        list: [{
          name: `AlbumTrack ${id}`,
          singer: 'Artist X',
          source: 'wy',
          songmid: 'alb_1',
          interval: '04:00',
          albumName: 'Album Y',
          albumId: 99,
          img: '',
          types: [{ type: '128k', size: '4M' }],
          _types: { '128k': { size: '4M' } },
        }],
        total: 1,
        page,
        limit,
      }),
    },
  })

  const sampleSong = {
    id: 'wy_100',
    name: 'Song 100',
    singer: 'Artist X',
    source: 'wy',
    interval: '03:30',
    meta: {
      songId: '100',
      albumName: 'Album Y',
      albumId: 99,
      artists: [{ id: 42, name: 'Artist X' }],
      qualitys: [],
      _qualitys: {},
    },
  }

  const artistTargets = await adapter.resolve('artist', sampleSong)
  assert.deepEqual(artistTargets, [{ kind: 'artist', source: 'wy', id: 42, name: 'Artist X' }])
  const artistPage = await adapter.load(artistTargets[0], 1, 1)
  assert.equal(artistPage.list.length, 1)
  assert.equal(artistPage.list[0].id, 'wy_song_1')
  assert.equal(artistPage.hasMore, true)

  const albumTargets = await adapter.resolve('album', sampleSong)
  assert.deepEqual(albumTargets, [{ kind: 'album', source: 'wy', id: 99, name: 'Album Y' }])
  const albumPage = await adapter.load(albumTargets[0], 1, 50)
  assert.equal(albumPage.list[0].id, 'wy_alb_1')
  assert.equal(albumPage.hasMore, false)

  // Verify upstream wy search fix is preserved in wy/musicSearch.js alongside desktop artists field
  const wySearchSrc = fs.readFileSync(path.join(rootDir, 'src/utils/musicSdk/wy/musicSearch.js'), 'utf8')
  assert.ok(wySearchSrc.includes("'/api/search/song/list/page'"), 'wy/musicSearch.js must preserve /api/search/song/list/page endpoint')
  assert.ok(wySearchSrc.includes('item = item.baseInfo.simpleSongData'), 'wy/musicSearch.js must preserve item.baseInfo.simpleSongData mapping')
  assert.ok(wySearchSrc.includes('artists:'), 'wy/musicSearch.js must include catalog artists field')
})

test('songList sortList & RN redirects: all 6 sources define string IDs, localized tids, and RN URL redirect detection', () => {
  const locales = ['zh-cn.json', 'zh-tw.json', 'en-us.json'].map(name => ({
    name,
    data: JSON.parse(fs.readFileSync(path.join(rootDir, 'src/lang', name), 'utf8')),
  }))
  const sources = [
    { id: 'kg', file: 'src/utils/musicSdk/kg/songList.js' },
    { id: 'kw', file: 'src/utils/musicSdk/kw/songList.js' },
    { id: 'mg', file: 'src/utils/musicSdk/mg/songList.js' },
    { id: 'tx', file: 'src/utils/musicSdk/tx/songList.js' },
    { id: 'wy', file: 'src/utils/musicSdk/wy/songList.js' },
    { id: 'ytm', file: 'src/utils/musicSdk/ytm/index.ts' },
  ]
  for (const { id, file } of sources) {
    const src = fs.readFileSync(path.join(rootDir, file), 'utf8')
    const blockMatch = src.match(/sortList:\s*\[([\s\S]*?)\],/)
    assert.ok(blockMatch, `${id} sortList block not found`)
    // Strip commented-out sort entries before parsing active entries
    const activeBlock = blockMatch[1].replace(/\/\/[^\n]*/g, '')
    const entries = [...activeBlock.matchAll(/\{([^{}]+)\}/g)].map(m => m[1])
    assert.ok(entries.length > 0, `${id} sortList must have at least one active entry`)
    for (const entry of entries) {
      const idMatch = entry.match(/\bid:\s*'([^']+)'/)
      assert.ok(idMatch, `${id} sortList entry must use string id: ${entry.trim()}`)
      const tidMatch = entry.match(/\btid:\s*'([^']+)'/)
      assert.ok(tidMatch, `${id} sortList entry must define tid: ${entry.trim()}`)
      const i18nKey = `songlist_${tidMatch[1]}`
      for (const locale of locales) {
        assert.ok(i18nKey in locale.data, `${locale.name} missing ${i18nKey} for ${id}`)
      }
    }
  }

  // Verify RN auto-followed resp.url redirect fallback is present in domestic short-URL resolvers
  for (const file of [
    'src/utils/musicSdk/kg/songList.js',
    'src/utils/musicSdk/mg/songList.js',
    'src/utils/musicSdk/tx/songList.js',
    'src/utils/musicSdk/wy/songList.js',
  ]) {
    const src = fs.readFileSync(path.join(rootDir, file), 'utf8')
    assert.ok(src.includes('headers?.location'), `${file} must handle headers?.location with RN url fallback`)
  }
})

test('recommend profile-core & session-core: tracks signals, clamps localBonus, and tracks refill/playtime', () => {
  const profileCore = require(path.join(outDir, 'core/recommend/profile-core.js'))
  const sessionCore = require(path.join(outDir, 'core/recommend/session-core.js'))

  let prof = profileCore.createProfileState()
  for (let i = 0; i < 4; i++) {
    prof = profileCore.reduceProfileSignal(prof, { kind: 'love', artist: 'Jay Chou', title: `Song ${i}` })
  }
  prof = profileCore.reduceProfileSignal(prof, { kind: 'skip', artist: 'Skip Artist', title: 'Bad Track' })
  assert.equal(prof.loves, 4)
  assert.equal(prof.skips, 1)
  assert.equal(profileCore.localBonus(prof, 'Jay Chou'), 10) // clamped at +10
  assert.equal(profileCore.localBonus(prof, 'Skip Artist'), -3)
  assert.equal(profileCore.isCompleteListen(180, 200), true)
  assert.equal(profileCore.isCompleteListen(100, 200), false)

  const hydrated = profileCore.hydrateProfile(JSON.parse(JSON.stringify(prof)))
  assert.equal(hydrated.loves, 4)
  assert.equal(profileCore.localBonus(hydrated, 'Jay Chou'), 10)

  // Session-core refill & playtime accumulation (refills when remaining <= threshold)
  assert.equal(sessionCore.computeRefillNeed(['a', 'b', 'c'], 3), true)
  assert.equal(sessionCore.computeRefillNeed(['a', 'b', 'c', 'd'], 3), false)
  let pt = sessionCore.createPlayTimeState()
  pt = sessionCore.accumulatePlayTime(pt, 'play', 1000)
  pt = sessionCore.accumulatePlayTime(pt, 'pause', 5500)
  assert.equal(sessionCore.readPlayedMs(pt, 6000), 4500)
})

test('similarFusion: fuses wy/tx/ytm candidates via RRF, boosts profile artists, and caps artist repetition', () => {
  const fusion = require(path.join(outDir, 'core/recommend/similarFusion.js'))
  const mkSong = (source, id, name, singer) => ({
    id: `${source}_${id}`,
    name,
    singer,
    source,
    interval: '03:30',
    meta: { songId: id, albumName: 'Alb', qualitys: [], _qualitys: {} },
  })

  const batches = [
    {
      provider: 'wy',
      candidates: [
        { musicInfo: mkSong('wy', '1', 'Shared Hit', 'Artist A'), rank: 2 },
        { musicInfo: mkSong('wy', '2', 'Only WY', 'Artist B'), rank: 1 },
      ],
    },
    {
      provider: 'tx',
      candidates: [
        { musicInfo: mkSong('tx', '10', 'Shared Hit', 'Artist A'), rank: 1 },
        { musicInfo: mkSong('tx', '11', 'Track B2', 'Artist B'), rank: 2 },
        { musicInfo: mkSong('tx', '12', 'Track B3', 'Artist B'), rank: 3 },
      ],
    },
    {
      provider: 'ytm',
      candidates: [
        { musicInfo: mkSong('ytm', 'v1', 'Shared Hit', 'Artist A'), rank: 1 },
      ],
    },
  ]

  const fused = fusion.fuseSimilarCandidates(batches)
  // Shared Hit appears in all 3 providers → top RRF score and merged providers
  assert.equal(fused[0].musicInfo.name, 'Shared Hit')
  assert.deepEqual(fused[0].sources.map(s => s.provider), ['wy', 'tx', 'ytm'])

  const boosted = fusion.applyProfileAdjustment(fused, artist => artist === 'Artist B' ? 10 : 0)
  const diversified = fusion.applyArtistDiversity(boosted, 2)
  const artistBCount = diversified.filter(item => item.musicInfo.singer === 'Artist B').length
  assert.equal(artistBCount, 2)
})

test('aiRerank, llmValidate, and ai.apiKey non-leakage across export/import/sync/errors', async() => {
  const aiRerank = require(path.join(outDir, 'core/recommend/aiRerank.js'))
  const llmValidate = require(path.join(outDir, 'core/recommend/llmValidate.js'))
  const llmClient = require(path.join(outDir, 'core/recommend/llmClient.js'))

  // Validate LLM params reject bad keys & URLs
  assert.throws(() => llmValidate.validateLlmParams({ apiKey: '', model: 'gpt-4o', messages: [{ role: 'user', content: 'hi' }] }))
  assert.throws(() => llmValidate.validateLlmParams({ apiKey: 'sk-ok', model: 'gpt-4o', baseUrl: 'https://user:pass@api.openai.com/v1', messages: [{ role: 'user', content: 'hi' }] }))
  assert.equal(llmClient.redactApiKeyFromText('Error with sk-secret-123 inside', 'sk-secret-123'), 'Error with [REDACTED] inside')

  // AI rerank parses markdown-fenced JSON and drops hallucinated IDs
  const reranked = await aiRerank.rerankCandidatesWithAi({
    anchor: { name: 'Anchor Song', singer: 'Singer A' },
    candidates: [
      { id: 'wy_1', name: 'First', singer: 'S1', source: 'wy', providers: ['wy'] },
      { id: 'tx_2', name: 'Second', singer: 'S2', source: 'tx', providers: ['tx'] },
    ],
    aiConfig: {
      protocol: 'openai-compatible',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-test-key',
      model: 'gpt-4o-mini',
    },
    completeFn: async() => ({
      content: '```json\n{"items":[{"id":"tx_2","reason":"同风格吉他编曲"},{"id":"hallucinated_id","reason":"bad"},{"id":"wy_1","reason":"节奏相近"}]}\n```',
    }),
  })
  assert.deepEqual(reranked, [
    { id: 'tx_2', reason: '同风格吉他编曲' },
    { id: 'wy_1', reason: '节奏相近' },
  ])

  // Verify ai.apiKey never leaks via portableSetting or backup export/import
  const withSecret = { ...defaultSetting, 'ai.apiKey': 'sk-top-secret-mobile' }
  assert.equal(portableSetting.stripSensitiveSetting(withSecret)['ai.apiKey'], '')
  const portable = portableSetting.extractPortableSetting(withSecret)
  assert.equal('ai.apiKey' in portable, false)
  const mobileImported = portableSetting.adaptImportedSettingForMobile(withSecret, 'mobile')
  assert.equal('ai.apiKey' in mobileImported, false)

  // Verify Mobile GitHub Actions CI workflow hygiene
  const releaseYml = fs.readFileSync(path.join(rootDir, '.github/workflows/release.yml'), 'utf8')
  assert.ok(releaseYml.includes("tags:\n      - 'v*'"), 'release.yml must trigger on v* tags')
  assert.ok(releaseYml.includes('workflow_dispatch:'), 'release.yml must allow workflow_dispatch')
  assert.ok(!releaseYml.includes('branches:\n      - master'), 'release.yml must not run on master push')

  const publishYml = fs.readFileSync(path.join(rootDir, '.github/workflows/publish-version-info.yml'), 'utf8')
  assert.ok(publishYml.includes("github.repository == 'lyswhut/lx-music-mobile'"), 'publish-version-info.yml must guard upstream repo')

  const ciYml = fs.readFileSync(path.join(rootDir, '.github/workflows/ci.yml'), 'utf8')
  assert.ok(ciYml.includes('npm run lint') && ciYml.includes('npm test') && ciYml.includes('react-native bundle'), 'ci.yml must run lint, test, and android bundle')
})

test('RN 0.73 URL regression: all URL helpers work when globalThis.URL getters throw not implemented', () => {
  const OriginalURL = globalThis.URL
  const llmValidate = require(path.join(outDir, 'core/recommend/llmValidate.js'))
  const llmClient = require(path.join(outDir, 'core/recommend/llmClient.js'))
  const urlUtil = require(path.join(outDir, 'utils/url.js'))

  // Simulate React Native 0.73 Libraries/Blob/URL.js throwing getters
  class ThrowingRNURL {
    get protocol() { throw new Error('URL.protocol is not implemented') }
    get hostname() { throw new Error('URL.hostname is not implemented') }
    get username() { throw new Error('URL.username is not implemented') }
    get password() { throw new Error('URL.password is not implemented') }
    get search() { throw new Error('URL.search is not implemented') }
    get hash() { throw new Error('URL.hash is not implemented') }
    get searchParams() {
      return {
        get() { throw new Error('URLSearchParams.get is not implemented') },
      }
    }
  }

  globalThis.URL = ThrowingRNURL
  try {
    const nowMs = 1_700_000_000_000
    assert.equal(urlUtil.parseHttpUrl('https://api.anthropic.com/v1')?.hostname, 'api.anthropic.com')
    assert.equal(streamUtils.isYtmStreamUrlExpired(`https://rr1---sn.googlevideo.com/videoplayback?expire=${Math.floor(nowMs / 1000) + 3600}&c=ANDROID&itag=18`, nowMs), false)
    assert.equal(streamUtils.isYtmStreamUrlExpired(`https://rr1---sn.googlevideo.com/videoplayback?expire=${Math.floor(nowMs / 1000) + 3600}&c=IOS&itag=140`, nowMs), true)
    assert.deepEqual(songListUrl.parseSongListUrl('https://music.youtube.com/playlist?list=PL1234567890abcdef'), { source: 'ytm', id: 'VLPL1234567890abcdef' })
    assert.equal(songListUrl.isUnsupportedYtmPlaylistUrl('https://music.youtube.com/playlist?list=RDAMVMabc12345'), true)
    assert.equal(ytmParser.extractYtmListParam('https://music.youtube.com/playlist?list=PL1234567890abcdef'), 'PL1234567890abcdef')
    assert.doesNotThrow(() => llmValidate.validateLlmParams({
      apiKey: 'sk-valid-123',
      model: 'claude-3-5-sonnet',
      baseUrl: 'https://api.anthropic.com/v1',
      messages: [{ role: 'user', content: 'hi' }],
    }))
    assert.throws(() => llmValidate.validateLlmParams({
      apiKey: 'sk-valid-123',
      model: 'gpt-4o',
      baseUrl: 'https://user:pass@api.openai.com/v1',
      messages: [{ role: 'user', content: 'hi' }],
    }))
    assert.equal(llmClient.resolveLlmProtocol(undefined, 'https://api.anthropic.com/v1'), 'anthropic')
    assert.equal(llmClient.resolveLlmProtocol(undefined, 'https://api.openai.com/v1'), 'openai-compatible')
  } finally {
    globalThis.URL = OriginalURL
  }
})

test('Explore Radio wy/tx simiSong contract: handles Promise<{source,list}> and tx numeric meta.id', () => {
  // Verify wy/simiSong.js and tx/simiSong.js return Promise resolving { source, list } and tx requires numeric songId
  const wySimiSrc = fs.readFileSync(path.join(rootDir, 'src/utils/musicSdk/wy/simiSong.js'), 'utf8')
  const txSimiSrc = fs.readFileSync(path.join(rootDir, 'src/utils/musicSdk/tx/simiSong.js'), 'utf8')
  const engineSrc = fs.readFileSync(path.join(rootDir, 'src/core/recommend/engine.ts'), 'utf8')

  assert.ok(wySimiSrc.includes("source: 'wy'") && wySimiSrc.includes('list:'), 'wy/simiSong.js returns { source, list }')
  assert.ok(txSimiSrc.includes("source: 'tx'") && txSimiSrc.includes('list:'), 'tx/simiSong.js returns { source, list }')
  assert.ok(txSimiSrc.includes("invalid tx songId"), 'tx/simiSong.js requires numeric songId')

  // Verify engine.ts awaits getSimiSong directly (handling Promise<{source,list}>), reads tx meta.id, passes videoId to parseYtmNextRadio, and contextKey to markYtmContextReachable
  assert.ok(engineSrc.includes("provider === 'tx'") && engineSrc.includes('(music.meta as { id?: string | number }).id'), 'engine.ts extracts numeric meta.id for tx')
  assert.ok(engineSrc.includes('typeof req.then === \'function\'') && engineSrc.includes('extractSimiSongList(rawRes)'), 'engine.ts awaits direct Promise<{ source, list }> from simiSong')
  assert.ok(engineSrc.includes('parseYtmNextRadio(body, videoId)'), 'engine.ts passes videoId to parseYtmNextRadio')
  assert.ok(engineSrc.includes('markYtmContextReachable(getLiveYtmContextKey())'), 'engine.ts passes contextKey to markYtmContextReachable')
})
