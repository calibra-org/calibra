"use client";

import type { Locale } from "@raayti/shared/i18n";
import { Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { ProductPicker } from "#/components/business/product-picker";
import { PageHeader } from "#/components/PageHeader";
import { Button, IconButton } from "#/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { NumberField } from "#/components/ui/number-field";
import { ProviderLogo } from "#/components/ui/provider-logo";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { formatCountry } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { type CreateOrderInput, useCreateOrder } from "#/lib/queries/orders";
import { usePaymentGateways } from "#/lib/queries/payments";

const COUNTRY_OPTIONS = ["IR", "TR", "AE", "DE"] as const;

interface OrderLine {
    productId: number;
    quantity: number;
    /** Picker option snapshot so the row renders name + SKU without a refetch. */
    label: string;
    sublabel?: string;
}

interface PaymentMethod {
    id: number;
    code: string;
    title: string;
}

/**
 * Manual order entry shell. Fetches the tenant's enabled payment gateways client-side and resolves
 * each gateway's localized title before handing the form a flat method list. The form itself only
 * mounts once the gateways resolve so its `paymentGatewayId` initializer has real data to seed from.
 */
export function NewOrder() {
    const locale = useLocale() as Locale;
    const tCommon = useTranslations("Common");
    const { data: gateways, isPending, refetch } = usePaymentGateways();

    const paymentMethods = useMemo<PaymentMethod[]>(
        () =>
            (gateways ?? []).map((gateway) => ({
                id: gateway.id,
                code: gateway.code,
                title: gateway.title[locale === "fa" ? "fa" : "en"],
            })),
        [gateways, locale],
    );

    if (isPending) return <NewOrderSkeleton />;
    /** Only a failed first load lands here; a failed background refetch keeps the half-filled form mounted. */
    if (gateways === undefined) {
        return (
            <section className="flex flex-col gap-3 p-6 text-center">
                <p className="text-muted-foreground text-ui">{tCommon("errorLoading")}</p>
                <Button variant="outline" size="sm" onClick={() => refetch()} className="self-center">
                    {tCommon("retry")}
                </Button>
            </section>
        );
    }

    return <NewOrderForm paymentMethods={paymentMethods} />;
}

/** Loading placeholder for the manual-order editor — two-column layout matching the live form. */
function NewOrderSkeleton() {
    return (
        <section className="flex flex-col gap-6">
            <Skeleton className="h-12 w-64" />
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
                <div className="flex flex-col gap-4">
                    <Skeleton className="h-48 w-full" />
                    <Skeleton className="h-32 w-full" />
                    <Skeleton className="h-40 w-full" />
                </div>
                <div className="flex flex-col gap-4">
                    <Skeleton className="h-24 w-full" />
                    <Skeleton className="h-10 w-full" />
                </div>
            </div>
        </section>
    );
}

interface NewOrderFormProps {
    paymentMethods: PaymentMethod[];
}

/**
 * Manual order entry. The new endpoint requires a `payment_gateway_id` (the dropdown is the
 * resolved list of enabled gateways) and at least one line. Save-as-draft and place-order both
 * POST to `/admin/orders`; place-order then optionally walks the state machine to `pending` so the
 * order shows up in the live tab right away.
 */
function NewOrderForm({ paymentMethods }: NewOrderFormProps) {
    const t = useTranslations("Orders.new");
    const addressT = useTranslations("Orders.new.address");
    const router = useRouter();
    const create = useCreateOrder();

    const [billing, setBilling] = useState<CreateOrderInput["billing_address"]>({
        first_name: "",
        last_name: "",
        address_line_1: "",
        city: "",
        country: "IR",
    });
    const [shippingSame, setShippingSame] = useState(true);
    const [shipping, setShipping] = useState<CreateOrderInput["billing_address"]>({ ...billing });
    const [lines, setLines] = useState<OrderLine[]>([]);
    const [paymentGatewayId, setPaymentGatewayId] = useState<number | null>(paymentMethods[0]?.id ?? null);
    const [customerNote, setCustomerNote] = useState("");

    const submit = async () => {
        if (paymentGatewayId === null) {
            toast.add({ title: t("createFailed"), timeout: 3500, data: { tone: "error" } });
            return;
        }
        const numericLines = lines
            .map((line) => ({ product_id: line.productId, quantity: line.quantity }))
            .filter((line) => line.quantity > 0);
        if (numericLines.length === 0) {
            toast.add({ title: t("createFailed"), timeout: 3500, data: { tone: "error" } });
            return;
        }
        try {
            const result = await create.mutateAsync({
                billing_address: billing,
                shipping_address: shippingSame ? undefined : shipping,
                payment_gateway_id: paymentGatewayId,
                customer_note: customerNote || null,
                lines: numericLines,
            });
            toast.add({ title: t("created"), timeout: 2500, data: { tone: "success" } });
            router.push(`/orders/${result.data.id}` as never);
        } catch {
            toast.add({ title: t("createFailed"), timeout: 3500, data: { tone: "error" } });
        }
    };

    return (
        <section className="flex max-w-[72rem] flex-col gap-4">
            <PageHeader
                title={t("title")}
                subtitle={t("subtitle")}
                back={{ href: "/orders", label: t("backToOrders") }}
                primaryAction={
                    <Button variant="primary" size="sm" onClick={submit} disabled={create.isPending}>
                        {t("place")}
                    </Button>
                }
            />

            <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
                <div className="flex flex-col gap-4">
                    <AddressCard
                        title={t("billing")}
                        addressT={addressT}
                        value={billing}
                        onChange={(next) => {
                            setBilling(next);
                            if (shippingSame) setShipping(next);
                        }}
                    />
                    <Card>
                        <CardHeader className="flex flex-wrap items-center justify-between gap-2 pb-2">
                            <CardTitle className="shrink-0 text-ui">{t("shipping")}</CardTitle>
                            <div className="flex items-center gap-2 text-meta">
                                <Switch
                                    id="shipping-same-as-billing"
                                    checked={shippingSame}
                                    onCheckedChange={(value) => {
                                        const next = value === true;
                                        setShippingSame(next);
                                        if (next) setShipping(billing);
                                    }}
                                />
                                <label htmlFor="shipping-same-as-billing" className="cursor-pointer">
                                    {t("sameAsBilling")}
                                </label>
                            </div>
                        </CardHeader>
                        {!shippingSame && (
                            <CardContent>
                                <AddressFields addressT={addressT} value={shipping} onChange={setShipping} />
                            </CardContent>
                        )}
                    </Card>

                    <Card>
                        <CardHeader className="pb-2">
                            <CardTitle className="text-ui">{t("items")}</CardTitle>
                        </CardHeader>
                        <CardContent className="flex flex-col gap-3">
                            <ProductPicker
                                selectedIds={lines.map((line) => line.productId)}
                                onSelectionChange={(next) =>
                                    setLines((current) => current.filter((line) => next.includes(line.productId)))
                                }
                                onAdd={(option) =>
                                    setLines((current) =>
                                        current.some((line) => line.productId === Number(option.id))
                                            ? current
                                            : [
                                                  ...current,
                                                  {
                                                      productId: Number(option.id),
                                                      quantity: 1,
                                                      label: option.label,
                                                      sublabel: option.sublabel,
                                                  },
                                              ],
                                    )
                                }
                                onRemove={(id) => setLines((current) => current.filter((line) => line.productId !== id))}
                                placeholder={t("addProduct")}
                                hideChips
                            />
                            {lines.length === 0 ? (
                                <p className="text-muted-foreground text-ui">{t("noItems")}</p>
                            ) : (
                                <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                                    {lines.map((line) => (
                                        <li key={line.productId} className="flex items-center gap-3 p-2 text-ui">
                                            <div className="flex min-w-0 grow flex-col">
                                                <span className="truncate">{line.label}</span>
                                                {line.sublabel !== undefined && (
                                                    <span className="truncate text-muted-foreground text-meta" dir="ltr">
                                                        {line.sublabel}
                                                    </span>
                                                )}
                                            </div>
                                            <Label htmlFor={`qty-${line.productId}`} className="sr-only">
                                                {t("quantity")}
                                            </Label>
                                            <NumberField
                                                id={`qty-${line.productId}`}
                                                value={line.quantity}
                                                min={1}
                                                onValueChange={(next) =>
                                                    setLines((current) =>
                                                        current.map((row) =>
                                                            row.productId === line.productId
                                                                ? { ...row, quantity: Math.max(1, next ?? 1) }
                                                                : row,
                                                        ),
                                                    )
                                                }
                                                className="w-28 shrink-0"
                                            />
                                            <IconButton
                                                variant="ghost"
                                                tone="danger"
                                                onClick={() =>
                                                    setLines((current) =>
                                                        current.filter((row) => row.productId !== line.productId),
                                                    )
                                                }
                                                aria-label={t("remove")}
                                            >
                                                <Trash2 className="size-4" aria-hidden="true" />
                                            </IconButton>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="pb-2">
                            <CardTitle className="text-ui">{t("notes")}</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <Textarea rows={3} value={customerNote} onChange={(event) => setCustomerNote(event.target.value)} />
                        </CardContent>
                    </Card>
                </div>

                <aside className="flex flex-col gap-4">
                    <Card>
                        <CardHeader className="pb-2">
                            <CardTitle className="text-ui">{t("payment")}</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <Select
                                value={paymentGatewayId !== null ? String(paymentGatewayId) : undefined}
                                onValueChange={(value) => setPaymentGatewayId(value ? Number(value) : null)}
                            >
                                <SelectTrigger>
                                    <SelectValue placeholder={t("payment")}>
                                        {(value) => {
                                            const method = paymentMethods.find((m) => String(m.id) === value);
                                            if (method === undefined) return t("payment");
                                            return (
                                                <span className="inline-flex items-center gap-2">
                                                    <ProviderLogo code={method.code} size="xs" name={method.title} />
                                                    {method.title}
                                                </span>
                                            );
                                        }}
                                    </SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    {paymentMethods.map((method) => (
                                        <SelectItem key={method.id} value={String(method.id)}>
                                            <span className="inline-flex items-center gap-2">
                                                <ProviderLogo code={method.code} size="xs" name={method.title} />
                                                {method.title}
                                            </span>
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </CardContent>
                    </Card>
                </aside>
            </div>
        </section>
    );
}

interface AddressCardProps {
    title: string;
    addressT: ReturnType<typeof useTranslations>;
    value: CreateOrderInput["billing_address"];
    onChange: (next: CreateOrderInput["billing_address"]) => void;
}

function AddressCard({ title, addressT, value, onChange }: AddressCardProps) {
    return (
        <Card>
            <CardHeader className="pb-2">
                <CardTitle className="text-ui">{title}</CardTitle>
            </CardHeader>
            <CardContent>
                <AddressFields addressT={addressT} value={value} onChange={onChange} />
            </CardContent>
        </Card>
    );
}

interface AddressFieldsProps {
    addressT: ReturnType<typeof useTranslations>;
    value: CreateOrderInput["billing_address"];
    onChange: (next: CreateOrderInput["billing_address"]) => void;
}

function AddressFields({ addressT, value, onChange }: AddressFieldsProps) {
    const locale = useLocale() as Locale;
    const patch = (key: keyof CreateOrderInput["billing_address"], next: string) => onChange({ ...value, [key]: next });

    return (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Field label={addressT("firstName")} value={value.first_name} onChange={(v) => patch("first_name", v)} />
            <Field label={addressT("lastName")} value={value.last_name} onChange={(v) => patch("last_name", v)} />
            <Field label={addressT("phone")} value={value.phone ?? ""} onChange={(v) => onChange({ ...value, phone: v })} />
            <Field label={addressT("email")} value={value.email ?? ""} onChange={(v) => onChange({ ...value, email: v })} />
            <div className="md:col-span-2">
                <Field
                    label={addressT("addressLine1")}
                    value={value.address_line_1}
                    onChange={(v) => patch("address_line_1", v)}
                />
            </div>
            <div className="md:col-span-2">
                <Field
                    label={addressT("addressLine2")}
                    value={value.address_line_2 ?? ""}
                    onChange={(v) => onChange({ ...value, address_line_2: v })}
                />
            </div>
            <Field label={addressT("city")} value={value.city} onChange={(v) => patch("city", v)} />
            <Field
                label={addressT("postcode")}
                value={value.postcode ?? ""}
                onChange={(v) => onChange({ ...value, postcode: v })}
            />
            <div className="flex flex-col gap-1">
                <Label>{addressT("country")}</Label>
                <Select value={value.country} onValueChange={(v) => patch("country", typeof v === "string" ? v : "")}>
                    <SelectTrigger>
                        <SelectValue>{(v) => (typeof v === "string" ? formatCountry(v, locale) : null)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        {COUNTRY_OPTIONS.map((code) => (
                            <SelectItem key={code} value={code}>
                                {formatCountry(code, locale)}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>
        </div>
    );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (next: string) => void }) {
    return (
        <div className="flex flex-col gap-1">
            <Label>{label}</Label>
            <Input value={value} onChange={(event) => onChange(event.target.value)} />
        </div>
    );
}
