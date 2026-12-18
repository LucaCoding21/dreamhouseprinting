"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/Dialog";

// Which editors on the page hold unsaved edits. Module state rather than
// context: the guard only reads it at the moment someone tries to leave.
const dirtySources = new Set<string>();

/** Register an editor's unsaved state with the page's LeaveGuard. */
export function useUnsavedChanges(key: string, dirty: boolean) {
  useEffect(() => {
    if (dirty) dirtySources.add(key);
    else dirtySources.delete(key);
    return () => {
      dirtySources.delete(key);
    };
  }, [key, dirty]);
}

/**
 * Asks before leaving a page with unsaved edits: the browser's own prompt for
 * reloads and closing the tab, a dialog for in-app links (the admin tab bar
 * sits right under the floating Save pill on phones, so it is the easy misstap).
 * Links are caught in the capture phase, before Next's Link handles the click.
 */
export function LeaveGuard() {
  const router = useRouter();
  const [href, setHref] = useState<string | null>(null);

  useEffect(() => {
    function onBeforeUnload(e: BeforeUnloadEvent) {
      if (dirtySources.size === 0) return;
      e.preventDefault();
      e.returnValue = "";
    }
    function onClick(e: MouseEvent) {
      if (dirtySources.size === 0 || e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      // Other sites, tel: and mailto: fall to beforeunload (or leave nothing).
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      e.preventDefault();
      e.stopPropagation();
      setHref(url.pathname + url.search + url.hash);
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  function leave() {
    const to = href;
    setHref(null);
    if (!to) return;
    dirtySources.clear();
    router.push(to);
  }

  return (
    <Dialog open={href !== null} onOpenChange={(o) => !o && setHref(null)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Leave without saving?</DialogTitle>
          <DialogDescription>Your unsaved changes on this page will be lost.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={leave}>
            Leave
          </Button>
          <Button variant="primary" onClick={() => setHref(null)}>
            Stay
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
