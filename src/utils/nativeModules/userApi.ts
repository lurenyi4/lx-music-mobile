import { NativeEventEmitter, NativeModules } from 'react-native'

const { UserApiModule } = NativeModules

let primaryApiId: string | null = null
const scriptInfoMap = new Map<string, LX.UserApi.UserApiInfo>()

export const loadScriptById = (info: LX.UserApi.UserApiInfo & { script: string }) => {
  scriptInfoMap.set(info.id, info)
  const payload = {
    id: info.id,
    name: info.name,
    description: info.description,
    version: info.version ?? '',
    author: info.author ?? '',
    homepage: info.homepage ?? '',
    script: info.script,
  }
  if (typeof UserApiModule.loadScriptById === 'function') {
    UserApiModule.loadScriptById(info.id, payload)
  } else {
    primaryApiId = info.id
    UserApiModule.loadScript(payload)
  }
}

export const loadScript = (info: LX.UserApi.UserApiInfo & { script: string }) => {
  primaryApiId = info.id
  scriptInfoMap.set(info.id, info)
  UserApiModule.loadScript({
    id: info.id,
    name: info.name,
    description: info.description,
    version: info.version ?? '',
    author: info.author ?? '',
    homepage: info.homepage ?? '',
    script: info.script,
  })
}

export interface SendResponseParams {
  requestKey: string
  error: string | null
  response: {
    statusCode: number
    statusMessage: string
    headers: Record<string, string>
    body: any
  } | null
}
export interface SendActions {
  request: LX.UserApi.UserApiRequestParams
  response: SendResponseParams
}
export const sendActionById = <T extends keyof SendActions>(apiId: string, action: T, data: SendActions[T]) => {
  if (typeof UserApiModule.sendActionById === 'function') {
    UserApiModule.sendActionById(apiId, action, JSON.stringify(data))
  } else {
    UserApiModule.sendAction(action, JSON.stringify(data))
  }
}

export const sendAction = <T extends keyof SendActions>(action: T, data: SendActions[T]) => {
  if (primaryApiId) {
    sendActionById(primaryApiId, action, data)
  } else {
    UserApiModule.sendAction(action, JSON.stringify(data))
  }
}

export interface InitParams {
  status: boolean
  errorMessage: string
  info: LX.UserApi.UserApiInfo
}

export interface ResponseParams {
  status: boolean
  errorMessage?: string
  requestKey: string
  result: any
}
export interface UpdateInfoParams {
  name: string
  log: string
  updateUrl: string
}
export interface RequestParams {
  requestKey: string
  url: string
  options: {
    method: string
    data: any
    timeout: number
    headers: any
    binary: boolean
  }
}
export type CancelRequestParams = string

export interface Actions {
  init: InitParams
  request: RequestParams
  cancelRequest: CancelRequestParams
  response: ResponseParams
  showUpdateAlert: UpdateInfoParams
  log: string
}
export type ActionsEvent = { [K in keyof Actions]: { apiId?: string, action: K, data: Actions[K] } }[keyof Actions]

export const onScriptAction = (handler: (event: ActionsEvent) => void): () => void => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
  const eventEmitter = new NativeEventEmitter(UserApiModule)
  const eventListener = eventEmitter.addListener('api-action', event => {
    const apiId: string | undefined = typeof event.apiId === 'string' && event.apiId ? event.apiId : (primaryApiId ?? undefined)
    if (event.data) event.data = JSON.parse(event.data as string)
    const knownInfo = apiId ? scriptInfoMap.get(apiId) : undefined
    if (event.action == 'init') {
      if (event.data.info) event.data.info = { ...knownInfo, ...event.data.info }
      else event.data.info = knownInfo ? { ...knownInfo } : null
    } else if (event.action == 'showUpdateAlert') {
      if (!knownInfo?.allowShowUpdateAlert) return
    }
    const payload: ActionsEvent = Object.assign({}, event, { apiId })
    handler(payload)
  })

  return () => {
    eventListener.remove()
  }
}

export const destroyById = (apiId: string) => {
  scriptInfoMap.delete(apiId)
  if (primaryApiId === apiId) primaryApiId = null
  if (typeof UserApiModule.destroyById === 'function') {
    UserApiModule.destroyById(apiId)
  } else {
    UserApiModule.destroy()
  }
}

export const destroyAll = () => {
  scriptInfoMap.clear()
  primaryApiId = null
  if (typeof UserApiModule.destroyAll === 'function') {
    UserApiModule.destroyAll()
  } else {
    UserApiModule.destroy()
  }
}

export const destroy = () => {
  destroyAll()
}
