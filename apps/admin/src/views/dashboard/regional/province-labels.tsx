"use client";

import type { Locale } from "@raayti/shared/i18n";

import { IRAN_COUNTRY_PROVINCES } from "#/vendor/iran-map";
import { LABEL_GROUPS, TEXT_LABELS } from "#/vendor/iran-map/labels";

/**
 * Static province-name overlay for the country map. Under `fa` it renders the 32 upstream `<g>`
 * glyph groups + the single `<text>` label (Qom) verbatim from `react-iran-map`; the glyphs are
 * Persian outlines, so under any other locale every province gets a `<text>` label with its English
 * name instead. `MapSvg` re-centres each `<text>` on the polygon named by `data-text-label-name`.
 * Each label is tagged with a `data-region-label` attribute so the parent SVG can run a
 * point-in-fill pass after mount and flip each label's fill colour to whichever of black/white
 * reads against the polygon underneath. Initial fill is dark; the pass overwrites the unreadable
 * ones to white.
 */
export function ProvinceLabels({ locale }: { locale: Locale }) {
    if (locale !== "fa") {
        return (
            <g style={{ pointerEvents: "none" }} data-region-labels="">
                {IRAN_COUNTRY_PROVINCES.map((province) => (
                    <text
                        key={province.code}
                        data-region-label=""
                        data-text-label-name={province.fa}
                        fill="currentColor"
                        style={{ fontWeight: 500 }}
                    >
                        {province.en}
                    </text>
                ))}
            </g>
        );
    }
    return (
        <g style={{ pointerEvents: "none" }} data-region-labels="">
            {LABEL_GROUPS.map((paths, i) => (
                <g key={`label-${i.toString()}`} data-region-label="" fill="currentColor">
                    {paths.map((d, j) => (
                        <path key={`label-${i.toString()}-${j.toString()}`} d={d} />
                    ))}
                </g>
            ))}
            {TEXT_LABELS.map((entry) => (
                <text
                    key={entry.label}
                    /**
                     * Initial position from upstream — `MapSvg`'s effect re-centres these on
                     * the matching province polygon via `data-text-label-name`, so the matrix
                     * is just a placeholder until that pass runs.
                     */
                    transform={`matrix(${entry.matrix})`}
                    data-region-label=""
                    data-text-label-name={entry.label}
                    fill="currentColor"
                    style={{ fontWeight: 500 }}
                >
                    {entry.label}
                </text>
            ))}
        </g>
    );
}
