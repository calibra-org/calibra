import type { LucideIcon } from "lucide-react";
import I_arrowDown from "lucide-react/icons/arrow-down";
import I_arrowEnd from "lucide-react/icons/arrow-right";
import I_arrowUpDown from "lucide-react/icons/arrow-up-down";
import I_arrowUpRight from "lucide-react/icons/arrow-up-right";
import I_badgeCheck from "lucide-react/icons/badge-check";
import I_badgePercent from "lucide-react/icons/badge-percent";
import I_banknote from "lucide-react/icons/banknote";
import I_bell from "lucide-react/icons/bell";
import I_box from "lucide-react/icons/box";
import I_boxes from "lucide-react/icons/boxes";
import I_calendar from "lucide-react/icons/calendar-days";
import I_barChart from "lucide-react/icons/chart-column";
import I_check from "lucide-react/icons/check";
import I_checkCheck from "lucide-react/icons/check-check";
import I_chevronDown from "lucide-react/icons/chevron-down";
import I_chevronStart from "lucide-react/icons/chevron-left";
import I_chevronEnd from "lucide-react/icons/chevron-right";
import I_chevronsDownUp from "lucide-react/icons/chevrons-down-up";
import I_chevronsLeft from "lucide-react/icons/chevrons-left";
import I_chevronsRight from "lucide-react/icons/chevrons-right";
import I_chevronsUpDown from "lucide-react/icons/chevrons-up-down";
import I_circleCheck from "lucide-react/icons/circle-check";
import I_clock from "lucide-react/icons/clock";
import I_cornerDownRight from "lucide-react/icons/corner-down-right";
import I_creditCard from "lucide-react/icons/credit-card";
import I_download from "lucide-react/icons/download";
import I_more from "lucide-react/icons/ellipsis";
import I_externalLink from "lucide-react/icons/external-link";
import I_eye from "lucide-react/icons/eye";
import I_fileText from "lucide-react/icons/file-text";
import I_filter from "lucide-react/icons/filter";
import I_folder from "lucide-react/icons/folder";
import I_folderPlus from "lucide-react/icons/folder-plus";
import I_folderTree from "lucide-react/icons/folder-tree";
import I_gripVertical from "lucide-react/icons/grip-vertical";
import I_image from "lucide-react/icons/image";
import I_imageOff from "lucide-react/icons/image-off";
import I_inbox from "lucide-react/icons/inbox";
import I_info from "lucide-react/icons/info";
import I_layers from "lucide-react/icons/layers";
import I_layoutDashboard from "lucide-react/icons/layout-dashboard";
import I_layoutGrid from "lucide-react/icons/layout-grid";
import I_layoutList from "lucide-react/icons/layout-list";
import I_list from "lucide-react/icons/list";
import I_listOrdered from "lucide-react/icons/list-ordered";
import I_listTree from "lucide-react/icons/list-tree";
import I_lock from "lucide-react/icons/lock";
import I_menu from "lucide-react/icons/menu";
import I_messageSquare from "lucide-react/icons/message-square";
import I_minus from "lucide-react/icons/minus";
import I_monitor from "lucide-react/icons/monitor";
import I_package from "lucide-react/icons/package";
import I_palette from "lucide-react/icons/palette";
import I_panelLeft from "lucide-react/icons/panel-left";
import I_pencil from "lucide-react/icons/pencil";
import I_percent from "lucide-react/icons/percent";
import I_plus from "lucide-react/icons/plus";
import I_receipt from "lucide-react/icons/receipt-text";
import I_redo from "lucide-react/icons/redo-2";
import I_refresh from "lucide-react/icons/refresh-cw";
import I_ribbon from "lucide-react/icons/ribbon";
import I_rotateCcw from "lucide-react/icons/rotate-ccw";
import I_history from "lucide-react/icons/rotate-ccw-clock";
import I_search from "lucide-react/icons/search";
import I_settings from "lucide-react/icons/settings";
import I_sliders from "lucide-react/icons/settings-2";
import I_shieldCheck from "lucide-react/icons/shield-check";
import I_shoppingBag from "lucide-react/icons/shopping-bag";
import I_smartphone from "lucide-react/icons/smartphone";
import I_sparkles from "lucide-react/icons/sparkles";
import I_squareCheck from "lucide-react/icons/square-check";
import I_star from "lucide-react/icons/star";
import I_store from "lucide-react/icons/store";
import I_tag from "lucide-react/icons/tag";
import I_thumbsDown from "lucide-react/icons/thumbs-down";
import I_thumbsUp from "lucide-react/icons/thumbs-up";
import I_trash from "lucide-react/icons/trash-2";
import I_trendingUp from "lucide-react/icons/trending-up";
import I_triangleAlert from "lucide-react/icons/triangle-alert";
import I_truck from "lucide-react/icons/truck";
import I_undo from "lucide-react/icons/undo-2";
import I_upload from "lucide-react/icons/upload";
import I_userPlus from "lucide-react/icons/user-plus";
import I_wallet from "lucide-react/icons/wallet";
import I_wand from "lucide-react/icons/wand-sparkles";
import I_x from "lucide-react/icons/x";

