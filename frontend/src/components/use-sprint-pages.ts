"use client";
import { useEffect, useRef, useState } from "react";
import { parseSprintPage, sprintQuery, type SprintPage } from "@/lib/sprint-pagination";
import { parseSprint, type Sprint } from "@/lib/sprints";

type PageState = { key: string; data: SprintPage | null; error: number | null; more: boolean };
export function useSprintPages(org: string, project: string, status: string, revision: number, enabled = true) {
  const key = JSON.stringify([org, project, status, revision, enabled]);
  const [state, setState] = useState<PageState>({ key: "", data: null, error: null, more: false });
  const controller = useRef<AbortController | null>(null), busy = useRef(false);
  const current = useRef(key);
  useEffect(() => {
    const abort = new AbortController(); controller.current = abort; current.current = key; busy.current = false;
    async function first() {
      try {
        const data = await readSprintPage(org, project, status, null, abort.signal);
        if (!abort.signal.aborted) setState({ key, data, error: null, more: false });
      } catch (error) { if (!abort.signal.aborted) setState({ key, data: null, error: typeof error === "number" ? error : 502, more: false }); }
    }
    if (enabled) void first();
    return () => abort.abort();
  }, [key, org, project, status, enabled]);
  async function loadMore() {
    if (busy.current || state.key !== key || !state.data?.nextCursor || !enabled) return;
    busy.current = true; setState(old => ({ ...old, more: true, error: null }));
    const cursor = state.data.nextCursor, signal = controller.current?.signal;
    try {
      const data = await readSprintPage(org, project, status, cursor, signal);
      if (current.current !== key || signal?.aborted) return;
      setState(old => old.key !== key || !old.data ? old : { key, data: { ...data, items: [...old.data.items, ...data.items.filter(item => !old.data!.items.some(existing => existing.id === item.id))] }, error: null, more: false });
    } catch (error) { if (current.current === key && !signal?.aborted) setState(old => ({ ...old, more: false, error: typeof error === "number" ? error : 502 })); }
    finally { if (current.current === key && !signal?.aborted) busy.current = false; }
  }
  return state.key === key && enabled ? { ...state, loadMore } : { key, data: null, error: null, more: false, loadMore };
}
async function readSprintPage(org: string, project: string, status: string, cursor: string | null, signal?: AbortSignal) {
  const params = new URLSearchParams(); if (status) params.set("status", status); if (cursor) params.set("cursor", cursor);
  const response = await fetch(`/api/organizations/${org}/projects/${project}/sprints${params.size ? `?${params}` : ""}`, { cache: "no-store", signal });
  if (!response.ok) throw response.status;
  const page = parseSprintPage(await response.json(), org, project, sprintQuery(params)!);
  if (!page || cursor !== null && page.nextCursor === cursor) throw 502;
  return page;
}
export function useSelectedSprint(org: string, project: string, id: string | null | undefined, revision: number) {
  const key = JSON.stringify([org, project, id, revision]);
  const [state, setState] = useState<{ key: string; data: Sprint | null; error: number | null }>({ key: "", data: null, error: null });
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/organizations/${org}/projects/${project}/sprints/${id}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw response.status;
        const data = parseSprint(await response.json(), org, project, id!); if (!data) throw 502;
        if (!controller.signal.aborted) setState({ key, data, error: null });
      } catch (error) { if (!controller.signal.aborted) setState({ key, data: null, error: typeof error === "number" ? error : 502 }); }
    }
    if (id) void load();
    return () => controller.abort();
  }, [org, project, id, revision, key]);
  return state.key === key && id ? state : { key, data: null, error: null };
}
