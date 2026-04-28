import {
  deriveFromEnv,
  generateMnemonic,
  getBalances,
  getConfigSummary,
  requestFaucetSol,
  transferSol,
  type MnemonicWordCount,
} from "./wallet/solana.ts";
import type { EnvSource } from "./wallet/config.ts";

type ApiBody = Record<string, unknown>;

function json(data: unknown, init: ResponseInit = {}): Response {
  return Response.json(data, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...init.headers,
    },
  });
}

async function readJson(request: Request): Promise<ApiBody> {
  if (request.method === "GET") {
    return {};
  }

  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return {};
    }

    return body as ApiBody;
  } catch {
    return {};
  }
}

function stringValue(body: ApiBody, key: string, fallback = ""): string {
  const value = body[key];
  return typeof value === "string" || typeof value === "number" ? String(value) : fallback;
}

function numberValue(value: FormDataEntryValue | string | null | undefined, fallback?: number): number | undefined {
  if (value == null || value === "") {
    return fallback;
  }

  const parsed = Number.parseInt(String(value), 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

export async function handleApiRequest(request: Request, env: EnvSource = Bun.env): Promise<Response> {
  const url = new URL(request.url);

  try {
    if (url.pathname === "/api/config" && request.method === "GET") {
      return json(await getConfigSummary(env));
    }

    if (url.pathname === "/api/mnemonic/generate" && request.method === "POST") {
      const body = await readJson(request);
      const rawWords = Number.parseInt(stringValue(body, "words", "12"), 10);
      const words = rawWords === 24 ? 24 : 12;
      return json({ mnemonic: generateMnemonic(words as MnemonicWordCount), words });
    }

    if (url.pathname === "/api/derive" && request.method === "POST") {
      const body = await readJson(request);
      const path = stringValue(body, "path");
      const count = Number.parseInt(stringValue(body, "count", "3"), 10);
      const start = Number.parseInt(stringValue(body, "start", "0"), 10);
      return json({ addresses: await deriveFromEnv(path ? { path } : { count, start }, env) });
    }

    if (url.pathname === "/api/balances" && request.method === "GET") {
      return json({
        balances: await getBalances({
          count: numberValue(url.searchParams.get("count")),
          start: numberValue(url.searchParams.get("start")),
          target: url.searchParams.get("target") ?? undefined,
        }, env),
      });
    }

    if (url.pathname === "/api/faucet" && request.method === "POST") {
      const body = await readJson(request);
      return json({
        faucet: await requestFaucetSol({
          to: stringValue(body, "to", "master"),
          sol: stringValue(body, "sol", "1"),
        }, env),
      });
    }

    if (url.pathname === "/api/transfer" && request.method === "POST") {
      const body = await readJson(request);
      return json({
        transfer: await transferSol({
          from: stringValue(body, "from", "master"),
          to: stringValue(body, "to"),
          sol: stringValue(body, "sol", "0.1"),
        }, env),
      });
    }

    return json({ error: "Not found" }, { status: 404 });
  } catch (error) {
    return json(
      {
        error: error instanceof Error ? error.message : "Unexpected wallet error.",
      },
      { status: 400 },
    );
  }
}
