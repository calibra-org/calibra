import type { Locale } from "@raayti/shared/i18n";
import { providerName } from "@raayti/shared/provider-logos";
import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { Button } from "#/components/ui/button";
import { CodeBlock } from "#/components/ui/code-block";
import { CodeBlockCopyButton } from "#/components/ui/code-block/code-block.client";
import { AlertTriangle, ExternalLink, Info } from "#/icons";
import { formatNumber } from "#/lib/format";

import { type ClientTab, ClientTabs } from "./client-tabs";
import {
    AI_CLIENTS,
    type AiClient,
    cursorInstallLink,
    oauthSnippets,
    type Snippet,
    TOKEN_CLIENTS,
    tokenEnvSnippet,
    tokenSnippets,
    vscodeInstallLink,
} from "./connect-snippets";

type Translate = Awaited<ReturnType<typeof getTranslations<"ai.connect">>>;

/** Rich-text tags of the guide's copy: a third-party app's own (English) UI label, and inline code. */
function richTags() {
    return {
        ui: (chunks: ReactNode) => (
            <bdi dir="ltr" className="rounded-sm bg-muted px-1.5 py-0.5 font-medium text-foreground">
                {chunks}
            </bdi>
        ),
        code: (chunks: ReactNode) => (
            <code
                dir="ltr"
                className="rounded-sm bg-muted px-1.5 py-0.5 font-mono [unicode-bidi:isolate] text-[0.92em] text-foreground"
            >
                {chunks}
            </code>
        ),
    };
}

async function Snippets({ snippets, t }: { snippets: Snippet[]; t: Translate }) {
    return (
        <div className="flex flex-col gap-3">
            {snippets.map((snippet) => (
                <CodeBlock
                    key={snippet.title + snippet.code}
                    code={snippet.code}
                    language={snippet.language}
                    title={snippet.title === "Terminal" ? t("terminal") : snippet.title}
                    copyLabel={t("copy")}
                    copiedLabel={t("copied")}
                />
            ))}
        </div>
    );
}

/** A numbered list of steps; each step is its text plus whatever it shows (snippets, a button). */
function Steps({ steps, locale }: { steps: ReactNode[]; locale: string }) {
    return (
        <ol className="flex flex-col gap-5">
            {steps.map((step, index) => (
                // oxlint-disable-next-line react/no-array-index-key -- a fixed, ordered list of steps that never reorders
                <li key={index} className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-3">
                    <span className="grid size-7 place-items-center rounded-full border border-border bg-card font-semibold text-foreground text-meta tabular-nums">
                        {formatNumber(index + 1, locale as Locale)}
                    </span>
                    <div className="flex min-w-0 flex-col gap-3 pt-1 text-foreground text-ui leading-7">{step}</div>
                </li>
            ))}
        </ol>
    );
}

