import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { FlatList, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import Badge from '@/components/common/Badge'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import musicSdk from '@/utils/musicSdk'
import { openCatalogTarget } from '@/core/catalog'
import { type CatalogKind } from '@/core/catalog/types'
import { createStyle } from '@/utils/tools'
import settingState from '@/store/setting/state'

interface CatalogSearchItem {
  id: string
  name: string
  subtitle: string
  source: LX.OnlineSource
}

export interface CatalogListType {
  loadList: (text: string, source: LX.OnlineSource | 'all') => void
}

const CATALOG_ARTIST_SOURCES: LX.OnlineSource[] = ['kw', 'kg', 'tx', 'wy', 'ytm']
const CATALOG_ALBUM_SOURCES: LX.OnlineSource[] = ['kw', 'kg', 'tx', 'wy', 'mg', 'ytm']

const searchOneSource = async(
  kind: CatalogKind,
  source: LX.OnlineSource,
  keyword: string,
): Promise<CatalogSearchItem[]> => {
  if (kind === 'artist' && source === 'mg') return []
  if (source === 'ytm' && !settingState.setting['recommend.ytm.enable']) return []
  const sdk = musicSdk[source] as any
  const moduleApi = kind === 'artist' ? sdk?.singer : sdk?.album
  if (typeof moduleApi?.search !== 'function') return []
  try {
    const res = await moduleApi.search(keyword, 1, 20)
    const rawList: any[] = Array.isArray(res?.list) ? res.list : []
    return rawList
      .map(item => {
        const id = String(item?.id ?? item?.mid ?? item?.singerMid ?? item?.albumMid ?? item?.albumId ?? '').trim()
        const name = String(item?.name ?? item?.title ?? '').trim()
        if (!id || !name) return null
        const subtitle = kind === 'artist'
          ? String(item?.desc ?? (item?.musicCount != null ? `${String(item.musicCount)} songs` : '')).trim()
          : String(item?.singer ?? item?.artist ?? item?.publishTime ?? '').trim()
        return {
          id,
          name,
          subtitle,
          source,
        }
      })
      .filter((item): item is CatalogSearchItem => item !== null)
  } catch {
    return []
  }
}

export default forwardRef<CatalogListType, { kind: CatalogKind }>(({ kind }, ref) => {
  const theme = useTheme()
  const t = useI18n()
  const [list, setList] = useState<CatalogSearchItem[]>([])
  const [loading, setLoading] = useState(false)
  const seqRef = useRef(0)

  useImperativeHandle(ref, () => ({
    loadList(text, source) {
      const keyword = text.trim()
      if (!keyword) {
        setList([])
        return
      }
      const seq = ++seqRef.current
      setLoading(true)
      const targets: LX.OnlineSource[] = source === 'all'
        ? (kind === 'artist' ? CATALOG_ARTIST_SOURCES : CATALOG_ALBUM_SOURCES)
        : [source]
      void Promise.all(targets.map(async src => searchOneSource(kind, src, keyword)))
        .then(groups => {
          if (seq !== seqRef.current) return
          const merged: CatalogSearchItem[] = []
          const seen = new Set<string>()
          for (const group of groups) {
            for (const item of group) {
              const key = `${item.source}__${item.id}`
              if (seen.has(key)) continue
              seen.add(key)
              merged.push(item)
            }
          }
          setList(merged)
        })
        .finally(() => {
          if (seq === seqRef.current) setLoading(false)
        })
    },
  }), [kind])

  if (loading && !list.length) {
    return (
      <View style={styles.centerBox}>
        <Text size={13} color={theme['c-font-label']}>{t('list_loading')}</Text>
      </View>
    )
  }

  if (!list.length) {
    return (
      <View style={styles.centerBox}>
        <Text size={13} color={theme['c-font-label']}>{t('no_item')}</Text>
      </View>
    )
  }

  return (
    <FlatList
      style={styles.list}
      data={list}
      keyExtractor={item => `${item.source}__${item.id}`}
      renderItem={({ item }) => (
        <TouchableOpacity
          style={styles.row}
          onPress={() => {
            openCatalogTarget({
              kind,
              source: item.source,
              id: item.id,
              name: item.name,
            })
          }}
        >
          <View style={styles.rowMain}>
            <Text numberOfLines={1} size={14} color={theme['c-font']}>{item.name}</Text>
            <View style={styles.rowMeta}>
              <Badge>{item.source.toUpperCase()}</Badge>
              {
                item.subtitle ? (
                  <Text numberOfLines={1} size={11} color={theme['c-500']} style={styles.subText}>{item.subtitle}</Text>
                ) : null
              }
            </View>
          </View>
        </TouchableOpacity>
      )}
    />
  )
})

const styles = createStyle({
  list: {
    flex: 1,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
  row: {
    paddingHorizontal: 15,
    paddingVertical: 10,
  },
  rowMain: {
    gap: 3,
  },
  rowMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  subText: {
    flexShrink: 1,
  },
})
