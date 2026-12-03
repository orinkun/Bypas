"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Terminal,
} from "lucide-react";

type LogLevel = "info" | "success" | "error";
type LogEntry = { id: number; time: string; level: LogLevel; text: string };
type BypassResponse = { success: boolean; destination?: string; error?: string; logs?: string[] };

const stamp = () => new Date().toLocaleTimeString("en-GB", { hour12: false });

function isValidHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

const LEVEL_STYLE: Record<LogLevel, string> = {
  info: "text-zinc-300",
  success: "text-emerald-400",
  error: "text-rose-400",
};

export default function Home() {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [destination, setDestination] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const nextId = useRef(0);
  const logBoxRef = useRef<HTMLDivElement>(null);

  const pushLog = (level: LogLevel, text: string) =>
    setLogs((prev) => [...prev, { id: nextId.current++, time: stamp(), level, text }]);

  useEffect(() => {
    const el = logBoxRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [logs]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    const value = url.trim();
    setDestination(null);
    setError(null);
    setCopied(false);

    if (!isValidHttpUrl(value)) {
      setError("Enter a valid http(s) URL.");
      pushLog("error", `Invalid URL format: ${value || "(empty)"}`);
      return;
    }

    setLoading(true);
    pushLog("info", "Connecting to server...");
    try {
      pushLog("info", "Resolving...");
      const res = await fetch("/api/bypass", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: value }),
      });
      let data: BypassResponse;
      try {
        data = await res.json();
      } catch {
        throw new Error(`Server returned a non-JSON response (HTTP ${res.status})`);
      }
      data.logs?.forEach((line) => pushLog("info", line));
      if (data.success && data.destination) {
        setDestination(data.destination);
        pushLog("success", "Success! Destination resolved.");
      } else {
        const msg = data.error ?? "Unknown error";
        setError(msg);
        pushLog("error", msg);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error";
      setError(msg);
      pushLog("error", msg);
    } finally {
      setLoading(false);
    }
  }

  async function handleCopy() {
    if (!destination) return;
    try {
      await navigator.clipboard.writeText(destination);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = destination;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    pushLog("info", "Link copied to clipboard");
    setTimeout(() => setCopied(false), 2000);
  }

  function handleReset() {
    setUrl("");
    setDestination(null);
    setError(null);
    setCopied(false);
    setLogs([]);
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-zinc-950">
      {/* Neon glow background */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 left-1/4 h-96 w-96 rounded-full bg-purple-600/20 blur-3xl" />
        <div className="absolute top-1/3 -right-24 h-96 w-96 rounded-full bg-blue-600/20 blur-3xl" />
        <div className="absolute -bottom-40 left-1/3 h-80 w-80 rounded-full bg-fuchsia-600/10 blur-3xl" />
      </div>

      <div className="relative mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:py-16">
        <header className="mb-10 flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-purple-500 to-blue-500 shadow-lg shadow-purple-500/30">
            <ShieldCheck className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Universal Bypass</h1>
            <p className="text-sm text-zinc-400">Resolve ad-links securely</p>
          </div>
        </header>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Left: input and result */}
          <section className="space-y-6">
            <form
              onSubmit={handleSubmit}
              className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 backdrop-blur sm:p-6"
            >
              <label htmlFor="url" className="mb-2 block text-sm font-medium text-zinc-300">
                Link URL
              </label>
              <div className="relative">
                <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                <input
                  id="url"
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://loot-link.com/s?..."
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 py-3 pl-10 pr-3 text-sm text-zinc-100 placeholder-zinc-600 outline-none transition focus:border-purple-500/70 focus:shadow-[0_0_0_3px_rgba(168,85,247,0.15),0_0_24px_rgba(99,102,241,0.25)]"
                />
              </div>

              {error && (
                <p className="mt-3 flex items-start gap-2 text-sm text-rose-400">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="break-words">{error}</span>
                </p>
              )}

              <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-purple-600 to-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-purple-600/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Processing...
                    </>
                  ) : (
                    "Bypass Sekarang"
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  disabled={loading}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-transparent px-5 py-3 text-sm font-medium text-zinc-300 transition hover:bg-zinc-800/60 disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4" />
                  Reset
                </button>
              </div>
            </form>

            {destination && (
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-5 shadow-[0_0_30px_rgba(16,185,129,0.08)] sm:p-6">
                <div className="mb-3 flex items-center gap-2 text-sm font-medium text-emerald-400">
                  <Check className="h-4 w-4" />
                  Bypass successful
                </div>
                <p className="break-all rounded-xl border border-zinc-800 bg-zinc-950/80 p-3 font-mono text-sm text-zinc-200">
                  {destination}
                </p>
                <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-sm font-medium text-zinc-100 transition hover:bg-zinc-800"
                  >
                    {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                    {copied ? "Copied" : "Copy Link"}
                  </button>
                  <a
                    href={destination}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-purple-600 to-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:brightness-110"
                  >
                    <ExternalLink className="h-4 w-4" />
                    Open Link
                  </a>
                </div>
              </div>
            )}
          </section>

          {/* Right: terminal log */}
          <section className="flex min-h-[320px] flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/80 lg:h-[520px]">
            <div className="flex items-center gap-2 border-b border-zinc-800 bg-zinc-900 px-4 py-3">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500/80" />
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500/80" />
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/80" />
              <Terminal className="ml-3 h-4 w-4 text-zinc-500" />
              <span className="font-mono text-xs text-zinc-500">bypass.log</span>
            </div>
            <div
              ref={logBoxRef}
              className="log-scroll flex-1 space-y-1 overflow-y-auto bg-zinc-950/70 p-4 font-mono text-xs leading-relaxed"
            >
              {logs.length === 0 ? (
                <p className="text-zinc-600">$ waiting for input...</p>
              ) : (
                logs.map((l) => (
                  <p key={l.id} className={`break-words ${LEVEL_STYLE[l.level]}`}>
                    <span className="mr-2 text-zinc-600">[{l.time}]</span>
                    {l.text}
                  </p>
                ))
              )}
              {loading && <p className="animate-pulse text-zinc-500">$ _</p>}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
            }