function Note({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warning" }) {
    const Icon = tone === "warning" ? AlertTriangle : Info;
    return (
        <p className="flex items-start gap-2 text-meta text-muted-foreground leading-6">
            <Icon className="mt-1 size-3.5 shrink-0" aria-hidden="true" />
            <span>{children}</span>
        </p>
    );
}

/** The shop's MCP address with a copy button: the one thing every client needs. */
async function UrlField({ url, t }: { url: string; t: Translate }) {
    return (
        <div className="flex flex-col gap-2">
            <span className="font-medium text-foreground text-ui">{t("url.label")}</span>
            <div
                dir="ltr"
                className="flex min-h-10 items-center justify-between gap-2 rounded-md border border-border bg-inset ps-3 pe-1.5"
                data-testid="ai-mcp-url"
            >
                <code className="min-w-0 truncate font-mono text-foreground text-ui">{url}</code>
                <CodeBlockCopyButton code={url} label={t("copy")} copiedLabel={t("copied")} inline />
            </div>
            <span className="text-meta text-muted-foreground">{t("url.hint")}</span>
        </div>
    );
}

function InstallButton({ href, app, t }: { href: string; app: string; t: Translate }) {
    return (
        <div>
            {/* oxlint-disable-next-line jsx-a11y/control-has-associated-label -- the Button renders its icon and label inside this anchor */}
            <Button size="sm" render={<a href={href} />}>
                <ExternalLink aria-hidden="true" />
                {t("openApp", { app })}
            </Button>
        </div>
    );
}

function clientName(id: string, locale: string): string {
    return providerName(id, locale) ?? id;
}

/**
 * How to connect each MCP client with a sign-in (OAuth): the shop's address, then per client the
 * steps, commands and config, highlighted on the server. Rendered by the AI page and handed to the
 * client view, which shows it as the empty state and under the list of connected apps.
 */
export async function ConnectGuide({ url }: { url: string | null }) {
    const t = await getTranslations("ai.connect");
    const locale = await getLocale();
    if (url === null) return <MissingUrl t={t} />;
    const rich = richTags();
    const snippets = oauthSnippets(url);
    const approve = <p>{t.rich("approve", rich)}</p>;
    const text = (client: AiClient, key: "1" | "2" | "note") =>
        t.rich(`steps.${client}.${key}` as Parameters<Translate["rich"]>[0], rich);
    const step = (client: AiClient, key: "1" | "2") => <p>{text(client, key)}</p>;

    const panels: Record<AiClient, ReactNode[]> = {
        claude: [step("claude", "1"), step("claude", "2"), approve],
        claude_code: [
            <>
                {step("claude_code", "1")}
                <Snippets snippets={snippets.claude_code!} t={t} />
            </>,
            step("claude_code", "2"),
            approve,
        ],
        chatgpt: [step("chatgpt", "1"), step("chatgpt", "2"), approve],
        cursor: [
            <>
                {step("cursor", "1")}
                <InstallButton href={cursorInstallLink(url)} app="Cursor" t={t} />
                <Snippets snippets={snippets.cursor!} t={t} />
            </>,
            step("cursor", "2"),
            approve,
        ],
        vscode: [
            <>
                {step("vscode", "1")}
                <InstallButton href={vscodeInstallLink(url)} app="VS Code" t={t} />
                <Snippets snippets={snippets.vscode!} t={t} />
            </>,
            step("vscode", "2"),
            approve,
        ],
        codex: [
            <>
                {step("codex", "1")}
                <Snippets snippets={snippets.codex!} t={t} />
            </>,
            approve,
        ],
    };

    const tabs: ClientTab[] = AI_CLIENTS.map((client) => ({
        id: client,
        name: clientName(client, locale),
        panel: (
            <div className="flex flex-col gap-5">
                <Steps steps={panels[client]} locale={locale} />
                <Note>{text(client, "note")}</Note>
            </div>
        ),
    }));

    return (
        <div className="flex flex-col gap-6">
            <UrlField url={url} t={t} />
            <ClientTabs tabs={tabs} />
        </div>
    );
}

/**
 * How to use a personal token: make one, keep it in `RAAYTI_MCP_TOKEN`, point the client at it.
 * Only the clients that take a header are listed (Claude and ChatGPT only sign in).
 */
export async function TokenGuide({ url }: { url: string | null }) {
    const t = await getTranslations("ai.connect");
    const locale = await getLocale();
    if (url === null) return <MissingUrl t={t} />;
    const rich = richTags();
    const snippets = tokenSnippets(url);
    const tabs: ClientTab[] = TOKEN_CLIENTS.map((client) => ({
        id: client,
        name: clientName(client, locale),
        panel: (
            <div className="flex flex-col gap-3">
                <Snippets snippets={snippets[client]} t={t} />
                {client === "vscode" && <Note>{t("tokens.vscodeNote")}</Note>}
            </div>
        ),
    }));
    return (
        <div className="flex flex-col gap-6">
            <Steps
                locale={locale}
                steps={[
                    <p key="create">{t.rich("tokens.step1", rich)}</p>,
                    <>
                        <p>{t("tokens.step2")}</p>
                        <Snippets snippets={[tokenEnvSnippet()]} t={t} />
                    </>,
                    <>
                        <p>{t("tokens.step3")}</p>
                        <UrlField url={url} t={t} />
                        <ClientTabs tabs={tabs} />
                    </>,
                ]}
            />
            <Note tone="warning">{t("tokens.revoke")}</Note>
        </div>
    );
}

function MissingUrl({ t }: { t: Translate }) {
    return <Note tone="warning">{t("url.missing")}</Note>;
}
