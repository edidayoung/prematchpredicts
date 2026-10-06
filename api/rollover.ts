// Rollover API endpoint - create, fetch, delete trackers
import type { APIRoute } from "@tanstack/start";
import {
  getRolloverTrackers,
  getRolloverTracker,
  createRolloverTracker,
  deleteRolloverTracker,
} from "@/lib/rollover.functions";

export const POST: APIRoute = async ({ request }) => {
  try {
    const body = await request.json();
    const { action } = body;

    if (action === "create") {
      const { name, startingBalance } = body;

      if (!name || !startingBalance) {
        return new Response(
          JSON.stringify({ success: false, error: "Name and starting balance required" }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }

      if (startingBalance < 1000) {
        return new Response(
          JSON.stringify({ success: false, error: "Minimum starting balance is ₦1,000" }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }

      const tracker = await createRolloverTracker(name, startingBalance);

      return new Response(
        JSON.stringify({ success: true, tracker }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (action === "delete") {
      const { trackerId } = body;

      if (!trackerId) {
        return new Response(
          JSON.stringify({ success: false, error: "Tracker ID required" }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }

      await deleteRolloverTracker(trackerId);

      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (action === "list") {
      const trackers = await getRolloverTrackers();

      return new Response(
        JSON.stringify({ success: true, trackers }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (action === "get") {
      const { trackerId } = body;

      if (!trackerId) {
        return new Response(
          JSON.stringify({ success: false, error: "Tracker ID required" }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }

      const data = await getRolloverTracker(trackerId);

      return new Response(
        JSON.stringify({ success: true, ...data }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ success: false, error: "Invalid action" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  } catch (error: any) {
    console.error("[ROLLOVER_API] Error:", error);
    return new Response(
      JSON.stringify({ success: false, error: error.message }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
};
