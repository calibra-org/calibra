import { suggestShopSlug } from "@raayti/shared/shop-slug";
import { useEffect, useRef } from "react";

import { CircleCheck, LoaderCircle, TriangleAlert } from "#/icons";
import {
    type ShopKind,
    type SignupError,
    type SignupView,
    type SlugVerdict,
    errorField,
    normaliseSlugInput,
} from "#/lib/signup/flow";

import { DomainInfo } from "./domain-info";
import { FIELD, FieldError, HINT, LABEL, LINK_BUTTON, Submit, errorText } from "./parts";
import type { ShopDraft, SignupStrings, StepProps } from "./signup-types";
import { useSlugCheck } from "./use-slug-check";

interface ShopStepProps extends StepProps {
    view: Extract<SignupView, { step: "shop" }>;
    kind: ShopKind | null;
    /** The chosen kind's label; `null` when the visitor skipped the question. */
    kindLabel: string | null;
    shopHost: string;
    draft: ShopDraft;
    onDraft: (change: Partial<ShopDraft>) => void;
}

/** What the line under the address says: a refusal, the live check's verdict, or how the address came to be. */
function slugStatus(
    strings: SignupStrings,
    refused: SignupError | undefined,
    draft: ShopDraft,
    check: { checking: boolean; verdict: SlugVerdict | null },
): { text: string; tone: "danger" | "success" | "muted" } {
    if (refused?.code === "E_SLUG_CONFIRM") return { text: errorText(strings, refused), tone: "muted" };
    if (refused) return { text: errorText(strings, refused), tone: "danger" };
    if (!draft.slug) return { text: strings.shop.slugHint, tone: "muted" };
    if (check.checking) return { text: strings.shop.checking, tone: "muted" };
    if (!check.verdict) return { text: strings.shop.slugHint, tone: "muted" };
    if (check.verdict.available) {
        const adjusted = !draft.slugEdited && draft.slug !== suggestShopSlug(draft.name);
        return { text: adjusted ? strings.shop.adjusted : strings.shop.available, tone: "success" };
    }
    const { reason } = check.verdict;
    return { text: reason ? strings.shop.reasons[reason] : strings.shop.slugHint, tone: reason ? "danger" : "muted" };
}

/** The address's state as a mark at the end of what was typed; the sentence under the field says it in words. */
function SlugMark({ checking, tone }: { checking: boolean; tone: keyof typeof TONE }) {
    if (checking) return <LoaderCircle aria-hidden="true" className="su-spin text-faint" />;
    if (tone === "success") return <CircleCheck aria-hidden="true" className={TONE.success} />;
    if (tone === "danger") return <TriangleAlert aria-hidden="true" className={TONE.danger} />;
    return null;
}

const TONE = { danger: "text-danger", success: "text-success", muted: "text-faint" } as const;

/**
 * The shop's name, its address, and whether it starts with sample products. The address writes itself
 * from the name until the visitor types in it; when the one from the name is not free, the API's
 * first free alternative takes its place, so nobody meets an error about something they never typed.
 */
