import { TouchableOpacity, type TouchableOpacityProps } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { scaleSizeW } from '@/utils/pixelRatio'

export const BTN_WIDTH = scaleSizeW(36)
export const BTN_ICON_SIZE = 24
const BTN_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 }

export default ({ icon, color, onPress, onLongPress, accessibilityLabel, accessibilityState }: {
  icon: string
  color?: string
  onPress: () => void
  onLongPress?: () => void
  accessibilityLabel?: string
  accessibilityState?: TouchableOpacityProps['accessibilityState']
}) => {
  const theme = useTheme()
  return (
    <TouchableOpacity
      style={{ ...styles.cotrolBtn, width: BTN_WIDTH, height: BTN_WIDTH }}
      activeOpacity={0.5}
      onPress={onPress}
      onLongPress={onLongPress}
      hitSlop={BTN_HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={accessibilityState}
    >
      <Icon name={icon} color={color ?? theme['c-font-label']} size={BTN_ICON_SIZE} />
    </TouchableOpacity>
  )
}

const styles = createStyle({
  cotrolBtn: {
    marginLeft: 5,
    justifyContent: 'center',
    alignItems: 'center',

    // backgroundColor: '#ccc',
    shadowOpacity: 1,
    textShadowRadius: 1,
  },
})
