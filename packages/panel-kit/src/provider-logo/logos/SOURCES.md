# Provider logo sources

Official brand marks of the third-party providers the operator panels name. Every file is a local copy; nothing is hotlinked. SVGs were trimmed by hand: the square brand mark was kept, the wordmark, editor metadata, `<style>` blocks and clip paths were removed, and the viewBox was tightened to the mark. Colours are the provider's own.

A new integration adds its file here, a row below, and an entry in `../registry.ts`.

| File | Provider | Source | Retrieved | Notes |
| --- | --- | --- | --- | --- |
| `zarinpal.logo.svg` | ZarinPal (زرین‌پال) | https://www.zarinpal.com/section-logos/logo-blue.svg | 2026-11-29 | Square mark from the homepage, unchanged apart from cleanup. |
| `zibal.logo.svg` | Zibal (زیبال) | https://zibal.ir/_next/static/media/logo-zibal.a6e7a0b1.svg | 2026-11-29 | Four-diamond mark cut out of the homepage lockup. |
| `idpay.logo.svg` | IDPay (آیدی‌پی) | https://static.idpay.ir/logo/v2/logo.svg | 2026-11-29 | Wallet mark cut out of the wordmark. idpay.ir serves an expired TLS certificate, so it was fetched with certificate checks off. The site's own icon (https://static.idpay.ir/icons/v2/icon-192.png) shows the same mark. |
| `nextpay.logo.png` | NextPay (نکست‌پی) | https://nextpay.org/storage/2021/12/favicon.ico.png | 2026-11-29 | 128×128 PNG. This is the mark the site header uses; there is no SVG on nextpay.org. |
| `payir.logo.svg` | Pay.ir (پی‌دات‌آی‌آر) | https://web.archive.org/web/20240729101722/https://www.pay.ir/assets/images/logo.svg | 2026-11-29 | pay.ir does not resolve outside Iran, so this comes from the Wayback Machine copy of the official site (July 2024). The double-chevron mark was cut out of the wordmark. It matches the site's apple-touch-icon. Newer snapshots (2025+) show a hijacked or placeholder page, not the official site. |
| `kavenegar.logo.svg` | Kavenegar (کاوه‌نگار) | https://kavenegar.com/images/logo.svg | 2026-11-29 | Circular mark, unchanged apart from cleanup. |
| `smsir.logo.svg` | SMS.ir | https://sms.ir/wp-content/uploads/2025/04/Logo-SMS.ir_.zip (linked from https://sms.ir/sms-brand-book) | 2026-11-29 | The yellow wave mark from the official logo pack (`SMS.ir BLACK.svg`), without the wordmark. |
| `ghasedak.logo.png` | Ghasedak (قاصدک) | https://ghasedak.me/img/favicon/android-icon-192x192.png | 2026-11-29 | 192×192 PNG. There is no SVG mark on ghasedak.me (the header logo is a WebP lockup). |

Calibra's own options (`cod`, `bank_transfer`, `mock`, `platform`, `log`, `smtp`) have no logo. They use icons from `@calibra/panel-kit/icons` instead.
