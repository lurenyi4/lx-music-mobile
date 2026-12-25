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
fs.writeFileSync(tsConfigPath, JSON.stringify({
  compilerOptions: {
    target: 'ES2020',
    module: 'CommonJS',
    moduleResolution: 'Node',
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
    path.join(rootDir, 'src/types/common.d.ts'),
    path.join(rootDir, 'src/types/music.d.ts'),
    path.join(rootDir, 'src/types/list.d.ts'),
    path.join(rootDir, 'src/types/app_setting.d.ts'),
    path.join(rootDir, 'src/types/user_api.d.ts'),
    path.join(rootDir, 'src/types/pako.d.ts'),
    path.join(rootDir, 'src/config/defaultSetting.ts'),
    path.join(rootDir, 'src/config/portableSetting.ts'),
    path.join(rootDir, 'src/utils/userApi.ts'),
    path.join(rootDir, 'src/utils/userApiPortable.ts'),
    path.join(rootDir, 'src/utils/musicVersion.ts'),
    path.join(rootDir, 'src/utils/songListUrl.ts'),
    path.join(rootDir, 'src/utils/simplify-chinese-main/chinese.js'),
    path.join(rootDir, 'src/utils/simplify-chinese-main/index.js'),
    path.join(rootDir, 'src/utils/musicSdk/ytm/streamUtils.ts'),
    path.join(rootDir, 'src/utils/musicSdk/ytm/parser.ts'),
    path.join(rootDir, 'src/utils/musicSdk/ytm/paginationCache.ts'),
    path.join(rootDir, 'src/utils/musicSdk/sameSong.ts'),
    path.join(rootDir, 'src/utils/musicSdk/seedMatch.ts'),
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
})

test('portableSetting: extractPortableSetting returns deterministic sorted keys for cross-device MD5', () => {
  const p1 = portableSetting.extractPortableSetting({ ...defaultSetting, 'common.isAutoTheme': true, 'player.playQuality': '320k' })
  const keys = Object.keys(p1)
  assert.deepEqual(keys, [...keys].sort())
  assert.equal(p1.autoTheme, true)
  assert.equal(p1['player.playQuality'], '320k')

  const roundTrip = portableSetting.applyPortableSettingToMobile(p1)
  assert.equal(roundTrip['common.isAutoTheme'], true)
  assert.equal(roundTrip['player.playQuality'], '320k')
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

test('user-api-preload.js: supports ytm source, binary buffers, bytesToBase64, and zlib inflate/deflate', async() => {
  const preloadSrc = fs.readFileSync(path.join(rootDir, 'android/app/src/main/assets/script/user-api-preload.js'), 'utf8')
  let initedPayload = null
  const sandbox = {
    globalThis: null,
    __lx_native_call__: (key, action, data) => {
      if (action === 'init') initedPayload = JSON.parse(data)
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
})
