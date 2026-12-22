"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, useState } from "react";

import { launchComposer, pageTarget, reserveComposerTab } from "#/components/composer/launch-composer";
import {
    displayLocalized,
    emptyLocalized,
    LocalizedInput,
    type LocalizedText,
    readLocalized,
    useEditingLocale,
    writeLocalized,
} from "#/components/localized";
import { Field, FieldGrid, fieldDescribedBy } from "#/components/record/field";
import { LeaveGuardBoundary, useLeaveGuardController } from "#/components/record/leave-guard";
import { RecordBanner } from "#/components/record/next-step";
import { RecordCard } from "#/components/record/record-card";
import { RecordOverflowMenu } from "#/components/record/record-header";
import { RecordPage } from "#/components/record/record-page";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { RadioCard, RadioGroup } from "#/components/ui/radio-group";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import { FileText, Info, Palette } from "#/icons";
import { apiErrorCode } from "#/lib/api-errors";
import { useRouter } from "#/lib/i18n/navigation";
import { autoSlug, pageFieldErrors, type PageFormField, slugBlocksSave, type SlugState } from "#/lib/pages/page-helpers";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { type AdminPagePreset, type PagePresetKey, useCreatePage, usePagePresets } from "#/lib/queries/pages";
import { routes } from "#/lib/routes";
import { PRESET_ICONS } from "#/views/pages/shared/preset-icons";
import { settledSlug, SlugField } from "#/views/pages/shared/slug-field";

/** One icon per starter page, so the gallery scans by shape as well as by name. */
type PageCreateTitle = Parameters<ReturnType<typeof useCreatePage>["mutateAsync"]>[0]["title"];

/** The title a preset suggests: its own name for the named pages, nothing for Blank and Landing. */
function suggestedTitle(preset: AdminPagePreset | undefined, locale: string): string {
    return preset !== undefined && preset.slug !== "" ? displayLocalized(preset.title, locale, locale) : "";
}

/**
 * Online store → Pages → New page (spec §8 "Create"): pick a starter page, name it in the shop's
 * main language and check its address, then create it as a hidden draft. Translations come later. "Create and design"
 * also opens the new page in the Composer, in a tab reserved on the click so the browser does not
 * treat it as a popup.
 *
 * Archetype B (`docs/detail-pages.md` §4.A): one centred 48rem column. The leave guard asks before
 * a typed title or address is thrown away.
 */
