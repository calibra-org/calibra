export interface SectionLayout {
    order: string[];
    collapsed: Record<string, boolean>;
}

/**
 * Drop ids that no longer exist in the spec; append newly-introduced sections at the tail. Returns
 * the reconciled order, preserving the user's pinned positions for known ids.
 */
export function reconcileOrder(defaultOrder: string[], persisted: string[] | null | undefined): string[] {
    if (persisted === null || persisted === undefined || persisted.length === 0) return defaultOrder;
    const known = new Set(defaultOrder);
    const ordered = persisted.filter((id) => known.has(id));
    const seen = new Set(ordered);
    const appended = defaultOrder.filter((id) => !seen.has(id));
    return [...ordered, ...appended];
}

/**
 * The saved layout for a grid, reconciled against the current spec. Bad JSON, a non-array order or
 * an unavailable storage (Safari private mode, blocked site data) fall back to the defaults.
 */
export function loadSectionLayout(
    storage: Pick<Storage, "getItem"> | null,
    storageKey: string,
    defaults: SectionLayout,
): SectionLayout {
    if (storage === null) return defaults;
    try {
        const orderRaw = storage.getItem(`${storageKey}.order`);
        const collapsedRaw = storage.getItem(`${storageKey}.collapsed`);
        const persistedOrder: unknown = orderRaw === null ? null : JSON.parse(orderRaw);
        const persistedCollapsed: unknown = collapsedRaw === null ? null : JSON.parse(collapsedRaw);
        const order = reconcileOrder(
            defaults.order,
            Array.isArray(persistedOrder) ? persistedOrder.filter((id): id is string => typeof id === "string") : null,
        );
        const collapsed =
            persistedCollapsed !== null && typeof persistedCollapsed === "object"
                ? { ...defaults.collapsed, ...(persistedCollapsed as Record<string, boolean>) }
                : defaults.collapsed;
        return { order, collapsed };
    } catch {
        return defaults;
    }
}

const SIGNATURE_SEPARATOR = "\u0000";

/**
 * Encodes an id list as one primitive string, so a memo can key on the ids' values rather than on
 * an array the caller rebuilds every render. Round-trips through {@link idsFromSignature}.
 */
export function idsSignature(ids: readonly string[]): string {
    return ids.join(SIGNATURE_SEPARATOR);
}

/** Inverse of {@link idsSignature}. */
export function idsFromSignature(signature: string): string[] {
    return signature === "" ? [] : signature.split(SIGNATURE_SEPARATOR);
}
