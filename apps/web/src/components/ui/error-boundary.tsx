"use client";

import { RotateCcw, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { Component, type ErrorInfo, type ReactNode } from "react";

import { Button } from "#/components/ui/button";

/** The default fallback: says what happened and offers a retry, inside the section's own footprint. */
export function SectionError({ onRetry, title, body }: { onRetry?: () => void; title?: string; body?: string }) {
    const t = useTranslations("errors");
    const tc = useTranslations("common");
    return (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-border bg-surface p-5 text-sm">
            <span className="flex items-center gap-2 font-semibold text-foreground">
                <TriangleAlert aria-hidden="true" className="size-4.5 text-warning-ink" />
                {title ?? t("sectionTitle")}
            </span>
            <p className="leading-6 text-muted-foreground">{body ?? t("sectionBody")}</p>
            {onRetry ? (
                <Button variant="outline" size="sm" onClick={onRetry}>
                    <RotateCcw aria-hidden="true" className="size-4" />
                    {tc("retry")}
                </Button>
            ) : null}
        </div>
    );
}

interface State {
    error: Error | null;
}

/**
 * Error boundary for one section of a page (cart lines, summary, checkout step, reviews…). A render
 * failure in that section shows {@link SectionError} in its place instead of blanking the page;
 * "try again" re-mounts the section.
 */
export class SectionBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }, State> {
    state: State = { error: null };

    static getDerivedStateFromError(error: Error): State {
        return { error };
    }

    componentDidCatch(error: Error, info: ErrorInfo) {
        console.error("[storefront] section failed to render", error, info.componentStack);
    }

    render() {
        if (this.state.error) {
            return this.props.fallback ?? <SectionError onRetry={() => this.setState({ error: null })} />;
        }
        return this.props.children;
    }
}
