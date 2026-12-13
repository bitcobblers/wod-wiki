/**
 * fabAlignment — the "Actions button position" preference: which thumb zone
 * the mobile floating actions dock (search FAB + page primary + overflow)
 * anchors to. Right (default) suits right-handed use; Left mirrors it for
 * left-handed use.
 *
 * Module-level value + localStorage + storage event, so non-React readers
 * stay cheap and `useFabAlignment` gives components reactivity.
 */
import { useEffect, useState } from 'react'

const STORAGE_KEY = 'wodwiki:fabAlignment'

type FabAlignment = 'right' | 'left'

interface FabAlignmentOption {
  id: FabAlignment
  label: string
  description: string
}

// Cards render in this order: left card on the left, right card on the right.
export const FAB_ALIGNMENT_OPTIONS: FabAlignmentOption[] = [
  {
    id: 'left',
    label: 'Bottom left',
    description: 'Left-handed — search and page actions float near your left thumb',
  },
  {
    id: 'right',
    label: 'Bottom right',
    description: 'Right-handed — search and page actions float near your right thumb',
  },
]

function readStored(): FabAlignment | undefined {
  try {
    return validate(localStorage.getItem(STORAGE_KEY))
  } catch {
    return undefined
  }
}

function validate(value: string | null): FabAlignment | undefined {
  return value === 'right' || value === 'left' ? value : undefined
}

let current: FabAlignment | undefined =
  typeof window === 'undefined' ? undefined : readStored()

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) current = validate(e.newValue)
  })
}

export function setFabAlignment(alignment: FabAlignment): void {
  current = alignment
  try {
    if (alignment === 'right') localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, alignment)
  } catch {
    // Private mode / storage disabled — the in-memory pref still applies.
  }
  window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: alignment }))
}

/** React binding: the current alignment and the setter. */
export function useFabAlignment(): [FabAlignment, (alignment: FabAlignment) => void] {
  const [alignment, setAlignment] = useState<FabAlignment>(() => current ?? 'right')
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setAlignment(validate(e.newValue) ?? 'right')
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  return [alignment, setFabAlignment]
}
