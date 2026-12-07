"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";

import { EMPTY_PROOF, proofIsEmpty, ReauthField, type ReauthProof, useReauthToken } from "#/components/reauth-field";
import { Button } from "#/components/ui/button";
import { useCopyToClipboard } from "#/components/ui/data-grid/cells/copy-button";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { RadioCard, RadioGroup } from "#/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Copy } from "#/icons";
import { type AiAccess, useCreatePersonalToken } from "#/lib/queries/ai";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { apiErrorCode } from "#/views/profile/errors";

import {
    DEFAULT_LIFETIME,
    LIFETIME_CHOICES,
    type LifetimeChoice,
    lifetimeDays,
    TOKEN_NAME_MAX,
    tokenFormProblem,
} from "./token-model";

/** Create errors this dialog explains; anything else reads as the API's message or a generic failure. */
const CREATE_ERRORS: ReadonlySet<string> = new Set([
    "E_AI_TOKEN_LIMIT",
    "E_AI_DISABLED",
    "E_AI_STAFF_ACCESS",
    "E_REAUTH_FAILED",
    "E_REAUTH_REQUIRED",
    "E_REAUTH_CODE_INVALID",
    "E_INVALID_CREDENTIALS",
]);

interface CreateTokenDialogProps {
    open: boolean;
    onClose: () => void;
    /** What the member may give the token (`tokenAccessOptions`); never empty when the dialog opens. */
    accessOptions: AiAccess[];
}

/**
 * Create a personal token (`docs/mcp.md` §4.3), for MCP clients that cannot sign in with OAuth: a
 * name, an access level, a lifetime and a fresh re-auth bound to `ai.token`. The token comes back
 * once; the dialog then shows it with a copy button and never again.
 */
export function CreateTokenDialog({ open, onClose, accessOptions }: CreateTokenDialogProps) {
    const t = useTranslations("ai.tokens.create");
    const common = useTranslations("ai.common");
    const create = useCreatePersonalToken();
    const reauthToken = useReauthToken("ai.token");
    const copy = useCopyToClipboard();
    const [name, setName] = useState("");
    const [access, setAccess] = useState<AiAccess | null>(accessOptions[0] ?? null);
    const [lifetime, setLifetime] = useState<LifetimeChoice>(DEFAULT_LIFETIME);
    const [proof, setProof] = useState<ReauthProof>(EMPTY_PROOF);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [token, setToken] = useState<string | null>(null);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        setError(null);
        const problem = tokenFormProblem({ name, access, proofEmpty: proofIsEmpty(proof) });
        if (problem !== null || access === null) {
            setError(t(`problems.${problem ?? "accessRequired"}`, { max: TOKEN_NAME_MAX }));
            return;
        }
        setBusy(true);
        try {
            const reauth = await reauthToken(proof);
            const result = await create.mutateAsync({
                name: name.trim(),
                access,
                expires_in_days: lifetimeDays(lifetime),
                reauth_token: reauth,
            });
            setToken(result.data.token);
        } catch (failure) {
            const code = apiErrorCode(failure);
            setError(
                code !== null && CREATE_ERRORS.has(code)
                    ? t(`errors.${code}` as Parameters<typeof t>[0])
                    : (proxyErrorMessage(failure) ?? t("errors.failed")),
            );
        } finally {
            setBusy(false);
        }
    };

    if (token !== null) {
        return (
            <Dialog
                open={open}
                onOpenChange={(next) => !next && onClose()}
                title={t("created.title")}
                description={t("created.description")}
                footer={
                    <Button variant="primary" onClick={onClose}>
                        {t("created.done")}
                    </Button>
                }
            >
                <div className="grid gap-3">
                    <div className="flex items-center gap-2">
                        <Input
                            readOnly
                            dir="ltr"
                            value={token}
                            aria-label={t("created.label")}
                            data-testid="personal-token-value"
                            onFocus={(event) => event.currentTarget.select()}
                        />
                        <Button type="button" onClick={() => copy(token)}>
                            <Copy aria-hidden="true" />
                            {t("created.copy")}
                        </Button>
                    </div>
                    <p className="text-muted-foreground text-meta">{t("created.envNote")}</p>
                </div>
            </Dialog>
        );
    }

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => !next && !busy && onClose()}
            title={t("title")}
            description={t("description")}
            footer={
                <>
                    <Button variant="ghost" onClick={onClose} disabled={busy}>
                        {t("cancel")}
                    </Button>
                    <Button variant="primary" type="submit" form="ai-token-form" isLoading={busy} disabled={busy}>
                        {t("submit")}
                    </Button>
                </>
            }
        >
            <form id="ai-token-form" onSubmit={submit} className="grid gap-4" noValidate>
                <div className="grid gap-2">
                    <Label htmlFor="ai-token-name">{t("name")}</Label>
                    <Input
                        id="ai-token-name"
                        value={name}
                        maxLength={TOKEN_NAME_MAX}
                        placeholder={t("namePlaceholder")}
                        autoComplete="off"
                        onChange={(event) => setName(event.target.value)}
                    />
                </div>
                <fieldset className="grid gap-2">
                    <legend className="mb-2 font-medium text-ui">{t("access")}</legend>
                    <RadioGroup value={access ?? ""} onValueChange={(value) => setAccess(value as AiAccess)} className="gap-2">
                        {accessOptions.map((option) => (
                            <RadioCard key={option} value={option} className="items-start py-2.5">
                                <span className="flex min-w-0 flex-col gap-0.5">
                                    <span className="font-medium text-foreground text-ui">{common(`access.${option}`)}</span>
                                    <span className="text-meta text-muted-foreground">{common(`accessHint.${option}`)}</span>
                                </span>
                            </RadioCard>
                        ))}
                    </RadioGroup>
                </fieldset>
                <div className="grid gap-2">
                    <Label htmlFor="ai-token-lifetime">{t("lifetime")}</Label>
                    <Select value={lifetime} onValueChange={(value) => setLifetime(value as LifetimeChoice)}>
                        <SelectTrigger id="ai-token-lifetime">
                            <SelectValue>{(value) => lifetimeLabel(t, value as LifetimeChoice)}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            {LIFETIME_CHOICES.map((choice) => (
                                <SelectItem key={choice} value={choice}>
                                    {lifetimeLabel(t, choice)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <ReauthField id="ai-token-proof" value={proof} onChange={setProof} />
                {error !== null && (
                    <p role="alert" className="text-danger text-ui">
                        {error}
                    </p>
                )}
            </form>
        </Dialog>
    );
}

function lifetimeLabel(t: ReturnType<typeof useTranslations<"ai.tokens.create">>, choice: LifetimeChoice): string {
    return choice === "never" ? t("lifetimeNever") : t("lifetimeDays", { days: Number(choice) });
}
