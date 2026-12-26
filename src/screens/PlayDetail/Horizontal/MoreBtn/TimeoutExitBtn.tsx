import { memo, useRef } from 'react'
import TimeoutExitEditModal, { type TimeoutExitEditModalType, useTimeInfo } from '@/components/TimeoutExitEditModal'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import Btn from './Btn'


export default memo(() => {
  const theme = useTheme()
  const t = useI18n()
  const modalRef = useRef<TimeoutExitEditModalType>(null)

  const timeInfo = useTimeInfo()

  const handleShow = () => {
    modalRef.current?.show()
  }

  return (
    <>
      <Btn
        icon="music_time"
        color={timeInfo.active ? theme['c-primary-dark-500'] : theme['c-font-label']}
        onPress={handleShow}
        accessibilityLabel={t('timeout_exit_tip_off')}
        accessibilityState={{ selected: timeInfo.active }}
      />
      <TimeoutExitEditModal ref={modalRef} timeInfo={timeInfo} />
    </>
  )
})
