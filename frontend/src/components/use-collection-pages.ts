"use client";
import { useEffect, useRef, useState } from "react";
import type { CollectionPage } from "@/lib/collection-pagination";

/** One initial page, then explicit requests. A scope change aborts and hides old data. */
export function useCollectionPages<T, P extends CollectionPage<T>>(url: string, parse: (value: unknown) => P | null, revision: number | string = 0, enabled = true, initial?: P) {
  const key = JSON.stringify([url, revision, enabled]);
  const parser = useRef(parse); useEffect(() => { parser.current = parse; });
  const [attempt, retry] = useState(0);
  const [state, setState] = useState<{ key: string; data: P | null; error: number | null; more: boolean }>({ key: initial ? key : "", data: initial ?? null, error: null, more: false });
  const current = useRef(key), abort = useRef<AbortController | null>(null), busy = useRef(false);
  const seeded = useRef(initial !== undefined);
  useEffect(() => {
    const controller = new AbortController(); abort.current = controller; current.current = key; busy.current = false;
    async function first() {
      try { const data = await read(null, controller.signal); if (!controller.signal.aborted) setState({ key, data, error: null, more: false }); }
      catch (error) { if (!controller.signal.aborted) setState({ key, data: null, error: typeof error === "number" ? error : 502, more: false }); }
    }
    if (enabled && !seeded.current) void first();
    seeded.current = false;
    return () => controller.abort();
    // The parser only interprets this URL; callers include scope/filter changes in the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);
  async function read(cursor: string | null, signal: AbortSignal) {
    const target = new URL(url, window.location.origin); if (cursor) target.searchParams.set("cursor", cursor);
    const response = await fetch(target.pathname + target.search, { cache: "no-store", signal });
    if (!response.ok) throw response.status;
    const data = parser.current(await response.json()); if (!data || cursor && data.nextCursor === cursor) throw 502;
    return data;
  }
  async function loadMore() {
    if (busy.current || state.key !== key || !state.data?.nextCursor || !enabled || !abort.current) return;
    const signal = abort.current.signal, cursor = state.data.nextCursor; busy.current = true;
    setState(old => ({ ...old, more: true, error: null }));
    try {
      const data = await read(cursor, signal);
      if (!signal.aborted && current.current === key) setState(old => {
        if (old.key !== key || !old.data) return old;
        const id = (v: T) => { const r = v as Record<string, unknown>; return r.id ?? r.userId; };
        const seen = new Set(old.data.items.map(id));
        return { key, data: { ...data, items: [...old.data.items, ...data.items.filter(v => !seen.has(id(v)))] }, error: null, more: false };
      });
    } catch (error) { if (!signal.aborted && current.current === key) setState(old => ({ ...old, error: typeof error === "number" ? error : 502, more: false })); }
    finally { if (!signal.aborted && current.current === key) busy.current = false; }
  }
  return { ...(state.key === key && enabled ? state : { key, data: null, error: null, more: false }), loadMore, retry: () => retry(n => n + 1) };
}
