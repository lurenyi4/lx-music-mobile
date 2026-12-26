import { memo, useEffect } from 'react'
import { FlatList, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import Badge from '@/components/common/Badge'
import Button from '@/components/common/Button'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { exploreActions, useExploreState, type ExploreTrackItem } from '@/core/recommend/engine'
import { useRecommendProfile } from '@/core/recommend/profile'
import { createStyle, toast } from '@/utils/tools'
import { BorderRadius } from '@/theme'

export default memo(() => {
  const theme = useTheme()
  const t = useI18n()
  const state = useExploreState()
  const profile = useRecommendProfile()

  useEffect(() => {
    if (!state.anchor && !state.tracks.length && !state.loading) {
      void exploreActions.startFromAnchor()
    }
  }, [state.anchor, state.tracks.length, state.loading])

  const renderTrack = ({ item, index }: { item: ExploreTrackItem, index: number }) => (
    <View style={styles.row}>
      <TouchableOpacity
        style={styles.rowMain}
        onPress={() => { void exploreActions.playAt(index) }}
      >
        <Text numberOfLines={1} size={14} color={theme['c-font']}>{item.musicInfo.name}</Text>
        <View style={styles.rowMeta}>
          <Badge>{item.musicInfo.source.toUpperCase()}</Badge>
          <Text numberOfLines={1} size={11} color={theme['c-500']} style={styles.singerText}>
            {item.musicInfo.singer}
          </Text>
          {
            item.reason ? (
              <Text numberOfLines={1} size={11} color={theme['c-primary-font']} style={styles.reasonText}>
                · {item.reason}
              </Text>
            ) : null
          }
        </View>
      </TouchableOpacity>
      <View style={styles.rowActions}>
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() => {
            exploreActions.enqueueNext(item)
            toast(t('explore__enqueued_tip'))
          }}
        >
          <Text size={13} color={theme['c-primary-font']}>+</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() => {
            void exploreActions.favorite(item).then(() => {
              toast(t('list_edit_action_tip_add_success'))
            })
          }}
        >
          <Text size={13} color={theme['c-primary-font']}>♥</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() => { void exploreActions.startFromAnchor(item.musicInfo) }}
        >
          <Text size={13} color={theme['c-font-label']}>↻</Text>
        </TouchableOpacity>
      </View>
    </View>
  )

  return (
    <View style={styles.container}>
      <View style={{ ...styles.anchorCard, backgroundColor: theme['c-primary-background-active'] }}>
        <View style={styles.anchorHeader}>
          <Text size={12} color={theme['c-primary-font']}>
            {t('explore__title')} · {state.planMode === 'ai' ? t('explore__mode_ai') : t('explore__mode_platform')}
          </Text>
          <Text size={11} color={theme['c-font-label']}>
            {t('explore__profile_stats', { loves: profile.loves, completes: profile.completes })}
          </Text>
        </View>
        {
          state.anchor ? (
            <Text numberOfLines={1} size={15} color={theme['c-font']}>
              {t('explore__anchor_prefix')}{state.anchor.name} - {state.anchor.singer}
            </Text>
          ) : (
            <Text size={13} color={theme['c-font-label']}>{t('explore__no_anchor_tip')}</Text>
          )
        }
        <View style={styles.controlsRow}>
          {
            state.tracks.length ? (
              <Button
                style={{ ...styles.ctrlBtn, backgroundColor: theme['c-button-background'] }}
                onPress={() => { void exploreActions.playAll() }}
              >
                <Text size={12} color={theme['c-button-font']}>{t('catalog__play_all')}</Text>
              </Button>
            ) : null
          }
          <Button
            style={{ ...styles.ctrlBtn, backgroundColor: theme['c-button-background'] }}
            onPress={() => { void exploreActions.refresh() }}
          >
            <Text size={12} color={theme['c-button-font']}>{t('explore__refresh')}</Text>
          </Button>
          <Button
            style={{ ...styles.ctrlBtn, backgroundColor: theme['c-button-background'] }}
            onPress={() => { void exploreActions.reAnchorFromCurrent() }}
          >
            <Text size={12} color={theme['c-button-font']}>{t('explore__reanchor_current')}</Text>
          </Button>
        </View>
      </View>

      {
        state.loading ? (
          <View style={styles.centerBox}>
            <Text size={13} color={theme['c-font-label']}>{t('list_loading')}</Text>
          </View>
        ) : state.tracks.length ? (
          <FlatList
            style={styles.list}
            data={state.tracks}
            keyExtractor={item => item.id}
            renderItem={renderTrack}
          />
        ) : (
          <View style={styles.centerBox}>
            <Text size={13} color={theme['c-font-label']}>{state.error || t('explore__empty_tip')}</Text>
          </View>
        )
      }
    </View>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
    paddingHorizontal: 12,
    paddingTop: 10,
  },
  anchorCard: {
    padding: 12,
    borderRadius: BorderRadius.normal,
    gap: 6,
    marginBottom: 8,
  },
  anchorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  controlsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  ctrlBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BorderRadius.normal,
  },
  list: {
    flex: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    paddingHorizontal: 4,
  },
  rowMain: {
    flex: 1,
    paddingRight: 8,
    gap: 3,
  },
  rowMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  singerText: {
    flexShrink: 1,
  },
  reasonText: {
    flexShrink: 1,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconBtn: {
    paddingHorizontal: 7,
    paddingVertical: 6,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
})
