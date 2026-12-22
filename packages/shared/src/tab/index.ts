export { type Attention, createAttention } from "./attention";
export { createTabController, type TabController, type TabSource } from "./controller";
export { tabIconSvg, tabIconUrl } from "./icon";
export { countNews, type NewsItem, parseSeenNews, rememberNews, type SeenNews } from "./seen";
export { resolveTab, type TabFace, type TabJob, type TabMark, type TabSignals } from "./state";
export {
    absoluteTitle,
    clipTitleText,
    composeTitle,
    tidyTitleText,
    TITLE_LIMITS,
    TITLE_SEPARATOR,
    titleParts,
    titleTemplate,
    titleValue,
    UNSAVED_LEAD,
} from "./title";
