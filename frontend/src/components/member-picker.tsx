"use client";
import { useEffect, useId, useState } from "react";
import { parseMembers, type Member } from "@/lib/tasks";
import { parseMemberPage } from "@/lib/collection-pagination";
import { useCollectionPages } from "./use-collection-pages";
import { CollectionControls } from "./collection-controls";
export function MemberPicker({ organizationId, value, onChange, disabled, id, label, empty = "Unassigned", initial = [] }: { organizationId: string; value: string; onChange: (id: string) => void; disabled?: boolean; id?: string; label: string; empty?: string; initial?: Member[] }) {
  const generated = useId(), selectId = id ?? generated;
  const [search, setSearch] = useState("");
  const pages = useCollectionPages(`/api/organizations/${organizationId}/members?q=${encodeURIComponent(search.trim().toLowerCase())}`, parseMemberPage);
  const [selected, setSelected] = useState<{ organizationId: string; member: Member } | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    if (value) void (async () => {
      try {
        const response = await fetch(`/api/organizations/${organizationId}/members/${value}`, { cache: "no-store", signal: abort.signal });
        const member = response.ok ? parseMembers([await response.json()])?.[0] : null;
        if (!abort.signal.aborted) setSelected(member?.id === value ? { organizationId, member } : null);
      } catch { if (!abort.signal.aborted) setSelected(null); }
    })();
    return () => abort.abort();
  }, [organizationId, value]);
  const members = pages.data?.items ?? (search ? [] : initial);
  const pinned = members.find(m => m.id === value) ?? (selected?.organizationId === organizationId && selected.member.id === value ? selected.member : initial.find(m => m.id === value));
  return <div className="member-picker"><label htmlFor={`${selectId}-search`}>Search {label.toLowerCase()}</label><input type="search" id={`${selectId}-search`} value={search} maxLength={100} disabled={disabled} onChange={e => setSearch(e.target.value)} /><label htmlFor={selectId}>{label}</label><select id={selectId} aria-label={label} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}><option value="">{empty}</option>{members.map(m => <option key={m.id} value={m.id}>{m.fullName} · {m.id.slice(0,8)}</option>)}{value && !members.some(m => m.id === value) && <option value={value}>{pinned?.fullName ?? "Selected member"} · {value.slice(0,8)}</option>}</select>{!pages.data && !pages.error && <span role="status" className="input-hint">Loading members…</span>}<CollectionControls page={pages} label="members" /></div>;
}
