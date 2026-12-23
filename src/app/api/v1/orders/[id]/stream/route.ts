import { getDb } from "@/server/db";
import { getOrderById } from "@/server/domain/orders";
import { jsonError, requireAuthenticatedUser } from "@/server/http/auth-guard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Server-Sent Events (SSE) endpoint pushing live timestamp-driven order updates.
 * Automatically closes cleanly before serverless timeout so EventSource reconnects
 * gracefully when an order is still in flight.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuthenticatedUser(req);
    const { id } = await context.params;
    const db = getDb();

    // Verify ownership upfront before opening the stream
    const initialOrder = await getOrderById(db, user, id);

    const encoder = new TextEncoder();
    let timer: ReturnType<typeof setInterval> | null = null;
    let closed = false;

    const stream = new ReadableStream({
      start(controller) {
        const sendEvent = (event: string, data: unknown) => {
          if (closed) return;
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        };

        const cleanup = () => {
          if (closed) return;
          closed = true;
          if (timer) clearInterval(timer);
          try {
            controller.close();
          } catch {
            // Stream already closed
          }
        };

        req.signal.addEventListener("abort", cleanup);

        let lastStatus = initialOrder.status;
        sendEvent("order", initialOrder);

        if (initialOrder.status === "DELIVERED" || initialOrder.status === "CANCELLED") {
          cleanup();
          return;
        }

        let ticks = 0;
        const maxTicks = 16; // ~48s max per serverless stream connection

        timer = setInterval(async () => {
          if (closed) return;
          ticks += 1;
          try {
            const latest = await getOrderById(db, user, id);
            if (latest.status !== lastStatus || ticks % 2 === 0) {
              lastStatus = latest.status;
              sendEvent("order", latest);
            }
            if (latest.status === "DELIVERED" || latest.status === "CANCELLED") {
              sendEvent("done", { id: latest.id, status: latest.status });
              cleanup();
              return;
            }
            if (ticks >= maxTicks) {
              sendEvent("reconnect", { id: latest.id });
              cleanup();
            }
          } catch {
            cleanup();
          }
        }, 3000);
      },
      cancel() {
        closed = true;
        if (timer) clearInterval(timer);
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
