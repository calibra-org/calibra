import {
    Boxes,
    CreditCard,
    Globe,
    LifeBuoy,
    Lightbulb,
    type LucideIcon,
    MessageSquare,
    Package,
    Palette,
    Receipt,
    Users,
} from "#/icons";

/** The glyph of a topic's `icon` key (the console names them); an unknown key falls back to the lifebuoy. */
const TOPIC_ICONS: Record<string, LucideIcon> = {
    "credit-card": CreditCard,
    globe: Globe,
    package: Package,
    boxes: Boxes,
    palette: Palette,
    receipt: Receipt,
    users: Users,
    lightbulb: Lightbulb,
    "message-square": MessageSquare,
    "life-buoy": LifeBuoy,
};

export function topicIcon(key: string | null | undefined): LucideIcon {
    return (key ? TOPIC_ICONS[key] : undefined) ?? LifeBuoy;
}
