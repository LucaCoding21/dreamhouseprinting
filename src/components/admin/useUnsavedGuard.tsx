"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/Dialog";

/**
 * Ask before unsaved edits are thrown away: closing or reloading the tab
 * (the browser's own prompt) and clicking any link to another admin page
 * (our dialog). Render `dialog` somewhere in the page; use `push` for buttons
 * that navigate in code.
 */
export function useUnsavedGuard(isDirty: () => boolean) {
  const router = useRouter();
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  const dirty = useRef(isDirty);
  useEffect(() => {
    dirty.current = isDirty;
  });

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty.current()) e.preventDefault();
    };
    // Capture phase, so it runs before Next's Link handler and can stop it.
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!(a instanceof HTMLAnchorElement) || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // Jump links within the page (the setup checklist) lose nothing.
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (!dirty.current()) return;
      e.preventDefault();
      e.stopPropagation();
      setLeaveTo(url.pathname + url.search + url.hash);
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  const push = useCallback(
    (href: string) => {
      if (dirty.current()) setLeaveTo(href);
      else router.push(href);
    },
    [router],
  );

  const dialog = (
    <Dialog open={leaveTo !== null} onOpenChange={(o) => !o && setLeaveTo(null)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Leave without saving?</DialogTitle>
        </DialogHeader>
        <p className="px-5 pb-4 text-sm text-dream-muted">Your changes here will be lost.</p>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setLeaveTo(null)}>
            Stay
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              const to = leaveTo;
              setLeaveTo(null);
              if (to) router.push(to);
            }}
          >
            Leave
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { push, dialog };
}
