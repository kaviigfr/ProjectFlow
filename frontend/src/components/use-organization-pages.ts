"use client";
import { useEffect, useState } from "react";
import { parseCollection, parseOrganization, type OrganizationItem, type CollectionPage } from "@/lib/collection-pagination";
import type { Resource } from "@/lib/dashboard-data";
import { useCollectionPages } from "./use-collection-pages";
export function useOrganizationPages(resource: Resource<CollectionPage<OrganizationItem>>, initialId: string, revision: number) {
  const pages = useCollectionPages("/api/organizations", v => parseCollection(v, parseOrganization), `${JSON.stringify(resource)}-${revision}`, resource.status === "ready", resource.status === "ready" ? resource.data : undefined);
  const [linked, setLinked] = useState<{ id: string; item: OrganizationItem | null; error: boolean }>({ id: "", item: null, error: false });
  useEffect(() => {
    const abort = new AbortController();
    if (initialId) void (async () => {
      try {
        const response = await fetch(`/api/organizations/${initialId}`, { cache: "no-store", signal: abort.signal });
        const item = response.ok ? parseOrganization(await response.json()) : null;
        if (!abort.signal.aborted) setLinked({ id: initialId, item: item?.id === initialId ? item : null, error: !item || item.id !== initialId });
      } catch { if (!abort.signal.aborted) setLinked({ id: initialId, item: null, error: true }); }
    })();
    return () => abort.abort();
  }, [initialId, resource, revision]);
  const organizations = pages.data?.items ?? [];
  const item = linked.id === initialId ? linked.item : null;
  const options = item && !organizations.some(o => o.id === item.id) ? [...organizations, item] : organizations;
  return { pages, organizations, options, error: linked.id === initialId && linked.error };
}
