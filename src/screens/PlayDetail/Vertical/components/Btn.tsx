import { TouchableOpacity, type TouchableOpacityProps } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { createStyle } from '@/utils/tools'
import { scaleSizeH } from '@/utils/pixelRatio'
import { HEADER_HEIGHT as _HEADER_HEIGHT } from '@/config/constant'

export const HEADER_HEIGHT = scaleSizeH(_HEADER_HEIGHT)
const BTN_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 }

export default ({ icon, color, onPress, accessibilityLabel, accessibilityState }: {
  icon: string
  color?: string
  onPress: () => void
  accessibilityLabel?: string
  accessibilityState?: TouchableOpacityProps['accessibilityState']
}) => {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={{ ...styles.button, width: HEADER_HEIGHT, minHeight: HEADER_HEIGHT }}
      hitSlop={BTN_HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={accessibilityState}
    >
      <Icon name={icon} color={color} size={18} />
    </TouchableOpacity>
  )
}

const styles = createStyle({
  button: {
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'stretch',
    flex: 0,
  },
})
