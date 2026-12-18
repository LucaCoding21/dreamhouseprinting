"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Field } from "@/components/ui/Field";
import { Badge } from "@/components/ui/Badge";
import { Checkbox } from "@/components/ui/Checkbox";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/Table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/cn";
import type { StaffPermission } from "@/lib/auth";
import { PERMISSION_LABELS, PERMISSION_NEEDS } from "@/components/admin/adminNav";
import { addStaffAction, removeStaffAction, updateStaffAction } from "./staffActions";

export interface StaffRow {
  id: string;
  name: string | null;
  email: string | null;
  role: string;
  permissions: StaffPermission[];
}

/** In the order Julian would think about them. */
const PERMISSIONS: [StaffPermission, string][] = (
  [
    "orders.view",
    "orders.edit",
    "orders.pricing",
    "proofs.manage",
    "production.manage",
    "products.manage",
    "customers.view",
    "customers.edit",
    "reports.view",
    "settings.manage",
    "staff.manage",
  ] as StaffPermission[]
).map((p) => [p, PERMISSION_LABELS[p]]);

interface Draft {
  id: string | null;
  email: string;
  name: string;
  password: string;
  full: boolean;
  permissions: StaffPermission[];
}

/** What a set of permissions really grants: each one plus what it needs. */
const withNeeds = (perms: StaffPermission[]) => [
  ...new Set(perms.flatMap((p) => (PERMISSION_NEEDS[p] ? [p, PERMISSION_NEEDS[p]!] : [p]))),
];

const blank: Draft = { id: null, email: "", name: "", password: "", full: false, permissions: ["orders.view", "orders.edit"] };

