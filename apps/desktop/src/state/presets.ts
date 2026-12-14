import type { ParamValue } from '@xpen/tools'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { settingsStorage } from '../lib/storage'

export interface Preset {
    name: string
    params: Record<string, ParamValue>
    /** The offset copies and strength when saved (untrusted: sanitized on apply). Absent in older presets. */
    offset?: unknown
    savedAt: string
}

export const PRESET_NAME_MAX = 40

/** The trimmed name with inner whitespace collapsed, or null when it is empty or longer than PRESET_NAME_MAX. */
export function presetName(input: string): string | null {
    const name = input.trim().replace(/\s+/g, ' ')
    return name.length >= 1 && name.length <= PRESET_NAME_MAX ? name : null
}

export interface PresetsState {
    /** Per tool id, sorted by name. */
    presets: Record<string, Preset[]>
    /** Replaces a preset of the same name (case-insensitive). */
    save(toolId: string, name: string, params: Record<string, ParamValue>, offset?: unknown): void
    remove(toolId: string, name: string): void
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function fromStorage(persisted: unknown): Record<string, Preset[]> {
    const raw = isRecord(persisted) && isRecord(persisted.presets) ? persisted.presets : {}
    const out: Record<string, Preset[]> = {}
    for (const [toolId, list] of Object.entries(raw)) {
        if (!Array.isArray(list)) continue
        out[toolId] = list.filter((p): p is Preset => isRecord(p) && typeof p.name === 'string' && isRecord(p.params))
    }
    return out
}

export const usePresets = create<PresetsState>()(
    persist(
        (set) => ({
            presets: {},
            save(toolId, name, params, offset) {
                set((s) => {
                    const rest = (s.presets[toolId] ?? []).filter((p) => !same(p.name, name))
                    const next = [
                        ...rest,
                        {
                            name,
                            params,
                            ...(offset === undefined ? {} : { offset }),
                            savedAt: new Date().toISOString(),
                        },
                    ]
                    next.sort((a, b) => a.name.localeCompare(b.name))
                    return { presets: { ...s.presets, [toolId]: next } }
                })
            },
            remove(toolId, name) {
                set((s) => ({
                    presets: { ...s.presets, [toolId]: (s.presets[toolId] ?? []).filter((p) => !same(p.name, name)) },
                }))
            },
        }),
        {
            name: 'xpen-presets',
            version: 1,
            storage: createJSONStorage(() => settingsStorage()),
            partialize: (s) => ({ presets: s.presets }),
            merge: (persisted, current) => ({ ...current, presets: fromStorage(persisted) }),
        }
    )
)

/** Test helper: no presets. */
export function resetPresetsStore() {
    usePresets.setState({ presets: {} })
}
