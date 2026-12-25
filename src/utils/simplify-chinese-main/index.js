// const { simplified, traditional } = require('./chinese')
import stMap from './chinese'

// const stMap = {}
// const tsMap = new Map()

// simplified.split('').forEach((char, index) => {
//   stMap[char] = traditional[index]
//   // stMap.set(char, traditional[index])
//   // tsMap.set(traditional[index], char)
// })
// console.log(JSON.stringify(stMap))
let tsMap = null
function getTsMap() {
  if (tsMap) return tsMap
  tsMap = new Map()
  for (const [s, t] of Object.entries(stMap)) {
    if (!tsMap.has(t)) tsMap.set(t, s)
  }
  return tsMap
}

function simplify(source) {
  if (!source) return ''
  const map = getTsMap()
  let result = []
  for (const char of source) {
    result.push(map.get(char) || char)
  }
  return result.join('')
}

function tranditionalize(source) {
  let result = []
  for (const char of source) {
    result.push(stMap[char] || char)
  }
  return result.join('')
}

export {
  simplify,
  tranditionalize,
}
