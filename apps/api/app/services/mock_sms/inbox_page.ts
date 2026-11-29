/**
 * Dev SMS inbox — a Mailpit-style page for the mock gateway, served at `GET /__mock/sms`. Fully
 * self-contained (inline CSS + JS, no CDN) and RTL. It polls `/__mock/sms/api/messages` so new
 * messages and delivery-report transitions appear live; phones are listed on the side, OTP codes
 * are highlighted and copyable, and the scenario bar flips the gateway into failure modes.
 */
export function renderInboxPage(): string {
    return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>صندوق پیامک آزمایشی — Calibra</title>
<style>
:root{--bg:#f6f7f9;--card:#fff;--fg:#0f172a;--muted:#64748b;--line:#e5e7eb;--brand:#2563eb;--ok:#16a34a;--warn:#d97706;--bad:#dc2626;--chip:#f1f5f9}
@media (prefers-color-scheme:dark){:root{--bg:#0b1020;--card:#121a2e;--fg:#e2e8f0;--muted:#94a3b8;--line:#1f2a44;--chip:#1a2440}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.7 Vazirmatn,Tahoma,"Segoe UI",system-ui,sans-serif}
header{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;padding:14px 20px;border-bottom:1px solid var(--line);background:var(--card);position:sticky;top:0;z-index:2}
h1{margin:0;font-size:17px}h1 small{color:var(--muted);font-weight:400;font-size:12px;margin-inline-start:8px}
.bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
input,select,button{font:inherit;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:8px;padding:6px 10px}
button{cursor:pointer}button.primary{background:var(--brand);border-color:var(--brand);color:#fff}button.danger{color:var(--bad)}
main{display:grid;grid-template-columns:240px 1fr;gap:16px;padding:16px 20px;max-width:1200px;margin:0 auto}
@media (max-width:760px){main{grid-template-columns:1fr}aside{order:2}}
aside{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:8px;align-self:start}
aside a{display:flex;justify-content:space-between;padding:8px 10px;border-radius:8px;color:inherit;text-decoration:none;direction:ltr}
aside a.active,aside a:hover{background:var(--chip)}aside .count{color:var(--muted);font-size:12px}
.msg{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin-bottom:10px}
.meta{display:flex;flex-wrap:wrap;gap:8px;align-items:center;color:var(--muted);font-size:12px;margin-bottom:8px}
.to{font-weight:700;color:var(--fg);direction:ltr;unicode-bidi:isolate}
.pill{padding:1px 8px;border-radius:999px;font-size:11px;font-weight:600;background:var(--chip)}
.pill.delivered{background:#dcfce7;color:#166534}.pill.sent{background:#dbeafe;color:#1e40af}.pill.failed{background:#fee2e2;color:#991b1b}.pill.queued{background:#fef3c7;color:#92400e}
.body{white-space:pre-wrap;font-size:15px}
.otp{display:inline-flex;align-items:center;gap:8px;margin-top:10px;padding:6px 14px;border-radius:10px;background:#eff6ff;border:1px dashed var(--brand);font:700 22px/1.2 Consolas,"SF Mono",monospace;letter-spacing:4px;direction:ltr;color:var(--brand)}
.otp button{font-size:12px;letter-spacing:0;padding:2px 8px}
.empty{padding:48px;text-align:center;color:var(--muted)}
.scenario{font-size:12px;color:var(--muted)}
</style>
</head>
<body>
<header>
  <h1>صندوق پیامک آزمایشی<small>Mock SMS gateway · Kavenegar wire format</small></h1>
  <div class="bar">
    <input id="q" type="search" placeholder="جستجو در متن…" />
    <select id="status"><option value="">همهٔ وضعیت‌ها</option><option value="delivered">تحویل‌شده</option><option value="sent">ارسال‌شده</option><option value="queued">در صف</option><option value="failed">ناموفق</option></select>
    <button id="flush" title="POST /__mock/sms/api/reports/flush">ارسال گزارش‌های تحویل</button>
    <button id="clear" class="danger">پاک کردن</button>
  </div>
</header>
<main>
  <aside><div id="phones"></div></aside>
  <section>
    <div class="bar scenario" style="margin-bottom:12px">
      <span>سناریو:</span>
      <select id="fail"><option value="">بدون خطا</option><option value="unauthorized">401 حساب غیرفعال</option><option value="invalid_key">403 کلید نامعتبر</option><option value="out_of_credit">418 اعتبار ناکافی</option><option value="invalid_number">411 شمارهٔ نامعتبر</option><option value="server_error">500 خطای سرور</option><option value="timeout">Timeout</option></select>
      <input id="failCount" type="number" min="1" value="1" style="width:64px" aria-label="تعداد" />
      <select id="outcome"><option value="delivered">گزارش: تحویل</option><option value="failed">گزارش: نرسید</option><option value="blacklisted">گزارش: بلاک</option></select>
      <button id="apply" class="primary">اعمال</button>
      <span id="cfg"></span>
    </div>
    <div id="list"></div>
  </section>
</main>
<script>
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
let phone = params.get("phone") || "";
const STATE = { delivered: "تحویل‌شده", sent: "ارسال‌شده", queued: "در صف", failed: "ناموفق" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (iso) => new Intl.DateTimeFormat("fa-IR", { dateStyle: "short", timeStyle: "medium" }).format(new Date(iso));
function highlight(text, otp) {
  const safe = esc(text);
  if (!otp) return safe;
  return safe.replace(otp, '<mark style="background:#fde68a;border-radius:4px;padding:0 2px">' + esc(otp) + "</mark>");
}
async function load() {
  const q = new URLSearchParams({ q: $("q").value, status: $("status").value });
  const all = await (await fetch("/__mock/sms/api/messages")).json();
  const shown = await (await fetch("/__mock/sms/api/messages?" + q + (phone ? "&phone=" + encodeURIComponent(phone) : ""))).json();
  const counts = {};
  for (const m of all.data) counts[m.receptor] = (counts[m.receptor] || 0) + 1;
  $("phones").innerHTML = '<a href="?" class="' + (phone ? "" : "active") + '"><span>همه</span><span class="count">' + all.data.length + "</span></a>" +
    Object.entries(counts).map(([p, n]) => '<a href="?phone=' + p + '" class="' + (p === phone ? "active" : "") + '"><span>' + p + '</span><span class="count">' + n + "</span></a>").join("");
  $("list").innerHTML = shown.data.length === 0 ? '<div class="empty">هنوز پیامکی نرسیده است.</div>' : shown.data.map((m) =>
    '<article class="msg"><div class="meta"><span class="to">' + esc(m.receptor) + '</span><span class="pill ' + m.state + '">' + STATE[m.state] + "</span><span>" + esc(m.status_text) + "</span><span>·</span><span>" + fmt(m.created_at) + "</span><span>·</span><span>" +
    (m.kind === "template" ? "الگو: " + esc(m.template) : "از " + esc(m.sender)) + "</span><span>·</span><span>" + m.segments + " بخش · " + m.cost.toLocaleString("fa-IR") + " ریال</span><span>#" + m.id + "</span></div>" +
    '<div class="body" dir="' + (/[\u0600-\u06FF]/.test(m.text) ? "rtl" : "ltr") + '">' + highlight(m.text, m.otp) + "</div>" +
    (m.otp ? '<div class="otp">' + esc(m.otp) + ' <button data-copy="' + esc(m.otp) + '">کپی</button></div>' : "") + "</article>").join("");
  const cfg = await (await fetch("/__mock/sms/api/config")).json();
  $("cfg").textContent = cfg.data.fail_next ? "خطای فعال: " + cfg.data.fail_next.kind + " ×" + cfg.data.fail_next.remaining : "";
}
document.addEventListener("click", (e) => { const v = e.target.dataset && e.target.dataset.copy; if (v) navigator.clipboard.writeText(v); });
$("q").addEventListener("input", load); $("status").addEventListener("change", load);
$("flush").onclick = async () => { await fetch("/__mock/sms/api/reports/flush", { method: "POST" }); load(); };
$("clear").onclick = async () => { await fetch("/__mock/sms/api/messages", { method: "DELETE" }); load(); };
$("apply").onclick = async () => {
  const kind = $("fail").value;
  await fetch("/__mock/sms/api/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fail_next: kind ? { kind, remaining: Number($("failCount").value) || 1 } : null, dlr_outcome: $("outcome").value }) });
  load();
};
load(); setInterval(load, 2500);
</script>
</body>
</html>`;
}