export function ShopStep({
    strings,
    action,
    onSubmit,
    busy,
    error,
    onEdit,
    view,
    kind,
    kindLabel,
    shopHost,
    draft,
    onDraft,
}: ShopStepProps) {
    const field = error ? errorField(error.code) : null;
    const refused = field === "slug" ? error : undefined;
    const check = useSlugCheck(draft.slug);
    const { verdict } = check;
    const status = slugStatus(strings, refused, draft, check);
    const slugRef = useRef<HTMLInputElement>(null);
    const invalid = status.tone === "danger";
    let suggestions: string[] = [];
    if (verdict && !verdict.available) suggestions = verdict.suggestions;
    else if (refused) suggestions = view.suggestions ?? [];

    const alternative = !draft.slugEdited && verdict && !verdict.available ? verdict.suggestions[0] : undefined;
    useEffect(() => {
        if (alternative) onDraft({ slug: alternative });
    }, [alternative, onDraft]);

    const rename = (name: string) => {
        if (error) onEdit();
        onDraft(draft.slugEdited ? { name } : { name, slug: suggestShopSlug(name) });
    };

    return (
        <form action={action} onSubmit={onSubmit} noValidate aria-busy={busy ? true : undefined}>
            <input type="hidden" name="shop_kind" value={kind ?? ""} />

            <label htmlFor="signup-shopName" className={LABEL}>
                {strings.shop.nameLabel}
            </label>
            <input
                id="signup-shopName"
                name="shop_name"
                type="text"
                autoComplete="organization"
                enterKeyHint="next"
                required
                maxLength={60}
                placeholder={strings.shop.namePlaceholder}
                value={draft.name}
                aria-invalid={field === "shopName" ? true : undefined}
                aria-describedby={field === "shopName" ? "signup-shopName-error" : "signup-lede"}
                onChange={(event) => rename(event.currentTarget.value)}
                className={FIELD}
            />
            <FieldError id="signup-shopName-error" text={field === "shopName" && error ? errorText(strings, error) : ""} />

            <div className="mt-4 flex items-center justify-between gap-3">
                <label htmlFor="signup-slug" className={LABEL}>
                    {strings.shop.slugLabel}
                </label>
                <DomainInfo strings={strings.shop.domain} host={`${draft.slug || strings.shop.slugPlaceholder}.${shopHost}`} />
            </div>
            <div className="su-address" dir="ltr" data-invalid={invalid ? "" : undefined}>
                <input
                    id="signup-slug"
                    ref={slugRef}
                    name="slug"
                    type="text"
                    inputMode="url"
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={100}
                    placeholder={strings.shop.slugPlaceholder}
                    value={draft.slug}
                    aria-invalid={invalid ? true : undefined}
                    aria-describedby="signup-slug-status"
                    onChange={(event) => {
                        if (error) onEdit();
                        const slug = normaliseSlugInput(event.currentTarget.value);
                        onDraft({ slug, slugEdited: slug !== "" });
                    }}
                />
                <SlugMark checking={check.checking} tone={status.tone} />
                <bdi lang="en">.{shopHost}</bdi>
            </div>
            <p id="signup-slug-status" aria-live="polite" className={`mt-2 text-mk-caption ${TONE[status.tone]}`}>
                {status.text}
            </p>
            {suggestions.length > 0 && !alternative ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="text-mk-caption text-faint">{strings.shop.suggestions}</span>
                    {suggestions.map((suggestion) => (
                        <button
                            key={suggestion}
                            type="button"
                            onClick={() => {
                                if (error) onEdit();
                                onDraft({ slug: suggestion, slugEdited: true });
                                slugRef.current?.focus();
                            }}
                            aria-label={strings.shop.useSuggestion.replace("{slug}", suggestion)}
                            className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-3.5 text-mk-small text-foreground mk-focus-ring mk-hover:border-border-strong"
                        >
                            <bdi dir="ltr" lang="en">
                                {suggestion}
                            </bdi>
                        </button>
                    ))}
                </div>
            ) : null}

            <label
                htmlFor="signup-samples"
                className="mt-5 flex cursor-pointer items-center gap-4 rounded-xl border border-border bg-card px-4 py-3"
            >
                <span className="flex-1">
                    <span className="block text-mk-small font-semibold text-foreground">{strings.shop.samples}</span>
                    <span id="signup-samples-hint" className="block text-mk-caption text-muted-foreground">
                        {strings.shop.samplesHint}
                    </span>
                </span>
                <input
                    id="signup-samples"
                    name="with_samples"
                    type="checkbox"
                    role="switch"
                    value="1"
                    checked={draft.samples}
                    aria-checked={draft.samples}
                    aria-label={strings.shop.samples}
                    aria-describedby="signup-samples-hint"
                    onChange={(event) => onDraft({ samples: event.currentTarget.checked })}
                    className="mk-switch mk-focus-ring"
                />
            </label>

            <div className="mt-6">
                <Submit intent="create" busy={busy} label={strings.shop.submit} busyLabel={strings.shop.sending} />
            </div>
            <p className={`${HINT} mt-3 flex flex-wrap items-center gap-x-2`}>
                <span>
                    {kindLabel ? (
                        <>
                            {strings.shop.kindChosen} <span className="text-foreground">{kindLabel}</span>
                        </>
                    ) : (
                        strings.shop.kindSkipped
                    )}
                </span>
                <button type="submit" name="intent" value="kind_edit" className={LINK_BUTTON}>
                    {kindLabel ? strings.shop.changeKind : strings.shop.chooseKind}
                </button>
            </p>
        </form>
    );
}