export function PageCreate() {
    const t = useTranslations("Pages.create");
    const tp = useTranslations("Pages");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const presets = usePagePresets();
    const create = useCreatePage();

    const { editingLocale, mainLocale } = useEditingLocale();
    const [presetKey, setPresetKey] = useState<PagePresetKey>("blank");
    const [title, setTitle] = useState<LocalizedText>(() => emptyLocalized(editingLocale));
    const titleText = readLocalized(title, editingLocale);
    const [titleTouched, setTitleTouched] = useState(false);
    const [slug, setSlug] = useState("");
    const [slugTouched, setSlugTouched] = useState(false);
    const [slugCheck, setSlugCheck] = useState<SlugState>({ kind: "empty" });
    const [errors, setErrors] = useState<Partial<Record<PageFormField, string>>>({});
    const [submitted, setSubmitted] = useState(false);
    const [pendingAction, setPendingAction] = useState<"create" | "design" | null>(null);

    const preset = presets.data?.find((item) => item.key === presetKey);
    /** A preset whose short slug is already used falls back to a slug from the title. */
    const presetSlug = preset !== undefined && !preset.exists ? preset.slug : "";
    const derivedSlug = useMemo(() => autoSlug(titleText, presetSlug), [titleText, presetSlug]);
    const shownSlug = slugTouched ? slug : derivedSlug;

    const choosePreset = (key: PagePresetKey) => {
        setPresetKey(key);
        if (!titleTouched)
            setTitle(
                writeLocalized(
                    title,
                    editingLocale,
                    suggestedTitle(
                        presets.data?.find((item) => item.key === key),
                        mainLocale,
                    ),
                ),
            );
    };

    const titleMissing = titleText.trim().length === 0;
    const blocked = titleMissing || slugBlocksSave(slugCheck) || slugCheck.kind === "checking";
    const composable = presets.data === undefined || presets.data.length > 0;

    const guard = useLeaveGuardController((titleText.trim() !== "" && titleTouched) || slugTouched);

    const submit = useCallback(
        async (design: boolean) => {
            setSubmitted(true);
            if (blocked || pendingAction !== null) return;
            const tab = design ? reserveComposerTab() : null;
            setPendingAction(design ? "design" : "create");
            try {
                const page = await create.mutateAsync({
                    preset: presetKey,
                    /** A new page is written in the main language only (`editingLocale` is it on create). */
                    title: { [editingLocale]: titleText.trim() } as PageCreateTitle,
                    slug: settledSlug(shownSlug) || null,
                });
                toast.add({ title: t("created"), timeout: 2500, data: { tone: "success" } });
                if (design) {
                    if (tab === null) {
                        toast.add({ title: t("popupBlocked"), timeout: 6000, data: { tone: "warning" } });
                    } else {
                        launchComposer(pageTarget(page.id), locale, tab.name);
                    }
                }
                await guard.leave(() => router.push(routes.pages.detail.generate({ id: page.id }) as never));
            } catch (error) {
                tab?.close();
                const fields = pageFieldErrors(error, editingLocale);
                setErrors(fields);
                if (Object.keys(fields).length > 0) return;
                const code = apiErrorCode(error);
                const title =
                    code === "E_PAGES_LIMIT"
                        ? t("errors.limit")
                        : code === "E_COMPOSER_NOT_COMPOSABLE"
                          ? t("errors.notComposable")
                          : t("errors.failed");
                const detail = proxyErrorMessage(error);
                toast.add({
                    title,
                    description: detail !== title ? detail : undefined,
                    timeout: 5000,
                    data: { tone: "error" },
                });
            } finally {
                setPendingAction(null);
            }
        },
        [blocked, pendingAction, create, presetKey, titleText, editingLocale, shownSlug, t, locale, router, guard],
    );

    /** Why the page cannot be made: the template, then (once a create was tried) the title and the address. */
    const createReason = (() => {
        if (!composable) return t("errors.notComposable");
        if (!submitted) return undefined;
        if (titleMissing) return t("titleRequired");
        if (slugCheck.kind === "checking") return tp("settings.slugChecking");
        return blocked ? tp("settings.slugBlocked") : undefined;
    })();
    const titleError = errors.title ?? (submitted && titleMissing ? t("titleRequired") : undefined);

    return (
        <LeaveGuardBoundary guard={guard}>
            <RecordPage
                archetype="single"
                header={{
                    title: t("title"),
                    back: { href: routes.pages.list.generate(), label: t("back") },
                    actions: (
                        <Button
                            variant="outline"
                            size="sm"
                            disabledReason={createReason}
                            isLoading={pendingAction === "create"}
                            onClick={() => void submit(false)}
                            data-testid="page-create"
                        >
                            {t("create")}
                        </Button>
                    ),
                    /** The outline «ساختن» hides below `md`; on a phone it lives in this menu, which is all it holds. */
                    overflow: (
                        <span className="md:hidden">
                            <RecordOverflowMenu
                                items={[]}
                                folded={[
                                    {
                                        id: "create",
                                        label: t("create"),
                                        disabled: createReason !== undefined,
                                        description: createReason,
                                        onSelect: () => void submit(false),
                                    },
                                ]}
                            />
                        </span>
                    ),
                    primaryAction: (
                        <Button
                            variant="primary"
                            size="sm"
                            disabledReason={createReason}
                            isLoading={pendingAction === "design"}
                            onClick={() => void submit(true)}
                            data-testid="page-create-design"
                        >
                            <Palette aria-hidden="true" />
                            {t("createAndDesign")}
                        </Button>
                    ),
                }}
                banner={
                    composable ? undefined : (
                        <RecordBanner tone="info">
                            <span className="font-medium">{tp("notComposable.title")}</span>{" "}
                            <span className="text-muted-foreground">{tp("notComposable.body")}</span>
                        </RecordBanner>
                    )
                }
                main={
                    <>
                        <RecordCard title={t("presetTitle")} description={t("presetHint")}>
                            {presets.isPending ? (
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                                    {Array.from({ length: 9 }, (_, index) => (
                                        <Skeleton key={index} className="h-20 rounded-lg" />
                                    ))}
                                </div>
                            ) : (
                                <RadioGroup
                                    value={presetKey}
                                    onValueChange={(next) => choosePreset(next as PagePresetKey)}
                                    aria-label={t("presetTitle")}
                                    disabled={!composable}
                                    className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3"
                                >
                                    {(presets.data ?? []).map((item) => {
                                        const Icon = PRESET_ICONS[item.key] ?? FileText;
                                        return (
                                            <RadioCard
                                                key={item.key}
                                                value={item.key}
                                                className="items-start"
                                                data-testid={`page-preset-${item.key}`}
                                            >
                                                <span className="flex min-w-0 flex-1 flex-col gap-1">
                                                    <span className="flex items-center gap-2">
                                                        <Icon
                                                            className="size-4 shrink-0 text-muted-foreground"
                                                            aria-hidden="true"
                                                        />
                                                        <span className="truncate font-medium text-ui">
                                                            {tp(`presetNames.${item.key}`)}
                                                        </span>
                                                    </span>
                                                    <span className="line-clamp-2 text-muted-foreground text-meta">
                                                        {t(`presets.${item.key}`)}
                                                    </span>
                                                    {item.legal || item.exists ? (
                                                        <span className="flex flex-wrap gap-1 pt-0.5">
                                                            {item.legal ? (
                                                                <Badge variant="outline">{t("legalBadge")}</Badge>
                                                            ) : null}
                                                            {item.exists ? (
                                                                <Badge variant="secondary">{t("existsBadge")}</Badge>
                                                            ) : null}
                                                        </span>
                                                    ) : null}
                                                </span>
                                            </RadioCard>
                                        );
                                    })}
                                </RadioGroup>
                            )}
                            {preset?.legal ? (
                                <p className="flex items-start gap-2 text-muted-foreground text-meta">
                                    <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                                    {t("legalHint")}
                                </p>
                            ) : null}
                        </RecordCard>

                        <RecordCard title={t("detailsTitle")}>
                            <FieldGrid>
                                <Field label={t("titleField")} htmlFor="page-new-title" required span="full" error={titleError}>
                                    <LocalizedInput
                                        id="page-new-title"
                                        value={title}
                                        maxLength={120}
                                        disabled={!composable}
                                        aria-invalid={titleError !== undefined || undefined}
                                        aria-describedby={fieldDescribedBy("page-new-title", { error: titleError })}
                                        onChange={(next) => {
                                            setTitleTouched(true);
                                            setTitle(next);
                                        }}
                                        data-testid="page-title"
                                    />
                                </Field>
                                <div className="col-span-full">
                                    <SlugField
                                        value={shownSlug}
                                        onChange={(next) => {
                                            setSlugTouched(true);
                                            setSlug(next);
                                        }}
                                        onStateChange={setSlugCheck}
                                        serverError={errors.slug}
                                        disabled={!composable}
                                    />
                                </div>
                            </FieldGrid>
                        </RecordCard>
                    </>
                }
            />
        </LeaveGuardBoundary>
    );
}
