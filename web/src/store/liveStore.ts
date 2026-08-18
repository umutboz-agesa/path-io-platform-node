import { create } from 'zustand'
import type { LiveEvent } from '../types/api'

const MAX_EVENTS = 200

interface LiveStore {
  events: LiveEvent[]
  subscribedAppId: string | null
  connected: boolean
  addEvent: (event: LiveEvent) => void
  setConnected: (v: boolean) => void
  setSubscribedApp: (id: string | null) => void
  clearEvents: () => void
}

export const useLiveStore = create<LiveStore>((set) => ({
  events: [],
  subscribedAppId: null,
  connected: false,

  addEvent: (event) =>
    set((s) => ({
      events: [event, ...s.events].slice(0, MAX_EVENTS),
    })),

  setConnected: (connected) => set({ connected }),
  setSubscribedApp: (subscribedAppId) => set({ subscribedAppId, events: [] }),
  clearEvents: () => set({ events: [] }),
}))
