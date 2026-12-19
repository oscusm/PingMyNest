import type { MetadataRoute } from "next";
import { SITE_NAME } from "@/lib/site";

/** Lets students add the site to their Home Screen, which iPhones require for notifications. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: SITE_NAME,
    short_name: "PingMyNest",
    description: "USM seat alerts and what's open on campus today.",
    start_url: "/open",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffc72c",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
