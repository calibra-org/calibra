import { setRequestLocale } from "next-intl/server";

import { Card } from "#/components/ui/card";
import { tabMetadata } from "#/lib/tab/metadata";

interface SwatchSpec {
    label: string;
    classes: string;
    note: string;
}

const SURFACE_SWATCHES: SwatchSpec[] = [
    { label: "sidebar", classes: "bg-sidebar text-sidebar-foreground border border-border", note: "App frame (Ink in dark)" },
    { label: "background", classes: "bg-background text-foreground border border-border", note: "Canvas (Cloud in light)" },
    { label: "card", classes: "bg-card text-card-foreground border border-border", note: "Card surface" },
    { label: "popover", classes: "bg-popover text-popover-foreground border border-border", note: "Floating popover" },
    { label: "muted", classes: "bg-muted text-muted-foreground border border-border", note: "Quiet fill" },
    { label: "accent", classes: "bg-accent text-accent-foreground border border-border", note: "Hover surface" },
    { label: "selected", classes: "bg-selected text-foreground border border-border", note: "Selected row / item" },
    { label: "primary", classes: "bg-primary text-primary-foreground", note: "Fills only: the one primary" },
    { label: "secondary", classes: "bg-secondary text-secondary-foreground", note: "The default button" },
];

const TEXT_SWATCHES: SwatchSpec[] = [
    {
        label: "foreground-heading",
        classes: "bg-card text-foreground-heading border border-border",
        note: "Headings, KPI values",
    },
    { label: "foreground", classes: "bg-card text-foreground border border-border", note: "Body text" },
    { label: "muted-foreground", classes: "bg-card text-muted-foreground border border-border", note: "Secondary text" },
    { label: "faint", classes: "bg-card text-faint border border-border", note: "Placeholders, kbd hints" },
    { label: "link", classes: "bg-card text-link border border-border", note: "Accent text (never text-primary)" },
];

const STATUS_SWATCHES: SwatchSpec[] = [
    { label: "success", classes: "bg-success-solid text-success-foreground", note: "Positive states" },
    { label: "warning", classes: "bg-warning-solid text-warning-foreground", note: "Attention states" },
    { label: "danger", classes: "bg-danger-solid text-danger-foreground", note: "Destructive states" },
    { label: "info", classes: "bg-info-solid text-info-foreground", note: "Informational states" },
    {
        label: "destructive (alias of danger)",
        classes: "bg-danger-solid text-danger-foreground",
        note: "shadcn-compat alias",
    },
];

const TINT_SWATCHES: SwatchSpec[] = [
    {
        label: "success/10",
        classes: "bg-success-subtle text-success border border-success-border",
        note: "Light tint over background",
    },
    { label: "warning/10", classes: "bg-warning-subtle text-warning border border-warning-border", note: "" },
    { label: "danger/10", classes: "bg-danger-subtle text-danger border border-danger-border", note: "" },
    { label: "info/10", classes: "bg-info-subtle text-info border border-info-border", note: "" },
];

const TYPE_SCALE = [
    { class: "text-micro", label: "11px · digits and kbd only" },
    { class: "text-meta", label: "12px · meta, headers, badges" },
    { class: "text-ui", label: "13px · the default" },
    { class: "text-body", label: "14px · reading copy, card titles" },
    { class: "text-heading", label: "16px · dialog / section titles" },
    { class: "text-page", label: "18px · page h1" },
    { class: "text-kpi", label: "22px · stat values" },
];

const RADIUS_SCALE = [
    { class: "rounded-sm", label: "sm" },
    { class: "rounded-md", label: "md (default)" },
    { class: "rounded-lg", label: "lg" },
    { class: "rounded-xl", label: "xl" },
    { class: "rounded-full", label: "full" },
];

export const generateMetadata = tabMetadata("designTokens");

export default async function TokensPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);

    return (
        <div className="flex flex-col gap-8">
            <header>
                <h1 className="font-semibold text-foreground-heading text-page">Tokens</h1>
                <p className="mt-1 text-muted-foreground text-ui">
                    Every semantic Tailwind utility the admin uses (values: docs/design-system.md §2–§4). Code references colours
                    through these utilities only — never the raw palette steps.
                </p>
            </header>

            <SwatchGrid title="Surfaces" swatches={SURFACE_SWATCHES} />
            <SwatchGrid title="Text" swatches={TEXT_SWATCHES} />
            <SwatchGrid title="Status tones" swatches={STATUS_SWATCHES} />
            <SwatchGrid title="Tone tints (10% surface + matching foreground)" swatches={TINT_SWATCHES} />

            <Card title="Type scale">
                <div className="flex flex-col gap-3">
                    {TYPE_SCALE.map((t) => (
                        <div key={t.class} className="flex items-baseline gap-4 border-border border-b pb-2 last:border-0">
                            <code className="w-32 shrink-0 text-muted-foreground text-xs">{t.class}</code>
                            <span className={t.class}>The quick brown fox · متن آزمایشی</span>
                            <span className="ms-auto text-muted-foreground text-xs">{t.label}</span>
                        </div>
                    ))}
                </div>
            </Card>

            <Card title="Radius scale">
                <div className="flex flex-wrap items-end gap-4">
                    {RADIUS_SCALE.map((r) => (
                        <div key={r.class} className="flex flex-col items-center gap-1">
                            <div className={`size-16 bg-primary ${r.class}`} />
                            <code className="text-muted-foreground text-xs">{r.class}</code>
                            <span className="text-muted-foreground text-xs">{r.label}</span>
                        </div>
                    ))}
                </div>
            </Card>

            <Card title="Shadows">
                <div className="flex flex-wrap items-center gap-6 p-4">
                    {["shadow-popover", "shadow-modal"].map((s) => (
                        <div key={s} className="flex flex-col items-center gap-2">
                            <div className={`size-20 rounded-md bg-card ${s}`} />
                            <code className="text-muted-foreground text-xs">{s}</code>
                        </div>
                    ))}
                </div>
            </Card>
        </div>
    );
}

function SwatchGrid({ title, swatches }: { title: string; swatches: SwatchSpec[] }) {
    return (
        <Card title={title}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {swatches.map((s) => (
                    <div key={s.label} className={`flex flex-col gap-1 rounded-md p-4 ${s.classes}`}>
                        <code className="text-xs opacity-80">{s.label}</code>
                        <span className="text-sm">{s.note || "—"}</span>
                    </div>
                ))}
            </div>
        </Card>
    );
}
