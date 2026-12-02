/** Deep-merges `next.config` parts; throws when two parts set the same leaf key. See `next-config.mjs`. */
export declare function mergeNextConfig<T>(base: T, ...parts: Array<Partial<T> | Record<string, unknown> | undefined>): T;
