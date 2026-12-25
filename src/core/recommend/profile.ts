import { useEffect, useState } from 'react'
import { getRecommendProfile, saveRecommendProfile } from '@/utils/data'
import {
  createProfileState,
  hydrateProfile,
  localBonus,
  reduceProfileSignal,
  type ProfileSignal,
  type ProfileState,
} from './profile-core'

let profileState: ProfileState = createProfileState()
let hydrated = false
let initPromise: Promise<ProfileState> | null = null
const listeners = new Set<(state: ProfileState) => void>()

const emitProfileChanged = () => {
  for (const fn of listeners) fn(profileState)
}

export const initRecommendProfile = async(): Promise<ProfileState> => {
  if (hydrated) return profileState
  if (initPromise) return initPromise
  initPromise = (async() => {
    try {
      const raw = await getRecommendProfile()
      profileState = hydrateProfile(raw)
    } catch (err) {
      console.warn('[recommendProfile] hydrate failed, falling back to empty profile', err)
      profileState = createProfileState()
    }
    hydrated = true
    emitProfileChanged()
    return profileState
  })()
  return initPromise
}

export const getRecommendProfileState = (): ProfileState => profileState

export const getProfileArtistBonus = (artist: string | null | undefined): number => {
  return localBonus(profileState, artist)
}

export const recordProfileSignal = async(signal: ProfileSignal): Promise<ProfileState> => {
  if (!hydrated) await initRecommendProfile()
  const next = reduceProfileSignal(profileState, signal)
  if (next === profileState) return profileState
  profileState = next
  emitProfileChanged()
  try {
    await saveRecommendProfile(profileState)
  } catch (err) {
    console.warn('[recommendProfile] save failed', err)
  }
  return profileState
}

export const clearRecommendProfile = async(): Promise<ProfileState> => {
  profileState = createProfileState()
  hydrated = true
  emitProfileChanged()
  try {
    await saveRecommendProfile(profileState)
  } catch (err) {
    console.warn('[recommendProfile] clear failed', err)
  }
  return profileState
}

export const useRecommendProfile = (): ProfileState => {
  const [value, setValue] = useState(profileState)
  useEffect(() => {
    const handler = (next: ProfileState) => {
      setValue(next)
    }
    listeners.add(handler)
    return () => {
      listeners.delete(handler)
    }
  }, [])
  return value
}
