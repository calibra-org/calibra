/**
 * Message-catalog slicing for the client, shared by the Next apps. The server renders with the
 * whole catalog; the browser gets only the namespaces its client components can ask for, sent once
 * per route segment. Pure, framework-free.
 */

export type MessageTree = { [key: string]: string | MessageTree };

function isTree(value: unknown): value is MessageTree {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The parts of `messages` named by dotted `paths` (`"errors"`, `"bazaar.shell"`,
 * `"bazaar.home.hero"`), nested as in the catalog. Unknown paths are skipped; overlapping paths
 * merge (`"bazaar.home"` + `"bazaar.home.hero"` is just `bazaar.home`).
 */
export function pickMessages(messages: MessageTree, paths: readonly string[]): MessageTree {
    let out: MessageTree = {};
    for (const path of paths) {
        const keys = path.split(".");
        let value: unknown = messages;
        for (const key of keys) value = isTree(value) ? value[key] : undefined;
        if (value === undefined) continue;
        let slice: MessageTree | string = value as MessageTree | string;
        for (const key of keys.slice().reverse()) slice = { [key]: slice };
        out = mergeMessages(out, slice as MessageTree);
    }
    return out;
}

/** `base` with `extra` laid over it, nested trees merged key by key (`extra` wins on a leaf). */
export function mergeMessages(base: MessageTree, extra: MessageTree): MessageTree {
    const out: MessageTree = { ...base };
    for (const [key, value] of Object.entries(extra)) {
        const current = out[key];
        out[key] = isTree(current) && isTree(value) ? mergeMessages(current, value) : value;
    }
    return out;
}
