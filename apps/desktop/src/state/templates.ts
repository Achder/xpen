import { getTemplate, sanitizeGraph, templates as builtIn, withoutFiles, type Graph, type Template } from '@xpen/tools'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { settingsStorage } from '../lib/storage'

/** A tool the user saved from a graph; its id is `user:<uuid>`. */
export interface UserTemplate extends Template {
    savedAt: string
}

export const TEMPLATE_NAME_MAX = 40
export const MAX_USER_TEMPLATES = 200

/** Whether `id` is the id of a user template: only such ids from storage become object keys. */
export function isUserTemplateId(id: unknown): id is string {
    return typeof id === 'string' && /^user:[0-9a-f-]{36}$/.test(id)
}

/** The trimmed name, or null: empty, longer than 40, or in `taken` (not case-sensitive). */
export function templateName(input: string, taken: readonly string[]): string | null {
    const name = input.trim()
    if (name.length < 1 || name.length > TEMPLATE_NAME_MAX) return null
    const lower = name.toLowerCase()
    return taken.some((t) => t.toLowerCase() === lower) ? null : name
}

export interface TemplatesState {
    /** The stored list as read. An entry that this build cannot read stays here and is written back. */
    stored: unknown[]
    /** The entries this build can use: sanitized, in name order. */
    templates: UserTemplate[]
    /** null: the name is not valid or is taken (built-in names count), or the limit is reached. */
    save(name: string, graph: Graph): UserTemplate | null
    remove(id: string): void
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v)
}

const byName = (a: UserTemplate, b: UserTemplate) => a.name.localeCompare(b.name)

/** A stored entry as a user template, or null when this build cannot read it. */
function userTemplateOf(entry: unknown): UserTemplate | null {
    if (!isRecord(entry) || !isUserTemplateId(entry.id) || typeof entry.name !== 'string') return null
    const name = templateName(entry.name, [])
    const graph = name === null ? null : sanitizeGraph(entry.graph)
    if (name === null || graph === null) return null
    return { id: entry.id, name, graph, savedAt: typeof entry.savedAt === 'string' ? entry.savedAt : '' }
}

/** The readable entries of a stored list, the first of each id, in name order. */
function readable(stored: readonly unknown[]): UserTemplate[] {
    const seen = new Set<string>()
    const out: UserTemplate[] = []
    for (const entry of stored) {
        const t = userTemplateOf(entry)
        if (!t || seen.has(t.id)) continue
        seen.add(t.id)
        out.push(t)
    }
    return out.sort(byName)
}

/** The stored list of untrusted storage: at most `MAX_USER_TEMPLATES` entries; not an array: none. */
function fromStorage(persisted: unknown): unknown[] {
    const stored = isRecord(persisted) ? persisted.stored : undefined
    return Array.isArray(stored) ? stored.slice(0, MAX_USER_TEMPLATES) : []
}

export const useTemplates = create<TemplatesState>()(
    persist(
        (set, get) => ({
            stored: [],
            templates: [],
            save(input, graph) {
                const s = get()
                if (s.stored.length >= MAX_USER_TEMPLATES) return null
                const name = templateName(
                    input,
                    [...builtIn, ...s.templates].map((t) => t.name)
                )
                if (name === null) return null
                const template: UserTemplate = {
                    id: `user:${crypto.randomUUID()}`,
                    name,
                    graph: withoutFiles(graph),
                    savedAt: new Date().toISOString(),
                }
                set({ stored: [...s.stored, template], templates: [...s.templates, template].sort(byName) })
                return template
            },
            remove(id) {
                set((s) => ({
                    stored: s.stored.filter((e) => !isRecord(e) || e.id !== id),
                    templates: s.templates.filter((t) => t.id !== id),
                }))
            },
        }),
        {
            name: 'xpen-templates',
            version: 1,
            storage: createJSONStorage(() => settingsStorage()),
            partialize: (s) => ({ stored: s.stored }),
            merge: (persisted, current) => {
                const stored = fromStorage(persisted)
                return { ...current, stored, templates: readable(stored) }
            },
        }
    )
)

/** The tools of the picker: built-in, then the user's. */
export function allTemplates(user: readonly UserTemplate[]): Template[] {
    return [...builtIn, ...user]
}

/** A built-in template, else a user template. */
export function findTemplate(id: string): Template | undefined {
    return getTemplate(id) ?? useTemplates.getState().templates.find((t) => t.id === id)
}

/** Test helper: no user templates. */
export function resetTemplatesStore() {
    useTemplates.setState({ stored: [], templates: [] })
}
