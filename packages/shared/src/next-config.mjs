/**
 * The `next.config.ts` seam (docs/performance-round-2.md §5.1): each Next app's config is the app's
 * own keys plus two fragments with their own owners, `config/next-dev-loop.mjs` (dev loop and build
 * tooling) and `config/next-serving.mjs` (how the server talks to the edge and the API).
 *
 * `mergeNextConfig` deep-merges plain objects (`experimental`, `turbopack`, `images`, …) and treats
 * everything else (arrays, functions, primitives) as a leaf. Two parts setting the same leaf is an
 * ownership conflict, so it throws when the config loads instead of letting one owner silently
 * override another. Plain ESM with no dependency, so Node's config loader can import it as is.
 */

/** @param {unknown} value */
function isPlainObject(value) {
    if (value === null || typeof value !== "object") return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

/**
 * @param {Record<string, unknown>} target
 * @param {Record<string, unknown>} source
 * @param {string} at
 */
function mergeInto(target, source, at) {
    for (const [key, value] of Object.entries(source)) {
        if (value === undefined) continue;
        const path = at ? `${at}.${key}` : key;
        if (!(key in target) || target[key] === undefined) {
            target[key] = isPlainObject(value) ? mergeInto({}, /** @type {Record<string, unknown>} */ (value), path) : value;
            continue;
        }
        if (isPlainObject(target[key]) && isPlainObject(value)) {
            mergeInto(/** @type {Record<string, unknown>} */ (target[key]), /** @type {Record<string, unknown>} */ (value), path);
            continue;
        }
        throw new Error(
            `next.config: \`${path}\` is set by two config parts; each key has one owner (docs/performance-round-2.md §5.0)`,
        );
    }
    return target;
}

/**
 * Merges config parts left to right into a new object; the parts are not mutated. Keys whose value
 * is `undefined` count as unset.
 *
 * @template T
 * @param {T} base
 * @param {...(Partial<T> | Record<string, unknown> | undefined)} parts
 * @returns {T}
 */
export function mergeNextConfig(base, ...parts) {
    const out = mergeInto({}, /** @type {Record<string, unknown>} */ (base ?? {}), "");
    for (const part of parts) if (part) mergeInto(out, /** @type {Record<string, unknown>} */ (part), "");
    return /** @type {T} */ (out);
}
