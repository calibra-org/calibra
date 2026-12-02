import type { ComponentType, SVGProps } from "react";

/**
 * A type indicator's tone. Neutral is the default; `info` / `success` only when the type changes how
 * the row's value reads. Never warning or danger (they mean "act on this") and never violet.
 */
export type TypeIndicatorTone = "neutral" | "info" | "success";

export interface TypeIndicator {
    icon: ComponentType<SVGProps<SVGSVGElement>>;
    tone: TypeIndicatorTone;
}

/** A domain's frozen type → indicator map (one `type-indicator.ts` per domain). */
export type TypeIndicatorMap<T extends string> = Readonly<Record<T, TypeIndicator>>;

/** At most two toned types per domain map (CELLS.md kind 4). */
export const MAX_TONED_TYPES = 2;

/**
 * Freeze a domain's type map, refusing more than {@link MAX_TONED_TYPES} toned entries so the ration
 * is enforced where the map is written, not in review.
 */
export function defineTypeIndicators<T extends string>(map: Record<T, TypeIndicator>): TypeIndicatorMap<T> {
    const toned = Object.values<TypeIndicator>(map).filter((entry) => entry.tone !== "neutral").length;
    if (toned > MAX_TONED_TYPES) {
        throw new Error(`A type-indicator map may tone at most ${MAX_TONED_TYPES} types; this one tones ${toned}.`);
    }
    return Object.freeze({ ...map });
}
