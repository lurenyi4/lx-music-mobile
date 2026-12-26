import ChoosePath, { type ChoosePathType } from '@/components/common/ChoosePath'
import { LXM_FILE_EXT_RXP } from '@/config/constant'
import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { handleExportAllData, handleExportList, handleExportSetting, handleImportList } from './actions'

export interface SelectInfo {
  action: 'import' | 'export' | 'exportSetting' | 'exportAll'
}
const initSelectInfo = {}

export interface ListImportExportType {
  import: () => void
  export: () => void
  exportSetting: () => void
  exportAll: () => void
}

export default forwardRef<ListImportExportType, {}>((props, ref) => {
  const [visible, setVisible] = useState(false)
  const choosePathRef = useRef<ChoosePathType>(null)
  const selectInfoRef = useRef<SelectInfo>((initSelectInfo as SelectInfo))

  const showChooser = (action: SelectInfo['action'], title: string, dirOnly: boolean) => {
    selectInfoRef.current.action = action
    const open = () => {
      choosePathRef.current?.show({
        title,
        dirOnly,
        filter: LXM_FILE_EXT_RXP,
      })
    }
    if (visible) open()
    else {
      setVisible(true)
      requestAnimationFrame(open)
    }
  }

  useImperativeHandle(ref, () => ({
    import() {
      showChooser('import', global.i18n.t('list_import_part_desc'), false)
    },
    export() {
      showChooser('export', global.i18n.t('list_export_part_desc'), true)
    },
    exportSetting() {
      showChooser('exportSetting', global.i18n.t('setting_backup_part_export_setting_desc'), true)
    },
    exportAll() {
      showChooser('exportAll', global.i18n.t('setting_backup_all_export_desc'), true)
    },
  }))


  const onConfirmPath = (path: string) => {
    switch (selectInfoRef.current.action) {
      case 'import':
        handleImportList(path)
        break
      case 'export':
        handleExportList(path)
        break
      case 'exportSetting':
        handleExportSetting(path)
        break
      case 'exportAll':
        handleExportAllData(path)
        break
    }
  }

  return (
    visible
      ? <ChoosePath ref={choosePathRef} onConfirm={onConfirmPath} />
      : null
  )
})
