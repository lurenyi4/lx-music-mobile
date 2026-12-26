import { useCallback } from 'react'
import Text from '@/components/common/Text'
import { View, TouchableOpacity, ScrollView } from 'react-native'
import { confirmDialog, createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { useUserApiList, useUserApiStatusMap, state as userApiState } from '@/store/userApi'
import { useSettingValue } from '@/store/setting/hook'
import { removeUserApi, setUserApiAllowShowUpdateAlert } from '@/core/userApi'
import { BorderRadius } from '@/theme'
import CheckBox from '@/components/common/CheckBox'
import { Icon } from '@/components/common/Icon'
import settingState from '@/store/setting/state'
import apiSourceInfo from '@/utils/musicSdk/api-source-info'
import { setApiSource, setApiSourceBackups } from '@/core/apiSource'

const formatVersionName = (version: string) => {
  return /^\d/.test(version) ? `v${version}` : version
}
const ListItem = ({
  item,
  activeId,
  backupIndex,
  backupTotal,
  runtimeStatus,
  onRemove,
  onChangeAllowShowUpdateAlert,
  onToggleBackup,
  onMoveBackup,
}: {
  item: LX.UserApi.UserApiInfo
  activeId: string
  backupIndex: number
  backupTotal: number
  runtimeStatus?: { status: boolean, message?: string }
  onRemove: (id: string, name: string) => void
  onChangeAllowShowUpdateAlert: (id: string, enabled: boolean) => void
  onToggleBackup: (id: string, enabled: boolean) => void
  onMoveBackup: (id: string, delta: -1 | 1) => void
}) => {
  const theme = useTheme()
  const t = useI18n()
  const isPrimary = activeId == item.id
  const isBackup = backupIndex >= 0
  const changeAllowShowUpdateAlert = (check: boolean) => {
    onChangeAllowShowUpdateAlert(item.id, check)
  }
  const handleToggleBackup = (check: boolean) => {
    onToggleBackup(item.id, check)
  }
  const handleRemove = () => {
    onRemove(item.id, item.name)
  }

  let statusTag = ''
  if (isBackup && runtimeStatus) {
    if (runtimeStatus.status) statusTag = `[#${backupIndex + 1} ${t('setting_basic_source_status_success')}]`
    else if (runtimeStatus.message == 'initing') statusTag = `[#${backupIndex + 1} ${t('setting_basic_source_status_initing')}]`
    else statusTag = `[#${backupIndex + 1} ${t('setting_basic_source_status_failed')}]`
  }

  return (
    <View style={{ ...styles.listItem, backgroundColor: isPrimary ? theme['c-primary-background-active'] : 'transparent' }}>
      <View style={styles.listItemLeft}>
        <Text size={14}>
          {item.name}
          {
            item.version ? (
              <Text size={12} color={theme['c-font-label']}>{ '   ' + formatVersionName(item.version) }</Text>
            ) : null
          }
          {
            item.author ? (
              <Text size={12} color={theme['c-font-label']}>{ '   ' + item.author }</Text>
            ) : null
          }
          {
            statusTag ? (
              <Text size={12} color={theme['c-primary-font']}>{ '  ' + statusTag }</Text>
            ) : null
          }
        </Text>
        {
          item.description ? (
            <Text size={12} color={theme['c-font-label']}>{item.description}</Text>
          ) : null
        }
        <CheckBox check={item.allowShowUpdateAlert} label={t('user_api_allow_show_update_alert')} onChange={changeAllowShowUpdateAlert} size={0.86} />
        {
          !isPrimary ? (
            <View style={styles.backupRow}>
              <CheckBox check={isBackup} label={t('user_api_backup_enable')} onChange={handleToggleBackup} size={0.86} />
              {
                isBackup && backupTotal > 1 ? (
                  <View style={styles.orderBtns}>
                    <TouchableOpacity
                      style={styles.orderBtn}
                      disabled={backupIndex <= 0}
                      onPress={() => { onMoveBackup(item.id, -1) }}
                    >
                      <Text size={12} color={backupIndex <= 0 ? theme['c-300'] : theme['c-primary-font']}>↑</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.orderBtn}
                      disabled={backupIndex >= backupTotal - 1}
                      onPress={() => { onMoveBackup(item.id, 1) }}
                    >
                      <Text size={12} color={backupIndex >= backupTotal - 1 ? theme['c-300'] : theme['c-primary-font']}>↓</Text>
                    </TouchableOpacity>
                  </View>
                ) : null
              }
            </View>
          ) : null
        }
      </View>
      <View style={styles.listItemRight}>
        <TouchableOpacity style={styles.btn} onPress={handleRemove}>
          <Icon name="close" color={theme['c-button-font']} />
        </TouchableOpacity>
      </View>
    </View>
  )
}

