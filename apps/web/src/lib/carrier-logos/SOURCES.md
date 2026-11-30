# Carrier logos (storefront copy)

Local copies of the carriers' official marks, shown next to shipping options at checkout and on the product page. They are byte-for-byte the files in [`packages/panel-kit/src/provider-logo/logos/`](../../../../../packages/panel-kit/src/provider-logo/logos/SOURCES.md), whose `SOURCES.md` records each file's official source URL and retrieval date. The storefront keeps its own copy because it never imports `@calibra/panel-kit`.

A new carrier adds its logo there first (with its `SOURCES.md` row), then copies it here and adds an entry to `src/lib/carriers.ts`. Never hotlink a carrier's asset.
