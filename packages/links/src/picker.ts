import { LINK_VERSION, type LinkValue, linkKey } from "./model";
import type { ParsedLinkInput } from "./parse";
import { groupTargets, type LinkTarget } from "./rank";
import { type LinkGroup, LINK_KINDS } from "./registry";
import type { LinkSearchResult } from "./search";

/**
 * The picker's list model, shared by the storefront editor and the admin so both list the same
 * things in the same order: what the merchant sees for a query, a filter, the category tree, the
 * recents and a pasted link, as sections of options. The keyboard model (`keyboard.ts`) walks the
 * flattened options. Pure.
 */

/** A pasted / typed link the picker is offering. */
export interface PasteState {
    input: string;
    parsed: ParsedLinkInput;
    /** The API's answer for a slug path (`lookup`), once it came back. */
    resolved: ResolvedLinkPath | null;
    /** The lookup is still running. */
    pending: boolean;
}

/** One answer of the resolve endpoint's `paths`. */
export interface ResolvedLinkPath {
    input: string;
    link: LinkValue | null;
    target: LinkTarget | null;
}

export type PickerOption =
    /** A thing to link to. `drill`: a category whose children the tree can open. */
    | { type: "target"; id: string; target: LinkTarget; drill: boolean }
    /** Use what was pasted (a shop link matched to its target, or an external address). */
    | {
          type: "paste";
          id: string;
          link: LinkValue;
          target: LinkTarget | null;
          external: boolean;
          insecure: boolean;
          pending: boolean;
      }
    /** Link to the shop's search results for the query. */
    | { type: "search"; id: string; link: LinkValue; query: string }
    /** Switch to typing an external address. */
    | { type: "external"; id: string }
    /** In the tree: link to the category being browsed itself. */
    | { type: "parent"; id: string; target: LinkTarget };

export type PickerSectionKind = "recent" | "paste" | "tree" | "actions" | LinkGroup;

export interface PickerSection {
    kind: PickerSectionKind;
    options: PickerOption[];
}

export interface PickerModelInput {
    query: string;
    group: LinkGroup | "all";
    data: LinkSearchResult | null;
    recents: readonly LinkTarget[];
    paste: PasteState | null;
    /** Results per kind group in search mode. */
    perGroup?: number;
}

/** Suggestion groups in the order a merchant reaches for them. */
const SUGGEST_ORDER: LinkGroup[] = ["pages", "categories", "collections", "brands", "products", "tags"];

function targetOption(target: LinkTarget, drill = false): PickerOption {
    return { type: "target", id: `t:${target.key}`, target, drill: drill && target.has_children === true };
}

function inGroup(target: LinkTarget, group: LinkGroup | "all"): boolean {
    return group === "all" || LINK_KINDS[target.kind].group === group;
}

function pasteOption(paste: PasteState): PickerOption | null {
    const { parsed } = paste;
    if (parsed.type === "invalid") return null;
    const resolved = paste.resolved?.link ? paste.resolved : null;
    const link = resolved?.link ?? parsed.link;
    return {
        type: "paste",
        id: `p:${linkKey(link)}`,
        link,
        target: resolved?.target ?? null,
        external: parsed.external,
        insecure: parsed.insecure,
        pending: paste.pending,
    };
}

/** The sections to show. Empty sections are left out. */
export function pickerSections(input: PickerModelInput): PickerSection[] {
    const { query, group, data, recents, paste } = input;
    const sections: PickerSection[] = [];
    const push = (kind: PickerSectionKind, options: PickerOption[]) => {
        if (options.length > 0) sections.push({ kind, options });
    };

    if (paste) {
        const option = pasteOption(paste);
        push("paste", option ? [option] : []);
        push("actions", [{ type: "external", id: "x:external" }]);
        return sections;
    }

    const q = query.trim();
    if (!data) return sections;

    if (data.mode === "browse") {
        const current = data.trail.at(-1);
        push("tree", [
            ...(current ? [{ type: "parent", id: `parent:${current.key}`, target: current } as PickerOption] : []),
            ...data.results.map((target) => targetOption(target, true)),
        ]);
        return sections;
    }

    if (data.mode === "suggest" || !q) {
        push(
            "recent",
            recents
                .filter((target) => inGroup(target, group))
                .slice(0, 5)
                .map((target) => ({ ...targetOption(target), id: `r:${target.key}` })),
        );
        for (const kind of SUGGEST_ORDER) {
            push(
                kind,
                data.results
                    .filter((target) => LINK_KINDS[target.kind].group === kind)
                    .map((target) => targetOption(target, true)),
            );
        }
        return sections;
    }

    for (const entry of groupTargets(data.results, input.perGroup ?? 6)) {
        push(
            entry.group,
            entry.targets.map((target) => targetOption(target, true)),
        );
    }
    const actions: PickerOption[] = [];
    if (group === "all" || group === "pages") {
        const link: LinkValue = { v: LINK_VERSION, kind: "search", query: q.slice(0, 100) };
        actions.push({ type: "search", id: `s:${q}`, link, query: q });
    }
    actions.push({ type: "external", id: "x:external" });
    push("actions", actions);
    return sections;
}

/** The options in display order (the keyboard model's list). */
export function flattenOptions(sections: readonly PickerSection[]): PickerOption[] {
    return sections.flatMap((section) => section.options);
}

/** The link an option stores when picked (`null` for options that are not a link by themselves). */
export function optionLink(option: PickerOption): LinkValue | null {
    switch (option.type) {
        case "target":
        case "parent":
            return option.target.link;
        case "paste":
        case "search":
            return option.link;
        case "external":
            return null;
    }
}
