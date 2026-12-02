import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Undugu Vero Studio",
    short_name: "UVSE Studio",
    description: "Content management workspace for Undugu Vero.",
    start_url: "/studio",
    scope: "/",
    display: "standalone",
    background_color: "#f4f8f7",
    theme_color: "#164e58",
    icons: [
      {
        src: "/pwa-192x192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