export function StaffTab({ staff, meId }: { staff: StaffRow[]; meId: string | null }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState<StaffRow | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  // The list changes the moment a save lands; the server copy replaces it
  // when the refresh arrives.
  const [rows, setRows] = useState(staff);
  const [fromServer, setFromServer] = useState(staff);
  if (staff !== fromServer) {
    setFromServer(staff);
    setRows(staff);
  }

  const run = (work: () => Promise<{ error?: string; id?: string }>, done: string, apply: (id?: string) => void) =>
    start(async () => {
      const res = await work();
      if (res.error) {
        toast({ title: "Not saved", description: res.error, variant: "error" });
        return;
      }
      apply(res.id);
      toast({ title: done, variant: "success" });
      setDraft(null);
      setRemoving(null);
      router.refresh();
    });

  function save() {
    if (!draft) return;
    const role = draft.full ? ("staff_admin" as const) : ("staff" as const);
    const input = { role, permissions: draft.permissions };
    const row = (id: string): StaffRow => ({
      id,
      name: draft.name || null,
      email: draft.email || null,
      role,
      permissions: role === "staff_admin" ? [] : draft.permissions,
    });
    run(
      () =>
        draft.id
          ? updateStaffAction(draft.id, input)
          : addStaffAction({ ...input, email: draft.email, name: draft.name, password: draft.password }),
      draft.id ? "Saved" : "Staff added",
      (id) => {
        if (draft.id) setRows((list) => list.map((s) => (s.id === draft.id ? row(s.id) : s)));
        else if (id) setRows((list) => [...list.filter((s) => s.id !== id), row(id)]);
      },
    );
  }

  /** Ticking a permission ticks what it needs; unticking one unticks what needs it. */
  const toggle = (p: StaffPermission) => {
    if (!draft) return;
    const on = draft.permissions.includes(p);
    const next = on
      ? draft.permissions.filter((x) => x !== p && PERMISSION_NEEDS[x] !== p)
      : withNeeds([...draft.permissions, p]);
    setDraft({ ...draft, permissions: next });
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => setDraft(blank)}>Add staff</Button>
      </div>
      <div className="rounded-xl border border-dream-line bg-dream-surface">
        <Table>
          <THead>
            <TR>
              <TH>Name</TH>
              <TH>Email</TH>
              <TH>Access</TH>
              <TH> </TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((s) => (
              <TR key={s.id}>
                <TD>
                  <span className="font-medium text-dream-ink">{s.name || "-"}</span>
                </TD>
                <TD className="text-dream-muted">
                  {/* Capped so a long address cannot widen the staff table. */}
                  <span className="block max-w-[16rem] truncate">{s.email ?? "-"}</span>
                </TD>
                <TD>
                  {s.role === "staff_admin" ? (
                    <Badge variant="purple">Full access</Badge>
                  ) : (
                    <span className="text-sm text-dream-muted">
                      {s.permissions.length ? `${s.permissions.length} of ${PERMISSIONS.length}` : "None"}
                    </span>
                  )}
                </TD>
                <TD className="whitespace-nowrap text-right">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setDraft({
                        id: s.id,
                        email: s.email ?? "",
                        name: s.name ?? "",
                        password: "",
                        full: s.role === "staff_admin",
                        permissions: withNeeds(s.permissions),
                      })
                    }
                  >
                    Edit
                  </Button>
                  {s.id !== meId && (
                    <Button variant="ghost" size="sm" className="text-dream-danger" onClick={() => setRemoving(s)}>
                      Remove
                    </Button>
                  )}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </div>

      <Dialog open={!!draft} onOpenChange={(o) => !o && !pending && setDraft(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{draft?.id ? draft.name || draft.email : "Add staff"}</DialogTitle>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              {!draft.id && (
                <>
                  <Field label="Email" htmlFor="staff-email">
                    <Input
                      id="staff-email"
                      type="email"
                      value={draft.email}
                      onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                    />
                  </Field>
                  <Field label="Name" htmlFor="staff-name">
                    <Input id="staff-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                  </Field>
                  <Field
                    label="Password"
                    htmlFor="staff-password"
                    hint="Not needed if they already have an account."
                  >
                    <div className="relative">
                      <Input
                        id="staff-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        value={draft.password}
                        onChange={(e) => setDraft({ ...draft, password: e.target.value })}
                        className="pr-16"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute inset-y-0 right-2 my-auto h-8 rounded-md px-2 text-xs font-semibold text-dream-purple hover:bg-dream-bg"
                      >
                        {showPassword ? "Hide" : "Show"}
                      </button>
                    </div>
                  </Field>
                </>
              )}
              <div role="group" aria-label="Access" className="flex gap-1 rounded-xl bg-dream-lavender-mist p-1">
                {[true, false].map((full) => (
                  <button
                    key={String(full)}
                    type="button"
                    aria-pressed={draft.full === full}
                    onClick={() => setDraft({ ...draft, full })}
                    className={cn(
                      "h-9 flex-1 rounded-lg text-sm font-semibold text-dream-ink transition-colors",
                      draft.full === full ? "bg-white shadow-sm" : "hover:bg-white/60",
                    )}
                  >
                    {full ? "Full access" : "Pick what they can do"}
                  </button>
                ))}
              </div>
              {!draft.full && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {PERMISSIONS.map(([p, label]) => (
                    <Checkbox
                      key={p}
                      id={`perm-${p}`}
                      label={label}
                      checked={draft.permissions.includes(p)}
                      onChange={() => toggle(p)}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDraft(null)} disabled={pending}>
              Cancel
            </Button>
            <Button onClick={save} loading={pending}>
              {draft?.id ? "Save" : "Add"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!removing} onOpenChange={(o) => !o && !pending && setRemoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {removing?.name || removing?.email}?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-dream-muted">They lose access to the admin. Their account stays.</p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRemoving(null)} disabled={pending}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={pending}
              onClick={() =>
                removing &&
                run(
                  () => removeStaffAction(removing.id),
                  "Removed",
                  () => setRows((list) => list.filter((s) => s.id !== removing.id)),
                )
              }
            >
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
