import { createFileRoute, redirect } from "@tanstack/react-router";

/** The Edidangle list used to live here; old links and bookmarks go on to its new address. */
export const Route = createFileRoute("/dashboard/trackers")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/edidangle", replace: true });
  },
});
