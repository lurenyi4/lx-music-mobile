import { useRef } from 'react'
import { createStyle } from '@/utils/tools'
import { TouchableOpacity, View } from 'react-native'
import PlayModeBtn from './PlayModeBtn'
import MusicAddBtn from './MusicAddBtn'
import DesktopLyricBtn from './DesktopLyricBtn'
import CommentBtn from './CommentBtn'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import PlaybackQueueModal, { type PlaybackQueueModalType } from '@/components/PlaybackQueueModal'

export default () => {
  const theme = useTheme()
  const queueModalRef = useRef<PlaybackQueueModalType>(null)
  return (
    <View style={styles.container}>
      <DesktopLyricBtn />
      <MusicAddBtn />
      <PlayModeBtn />
      <CommentBtn />
      <TouchableOpacity style={styles.btn} activeOpacity={0.5} onPress={() => queueModalRef.current?.show()}>
        <Icon name="list-order" color={theme['c-550']} size={20} />
      </TouchableOpacity>
      <PlaybackQueueModal ref={queueModalRef} />
    </View>
  )
}


const styles = createStyle({
  container: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  btn: {
    padding: 6,
  },
})
