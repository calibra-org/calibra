"use client";

import { POST_FIELD_MAX } from "@raayti/composer/post";
import { useTranslations } from "next-intl";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { Field } from "#/components/record/field";
import { Button } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Textarea } from "#/components/ui/textarea";
import { AlertTriangle, CalendarClock, Check, Globe } from "#/icons";
import type { PublishWarning } from "#/lib/posts/publish-warnings";
import { isoToSchedule, type ScheduleValue, scheduleToIso } from "#/views/marketing/shared/schedule";
import { ScheduleField } from "#/views/marketing/shared/schedule-field";

export type PublishMode = "publish" | "update" | "schedule";

export interface PublishRequest {
    /** `null` = now; otherwise an ISO instant in the future. */
    publishAt: string | null;
    note: string | null;
}

/**
 * «انتشار…» (blog spec §5.3): publish now or at a set time, an optional note for the version
 * history, and the pre-flight list (where the post appears, its categories, and what it still
 * lacks). The warnings never block. ⌘⏎ confirms. The dialog stays open while the request runs and
 * after a failure (the screen toasts the reason).
 */
export function PublishDialog({
    open,
    onOpenChange,
    mode,
    path,
    categories,
    warnings,
    scheduledAt,
    initialWhen,
    initialAt,
    onConfirm,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    mode: PublishMode;
    /** The post's storefront path, decoded (`/blog/…`). */
    path: string;
    categories: string[];
    warnings: PublishWarning[];
    /** The current schedule (editing a scheduled post). */
    scheduledAt: string | null;
    /** Opens on «همین حالا» or «زمان‌بندی» (the inspector's publish row); defaults to the schedule's state. */
    initialWhen?: "now" | "later";
    /** The time «زمان‌بندی» opens with (a time picked in the inspector); defaults to the current schedule. */
    initialAt?: string | null;
    onConfirm: (request: PublishRequest) => Promise<boolean>;
}) {
    const t = useTranslations("PostEditor.publish");
    const noteId = useId();
    const scheduleId = useId();
    const [when, setWhen] = useState<"now" | "later">(initialWhen ?? (scheduledAt !== null ? "later" : "now"));
    const [schedule, setSchedule] = useState<ScheduleValue>(() => isoToSchedule(initialAt ?? scheduledAt));
    const [note, setNote] = useState("");
    const [busy, setBusy] = useState(false);
    const [scheduleError, setScheduleError] = useState<string | null>(null);

    const submit = async () => {
        if (busy) return;
        let publishAt: string | null = null;
        if (when === "later") {
            publishAt = scheduleToIso(schedule);
            if (publishAt === null || schedule.date === "") {
                setScheduleError(t("scheduleRequired"));
                return;
            }
            if (Date.parse(publishAt) <= Date.now()) {
                setScheduleError(t("schedulePast"));
                return;
            }
        }
        setScheduleError(null);
        setBusy(true);
        try {
            const done = await onConfirm({ publishAt, note: note.trim() === "" ? null : note.trim() });
            if (done) onOpenChange(false);
        } finally {
            setBusy(false);
        }
    };

    /** ⌘⏎ confirms while the dialog is open (the page's own ⌘⏎ opened it). */
    const submitRef = useRef(submit);
    useLayoutEffect(() => {
        submitRef.current = submit;
    });
    useEffect(() => {
        if (!open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.repeat) return;
            event.preventDefault();
            event.stopPropagation();
            void submitRef.current();
        };
        window.addEventListener("keydown", onKeyDown, true);
        return () => window.removeEventListener("keydown", onKeyDown, true);
    }, [open]);

    const titleKey = mode === "update" ? "titleUpdate" : mode === "schedule" ? "titleSchedule" : "title";
    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!busy) onOpenChange(next);
            }}
            title={t(titleKey)}
            description={t("description")}
            size="md"
            footer={
                <>
                    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                    <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        isLoading={busy}
                        onClick={() => void submit()}
                        data-testid="post-publish-confirm"
                    >
                        {when === "later" ? t("confirmSchedule") : mode === "update" ? t("confirmUpdate") : t("confirm")}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-4">
                <SegmentedControl
                    aria-label={t("whenLabel")}
                    value={when}
                    onValueChange={(value) => setWhen(value as "now" | "later")}
                    className="w-full"
                >
                    <SegmentedControlItem value="now" className="flex-1">
                        {t("now")}
                    </SegmentedControlItem>
                    <SegmentedControlItem value="later" className="flex-1">
                        <CalendarClock className="size-3.5" aria-hidden="true" />
                        {t("later")}
                    </SegmentedControlItem>
                </SegmentedControl>

                {when === "later" ? (
                    <div className="flex flex-col gap-1.5">
                        <ScheduleField
                            id={scheduleId}
                            label={t("scheduleLabel")}
                            value={schedule}
                            invalid={scheduleError !== null}
                            onChange={(next) => {
                                setSchedule(next);
                                setScheduleError(null);
                            }}
                        />
                        {scheduleError !== null ? (
                            <p role="alert" className="text-danger text-meta">
                                {scheduleError}
                            </p>
                        ) : (
                            <p className="text-muted-foreground text-meta">{t("scheduleHint")}</p>
                        )}
                    </div>
                ) : null}

                <Field label={t("note")} htmlFor={noteId} hint={t("noteHint")}>
                    <Textarea
                        id={noteId}
                        rows={2}
                        maxLength={POST_FIELD_MAX.versionNote}
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                    />
                </Field>

                <section aria-label={t("preflight")} className="flex flex-col gap-2 rounded-md bg-inset p-3 text-ui">
                    <p className="flex items-start gap-2">
                        <Globe className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0">
                            {t("appearsAt")}{" "}
                            <bdi dir="ltr" className="break-all">
                                {path}
                            </bdi>
                        </span>
                    </p>
                    <p className="flex items-start gap-2 text-muted-foreground">
                        <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        <span>
                            {categories.length > 0 ? t("inCategories", { names: categories.join("، ") }) : t("noCategories")}
                        </span>
                    </p>
                    {warnings.length > 0 ? (
                        <ul className="flex flex-col gap-1.5" data-testid="post-publish-warnings">
                            {warnings.map((warning) => (
                                <li key={warning.code} className="flex items-start gap-2 text-warning">
                                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                                    <span className="text-foreground">
                                        {t(`warnings.${warning.code}`, { count: warning.count ?? 0 })}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="flex items-start gap-2 text-success">
                            <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                            <span className="text-foreground">{t("ready")}</span>
                        </p>
                    )}
                </section>
            </div>
        </Dialog>
    );
}
