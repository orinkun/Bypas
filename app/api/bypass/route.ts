import { NextRequest, NextResponse } from "next/server";
import { lookup } from "node:dns/promises";
import net from "node:net";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60; // lower this if your host rejects it (e.g. Vercel Hobby limits)

type BypassResponse = {
  success: boolean;
  destination?: string;
  error?: string;
  logs?: string[]; // extra field beyond your schema, feeds the log panel
};

type Provider = {
  name: string;
  endpoint: string; // the target URL is appended, URL-encoded
  headers: Record<string, string>;
};

const PROVIDER_TIMEOUT_MS = 8000;
const TOTAL_BUDGET_MS = 40000;
const MAX_REDIRECT_HOPS = 10;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

/*
 * UNVERIFIED: the bypass.vip default endpoint and the x-api-key header below are
 * my assumption, not confirmed. Verify with:
 *   curl "https://api.bypass.vip/bypass?url=<encoded-link>"
 * and override with BYPASS_VIP_URL / BYPASS_VIP_KEY in .env.local if it differs.
 * Add more providers (same "?url=" style) via BYPASS_EXTRA_ENDPOINTS, comma-separated.
 */
function buildProviders(): Provider[] {
  const list: Provider[] = [
    {
      name: "bypass.vip",
      endpoint: process.env.BYPASS_VIP_URL ?? "https://api.bypass.vip/bypass?url=",
      headers: process.env.BYPASS_VIP_KEY ? { "x-api-key": process.env.BYPASS_VIP_KEY } : {},
    },
  ];
  const extra = (process.env.BYPASS_EXTRA_ENDPOINTS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  extra.forEach((endpoint, i) => list.push({ name: `extra-${i + 1}`, endpoint, headers: {} }));
  return list;
}

function reply(body: BypassResponse, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

// ---- SSRF guard: this server fetches user-supplied URLs, so block internal targets ----
function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  }
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    return l === "::" || l === "::1" || l.startsWith("fc") || l.startsWith("fd") ||
      l.startsWith("fe80") || l.startsWith("::ffff:");
  }
  return true;
}

async function assertPublicUrl(raw: string): Promise<URL> {
  const u = new URL(raw);
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only http(s) URLs are allowed");
  if (u.username || u.password) throw new Error("URLs with credentials are not allowed");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const addrs = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (addrs.length === 0 || addrs.some((a) => isPrivateIp(a.address))) {
    throw new Error("Target host is not allowed");
  }
  return u;
}
// Note: a DNS-rebinding race between this check and fetch() remains; pin the resolved IP if you need to close it.

// ---- Tolerant parser: provider response shapes are unverified, so search known keys ----
const RESULT_KEYS = ["result", "destination", "bypassed", "bypassed_url", "url", "link", "target", "data"];

function extractUrl(json: unknown, depth = 0): string | null {
  if (depth > 3) return null;
  if (typeof json === "string") return isHttpUrl(json) ? json : null;
  if (json && typeof json === "object") {
    const obj = json as Record<string, unknown>;
    if (obj.success === false || obj.status === "error" || obj.status === "fail") return null;
    for (const key of RESULT_KEYS) {
      if (key in obj) {
        const found = extractUrl(obj[key], depth + 1);
        if (found) return found;
      }
    }
  }
  return null;
}

async function tryProvider(p: Provider, target: string): Promise<string> {
  const res = await fetch(p.endpoint + encodeURIComponent(target), {
    headers: { Accept: "application/json", "User-Agent": USER_AGENT, ...p.headers },
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new Error("response was not JSON");
  }
  const found = extractUrl(json);
  if (!found) throw new Error("no destination in response");
  if (found === target) throw new Error("returned the same link");
  return found;
}

// ---- Fallback: follow plain redirects and <meta refresh>. Works for simple shorteners only, not ad gates. ----
async function followRedirects(input: string): Promise<string> {
  let current = input;
  const originHost = new URL(input).hostname;
  for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop++) {
    const u = await assertPublicUrl(current);
    const res = await fetch(u, {
      redirect: "manual",
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      cache: "no-store",
    });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, u).toString();
      continue;
    }
    if (res.ok && (res.headers.get("content-type") ?? "").includes("text/html")) {
      const html = (await res.text()).slice(0, 200_000);
      const m = html.match(/<meta[^>]+http-equiv=["']?refresh["']?[^>]*content=["'][^"']*url=([^"'>\s]+)/i);
      if (m) {
        current = new URL(m[1], u).toString();
        continue;
      }
    }
    break;
  }
  if (new URL(current).hostname === originHost) throw new Error("no redirect to another host");
  return current;
}

export async function POST(req: NextRequest) {
  let body: { url?: unknown };
  try {
    body = await req.json();
  } catch {
    return reply({ success: false, error: "Request body must be JSON" }, 400);
  }

  const target = typeof body.url === "string" ? body.url.trim() : "";
  if (!target || target.length > 2048 || !isHttpUrl(target)) {
    return reply({ success: false, error: "Invalid URL" }, 400);
  }
  try {
    await assertPublicUrl(target);
  } catch (e) {
    return reply({ success: false, error: e instanceof Error ? e.message : "URL rejected" }, 400);
  }

  const logs: string[] = [];
  const started = Date.now();

  for (const provider of buildProviders()) {
    if (Date.now() - started > TOTAL_BUDGET_MS) {
      logs.push("Time budget reached, skipping remaining providers");
      break;
    }
    logs.push(`Trying ${provider.name}...`);
    try {
      const destination = await tryProvider(provider, target);
      logs.push(`${provider.name} resolved the link`);
      return reply({ success: true, destination, logs });
    } catch (e) {
      logs.push(`${provider.name} failed: ${e instanceof Error ? e.message : "unknown error"}`);
    }
  }

  logs.push("Trying redirect-follow fallback...");
  try {
    const destination = await followRedirects(target);
    logs.push("Redirect chain resolved the link");
    return reply({ success: true, destination, logs });
  } catch (e) {
    logs.push(`Redirect fallback failed: ${e instanceof Error ? e.message : "unknown error"}`);
  }

  return reply({ success: false, error: "All bypass methods failed for this link", logs }, 502);
    }
