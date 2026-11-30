"use client";

import { type ConstraintReason, findSection, type Slide, type SlidesField } from "@calibra/composer";
import { slidesFieldOf } from "@calibra/composer/bazaar";

import type { EditorApi } from "../../state/api";
import type { EditorStore } from "../../state/store";

import { rememberMedia, type UploadedImage, uploadImage } from "./media";
import { adoptable, altFromFilename, fileProblem, type FileProblem, legacyPlacementOf, newSlide } from "./model";

/**
 * The slides editor's writes, shared by the settings control and the canvas drop target. Every
 * change is one `setting` command through the store (undoable, validated by the package, autosaved
 * to the draft); adoption of a legacy placement is the same, so "undo" brings the old banners back.
 */

interface LegacySlidesPayload {
    placements: Record<string, Slide[]>;
    refs: { media: Record<string, { url: string; width: number | null; height: number | null }> };
}

/** One read of the legacy banners per editor tab (the response never changes while editing). */
const legacyCache = new WeakMap<EditorApi, Promise<LegacySlidesPayload | null>>();

function legacySlides(api: EditorApi): Promise<LegacySlidesPayload | null> {
    let pending = legacyCache.get(api);
    if (!pending) {
        pending = api.request<LegacySlidesPayload>("GET", "legacy-slides").then((res) => {
            if (!res.ok) {
                legacyCache.delete(api);
                return null;
            }
            rememberMedia(res.data.refs.media);
            return res.data;
        });
        legacyCache.set(api, pending);
    }
    return pending;
}

export interface SlidesTarget {
    page: string;
    sectionId: string;
    field: SlidesField;
    settings: Record<string, unknown>;
}

/** The slides field of a section on the current page, with its settings (null: not a banner section). */
export function slidesTarget(store: EditorStore, sectionId: string): SlidesTarget | null {
    const { doc, page, manifest } = store.getState();
    const found = findSection(doc, page, sectionId);
    if (!found) return null;
    const field = slidesFieldOf(manifest.sections[found.section.type]);
    if (!field) return null;
    return { page, sectionId, field, settings: found.section.settings };
}

export function slidesOf(settings: Record<string, unknown>): Slide[] {
    return Array.isArray(settings.slides) ? (settings.slides as Slide[]) : [];
}

/** Writes a section's slides; returns the refusal reason, if any. */
export function commitSlides(
    store: EditorStore,
    target: Pick<SlidesTarget, "page" | "sectionId" | "field">,
    slides: Slide[],
    label: string,
    coalesceKey?: string,
): ConstraintReason | null {
    return store.dispatch(
        { op: "setting", page: target.page, id: target.sectionId, key: target.field.key, value: slides },
        label,
        coalesceKey ? { coalesceKey } : undefined,
    );
}

export type AdoptResult = { ok: true; slides: Slide[] } | { ok: false; reason: "network" | ConstraintReason };

/**
 * The banners a section still reading a legacy placement shows today, as slides, WITHOUT touching
 * the draft: opening a banner section only looks. They are copied into the design by the first
 * real change (`commitAdopting`), so merely selecting the hero never marks the shop "unpublished".
 * `null` while the section reads its own slides or when the read fails.
 */
export async function previewLegacy(store: EditorStore, sectionId: string): Promise<Slide[] | null> {
    const target = slidesTarget(store, sectionId);
    const placement = target ? legacyPlacementOf(target.settings) : null;
    if (!target || !placement) return null;
    const legacy = await legacySlides(store.api);
    if (!legacy) return null;
    return adoptable(legacy.placements[placement] ?? [], target.field);
}

/**
 * Writes a section's slides; when it still reads a legacy placement, also stops reading it, as ONE
 * undoable step under the change's own label (the adoption is part of the merchant's first edit,
 * not a step of its own).
 */
