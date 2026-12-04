"use client";

import { RecsExclusionsCard, RecsExplainCard, RecsHeadlinesCard } from "./recs-controls";
import { recsExplainSheet, recsHeadlineSheet } from "./recs-sheets-definition";

/**
 * The merchant's recommendation controls under the personal-suggestions switch: exclusions, category
 * card headlines and the explain entry, with their URL sheets. Loaded lazily by
 * `RecommendationsSettings`, so the product picker and taxonomy fields stay out of the first load of
 * the other settings groups that share the `/settings/[group]` route.
 */
export function RecsControlsGroup() {
    return (
        <>
            <RecsExclusionsCard />
            <RecsHeadlinesCard />
            <RecsExplainCard />
            <recsExplainSheet.Host />
            <recsHeadlineSheet.Host />
        </>
    );
}
