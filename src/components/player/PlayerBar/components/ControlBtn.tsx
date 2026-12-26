import { TouchableOpacity } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { useIsPlay } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { playNext, playPrev, togglePlay } from '@/core/player/player'
import { createStyle } from '@/utils/tools'
import { useHorizontalMode } from '@/utils/hooks'

import { useI18n } from '@/lang'

const BTN_SIZE = 24
const BTN_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 }
const handlePlayPrev = () => {
  void playPrev()
}
const handlePlayNext = () => {
  void playNext()
}

const PlayPrevBtn = () => {
  const theme = useTheme()
  const t = useI18n()

  return (
    <TouchableOpacity
      style={styles.cotrolBtn}
      activeOpacity={0.5}
      onPress={handlePlayPrev}
      hitSlop={BTN_HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={t('play_prev')}
    >
      <Icon name='prevMusic' color={theme['c-button-font']} size={BTN_SIZE} />
    </TouchableOpacity>
  )
}

const PlayNextBtn = () => {
  const theme = useTheme()
  const t = useI18n()

  return (
    <TouchableOpacity
      style={styles.cotrolBtn}
      activeOpacity={0.5}
      onPress={handlePlayNext}
      hitSlop={BTN_HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={t('play_next')}
    >
      <Icon name='nextMusic' color={theme['c-button-font']} size={BTN_SIZE} />
    </TouchableOpacity>
  )
}

const TogglePlayBtn = () => {
  const isPlay = useIsPlay()
  const theme = useTheme()
  const t = useI18n()

  return (
    <TouchableOpacity
      style={styles.cotrolBtn}
      activeOpacity={0.5}
      onPress={togglePlay}
      hitSlop={BTN_HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={t(isPlay ? 'pause' : 'play')}
    >
      <Icon name={isPlay ? 'pause' : 'play'} color={theme['c-button-font']} size={BTN_SIZE} />
    </TouchableOpacity>
  )
}

export default () => {
  const isHorizontalMode = useHorizontalMode()
  return (
    <>
      {/* <TouchableOpacity activeOpacity={0.5} onPress={toggleNextPlayMode}>
        <Text style={{ ...styles.cotrolBtn }}>
          <Icon name={playModeIcon} style={{ color: theme.secondary10 }} size={18} />
        </Text>
      </TouchableOpacity>
    */}
      {/* {btnPrev} */}
      { isHorizontalMode ? <PlayPrevBtn /> : null }
      <TogglePlayBtn />
      <PlayNextBtn />
    </>
  )
}


const styles = createStyle({
  cotrolBtn: {
    width: 48,
    height: 48,
    justifyContent: 'center',
    alignItems: 'center',

    // backgroundColor: '#ccc',
    shadowOpacity: 1,
    textShadowRadius: 1,
  },
})
