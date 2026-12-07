/**
 * A minimal Prometheus registry for `/metrics` (internal only, `docs/mcp.md` §2.2): counters and
 * duration sums keyed by label sets, rendered in the text exposition format. No dependency.
 */

type Labels = Readonly<Record<string, string>>;

interface Series {
    help: string;
    type: "counter";
    values: Map<string, { labels: Labels; value: number }>;
}

function labelKey(labels: Labels): string {
    return Object.keys(labels)
        .sort()
        .map((key) => `${key}=${labels[key]}`)
        .join(",");
}

function escapeLabel(value: string): string {
    return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/"/g, '\\"');
}

export class Metrics {
    readonly #series = new Map<string, Series>();

    /** Add `by` (default 1) to counter `name` at `labels`. */
    inc(name: string, help: string, labels: Labels = {}, by = 1): void {
        let series = this.#series.get(name);
        if (series === undefined) {
            series = { help, type: "counter", values: new Map() };
            this.#series.set(name, series);
        }
        const key = labelKey(labels);
        const current = series.values.get(key);
        if (current === undefined) series.values.set(key, { labels, value: by });
        else current.value += by;
    }

    /** The current value of counter `name` at `labels` (0 when never set). */
    value(name: string, labels: Labels = {}): number {
        return this.#series.get(name)?.values.get(labelKey(labels))?.value ?? 0;
    }

    /** The Prometheus text exposition of every series. */
    render(): string {
        const lines: string[] = [];
        for (const [name, series] of this.#series) {
            lines.push(`# HELP ${name} ${series.help}`, `# TYPE ${name} ${series.type}`);
            for (const { labels, value } of series.values.values()) {
                const pairs = Object.keys(labels)
                    .sort()
                    .map((key) => `${key}="${escapeLabel(labels[key]!)}"`)
                    .join(",");
                lines.push(pairs.length > 0 ? `${name}{${pairs}} ${value}` : `${name} ${value}`);
            }
        }
        return `${lines.join("\n")}\n`;
    }
}

/** Metric names, in one place so dashboards and alert rules have a single source. */
export const METRIC = {
    httpRequests: "raayti_mcp_http_requests_total",
    toolCalls: "raayti_mcp_tool_calls_total",
    toolDurationMs: "raayti_mcp_tool_duration_ms_sum",
    introspection: "raayti_mcp_server_introspection_total",
    apiCalls: "raayti_mcp_api_calls_total",
} as const;
