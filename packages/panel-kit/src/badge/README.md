# `Badge`

Tier-2 status / label pill. The visual primitive for every short labelled state in the admin — status columns, tag chips, count badges, "new" markers, etc. Tier-4 wrappers (`OrderStatusBadge`, `CouponStatusBadge`, `TimelineEventBadge`) map domain enums to `tone` so the same visual reads consistently across resources.

## API

```tsx
<Badge>Guest</Badge>                                  {/* neutral label (the default) */}
<Badge tone="danger">Out of stock</Badge>             {/* attention pill */}
<Badge variant="outline" tone="success" dot>Active</Badge> {/* status pill */}
<Badge variant="primary">3</Badge>                    {/* filled count — notification dots only */}
<Badge asChild><Link href="/orders/123">#10042</Link></Badge>
```

Calm by default (spec `apps/admin/docs/design-system.md` §6.7): colour lives in a 6px dot or a faint tint, never a solid fill.

| `variant` | `tone="default"` | `tone="info" / "success" / "warning" / "danger"` |
|---|---|---|
| `secondary` (**default**) | neutral label: grey fill, muted text, `rounded-sm` | **attention pill**: `tone/10` tint (`/14` dark) + tone text, `rounded-full` |
| `outline` | hairline, foreground text | hairline + tone text |
| `primary` | filled violet count (notification dot only); `default` is its deprecated alias | tone fill |
| `destructive` | the danger attention pill | — |

`dot`: the **status pill** — hairline outline, plain foreground text, a leading 6px dot in the tone colour, no fill. What `StatusBadge` renders. All badges are 20px tall, `text-meta`.

## Notes

- `asChild` via Radix Slot — wrap a `<Link>` or `<button>` while inheriting badge styling.
- Tones never spill into `secondary` foreground colour for `variant="secondary" tone="default"` — the variant alone defines the foreground.
- For inline non-status counts (e.g. "3 unread"), use `<Badge variant="secondary">3</Badge>`.
