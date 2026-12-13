"use client";

import { type ConstraintReason, findSection, type Slide, type SlidesField } from "@raayti/composer";
import { slidesFieldOf } from "@raayti/composer/bazaar";

import type { EditorStore } from "../../state/store";

import { type UploadedImage, uploadImage } from "./media";
import { altFromFilename, fileProblem, type FileProblem, newSlide } from "./model";

/**
 * The slides editor's writes, shared by the settings control and the canvas drop target. Every
 * change is one `setting` command through the store (undoable, validated by the package, autosaved
 * to the draft).
 */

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

export interface AddImagesResult {
    added: number;
    /** Files skipped before upload (wrong type, too large) or beyond the field's maximum. */
    skipped: { name: string; problem: FileProblem | "full" | "upload" }[];
    refused: ConstraintReason | "network" | null;
}

/**
 * Uploads dropped / chosen files and appends one slide per image. Files over the field's maximum,
 * of the wrong type or too large are skipped and reported; the uploads run one at a time (the
 * pipeline re-encodes each image).
 */
export async function addImages(
    store: EditorStore,
    sectionId: string,
    files: readonly File[],
    options: { locale: string; altFallback: string; label: string; onUploaded?: (image: UploadedImage) => void },
): Promise<AddImagesResult> {
    const result: AddImagesResult = { added: 0, skipped: [], refused: null };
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
