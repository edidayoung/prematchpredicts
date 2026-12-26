import { createFileRoute, redirect } from "@tanstack/react-router";

/** A tracker's page used to live here; old links go on to its new address. */
export const Route = createFileRoute("/dashboard/trackers_/$trackerId")({
  beforeLoad: ({ params }) => {
    throw redirect({
      to: "/dashboard/edidangle/$trackerId",
      params: { trackerId: params.trackerId },
      replace: true,
    });
  },
});
