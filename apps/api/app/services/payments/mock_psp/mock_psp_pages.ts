import type { MockPayment } from "#services/payments/mock_psp/mock_psp_service";

/**
 * Server-rendered Persian (RTL) pages for the mock PSP and the dev shopper return screens. Plain
 * template strings — no view engine dependency — with every interpolated value escaped. Styling
 * is inline so the pages work with nothing but the API running.
 */

export function escapeHtml(value: unknown): string {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

const fa = new Intl.NumberFormat("fa-IR");

function formatAmounts(payment: MockPayment): { rial: string; toman: string } {
    const rial = payment.currency === "IRT" ? payment.amount * 10 : payment.amount;
    return { rial: fa.format(rial), toman: fa.format(rial / 10) };
}

const STYLES = `
:root { --bg:#f3f5f9; --card:#fff; --ink:#1d2433; --muted:#667085; --line:#e4e7ec; --brand:#0f766e; --brand-ink:#fff;
  --ok:#067647; --warn:#b54708; --bad:#b42318; --chip:#ecfdf3; }
* { box-sizing:border-box; }
body { margin:0; background:var(--bg); color:var(--ink); font:15px/1.7 Tahoma, "Vazirmatn", system-ui, sans-serif; }
.wrap { max-width:560px; margin:0 auto; padding:24px 16px 48px; }
.test-banner { background:#fffaeb; border:1px solid #fedf89; color:var(--warn); border-radius:10px; padding:8px 12px; font-size:13px; margin-bottom:16px; }
.card { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:20px; margin-bottom:16px; }
.brand { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:16px; }
.brand h1 { margin:0; font-size:18px; }
.logo { width:40px; height:40px; border-radius:10px; background:var(--brand); color:var(--brand-ink); display:grid; place-items:center; font-weight:bold; }
.row { display:flex; justify-content:space-between; gap:12px; padding:8px 0; border-bottom:1px dashed var(--line); }
.row:last-child { border-bottom:0; }
.row span:first-child { color:var(--muted); }
.amount { font-size:22px; font-weight:bold; color:var(--brand); }
.ltr { direction:ltr; unicode-bidi:embed; font-family:ui-monospace, Menlo, monospace; }
.timer { font-weight:bold; color:var(--warn); }
.outcomes { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
.outcomes button, .btn { font:inherit; border-radius:10px; border:1px solid var(--line); background:#fff; padding:10px 12px; cursor:pointer; text-align:start; color:inherit; text-decoration:none; display:block; }
.outcomes button:hover, .btn:hover { border-color:var(--brand); }
.outcomes button.primary, .btn.primary { background:var(--brand); color:var(--brand-ink); border-color:var(--brand); grid-column:1 / -1; text-align:center; }
.outcomes small { display:block; color:var(--muted); font-size:12px; }
.outcomes button.primary small { color:#ccfbef; }
.delay { display:flex; align-items:center; gap:8px; margin-top:10px; color:var(--muted); font-size:13px; }
.delay input { width:80px; font:inherit; padding:4px 8px; border:1px solid var(--line); border-radius:8px; }
.status { text-align:center; padding:28px 20px; }
.status .icon { font-size:40px; }
.status.ok h2 { color:var(--ok); } .status.bad h2 { color:var(--bad); } .status.wait h2 { color:var(--warn); }
.footer { text-align:center; color:var(--muted); font-size:12px; }
@media (max-width:420px) { .outcomes { grid-template-columns:1fr; } }
`;

function layout(title: string, body: string, script = ""): string {
    return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>${STYLES}</style>
</head>
<body><main class="wrap">${body}</main>${script ? `<script>${script}</script>` : ""}</body>
</html>`;
}

const TEST_BANNER = `<div class="test-banner" role="note">محیط تست — این یک درگاه آزمایشی است و هیچ پولی جابه‌جا نمی‌شود.</div>`;

function summary(payment: MockPayment): string {
    const amounts = formatAmounts(payment);
    return `<div class="card">
  <div class="brand"><h1>درگاه آزمایشی</h1><div class="logo" aria-hidden="true">PSP</div></div>
  <div class="row"><span>پذیرنده</span><strong>${escapeHtml(payment.merchantName)}</strong></div>
  <div class="row"><span>مبلغ قابل پرداخت</span><span class="amount">${amounts.rial} ریال</span></div>
  <div class="row"><span>معادل</span><span>${amounts.toman} تومان</span></div>
  <div class="row"><span>شماره سفارش</span><span class="ltr">${escapeHtml(payment.orderId ?? "—")}</span></div>
  <div class="row"><span>توضیحات</span><span>${escapeHtml(payment.description)}</span></div>
  <div class="row"><span>شناسه پرداخت (Authority)</span><span class="ltr" style="font-size:12px">${escapeHtml(payment.authority)}</span></div>
</div>`;
}

/** The hosted payment page with one button per outcome. */
export function renderPaymentPage(payment: MockPayment, actionUrl: string): string {
    const button = (outcome: string, label: string, hint: string, primary = false) =>
        `<button type="submit" name="outcome" value="${outcome}"${primary ? ' class="primary"' : ""}>${label}<small>${hint}</small></button>`;
    const body = `${TEST_BANNER}${summary(payment)}
<div class="card">
  <div class="row"><span>کارت آزمایشی</span><span class="ltr">${escapeHtml(payment.cardPan)}</span></div>
  <div class="row"><span>زمان باقی‌مانده</span><span class="timer" id="timer" data-expires="${payment.expiresAt}">—</span></div>
</div>
<form method="post" action="${escapeHtml(actionUrl)}" class="card">
  <div class="outcomes">
    ${button("success", "پرداخت موفق", "Status=OK ← verify: ۱۰۰", true)}
    ${button("cancel", "انصراف کاربر", "Status=NOK")}
    ${button("insufficient_funds", "موجودی ناکافی", "Status=NOK")}
    ${button("card_blocked", "کارت مسدود", "Status=NOK")}
    ${button("wrong_pin", "رمز / OTP نادرست", "Status=NOK")}
    ${button("bank_timeout", "قطع ارتباط بانک", "پرداخت انجام می‌شود ولی بازگشتی نیست")}
    ${button("duplicate_callback", "بازگشت تکراری", "callback دو بار ارسال می‌شود")}
    ${button("success_delayed", "تأیید با تأخیر", "verify تا پایان مهلت: در حال تسویه")}
  </div>
  <label class="delay">تأخیر تسویه (ثانیه) <input type="number" name="delay_seconds" min="1" max="3600" value="30" dir="ltr"></label>
</form>
<p class="footer">Calibra mock PSP · ZarinPal v4 dialect</p>`;
    const script = `(function(){var el=document.getElementById("timer");if(!el)return;var end=Number(el.dataset.expires);
var f=new Intl.NumberFormat("fa-IR",{minimumIntegerDigits:2});function tick(){var s=Math.max(0,Math.floor((end-Date.now())/1000));
el.textContent=f.format(Math.floor(s/60))+":"+f.format(s%60);if(s===0){location.reload();return;}setTimeout(tick,1000);}tick();})();`;
    return layout("درگاه پرداخت آزمایشی", body, script);
}

/** Shown after "bank timeout": the money is taken but the shopper is never sent back. */
export function renderTimeoutPage(payment: MockPayment): string {
    return layout(
        "در انتظار پاسخ بانک",
        `${TEST_BANNER}${summary(payment)}
<div class="card status wait"><div class="icon" aria-hidden="true">◷</div><h2>در انتظار پاسخ بانک…</h2>
<p>مبلغ از حساب کسر شد اما ارتباط با بانک قطع شده و به فروشگاه بازگردانده نمی‌شوید.<br>
پذیرنده باید با <span class="ltr">payments:reconcile</span> وضعیت را از PSP استعلام و تأیید کند.</p></div>`,
    );
}

/** The page for a payment already acted on or expired. */
export function renderClosedPage(payment: MockPayment, returnUrl: string, expired: boolean): string {
    const title = expired ? "مهلت پرداخت به پایان رسید" : "این پرداخت قبلاً انجام شده است";
    return layout(
        title,
        `${TEST_BANNER}${summary(payment)}
<div class="card status bad"><h2>${title}</h2><a class="btn primary" href="${escapeHtml(returnUrl)}">بازگشت به فروشگاه</a></div>`,
    );
}

export function renderNotFoundPage(): string {
    return layout(
        "پرداخت یافت نشد",
        `${TEST_BANNER}<div class="card status bad"><h2>شناسه پرداخت نامعتبر است</h2><p>این پرداخت وجود ندارد یا منقضی شده است.</p></div>`,
    );
}

/** Dev-only shopper return screen (`/__mock/shop/checkout/{success,failed}`). */
export function renderReturnPage(args: {
    kind: "success" | "failed" | "pending";
    orderNumber: string | null;
    orderKey: string | null;
    reason: string | null;
    reasonText: string | null;
}): string {
    const heading = { success: "پرداخت با موفقیت انجام شد", failed: "پرداخت ناموفق بود", pending: "پرداخت در حال بررسی است" }[
        args.kind
    ];
    const icon = { success: "✓", failed: "✕", pending: "◷" }[args.kind];
    const tone = { success: "ok", failed: "bad", pending: "wait" }[args.kind];
    const rows = [
        args.orderNumber
            ? `<div class="row"><span>شماره سفارش</span><strong class="ltr">${escapeHtml(args.orderNumber)}</strong></div>`
            : "",
        args.orderKey
            ? `<div class="row"><span>کلید سفارش</span><span class="ltr" style="font-size:12px">${escapeHtml(args.orderKey)}</span></div>`
            : "",
        args.reasonText ? `<div class="row"><span>علت</span><span>${escapeHtml(args.reasonText)}</span></div>` : "",
        args.reason ? `<div class="row"><span>کد</span><span class="ltr">${escapeHtml(args.reason)}</span></div>` : "",
    ].join("");
    return layout(
        heading,
        `<div class="test-banner" role="note">صفحهٔ بازگشت آزمایشی — تا زمان پیاده‌سازی صفحات checkout فروشگاه.</div>
<div class="card status ${tone}"><div class="icon" aria-hidden="true">${icon}</div><h2>${heading}</h2></div>
${rows ? `<div class="card">${rows}</div>` : ""}`,
    );
}
