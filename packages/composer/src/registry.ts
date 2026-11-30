import type { TemplateManifest } from "./core/manifest";
import { BAZAAR_MANIFEST } from "./templates/bazaar/index";

/**
 * Every composable template. A template without an entry here (the `default` starter) keeps its
 * fixed layout and is refused by the Composer endpoints.
 */
export const TEMPLATE_MANIFESTS: Readonly<Record<string, TemplateManifest>> = { bazaar: BAZAAR_MANIFEST };

/** The manifest of a composable template, or `null`. */
export function manifestFor(template: string | null | undefined): TemplateManifest | null {
    if (!template) return null;
    return Object.hasOwn(TEMPLATE_MANIFESTS, template) ? TEMPLATE_MANIFESTS[template]! : null;
}

/** Whether a template key has a Composer manifest. */
export function isComposable(template: string | null | undefined): boolean {
    return manifestFor(template) !== null;
}
