import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "OneFleet",
    short_name: "OneFleet",
    description: "OneFleet 系統管理員入口",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#002147",
    icons: [
      {
        src: "/icon-512x512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/favicon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  };
}
