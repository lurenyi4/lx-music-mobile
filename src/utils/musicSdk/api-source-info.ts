// Support qualitys: 128k 320k flac wav

const sources: Array<{
  id: string
  name: string
  disabled: boolean
  supportQualitys: Partial<Record<LX.OnlineSource, LX.Quality[]>>
}> = [
  {
    id: 'ytm_builtin',
    name: 'YouTube Music（内置直连）',
    disabled: false,
    supportQualitys: {
      ytm: ['128k', '320k'],
    },
  },
]

export default sources
