"use client";

import { useGlobalAttributeTerms } from "#/lib/products/queries";
import type { VariationView } from "#/lib/products/queries";

interface VersionTermNamesProps {
    pins: VariationView["pins"];
    attributesIndex: { id: number; name: string }[];
    fallback: string;
}

/**
 * Renders the customer-facing display name for a sellable version by walking its pins and
 * resolving each `(attribute_id, term_id)` pair against the global terms cache. Each pin
 * renders as its own child component so that React's rules-of-hooks let us call
 * {@link useGlobalAttributeTerms} once per attribute without violating the loop / conditional
 * constraint. The terms query is heavily cached upstream (staleTime: 60s).
 */
export function VersionTermNames({ pins, attributesIndex, fallback }: VersionTermNamesProps) {
    if (pins.length === 0) return <span className="truncate text-muted-foreground text-ui">{fallback}</span>;
    return (
        <span className="flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap text-ui">
            {pins.map((pin, i) => (
                <span key={pin.attribute_id} className="inline-flex shrink-0 items-center gap-1.5">
                    {i > 0 ? (
                        <span className="text-muted-foreground" aria-hidden="true">
                            ·
                        </span>
                    ) : null}
                    <PinTermName attributeId={pin.attribute_id} termId={pin.term_id} attributesIndex={attributesIndex} />
                </span>
            ))}
        </span>
    );
}

function PinTermName({
    attributeId,
    termId,
    attributesIndex,
}: {
    attributeId: number;
    termId: number | null;
    attributesIndex: { id: number; name: string }[];
}) {
    const terms = useGlobalAttributeTerms(attributeId);
    const attribute = attributesIndex.find((a) => a.id === attributeId);
    if (termId === null) {
        return <span className="text-muted-foreground">{attribute?.name ?? `#${attributeId}`}: —</span>;
    }
    const term = terms.data?.find((t) => t.id === termId);
    return <span className="font-medium text-foreground">{term?.name ?? `#${termId}`}</span>;
}