export interface UserApiEditModalProps {
  onSave: (rules: string) => void
}
export interface UserApiEditModalType {
  show: (rules: string) => void
}


export default () => {
  const userApiList = useUserApiList()
  const statusMap = useUserApiStatusMap()
  const apiSource = useSettingValue('common.apiSource')
  const apiSourceBackups = useSettingValue('common.apiSourceBackups')
  const theme = useTheme()
  const t = useI18n()

  const handleRemove = useCallback(async(id: string, name: string) => {
    const confirm = await confirmDialog({
      message: global.i18n.t('user_api_remove_tip', { name }),
      cancelButtonText: global.i18n.t('cancel_button_text_2'),
      confirmButtonText: global.i18n.t('confirm_button_text'),
      bgClose: false,
    })
    if (!confirm) return
    void removeUserApi([id]).finally(() => {
      const nextBackups = settingState.setting['common.apiSourceBackups'].filter(item => item !== id)
      if (nextBackups.length !== settingState.setting['common.apiSourceBackups'].length) {
        setApiSourceBackups(nextBackups)
      }
      if (settingState.setting['common.apiSource'] == id) {
        let backApiId = apiSourceInfo.find(api => !api.disabled)?.id
        if (!backApiId) backApiId = userApiState.list[0]?.id
        setApiSource(backApiId ?? '')
      }
    })
  }, [])
  const handleChangeAllowShowUpdateAlert = useCallback((id: string, enabled: boolean) => {
    void setUserApiAllowShowUpdateAlert(id, enabled)
  }, [])
  const handleToggleBackup = useCallback((id: string, enabled: boolean) => {
    const current = settingState.setting['common.apiSourceBackups']
    const next = enabled
      ? [...current.filter(item => item !== id), id]
      : current.filter(item => item !== id)
    setApiSourceBackups(next)
  }, [])
  const handleMoveBackup = useCallback((id: string, delta: -1 | 1) => {
    const current = [...settingState.setting['common.apiSourceBackups']]
    const idx = current.indexOf(id)
    const targetIdx = idx + delta
    if (idx < 0 || targetIdx < 0 || targetIdx >= current.length) return
    const [item] = current.splice(idx, 1)
    current.splice(targetIdx, 0, item)
    setApiSourceBackups(current)
  }, [])

  return (
    <ScrollView style={styles.scrollView} keyboardShouldPersistTaps={'always'}>
      <View onStartShouldSetResponder={() => true}>
        {
          userApiList.length
            ? userApiList.map((item) => {
              return (
              <ListItem
                key={item.id}
                item={item}
                activeId={apiSource}
                backupIndex={apiSourceBackups.indexOf(item.id)}
                backupTotal={apiSourceBackups.length}
                runtimeStatus={statusMap[item.id]}
                onRemove={handleRemove}
                onChangeAllowShowUpdateAlert={handleChangeAllowShowUpdateAlert}
                onToggleBackup={handleToggleBackup}
                onMoveBackup={handleMoveBackup}
              />
              )
            })
            : <Text style={styles.tipText} color={theme['c-font-label']}>{t('user_api_empty')}</Text>
        }
      </View>
    </ScrollView>
  )
}


const styles = createStyle({
  scrollView: {
    paddingHorizontal: 7,
    flexGrow: 0,
  },
  list: {
    paddingBottom: 15,
    flexDirection: 'column',
  },
  listItem: {
    padding: 10,
    borderRadius: BorderRadius.normal,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  listItemLeft: {
    paddingRight: 10,
    flex: 1,
    gap: 2,
  },
  backupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  orderBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  orderBtn: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  listItemRight: {
    flex: 0,
  },
  btn: {
    padding: 10,
  },
  tipText: {
    textAlign: 'center',
    marginTop: 25,
    marginBottom: 15,
  },
})


