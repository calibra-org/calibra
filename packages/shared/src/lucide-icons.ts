/**
 * The lucide icon catalogue as data: every canonical icon's SVG geometry by kebab-case name, for
 * icons that are data rather than code (the category icon a merchant picks in the admin).
 *
 * The geometry lives in the generated `./lucide-icon-nodes` (`pnpm icons:sync`), reached only
 * through the one `import()` below, so a bundler emits the whole catalogue as a **single** lazy
 * chunk. This replaces `lucide-react/dynamic` / `lucide-react/dynamicIconImports`, whose ~1,600
 * `import()` entries made Turbopack build and track one chunk per icon in every app that touched
 * them (4,000+ chunks in the admin's dev cache). Render a node with lucide's `Icon`
 * (`<Icon iconNode={node} />`).
 */

/** One icon's geometry in the shape lucide's `Icon` takes: `[tag, attributes][]`, React keys included. */
export type LucideIconNodeData = [tag: string, attrs: Record<string, string>][];

export type LucideIconCatalogue = ReadonlyMap<string, LucideIconNodeData>;

let pending: Promise<LucideIconCatalogue> | null = null;
let loaded: LucideIconCatalogue | null = null;
let loadedVersion: string | null = null;

/** Parse the generated JSON, re-adding the per-child React `key`s the generator strips. */
export function parseLucideIconNodes(json: string): LucideIconCatalogue {
    const raw = JSON.parse(json) as Record<string, [string, Record<string, string>][]>;
    const catalogue = new Map<string, LucideIconNodeData>();
    for (const [name, node] of Object.entries(raw)) {
        catalogue.set(
            name,
            node.map(([tag, attrs], index) => [tag, { ...attrs, key: `${name}-${index}` }]),
        );
    }
    return catalogue;
}

/** The catalogue, loaded once per process / page. A failed load is retried on the next call. */
export function loadLucideIconCatalogue(): Promise<LucideIconCatalogue> {
    pending ??= import("./lucide-icon-nodes")
        .then((nodes) => {
            loaded = parseLucideIconNodes(nodes.LUCIDE_ICON_NODES_JSON);
            loadedVersion = nodes.LUCIDE_ICON_NODES_VERSION;
            return loaded;
        })
        .catch((error: unknown) => {
            pending = null;
            throw error;
        });
    return pending;
}

/** The catalogue if it has already loaded, else `null` — lets a renderer skip a placeholder frame. */
export function loadedLucideIconCatalogue(): LucideIconCatalogue | null {
    return loaded;
}

/** The lucide-react version the loaded catalogue was generated from (`null` before it loads). */
export function loadedLucideIconCatalogueVersion(): string | null {
    return loadedVersion;
}
