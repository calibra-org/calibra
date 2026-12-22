/// <reference types="next/image-types/global" />
import type { Metadata } from "next";

import appleIcon from "./apple-icon.png";
import icon from "./icon.svg";

/** Raayti's own tab icon: the designer and the pages that belong to no shop. A shop's pages show the shop's. */
export const raaytiIcons: Metadata["icons"] = { icon: { url: icon.src, type: "image/svg+xml" }, apple: appleIcon.src };