export function commitAdopting(
    store: EditorStore,
    target: Pick<SlidesTarget, "page" | "sectionId" | "field" | "settings">,
    slides: Slide[],
    label: string,
    coalesceKey?: string,
): ConstraintReason | null {
    if (!legacyPlacementOf(target.settings)) return commitSlides(store, target, slides, label, coalesceKey);
    const key = coalesceKey ?? `adopt:${target.sectionId}`;
    const refused = commitSlides(store, target, slides, label, key);
    if (refused) return refused;
    return store.dispatch({ op: "setting", page: target.page, id: target.sectionId, key: "source", value: null }, label, {
        coalesceKey: key,
    });
}

/**
 * Copies the legacy placement a section still reads into its own slides and stops reading the
 * placement, as ONE undoable step (both commands share a coalesce key). A section that already
 * reads its own slides returns them unchanged.
 */
export async function adoptLegacy(store: EditorStore, sectionId: string, label: string): Promise<AdoptResult> {
    const target = slidesTarget(store, sectionId);
    if (!target) return { ok: false, reason: { key: "composer.reasons.unknown_section" } };
    const placement = legacyPlacementOf(target.settings);
    if (!placement) return { ok: true, slides: slidesOf(target.settings) };
    const legacy = await legacySlides(store.api);
    if (!legacy) return { ok: false, reason: "network" };
    /** The section may have been adopted (another call) or removed while the read was in flight. */
    const fresh = slidesTarget(store, sectionId);
    if (!fresh) return { ok: false, reason: { key: "composer.reasons.unknown_section" } };
    if (!legacyPlacementOf(fresh.settings)) return { ok: true, slides: slidesOf(fresh.settings) };
    const slides = adoptable(legacy.placements[placement] ?? [], fresh.field);
    const key = `adopt:${sectionId}`;
    const refused = commitSlides(store, fresh, slides, label, key);
    if (refused) return { ok: false, reason: refused };
    const cleared = store.dispatch({ op: "setting", page: fresh.page, id: sectionId, key: "source", value: null }, label, {
        coalesceKey: key,
    });
    if (cleared) return { ok: false, reason: cleared };
    return { ok: true, slides };
}

export interface AddImagesResult {
    added: number;
    /** Files skipped before upload (wrong type, too large) or beyond the field's maximum. */
    skipped: { name: string; problem: FileProblem | "full" | "upload" }[];
    refused: ConstraintReason | "network" | null;
}

/**
 * Uploads dropped / chosen files and appends one slide per image (adopting the legacy banners
 * first, so they are kept). Files over the field's maximum, of the wrong type or too large are
 * skipped and reported; the uploads run one at a time (the pipeline re-encodes each image).
 */
export async function addImages(
    store: EditorStore,
    sectionId: string,
    files: readonly File[],
    options: { locale: string; altFallback: string; label: string; onUploaded?: (image: UploadedImage) => void },
): Promise<AddImagesResult> {
    const result: AddImagesResult = { added: 0, skipped: [], refused: null };
    const adopted = await adoptLegacy(store, sectionId, options.label);
    if (!adopted.ok) {
        result.refused = adopted.reason;
        return result;
    }
    const target = slidesTarget(store, sectionId);
    if (!target) return result;
    const room = target.field.max - slidesOf(target.settings).length;
    const uploads: Slide[] = [];
    for (const file of files) {
        const problem = fileProblem(file);
        if (problem) {
            result.skipped.push({ name: file.name, problem });
            continue;
        }
        if (uploads.length >= room) {
            result.skipped.push({ name: file.name, problem: "full" });
            continue;
        }
        const uploaded = await uploadImage(store.api, file, options.locale);
        if (!uploaded.ok) {
            result.skipped.push({ name: file.name, problem: "upload" });
            continue;
        }
        options.onUploaded?.(uploaded.image);
        uploads.push(newSlide(uploaded.image.id, altFromFilename(uploaded.image.filename, options.altFallback)));
    }
    if (uploads.length === 0) return result;
    const latest = slidesTarget(store, sectionId);
    if (!latest) return result;
    const refused = commitSlides(store, latest, [...slidesOf(latest.settings), ...uploads], options.label);
    if (refused) result.refused = refused;
    else result.added = uploads.length;
    return result;
}
