import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Equity Desk",
    short_name: "Equity Desk",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#00a86b",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
