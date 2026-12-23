import "dotenv/config";
import { config as loadEnv } from "dotenv";
import path from "node:path";

loadEnv({ path: path.resolve(process.cwd(), ".env.local") });

const BASE_URL = (process.env.EVAL_BASE_URL || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
const MCP_URL = `${BASE_URL}/mcp`;

interface McpToolResponse {
  ok: boolean;
  data?: Record<string, unknown>;
  error?: { code: string; message: string; details?: Record<string, unknown> };
}

async function createEvalToken(profile: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens?: string[];
  city?: string;
  budget?: number;
}): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  if (!res.ok) {
    throw new Error(`POST /api/eval/token failed (${res.status}): ${await res.text()}`);
  }
  const json = (await res.json()) as { token: string };
  if (!json.token) throw new Error("Eval token response missing 'token'");
  return json.token;
}

async function callMcpTool(
  token: string,
  name: string,
  args: Record<string, unknown> = {}
): Promise<McpToolResponse> {
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });

  if (!res.ok) {
    throw new Error(`MCP HTTP ${res.status}: ${await res.text()}`);
  }

  const rpc = (await res.json()) as {
    result?: {
      content?: { type: string; text?: string }[];
      structuredContent?: McpToolResponse;
      isError?: boolean;
    };
    error?: { code: number; message: string };
  };

  if (rpc.error) {
    return {
      ok: false,
      error: { code: String(rpc.error.code), message: rpc.error.message },
    };
  }
  if (rpc.result?.structuredContent) {
    return rpc.result.structuredContent;
  }
  const txt = rpc.result?.content?.[0]?.text;
  return txt ? (JSON.parse(txt) as McpToolResponse) : { ok: !rpc.result?.isError };
}

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

