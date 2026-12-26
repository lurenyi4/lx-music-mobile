import { useEffect, useRef } from 'react'
import { FlatList, TouchableOpacity, View } from 'react-native'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import Text from '@/components/common/Text'
import Badge from '@/components/common/Badge'
import Button from '@/components/common/Button'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import {
  catalogActions,
  playCatalogAll,
  playCatalogAt,
  retryCatalogAction,
  useCatalogState,
} from '@/core/catalog'
import { createStyle } from '@/utils/tools'
import { BorderRadius } from '@/theme'

export default () => {
  const state = useCatalogState()
  const dialogRef = useRef<DialogType>(null)
  const theme = useTheme()
  const t = useI18n()

  useEffect(() => {
    if (state.show) {
      requestAnimationFrame(() => {
        dialogRef.current?.setVisible(true)
      })
    } else {
      dialogRef.current?.setVisible(false)
    }
  }, [state.show])

  if (!state.show) return null

  return (
    <Dialog ref={dialogRef} onHide={() => { catalogActions.close() }}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title} numberOfLines={2} size={15} color={theme['c-font']}>
            {state.title}
          </Text>
          {
            state.list.length ? (
              <Button
                style={{ ...styles.actionBtn, backgroundColor: theme['c-button-background'] }}
                onPress={() => { void playCatalogAll() }}
              >
                <Text size={12} color={theme['c-button-font']}>{t('catalog__play_all')}</Text>
              </Button>
            ) : null
          }
        </View>
        {
          state.targets.length > 1 ? (
            <View style={styles.targetRow}>
              {state.targets.map(target => {
                const active = state.target?.id === target.id && state.target?.source === target.source
                return (
                  <TouchableOpacity
                    key={`${target.source}_${target.id}`}
                    style={{
                      ...styles.targetChip,
                      backgroundColor: active ? theme['c-primary-background-active'] : theme['c-button-background'],
                    }}
                    onPress={() => { void catalogActions.select(target) }}
                  >
                    <Text size={12} color={active ? theme['c-primary-font-active'] : theme['c-button-font']}>
                      {target.name}
                    </Text>
                  </TouchableOpacity>
                )
              })}
            </View>
          ) : null
        }
        {
          state.error ? (
            <View style={styles.statusBox}>
              <Text size={13} color={theme['c-font-label']}>{state.error}</Text>
              <Button
                style={{ ...styles.actionBtn, backgroundColor: theme['c-button-background'] }}
                onPress={() => { void retryCatalogAction() }}
              >
                <Text size={12} color={theme['c-button-font']}>{t('list_error')}</Text>
              </Button>
            </View>
          ) : null
        }
        {
          state.list.length ? (
            <FlatList
              style={styles.list}
              data={state.list}
              keyExtractor={(item) => item.id}
              onEndReached={() => {
                if (state.hasMore && !state.loading) void catalogActions.loadMore()
              }}
              onEndReachedThreshold={0.4}
              renderItem={({ item, index }) => (
                <TouchableOpacity
                  style={styles.row}
                  onPress={() => { void playCatalogAt(index) }}
                >
                  <Text style={styles.indexText} size={12} color={theme['c-300']}>{index + 1}</Text>
                  <View style={styles.rowMain}>
                    <Text numberOfLines={1} size={14} color={theme['c-font']}>{item.name}</Text>
                    <View style={styles.rowMeta}>
                      <Badge>{item.source.toUpperCase()}</Badge>
                      <Text numberOfLines={1} size={11} color={theme['c-500']} style={styles.singerText}>
                        {item.singer}{item.meta.albumName ? ` · ${item.meta.albumName}` : ''}
                      </Text>
                    </View>
                  </View>
                  {
                    item.interval ? (
                      <Text size={12} color={theme['c-300']}>{item.interval}</Text>
                    ) : null
                  }
                </TouchableOpacity>
              )}
              ListFooterComponent={
                state.loading ? (
                  <View style={styles.footerBox}>
                    <Text size={12} color={theme['c-font-label']}>{t('list_loading')}</Text>
                  </View>
                ) : state.hasMore ? (
                  <TouchableOpacity style={styles.footerBox} onPress={() => { void catalogActions.loadMore() }}>
                    <Text size={12} color={theme['c-primary-font']}>{t('catalog__load_more')}</Text>
                  </TouchableOpacity>
                ) : null
              }
            />
          ) : state.loading ? (
            <View style={styles.statusBox}>
              <Text size={13} color={theme['c-font-label']}>{t('list_loading')}</Text>
            </View>
          ) : !state.error ? (
            <View style={styles.statusBox}>
              <Text size={13} color={theme['c-font-label']}>{t('no_item')}</Text>
            </View>
          ) : null
        }
      </View>
    </Dialog>
  )
}

const styles = createStyle({
  container: {
    maxHeight: 480,
    minHeight: 260,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  title: {
    flex: 1,
  },
  actionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BorderRadius.normal,
  },
  targetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 8,
  },
  targetChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.normal,
  },
  statusBox: {
    paddingVertical: 20,
    alignItems: 'center',
    gap: 10,
  },
  list: {
    flexGrow: 0,
    maxHeight: 360,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    gap: 8,
  },
  indexText: {
    width: 24,
    textAlign: 'center',
  },
  rowMain: {
    flex: 1,
    gap: 2,
  },
  rowMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  singerText: {
    flexShrink: 1,
  },
  footerBox: {
    paddingVertical: 12,
    alignItems: 'center',
  },
})
