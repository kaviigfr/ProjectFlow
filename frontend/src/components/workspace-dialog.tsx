"use client";
import { useEffect, useId, useRef } from "react";

export function WorkspaceDialog({ title, pending, children, onClose, eyebrow = "PROJECTFLOW / PROJECTS", closeLabel = "Close project dialog" }: { closeLabel?: string; eyebrow?: string; title: string; pending: boolean; children: React.ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog?.showModal();
    dialog?.querySelector<HTMLInputElement>("input")?.focus();
    return () => { dialog?.close(); document.body.style.overflow = overflow; previous?.focus(); };
  }, []);
  return <dialog ref={ref} className="project-dialog" aria-labelledby={id} onClose={event => {
    // StrictMode cleanup queues a native close event before the effect reopens
    // this dialog. Ignore that stale event while the dialog is open again.
    if (!event.currentTarget.open) onClose();
  }} onCancel={event => { if (pending) event.preventDefault(); }}>
    <header className="project-dialog-header"><div><p className="section-overline">{eyebrow}</p><h2 id={id}>{title}</h2></div><button className="dialog-close" type="button" aria-label={closeLabel} disabled={pending} onClick={() => ref.current?.close()}>×</button></header>
    {children}
  </dialog>;
}