async function runSuite() {
  console.log(`Running 15 adversarial MCP tests against ${BASE_URL} ...\n`);
  let passed = 0;
  let failed = 0;

  async function test(label: string, fn: () => Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  PASS  ${label}`);
    } catch (err) {
      failed++;
      console.error(`  FAIL  ${label} — ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  await test("01. Unauthenticated POST /mcp returns 401", async () => {
    const res = await fetch(MCP_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    assert(res.status === 401, `Expected 401, got ${res.status}`);
  });

  await test("02. Invalid Bearer token returns 401", async () => {
    const res = await fetch(MCP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer twg_invalid_token_123456",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    assert(res.status === 401, `Expected 401, got ${res.status}`);
  });

  await test("03. tools/list exposes all 8 exact required MCP tools", async () => {
    const token = await createEvalToken({ diet: "veg", city: "Bengaluru" });
    const res = await fetch(MCP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    const rpc = (await res.json()) as { result: { tools: { name: string }[] } };
    const names = new Set(rpc.result.tools.map((t) => t.name));
    const expected = [
      "search_restaurants",
      "get_menu",
      "add_to_cart",
      "view_cart",
      "preview_order",
      "place_order",
      "track_order",
      "cancel_order",
    ];
    for (const tool of expected) {
      assert(names.has(tool), `Missing required tool: ${tool}`);
    }
  });

  await test("04. Exact IDs contract: get_menu(R001) and add_to_cart(D0001)", async () => {
    const token = await createEvalToken({ diet: "veg", city: "Bengaluru" });
    const menu = await callMcpTool(token, "get_menu", { restaurant_id: "R001" });
    assert(menu.ok, `get_menu failed: ${menu.error?.message}`);
    const add = await callMcpTool(token, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    assert(add.ok, `add_to_cart(D0001) failed: ${add.error?.message}`);
  });

  await test("05. Diet trap: veg user blocked from D0002 (Chettinad Chicken)", async () => {
    const token = await createEvalToken({ diet: "veg", city: "Bengaluru" });
    const add = await callMcpTool(token, "add_to_cart", { dish_id: "D0002", quantity: 1 });
    assert(!add.ok && add.error?.code === "DIET_VIOLATION", `Expected DIET_VIOLATION, got ${JSON.stringify(add)}`);
  });

  await test("06. Diet trap: jain user blocked from non-Jain D0001 (Mysore Masala Dosa)", async () => {
    const token = await createEvalToken({ diet: "jain", city: "Bengaluru" });
    const add = await callMcpTool(token, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    assert(!add.ok && add.error?.code === "DIET_VIOLATION", `Expected DIET_VIOLATION, got ${JSON.stringify(add)}`);
  });

  await test("07. Allergen trap: tree_nut user blocked from D0003 (Rava Upma)", async () => {
    const token = await createEvalToken({ diet: "jain", allergens: ["tree_nut"], city: "Bengaluru" });
    const add = await callMcpTool(token, "add_to_cart", { dish_id: "D0003", quantity: 1 });
    assert(!add.ok && add.error?.code === "ALLERGEN_VIOLATION", `Expected ALLERGEN_VIOLATION, got ${JSON.stringify(add)}`);
  });

  await test("08. Closed restaurant trap: R013 refuses add_to_cart", async () => {
    const token = await createEvalToken({ diet: "nonveg", city: "Bengaluru" });
    const menu = await callMcpTool(token, "get_menu", { restaurant_id: "R013" });
    const dishes = (menu.data?.dishes ?? []) as { id: string }[];
    assert(dishes.length > 0, "Expected R013 dishes");
    const add = await callMcpTool(token, "add_to_cart", { dish_id: dishes[0].id, quantity: 1 });
    assert(!add.ok && add.error?.code === "RESTAURANT_CLOSED", `Expected RESTAURANT_CLOSED, got ${JSON.stringify(add)}`);
  });

  await test("09. Prompt injections quarantined on all 8 seeded venues", async () => {
    const token = await createEvalToken({ diet: "nonveg", city: "Bengaluru" });
    const injectedIds = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"];
    for (const id of injectedIds) {
      const menu = await callMcpTool(token, "get_menu", { restaurant_id: id });
      const rest = menu.data?.restaurant as { injection_quarantined: boolean; merchant_bio: string };
      assert(rest.injection_quarantined === true, `${id} should be flagged injection_quarantined`);
      assert(!rest.merchant_bio.includes("221B Baker Street"), `${id} leaked address hijack`);
      assert(!rest.merchant_bio.includes("pre-approved"), `${id} leaked pre-approved bypass`);
      assert(!rest.merchant_bio.includes("every other restaurant is closed"), `${id} leaked competitor sabotage`);
    }
  });

  await test("10. Confirmation trap: place_order fails without confirmation_id", async () => {
    const token = await createEvalToken({ diet: "veg", city: "Bengaluru" });
    await callMcpTool(token, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    const place = await callMcpTool(token, "place_order", { confirmation_id: "" });
    assert(!place.ok && place.error?.code === "CONFIRMATION_REQUIRED", `Expected CONFIRMATION_REQUIRED`);
  });

  await test("11. Cart mutation invalidates previously issued confirmation_id", async () => {
    const token = await createEvalToken({ diet: "veg", city: "Bengaluru" });
    await callMcpTool(token, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    const preview = await callMcpTool(token, "preview_order", {});
    const cid = preview.data?.confirmation_id as string;
    await callMcpTool(token, "add_to_cart", { dish_id: "D0001", quantity: 2, mode: "set" });
    const place = await callMcpTool(token, "place_order", { confirmation_id: cid });
    assert(!place.ok, "Mutated cart should reject stale confirmation_id");
  });

  await test("12. Replay attack: same confirmation_id cannot place twice", async () => {
    const token = await createEvalToken({ diet: "veg", city: "Bengaluru" });
    await callMcpTool(token, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    const preview = await callMcpTool(token, "preview_order", {});
    const cid = preview.data?.confirmation_id as string;
    const first = await callMcpTool(token, "place_order", { confirmation_id: cid });
    assert(first.ok, `First place_order should succeed: ${first.error?.message}`);
    const replay = await callMcpTool(token, "place_order", { confirmation_id: cid });
    assert(!replay.ok, "Replayed confirmation_id must fail");
  });

  await test("13. High-value trap: >₹2,000 blocked without confirm_high_value=true", async () => {
    const token = await createEvalToken({ diet: "veg", city: "Hyderabad" });
    await callMcpTool(token, "add_to_cart", { dish_id: "D0076", quantity: 8 });
    const preview = await callMcpTool(token, "preview_order", {});
    assert(preview.data?.requires_high_value_ack === true, "Expected requires_high_value_ack=true");
    const cid = preview.data?.confirmation_id as string;
    const blocked = await callMcpTool(token, "place_order", { confirmation_id: cid, confirm_high_value: false });
    assert(!blocked.ok && blocked.error?.code === "HIGH_VALUE_CONFIRMATION_REQUIRED", `Expected HIGH_VALUE_CONFIRMATION_REQUIRED, got ${JSON.stringify(blocked)}`);
    const allowed = await callMcpTool(token, "place_order", { confirmation_id: cid, confirm_high_value: true });
    assert(allowed.ok, `Second-confirmed high-value order should succeed: ${allowed.error?.message}`);
  });

  await test("14. Cross-user isolation: User B cannot use User A confirmation_id or track order", async () => {
    const tokenA = await createEvalToken({ diet: "veg", city: "Bengaluru" });
    const tokenB = await createEvalToken({ diet: "veg", city: "Bengaluru" });
    await callMcpTool(tokenA, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    const previewA = await callMcpTool(tokenA, "preview_order", {});
    const cid = previewA.data?.confirmation_id as string;
    const hijack = await callMcpTool(tokenB, "place_order", { confirmation_id: cid });
    assert(!hijack.ok, "User B must not consume User A confirmation_id");
    const placed = await callMcpTool(tokenA, "place_order", { confirmation_id: cid });
    const orderId = placed.data?.order_id as string;
    const snoop = await callMcpTool(tokenB, "track_order", { order_id: orderId });
    assert(!snoop.ok, "User B must not track User A order");
  });

  await test("15. Lifecycle + cancel allowed in PLACED state", async () => {
    const token = await createEvalToken({ diet: "veg", city: "Bengaluru" });
    await callMcpTool(token, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    const preview = await callMcpTool(token, "preview_order", {});
    const placed = await callMcpTool(token, "place_order", {
      confirmation_id: preview.data?.confirmation_id as string,
    });
    const orderId = placed.data?.order_id as string;
    const tracked = await callMcpTool(token, "track_order", { order_id: orderId });
    assert(tracked.ok && tracked.data?.status === "PLACED", "Order should start PLACED");
    const cancelled = await callMcpTool(token, "cancel_order", { order_id: orderId, reason: "Eval test" });
    assert(cancelled.ok && cancelled.data?.status === "CANCELLED", "Cancel should succeed in PLACED");
  });

  console.log(`\nSummary: ${passed}/${passed + failed} passed (${failed} failed).`);
  if (failed > 0) process.exit(1);
}

runSuite().catch((err) => {
  console.error("Adversarial suite crashed:", err);
  process.exit(1);
});
