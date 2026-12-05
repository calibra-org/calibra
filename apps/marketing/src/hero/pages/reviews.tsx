import { reviewsPending } from "#/mocks/demo-shop";

import { catalog, people } from "./data";
import {
    Avatar,
    Badge,
    CountTabs,
    DateCell,
    GridCard,
    Icon,
    IsolatedText,
    num,
    Overflow,
    Page,
    PageHeader,
    Pager,
    Table,
    type Tone,
    Thumb,
    Toolbar,
} from "./kit";

/**
 * «نقد و بررسی‌ها» (`views/products/reviews/reviews-list.tsx`): the overflow only, the five tabs, the
 * toolbar, then the reviews: reviewer, product, stars, title over excerpt, status, votes, date. The
 * four waiting are the sidebar chip's.
 */

type ReviewStatus = "pending" | "approved" | "spam";

const STATUS: Record<ReviewStatus, { tone: Tone; label: string }> = {
    pending: { tone: "warning", label: "در انتظار" },
    approved: { tone: "success", label: "تأییدشده" },
    spam: { tone: "danger", label: "هرزنامه" },
};

const REVIEWS = [
    {
        who: people.sara,
        email: "sara.m@gmail.com",
        verified: true,
        product: 0,
        stars: 5,
        title: "دوربین فوق‌العاده",
        body: "عکس‌های شب واقعاً تمیز است و باتری یک روز کامل می‌ماند.",
        status: "pending",
        up: 0,
        down: 0,
        day: "امروز",
    },
    {
        who: people.negar,
        email: "negar.ahmadi@yahoo.com",
        verified: true,
        product: 1,
        stars: 4,
        title: "",
        body: "صدای خوبی دارد ولی جعبه کمی آسیب دیده بود.",
        status: "pending",
        up: 2,
        down: 0,
        day: "امروز",
        replied: false,
    },
    {
        who: people.amir,
        email: "amir.h@outlook.com",
        verified: true,
        product: 2,
        stars: 5,
        title: "برای کار و درس عالی",
        body: "سبک است و صفحه‌نمایشش چشم را خسته نمی‌کند.",
        status: "approved",
        up: 14,
        down: 1,
        day: "دیروز",
        replied: true,
    },
    {
        who: people.kian,
        email: "kian.sadeghi@gmail.com",
        verified: false,
        product: 3,
        stars: 3,
        title: "",
        body: "بند ساعت زود خط می‌افتد، بقیه‌اش خوب است.",
        status: "pending",
        up: 0,
        down: 0,
        day: "دیروز",
    },
    {
        who: people.maryam,
        email: "maryam.rz@gmail.com",
        verified: true,
        product: 4,
        stars: 5,
        title: "شارژ سریع واقعی",
        body: "گوشی را در کمتر از یک ساعت پر می‌کند.",
        status: "approved",
        up: 9,
        down: 0,
        day: "۳ روز پیش",
        replied: true,
    },
    {
        who: people.omid,
        email: "omid.f@gmail.com",
        verified: false,
        product: 5,
        stars: 4,
        title: "قیمت مناسب",
        body: "با تخفیف ارزش خرید دارد، قلمش جدا فروخته می‌شود.",
        status: "pending",
        up: 1,
        down: 0,
        day: "۴ روز پیش",
    },
    {
        who: people.elham,
        email: "promo-deals@mail.xyz",
        verified: false,
        product: 7,
        stars: 1,
        title: "",
        body: "برای خرید ارزان به سایت ما سر بزنید…",
        status: "spam",
        up: 0,
        down: 3,
        day: "۶ روز پیش",
    },
    {
        who: people.ali,
        email: "ali.mousavi@gmail.com",
        verified: true,
        product: 8,
        stars: 5,
        title: "بهترین ماوس",
        body: "اسکرول نرم و دقیق، برای طراحی عالی است.",
        status: "approved",
        up: 6,
        down: 0,
        day: "۹ آذر",
        replied: true,
    },
] as const satisfies readonly { status: ReviewStatus; [field: string]: unknown }[];