/**
 * The hero pages' icons (`hero/pages/kit.tsx`), lucide's own components. The pages are browser chunks
 * fetched when a visitor opens one, so the single-path glyphs (`glyph-paths.ts`, built on the server
 * from each icon's raw data, which the browser build does not keep) are not available to them; the
 * HTML budget those glyphs serve does not apply to client-rendered pages either. The names match
 * the hero's glyph names, plus the ones only the pages draw.
 */
export const PAGE_ICONS = {
    arrowEnd: I_arrowEnd,
    badgePercent: I_badgePercent,
    barChart: I_barChart,
    bell: I_bell,
    box: I_box,
    calendar: I_calendar,
    check: I_check,
    chevronDown: I_chevronDown,
    chevronEnd: I_chevronEnd,
    chevronStart: I_chevronStart,
    circleCheck: I_circleCheck,
    clock: I_clock,
    creditCard: I_creditCard,
    checkCheck: I_checkCheck,
    download: I_download,
    messageSquare: I_messageSquare,
    triangleAlert: I_triangleAlert,
    gripVertical: I_gripVertical,
    history: I_history,
    info: I_info,
    layoutDashboard: I_layoutDashboard,
    lock: I_lock,
    menu: I_menu,
    minus: I_minus,
    monitor: I_monitor,
    package: I_package,
    palette: I_palette,
    plus: I_plus,
    receipt: I_receipt,
    redo: I_redo,
    refresh: I_refresh,
    search: I_search,
    settings: I_settings,
    shieldCheck: I_shieldCheck,
    shoppingBag: I_shoppingBag,
    smartphone: I_smartphone,
    store: I_store,
    trendingUp: I_trendingUp,
    truck: I_truck,
    undo: I_undo,
    userPlus: I_userPlus,
    wallet: I_wallet,
    x: I_x,
    arrowDown: I_arrowDown,
    arrowUpDown: I_arrowUpDown,
    arrowUpRight: I_arrowUpRight,
    badgeCheck: I_badgeCheck,
    banknote: I_banknote,
    boxes: I_boxes,
    chevronsDownUp: I_chevronsDownUp,
    chevronsLeft: I_chevronsLeft,
    chevronsRight: I_chevronsRight,
    chevronsUpDown: I_chevronsUpDown,
    cornerDownRight: I_cornerDownRight,
    more: I_more,
    externalLink: I_externalLink,
    eye: I_eye,
    fileText: I_fileText,
    filter: I_filter,
    folder: I_folder,
    folderPlus: I_folderPlus,
    folderTree: I_folderTree,
    image: I_image,
    imageOff: I_imageOff,
    inbox: I_inbox,
    layers: I_layers,
    layoutGrid: I_layoutGrid,
    layoutList: I_layoutList,
    list: I_list,
    listOrdered: I_listOrdered,
    listTree: I_listTree,
    panelLeft: I_panelLeft,
    pencil: I_pencil,
    percent: I_percent,
    ribbon: I_ribbon,
    rotateCcw: I_rotateCcw,
    sliders: I_sliders,
    sparkles: I_sparkles,
    squareCheck: I_squareCheck,
    star: I_star,
    tag: I_tag,
    thumbsDown: I_thumbsDown,
    thumbsUp: I_thumbsUp,
    trash: I_trash,
    upload: I_upload,
    wand: I_wand,
} as const satisfies Record<string, LucideIcon>;

export type PageGlyph = keyof typeof PAGE_ICONS;

/** Icons that point along the writing direction: drawn with `data-rtl-flip`. */
export const FLIPPED: ReadonlySet<PageGlyph> = new Set<PageGlyph>([
    "arrowEnd",
    "chevronEnd",
    "chevronStart",
    "chevronsLeft",
    "chevronsRight",
    "cornerDownRight",
    "arrowUpRight",
    "panelLeft",
]);
