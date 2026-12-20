import { getTemplate, graphFromValues, type Graph } from '@xpen/tools'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { settingsStorageFrom } from '../lib/storage'

export interface Preset {
    name: string
    /**
     * Without file or image values. Untrusted after a load: sanitized on apply, not on load, so that a graph with node
     * types of a newer build stays stored.
     */
    graph: unknown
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
    /** Per template id, sorted by name. */
    presets: Record<string, Preset[]>
    /** Replaces a preset of the same name (case-insensitive). */
    save(templateId: string, name: string, graph: Graph, offset?: unknown): void
    remove(templateId: string, name: string): void
    /** Removes every preset of the template. */
    removeAll(templateId: string): void
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** A stored entry as a preset: one with a graph stays as stored; an old one (flat params) is put on the template's graph. */
function presetOf(templateId: string, entry: unknown): Preset | null {
    if (!isRecord(entry) || typeof entry.name !== 'string') return null
    if (isRecord(entry.graph)) return entry as unknown as Preset
    const template = getTemplate(templateId)
    if (!template || !isRecord(entry.params)) return null
    const { params, ...rest } = entry
    return { ...rest, graph: graphFromValues(template.graph, params) } as Preset
}

function fromStorage(persisted: unknown): Record<string, Preset[]> {
    const raw = isRecord(persisted) && isRecord(persisted.presets) ? persisted.presets : {}
    const out: Record<string, Preset[]> = {}
    for (const [templateId, list] of Object.entries(raw)) {
        // A stored `__proto__` key would set the prototype of `out`.
        if (!Array.isArray(list) || templateId === '__proto__') continue
        const presets = list.flatMap((entry) => presetOf(templateId, entry) ?? [])
        if (presets.length > 0) out[templateId] = presets
    }
    return out
}

export const usePresets = create<PresetsState>()(
    persist(
        (set) => ({
            presets: {},
            save(templateId, name, graph, offset) {
                set((s) => {
                    const rest = (s.presets[templateId] ?? []).filter((p) => !same(p.name, name))
                    const next = [
                        ...rest,
                        {
                            name,
                            graph,
                            ...(offset === undefined ? {} : { offset }),
                            savedAt: new Date().toISOString(),
                        },
                    ]
                    next.sort((a, b) => a.name.localeCompare(b.name))
                    return { presets: { ...s.presets, [templateId]: next } }
                })
            },
            remove(templateId, name) {
                set((s) => ({
                    presets: {
                        ...s.presets,
                        [templateId]: (s.presets[templateId] ?? []).filter((p) => !same(p.name, name)),
                    },
                }))
            },
            removeAll(templateId) {
                set((s) => {
                    const presets = { ...s.presets }
                    delete presets[templateId]
                    return { presets }
                })
            },
        }),
        {
            // A new name: an older build reads xpen-presets and would lose what this build stores as graphs.
            name: 'xpen-presets-2',
            version: 2,
            storage: createJSONStorage(() => settingsStorageFrom('xpen-presets')),
            partialize: (s) => ({ presets: s.presets }),
            // Any stored shape (version 1 too) is checked and converted in merge, so migrate keeps it as it is.
            migrate: (persisted) => persisted,
            merge: (persisted, current) => ({ ...current, presets: fromStorage(persisted) }),
        }
    )
)

/** Test helper: no presets. */
export function resetPresetsStore() {
    usePresets.setState({ presets: {} })
}
