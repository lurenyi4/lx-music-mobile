import { type InitParams, onScriptAction, sendActionById, type ResponseParams, type UpdateInfoParams, type RequestParams } from '@/utils/nativeModules/userApi'
import { log, setUserApiList, setUserApiRuntimeSources, setUserApiRuntimeStatus, setUserApiStatus } from '@/core/userApi'
import { clearBackupInitTimer } from '@/core/apiSource'
import settingState from '@/store/setting/state'
import { type UserApiRuntimeHandler } from '@/store/userApi'
import BackgroundTimer from 'react-native-background-timer'
import { fetchData } from './request'
import { getUserApiList } from '@/utils/data'
import { confirmDialog, openUrl, tipDialog } from '@/utils/tools'


export default async(setting: LX.AppSetting) => {
  const userApiRequestMap = new Map<string, { apiId: string, resolve: (value: ResponseParams['result']) => void, reject: (error: Error) => void, timeout: number }>()
  const scriptRequestMap = new Map<string, { request: Promise<any>, abort: () => void }>()

  const cancelRequest = (requestKey: string, _message: string) => {
    const target = scriptRequestMap.get(requestKey)
    if (!target) return
    scriptRequestMap.delete(requestKey)
    target.abort()
  }
  const sendScriptRequest = (apiId: string, requestKey: string, url: string, options: RequestParams['options']) => {
    let req = fetchData(url, options)
    req.request.then(response => {
      sendActionById(apiId, 'response', {
        error: null,
        requestKey,
        response,
      })
    }).catch(err => {
      sendActionById(apiId, 'response', {
        error: err.message,
        requestKey,
        response: null,
      })
    }).finally(() => {
      scriptRequestMap.delete(requestKey)
    })
    scriptRequestMap.set(requestKey, req)
  }
  const sendUserApiRequest = async(apiId: string, data: LX.UserApi.UserApiRequestParams) => {
    const requestPromise = new Promise<ResponseParams['result']>((resolve, reject) => {
      userApiRequestMap.set(data.requestKey, {
        apiId,
        resolve,
        reject,
        timeout: BackgroundTimer.setTimeout(() => {
          const target = userApiRequestMap.get(data.requestKey)
          if (!target) return
          userApiRequestMap.delete(data.requestKey)
          target.reject(new Error('request timeout'))
        }, 20_000),
      })
      sendActionById(apiId, 'request', data)
    })
    return requestPromise
  }
  const handleUserApiResponse = ({ status, result, requestKey, errorMessage }: ResponseParams) => {
    const target = userApiRequestMap.get(requestKey)
    if (!target) return
    userApiRequestMap.delete(requestKey)
    BackgroundTimer.clearTimeout(target.timeout)
    if (status) target.resolve(result)
    else target.reject(new Error(errorMessage ?? 'failed'))
  }
  const buildApiHandlers = (apiId: string, info: LX.UserApi.UserApiInfo): { apis: UserApiRuntimeHandler, qualitys: LX.QualityList } => {
    let apis: any = {}
    let qualitys: LX.QualityList = {}
    if (!info.sources) return { apis, qualitys }
    for (const [source, { actions, type, qualitys: sourceQualitys }] of Object.entries(info.sources)) {
      if (type != 'music') continue
      apis[source as LX.Source] = {}
      for (const action of actions) {
        switch (action) {
          case 'musicUrl':
            apis[source].getMusicUrl = (songInfo: LX.Music.MusicInfo, quality: LX.Quality) => {
              const requestKey = `request__${apiId}__${Math.random().toString().substring(2)}`
              return {
                canceleFn() {
                  const pending = userApiRequestMap.get(requestKey)
                  if (pending) {
                    userApiRequestMap.delete(requestKey)
                    BackgroundTimer.clearTimeout(pending.timeout)
                    pending.reject(new Error('cancel request'))
                  }
                },
                promise: sendUserApiRequest(apiId, {
                  requestKey,
                  data: {
                    source,
                    action: 'musicUrl',
                    info: {
                      type: quality,
                      musicInfo: songInfo,
                    },
                  },
                  // eslint-disable-next-line @typescript-eslint/promise-function-async
                }).then(res => {
                  return { type: quality, url: res.data.url }
                }).catch(err => {
                  console.log(err.message)
                  throw err
                }),
              }
            }
            break
          case 'lyric':
            apis[source].getLyric = (songInfo: LX.Music.MusicInfo) => {
              const requestKey = `request__${apiId}__${Math.random().toString().substring(2)}`
              return {
                canceleFn() {},
                promise: sendUserApiRequest(apiId, {
                  requestKey,
                  data: {
                    source,
                    action: 'lyric',
                    info: {
                      type,
                      musicInfo: songInfo,
                    },
                  },
                  // eslint-disable-next-line @typescript-eslint/promise-function-async
                }).then(res => res.data).catch(async err => {
                  console.log(err.message)
                  return Promise.reject(err)
                }),
              }
            }
            break
          case 'pic':
            apis[source].getPic = (songInfo: LX.Music.MusicInfo) => {
              const requestKey = `request__${apiId}__${Math.random().toString().substring(2)}`
              return {
                canceleFn() {},
                promise: sendUserApiRequest(apiId, {
                  requestKey,
                  data: {
                    source,
                    action: 'pic',
                    info: {
                      type,
                      musicInfo: songInfo,
                    },
                  },
                  // eslint-disable-next-line @typescript-eslint/promise-function-async
                }).then(res => res.data).catch(async err => {
                  console.log(err.message)
                  return Promise.reject(err)
                }),
              }
            }
            break
          default:
            break
        }
      }
      qualitys[source as LX.Source] = sourceQualitys
    }
    return { apis, qualitys }
  }
  const handleStateChange = (eventApiId: string | undefined, { status, errorMessage, info }: InitParams) => {
    const apiId = eventApiId ?? info?.id ?? settingState.setting['common.apiSource']
    const isPrimary = apiId === settingState.setting['common.apiSource']
    const isBackup = settingState.setting['common.apiSourceBackups'].includes(apiId)
    if (!isPrimary && !isBackup) return

    clearBackupInitTimer(apiId)
    setUserApiRuntimeStatus(apiId, status, errorMessage)
    if (isPrimary) setUserApiStatus(status, errorMessage)

    if (status && info?.sources) {
      const { apis, qualitys } = buildApiHandlers(apiId, info)
      setUserApiRuntimeSources(apiId, qualitys, apis)
      if (isPrimary) {
        global.lx.qualityList = qualitys
        global.lx.apis = apis as any
      }
      global.state_event.apiSourceUpdated(settingState.setting['common.apiSource'])
    } else if (!status && isPrimary && errorMessage) {
      void tipDialog({
        message: `${global.i18n.t('user_api__init_failed_alert', { name: info?.name ?? apiId })}\n${errorMessage}`,
        btnText: global.i18n.t('ok'),
      })
    }

    if (isPrimary && !global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](status)
  }
  const showUpdateAlert = ({ name, log, updateUrl }: UpdateInfoParams) => {
    if (updateUrl) {
      void confirmDialog({
        message: `${global.i18n.t('user_api_update_alert', { name })}\n${log}`,
        confirmButtonText: global.i18n.t('user_api_update_alert_open_url'),
        cancelButtonText: global.i18n.t('close'),
      }).then(confirm => {
        if (!confirm) return
        setTimeout(() => {
          void openUrl(updateUrl)
        }, 300)
      })
    } else {
      void tipDialog({
        message: `${global.i18n.t('user_api_update_alert', { name })}\n${log}`,
        btnText: global.i18n.t('ok'),
      })
    }
  }

  onScriptAction((event) => {
    const apiId = event.apiId ?? settingState.setting['common.apiSource']
    switch (event.action) {
      case 'init':
        if ((event as unknown as { errorMessage?: string }).errorMessage) event.data.errorMessage = (event as unknown as { errorMessage: string }).errorMessage
        handleStateChange(event.apiId, event.data)
        break
      case 'response':
        handleUserApiResponse(event.data)
        break
      case 'request':
        sendScriptRequest(apiId, event.data.requestKey, event.data.url, event.data.options)
        break
      case 'cancelRequest':
        cancelRequest(event.data, 'request canceled')
        break
      case 'showUpdateAlert':
        showUpdateAlert(event.data)
        break
      case 'log':
        switch ((event as unknown as { type: keyof typeof log }).type) {
          case 'log':
          case 'info':
            log.info((event as unknown as { log: string }).log)
            break
          case 'error':
            log.error((event as unknown as { log: string }).log)
            break
          case 'warn':
            log.warn((event as unknown as { log: string }).log)
            break
          default:
            break
        }
        break
      default:
        break
    }
  })

  setUserApiList(await getUserApiList())
}