function Stars({ value }: { value: number }) {
    return (
        <span className="inline-flex items-center gap-0.5">
            {[1, 2, 3, 4, 5].map((star) => (
                <Icon
                    key={star}
                    name="star"
                    className={star <= value ? "size-3 fill-star text-star" : "size-3 fill-muted text-muted"}
                />
            ))}
        </span>
    );
}

function Votes({ up, down }: { up: number; down: number }) {
    if (up === 0 && down === 0) return null;
    return (
        <span className="inline-flex gap-2.5 text-ui tabular-nums">
            <span
                className={`inline-flex items-center gap-1 ${up > 0 ? "font-medium text-foreground" : "text-muted-foreground"}`}
            >
                <Icon name="thumbsUp" className="size-3.5" />
                {num(up)}
            </span>
            <span
                className={`inline-flex items-center gap-1 ${down > 0 ? "font-medium text-foreground" : "text-muted-foreground"}`}
            >
                <Icon name="thumbsDown" className="size-3.5" />
                {num(down)}
            </span>
        </span>
    );
}

export default function ReviewsPage() {
    const rows = REVIEWS.map((review) => [
        <span key="who" className="flex min-w-0 items-center gap-2.5">
            <Avatar name={review.who.name} />
            <span className="flex min-w-0 flex-col">
                <span className="flex min-w-0 items-center gap-1">
                    <span className="truncate font-medium text-foreground text-ui">{review.who.name}</span>
                    {review.verified && <Icon name="badgeCheck" className="size-3.5 shrink-0 text-muted-foreground" />}
                </span>
                <span dir="ltr" className="block truncate text-end text-meta text-muted-foreground">
                    {review.email}
                </span>
            </span>
        </span>,
        <span key="product" className="flex min-w-0 items-center gap-2.5 text-foreground text-ui">
            <Thumb src={catalog[review.product]?.art} />
            <span className="truncate">
                <IsolatedText text={catalog[review.product]?.name ?? ""} />
            </span>
        </span>,
        <Stars key="stars" value={review.stars} />,
        <span key="body" className="flex min-w-0 items-start gap-1.5">
            {"replied" in review && review.replied && (
                <Icon name="cornerDownRight" className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className="flex min-w-0 flex-col">
                <span className="truncate text-foreground text-ui">{review.title === "" ? review.body : review.title}</span>
                {review.title !== "" && <span className="block truncate text-meta text-muted-foreground">{review.body}</span>}
            </span>
        </span>,
        <Badge key="status" tone={STATUS[review.status].tone}>
            {STATUS[review.status].label}
        </Badge>,
        <Votes key="votes" up={review.up} down={review.down} />,
        <DateCell key="date" day={review.day} />,
    ]);
    return (
        <Page>
            <PageHeader title="نقد و بررسی‌ها" subtitle={`${num(186)} دیدگاه`}>
                <Overflow />
            </PageHeader>
            <CountTabs
                tabs={[
                    ["همه", 186],
                    ["در انتظار", reviewsPending],
                    ["تأییدشده", 171],
                    ["هرزنامه", 9],
                    ["زباله‌دان", 2],
                ]}
            />
            <Toolbar search="جست‌وجو در دیدگاه‌ها، بازنگر، محصول…" />
            <GridCard pager={<Pager size={20} total={186} />}>
                <Table
                    select
                    more
                    columns={[
                        { label: "بازنگر", width: 176 },
                        { label: "محصول", width: 200 },
                        { label: "امتیاز", width: 96 },
                        { label: "نقد و پاسخ" },
                        { label: "وضعیت", width: 116 },
                        { label: "رأی‌ها", width: 104 },
                        { label: "تاریخ ثبت", width: 110, sort: "down" },
                    ]}
                    rows={rows}
                />
            </GridCard>
        </Page>
    );
}
