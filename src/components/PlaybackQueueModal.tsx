import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { FlatList, TouchableOpacity, View } from 'react-native'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import Text from '@/components/common/Text'
import Badge from '@/components/common/Badge'
import Button from '@/components/common/Button'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { usePlayMusicInfo } from '@/store/player/hook'
import { useQueueSessionRev } from '@/store/player/queueSession'
import { useSettingValue } from '@/store/setting/hook'
import {
  clearPlaybackQueue,
  enqueuePlaybackEntry,
  getPlaybackQueue,
  isPlaybackQueueAnchor,
  movePlaybackEntry,
  playPlaybackEntry,
  removePlaybackEntry,
  type PlaybackQueueEntry,
} from '@/core/player/queue'
import { getPreferredMusicInfo, useManualVersionRev } from '@/core/music/version'
import { createStyle } from '@/utils/tools'
import { BorderRadius } from '@/theme'

export interface PlaybackQueueModalType {
  show: () => void
}

const getDisplayMusic = (entry: LX.Player.PlayMusicInfo['musicInfo']) => {
  const original = 'progress' in entry ? entry.metadata.musicInfo : entry
  return {
    original,
    preferred: getPreferredMusicInfo(original),
  }
}

export default forwardRef<PlaybackQueueModalType, {}>((_props, ref) => {
  const dialogRef = useRef<DialogType>(null)
  const theme = useTheme()
  const t = useI18n()
  const [visible, setVisible] = useState(false)
  const [entries, setEntries] = useState<PlaybackQueueEntry[]>([])
  const [isRandom, setIsRandom] = useState(false)
  const playMusicInfo = usePlayMusicInfo()
  const queueRev = useQueueSessionRev()
  const togglePlayMethod = useSettingValue('player.togglePlayMethod')
  useManualVersionRev()

  const refresh = useCallback(() => {
    void getPlaybackQueue().then(res => {
      setEntries(res.entries)
      setIsRandom(res.random)
    })
  }, [])

  useImperativeHandle(ref, () => ({
    show() {
      setVisible(true)
      refresh()
      requestAnimationFrame(() => {
        dialogRef.current?.setVisible(true)
      })
    },
  }), [refresh])

  useEffect(() => {
    if (!visible) return
    refresh()
  }, [visible, queueRev, playMusicInfo.musicInfo, playMusicInfo.listId, togglePlayMethod, refresh])

  const currentInfo = playMusicInfo.musicInfo ? getDisplayMusic(playMusicInfo.musicInfo) : null

  const renderItem = ({ item, index }: { item: PlaybackQueueEntry, index: number }) => {
    const { original, preferred } = getDisplayMusic(item.musicInfo)
    const isPending = Boolean(item.pendingEntry)
    const isAnchor = isPlaybackQueueAnchor(item)
    const canMoveUp = index > 0 && !isAnchor && !isPlaybackQueueAnchor(entries[index - 1])
    const canMoveDown = index < entries.length - 1 && !isAnchor && !isPlaybackQueueAnchor(entries[index + 1])

    return (
      <View style={styles.row}>
        <TouchableOpacity
          style={styles.rowMain}
          onPress={() => {
            playPlaybackEntry(item)
          }}
        >
          <Text numberOfLines={1} size={14} color={theme['c-font']}>{original.name}</Text>
          <View style={styles.rowMeta}>
            {isPending ? <Badge type="secondary">{t('playback_queue_next_tag')}</Badge> : null}
            <Badge>{preferred.source.toUpperCase()}</Badge>
            <Text numberOfLines={1} size={11} color={theme['c-500']} style={styles.singerText}>{original.singer}</Text>
          </View>
        </TouchableOpacity>
        <View style={styles.rowActions}>
          {
            index > 0 ? (
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => { enqueuePlaybackEntry(item, true) }}
              >
                <Text size={12} color={theme['c-primary-font']}>{t('playback_queue_play_next_short')}</Text>
              </TouchableOpacity>
            ) : null
          }
          <TouchableOpacity
            style={styles.actionBtn}
            disabled={!canMoveUp}
            onPress={() => { if (canMoveUp) movePlaybackEntry(item, entries[index - 1]) }}
          >
            <Text size={13} color={canMoveUp ? theme['c-font'] : theme['c-300']}>↑</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionBtn}
            disabled={!canMoveDown}
            onPress={() => { if (canMoveDown) movePlaybackEntry(item, entries[index + 1]) }}
          >
            <Text size={13} color={canMoveDown ? theme['c-font'] : theme['c-300']}>↓</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => { removePlaybackEntry(item) }}
          >
            <Icon name="close" size={12} color={theme['c-350']} />
          </TouchableOpacity>
        </View>
      </View>
    )
  }

  return visible ? (
    <Dialog ref={dialogRef} onHide={() => { setVisible(false) }}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text size={16} color={theme['c-font']}>
            {t('playback_queue_title')} ({entries.length})
          </Text>
          {
            entries.length || currentInfo ? (
              <Button
                style={{ ...styles.clearBtn, backgroundColor: theme['c-button-background'] }}
                onPress={() => {
                  clearPlaybackQueue()
                  dialogRef.current?.setVisible(false)
                }}
              >
                <Text size={12} color={theme['c-button-font']}>{t('playback_queue_clear')}</Text>
              </Button>
            ) : null
          }
        </View>
        {
          currentInfo ? (
            <View style={{ ...styles.currentBox, backgroundColor: theme['c-primary-background-active'] }}>
              <Text size={11} color={theme['c-primary-font']}>{t('playback_queue_now_playing')}</Text>
              <Text numberOfLines={1} size={14} color={theme['c-font']}>
                {currentInfo.original.name} - {currentInfo.original.singer}
              </Text>
            </View>
          ) : null
        }
        {
          isRandom ? (
            <Text size={11} color={theme['c-font-label']} style={styles.tipText}>{t('playback_queue_random_tip')}</Text>
          ) : null
        }
        {
          entries.length ? (
            <FlatList
              style={styles.list}
              data={entries}
              keyExtractor={(item, idx) => `${item.musicInfo.id}_${item.pendingEntry ? 'p' : 's'}_${idx}`}
              renderItem={renderItem}
            />
          ) : (
            <View style={styles.emptyBox}>
              <Text size={13} color={theme['c-font-label']}>{t('playback_queue_empty')}</Text>
            </View>
          )
        }
      </View>
    </Dialog>
  ) : null
})

const styles = createStyle({
  container: {
    maxHeight: 460,
    minHeight: 260,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  clearBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.normal,
  },
  currentBox: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: BorderRadius.normal,
    marginBottom: 8,
    gap: 2,
  },
  tipText: {
    marginBottom: 6,
  },
  list: {
    flexGrow: 0,
    maxHeight: 340,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  rowMain: {
    flex: 1,
    paddingRight: 8,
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
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  actionBtn: {
    paddingHorizontal: 6,
    paddingVertical: 6,
  },
  emptyBox: {
    paddingVertical: 32,
    alignItems: 'center',
  },
})
