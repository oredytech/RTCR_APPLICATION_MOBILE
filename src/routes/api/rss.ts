import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";

// Le flux RSS est celui du site.
export const Route = createFileRoute("/api/rss")({
  server: {
    handlers: {
      GET: async () => Response.redirect("https://www.rtcr.net/rss.xml", 302),
    },
  },
});
