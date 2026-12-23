import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { Section } from "#/components/layout/section";
import { Check, Download, FileText, Pause, ShieldCheck } from "#/icons";
import { richTags } from "#/lib/i18n/rich";

/** The files the export card lists: the three exports the admin ships today (`docs/claims.md`). */
const EXPORT_FILES = ["products.csv", "orders.csv", "coupons.csv"] as const;

/**
 * The two pictures' shared well: one block size (the export tray's natural height), so the cards'
 * titles and lines start on the same line in the two-up grid whatever each picture holds.
 */
const WELL = "min-h-[11.5rem] rounded-lg bg-inset";

/** Card 1's picture: the export files on an inset tray, as the admin hands them over; each row reads file, name, then download. */
function ExportTray({ label }: { label: string }) {
    return (
        <div className={`${WELL} p-3`} aria-hidden="true">
            <p className="px-1 pb-2 text-mk-caption text-faint">{label}</p>
            <ul className="flex flex-col gap-1.5">
                {EXPORT_FILES.map((file) => (
                    <li
                        key={file}
                        className="flex h-10 items-center gap-2.5 rounded-md border border-border-subtle bg-card ps-3 pe-2.5"
                    >
                        <FileText className="size-4 shrink-0 text-faint" strokeWidth={1.75} />
                        <bdi dir="ltr" lang="en" className="text-mk-small text-foreground tabular-nums">
                            {file}
                        </bdi>
                        <Download className="ms-auto size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                    </li>
                ))}
            </ul>
        </div>
    );
}

/**
 * Card 2's picture: the domain's three automatic steps as checks, built like the export tray (a
 * caption, then three 40px rows) so the two cards read as a pair rather than a list beside a lone
 * icon. The caption carries the shield.
 */
function CertificateSteps({ label, steps }: { label: string; steps: string[] }) {
    return (
        <div className={`${WELL} p-3`} aria-hidden="true">
            <p className="flex items-center gap-1.5 px-1 pb-2 text-mk-caption text-faint">
                <ShieldCheck className="size-3.5 shrink-0 text-success" strokeWidth={2} />
                {label}
            </p>
            <ul className="flex flex-col gap-1.5">
                {steps.map((step) => (
                    <li
                        key={step}
                        className="flex h-10 items-center gap-2.5 rounded-md border border-border-subtle bg-card px-3 text-mk-small text-foreground"
                    >
                        <Check className="size-4 shrink-0 text-success" strokeWidth={2} />
                        {step}
                    </li>
                ))}
            </ul>
        </div>
    );
}

/**
 * Card 3's picture: what an unpaid shop keeps, as three rows of the same height. Only the shop is
 * paused; the dashboard and the exports stay.
 */
function LapseStates({ label, rows }: { label: string; rows: { name: string; state: string; paused?: boolean }[] }) {
    return (
        <div className={`${WELL} p-3`} aria-hidden="true">
            <p className="px-1 pb-2 text-mk-caption text-faint">{label}</p>
            <ul className="flex flex-col gap-1.5">
                {rows.map((row) => (
                    <li
                        key={row.name}
                        className="flex h-10 items-center gap-2.5 rounded-md border border-border-subtle bg-card px-3 text-mk-small text-foreground"
                    >
                        {row.paused ? (
                            <Pause className="size-4 shrink-0 text-warning" strokeWidth={2} />
                        ) : (
                            <Check className="size-4 shrink-0 text-success" strokeWidth={2} />
                        )}
                        {row.name}
                        <span className="ms-auto text-mk-caption text-muted-foreground">{row.state}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

function Card({ title, body, visual }: { title: ReactNode; body: ReactNode; visual: ReactNode }) {
    return (
        <li className="flex flex-col rounded-xl border border-border bg-card p-3">
            {visual}
            <h3 className="px-3 pt-5 text-mk-title text-foreground-heading">{title}</h3>
            <p className="px-3 pt-1 pb-3 text-balance text-mk-body text-muted-foreground">{body}</p>
        </li>
    );
}

/**
 * «خیالتان راحت» (PLAN §3.1 row 10, Trust §10): the shop and its data belong to the owner. The same
 * header as a chapter (eyebrow, display-2 H2), then hairline cards, each a small static picture over
 * its title and line: the export files, the domain connected with its certificate issued and
 * renewed on its own, and what stays open when the subscription lapses. «چیزی پاک نمی‌شود» stays out until the owner confirms retention (PLAN §6 #10).
 *
 * It follows the craft band with no keyline between them, so its top padding is half the section
 * rhythm: the two bands' full paddings would leave 256px of bare canvas at 1440.
 *
 * The pictures are static (cut order §3.6 item 4 trims the continuity motion before anything else),
 * so the band adds no script.
 */
export async function Continuity() {
    const t = await getTranslations("continuity");
    return (
        <Section
            aria-labelledby="continuity-title"
            className="mk-deferred pt-[calc(var(--mk-section-y)/2)] [--mk-cis:760px] max-md:[--mk-cis:1100px]"
        >
            <p className="text-mk-label text-faint">{t("eyebrow")}</p>
            <h2 id="continuity-title" className="mt-3 max-w-[16em] font-display text-mk-display-2 text-foreground-heading">
                {t("title")}
            </h2>
            <ul className="mt-16 grid gap-4 max-lg:mt-12 max-md:mt-8 lg:grid-cols-3">
                <Card
                    title={t("export.title")}
                    body={t.rich("export.body", richTags)}
                    visual={<ExportTray label={t("exportTray")} />}
                />
                <Card
                    title={t.rich("domain.title", richTags)}
                    body={t("domain.body")}
                    visual={<CertificateSteps label={t("domainTray")} steps={[t("connected"), t("issued"), t("renewed")]} />}
                />
                <Card
                    title={t("lapse.title")}
                    body={t("lapse.body")}
                    visual={
                        <LapseStates
                            label={t("lapseTray")}
                            rows={[
                                { name: t("lapseShop"), state: t("lapseShopState"), paused: true },
                                { name: t("lapseAdmin"), state: t("lapseOpen") },
                                { name: t("lapseExport"), state: t("lapseOpen") },
                            ]}
                        />
                    }
                />
            </ul>
        </Section>
    );
}
