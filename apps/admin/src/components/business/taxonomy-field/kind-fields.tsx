"use client";

import type { ReactNode } from "react";

import { TaxonomyField, type TaxonomyFieldCommon } from "./taxonomy-field";
import type { TaxonomyId } from "./taxonomy-model";
import { type TaxonomySource, useBrandSource, useCategorySource, useTagSource } from "./taxonomy-sources";

/** A catalogue taxonomy field: numeric ids, many by default, one with `mode="single"`. */
export type CatalogTaxonomyFieldProps = Omit<TaxonomyFieldCommon, "source" | "label"> & {
    label: ReactNode;
} & (
        | { mode?: "multiple"; value: readonly number[]; onChange: (next: number[]) => void }
        | { mode: "single"; value: number | null; onChange: (next: number | null) => void }
    );

function CatalogField({ source, ...props }: CatalogTaxonomyFieldProps & { source: TaxonomySource }) {
    if (props.mode === "single") {
        const { onChange, ...rest } = props;
        return (
            <TaxonomyField
                {...rest}
                source={source}
                mode="single"
                onChange={(next: TaxonomyId | null) => onChange(next === null ? null : Number(next))}
            />
        );
    }
    const { onChange, mode: _mode, ...rest } = props;
    return <TaxonomyField {...rest} source={source} onChange={(next) => onChange(next.map(Number))} />;
}

/** Categories as a searchable tree; chips show their path. */
export function CategoryField(props: CatalogTaxonomyFieldProps) {
    return <CatalogField {...props} source={useCategorySource()} />;
}

/** Brands with their logos; `mode="single"` for a product's one brand. */
export function BrandField(props: CatalogTaxonomyFieldProps) {
    return <CatalogField {...props} source={useBrandSource()} />;
}

/** Product tags with free entry (Enter, a comma or a pasted list). */
export function TagField(props: CatalogTaxonomyFieldProps) {
    return <CatalogField {...props} source={useTagSource()} />;
}
