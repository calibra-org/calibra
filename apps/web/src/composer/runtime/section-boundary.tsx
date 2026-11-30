"use client";

import { Component, type ReactNode } from "react";

/**
 * One section's error boundary: a section that throws while rendering never takes the page down.
 * Shoppers get nothing in its place (the error is still reported like any render error); the
 * editor gets the template's placeholder naming the failed section.
 */
export class SectionBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
    override state = { failed: false };

    static getDerivedStateFromError(): { failed: boolean } {
        return { failed: true };
    }

    override componentDidCatch(error: unknown): void {
        console.error("composer section failed to render", error);
    }

    override render(): ReactNode {
        return this.state.failed ? this.props.fallback : this.props.children;
    }
}
