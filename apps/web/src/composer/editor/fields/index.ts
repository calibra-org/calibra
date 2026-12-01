import { registerField } from "../registries";

import { RangeControl, SegmentedControl, SelectControl, ToggleControl, ToneControl } from "./choice";
import { FaqItemsControl } from "./faq-items";
import { LinkColumnsControl } from "./footer/columns";
import { EmailControl, PhonesControl } from "./footer/contact";
import { TrustSealsControl } from "./footer/seals";
import { SocialLinksControl } from "./footer/social";
import { IconItemsControl } from "./icon-items";
import { ImageControl } from "./image";
import { LinkControl } from "./link";
import { CategoryControl, CollectionControl } from "./picker";
import { RichTextControl } from "./rich-text";
import { TextControl } from "./text";

/**
 * Registers the generic field controls the settings panel renders from a section's schema. `slides`
 * belongs to the banners builder (`fields/slides`), and `legacy_source` is bookkeeping that never
 * shows. Idempotent: the shell calls it once when it loads.
 */
export function registerGenericFields(): void {
    registerField("text", TextControl);
    registerField("textarea", TextControl);
    registerField("toggle", ToggleControl);
    registerField("select", SelectControl);
    registerField("segmented", SegmentedControl);
    registerField("range", RangeControl);
    registerField("tone", ToneControl);
    registerField("collection", CollectionControl);
    registerField("category", CategoryControl);
    registerField("link", LinkControl);
    registerField("image", ImageControl);
    registerField("icon_items", IconItemsControl);
    registerField("link_columns", LinkColumnsControl);
    registerField("phones", PhonesControl);
    registerField("email", EmailControl);
    registerField("social_links", SocialLinksControl);
    registerField("trust_seals", TrustSealsControl);
    registerField("rich_text", RichTextControl);
    registerField("faq_items", FaqItemsControl);
}
