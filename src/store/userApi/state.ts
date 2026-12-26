
export type UserApiRuntimeHandler = Partial<Record<LX.Source, {
  getMusicUrl?: (songInfo: any, type: LX.Quality) => { canceleFn: () => void, promise: Promise<{ type: LX.Quality, url: string }> }
  getLyric?: (songInfo: any) => { canceleFn: () => void, promise: Promise<any> }
  getPic?: (songInfo: any) => { canceleFn: () => void, promise: Promise<any> }
}>>

interface InitState {
  list: LX.UserApi.UserApiInfo[]
  status: {
    status: boolean
    message?: string
  }
  statusMap: Record<string, { status: boolean, message?: string }>
  qualityLists: Record<string, LX.QualityList>
  apisById: Record<string, UserApiRuntimeHandler>
  apis: Partial<LX.UserApi.UserApiSources>
}
const state: InitState = {
  list: [],
  status: {
    status: false,
    message: 'initing',
  },
  statusMap: {},
  qualityLists: {},
  apisById: {},
  apis: {},
}


export {
  state,
}
