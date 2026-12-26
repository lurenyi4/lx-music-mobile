import { StyleSheet, TouchableOpacity, View } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
// import { useIsPlay } from '@/store/player/hook'
import { playNext, playPrev, togglePlay } from '@/core/player/player'
// import { scaleSizeW } from '@/utils/pixelRatio'
import { useIsPlay } from '@/store/player/hook'
import { useLayout } from '@/utils/hooks'
import { marginLeft } from '../constant'
import { BTN_WIDTH } from '../MoreBtn/Btn'
import { useI18n } from '@/lang'

// const WIDTH = scaleSizeW(48)
const BTN_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 }
const PLAY_BTN_SCALE = 1.22

const PrevBtn = ({ size }: { size: number }) => {
  const theme = useTheme()
  const t = useI18n()
  const handlePlayPrev = () => {
    void playPrev()
  }
  return (
    <TouchableOpacity
      style={{ ...styles.cotrolBtn, width: size, height: size }}
      activeOpacity={0.5}
      onPress={handlePlayPrev}
      hitSlop={BTN_HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={t('play_prev')}
    >
      <Icon name='prevMusic' color={theme['c-button-font']} rawSize={size * 0.7} />
    </TouchableOpacity>
  )
}
const NextBtn = ({ size }: { size: number }) => {
  const theme = useTheme()
  const t = useI18n()
  const handlePlayNext = () => {
    void playNext()
  }
  return (
    <TouchableOpacity
      style={{ ...styles.cotrolBtn, width: size, height: size }}
      activeOpacity={0.5}
      onPress={handlePlayNext}
      hitSlop={BTN_HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={t('play_next')}
    >
      <Icon name='nextMusic' color={theme['c-button-font']} rawSize={size * 0.7} />
    </TouchableOpacity>
  )
}

const TogglePlayBtn = ({ size, btnSize }: { size: number, btnSize: number }) => {
  const theme = useTheme()
  const isPlay = useIsPlay()
  const t = useI18n()
  return (
    <TouchableOpacity
      style={{
        ...styles.cotrolBtn,
        width: btnSize,
        height: btnSize,
        borderRadius: btnSize / 2,
        backgroundColor: theme['c-button-background'],
      }}
      activeOpacity={0.6}
      onPress={togglePlay}
      hitSlop={BTN_HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={t(isPlay ? 'pause' : 'play')}
    >
      <Icon name={isPlay ? 'pause' : 'play'} color={theme['c-primary-dark-500']} rawSize={size * 0.76} />
    </TouchableOpacity>
  )
}

const MIN_SIZE = BTN_WIDTH * 1.1
export default () => {
  const { onLayout, height, width } = useLayout()
  const maxSizeByHeight = height > 0 ? height / PLAY_BTN_SCALE : Infinity
  const rawSize = Math.max(
    Math.min((height * 0.65) / PLAY_BTN_SCALE, (width - marginLeft) * 0.52 * 0.3) * global.lx.fontSize,
    MIN_SIZE,
  )
  const size = Math.min(rawSize, maxSizeByHeight)
  const playBtnSize = height > 0
    ? Math.min(Math.round(size * PLAY_BTN_SCALE), Math.floor(height))
    : Math.round(size * PLAY_BTN_SCALE)
  return (
    <View style={{ ...styles.content, gap: size * 0.5 }} onLayout={onLayout}>
      <PrevBtn size={size} />
      <TogglePlayBtn size={size} btnSize={playBtnSize} />
      <NextBtn size={size} />
    </View>
  )
}


const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'row',
    // paddingVertical: 8,
    gap: 22,
    // backgroundColor: 'rgba(0,0,0,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cotrolBtn: {
    justifyContent: 'center',
    alignItems: 'center',

    // backgroundColor: '#ccc',
    shadowOpacity: 1,
    textShadowRadius: 1,
    // marginLeft: 10,
  },
})
