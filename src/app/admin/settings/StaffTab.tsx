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
import { addStaffAction, removeStaffAction, updateStaffAction } from "./staffActions";

export interface StaffRow {
  id: string;
  name: string | null;
  email: string | null;
  role: string;
  permissions: StaffPermission[];
}

/** In the order Julian would think about them. */
const PERMISSIONS: [StaffPermission, string][] = [
  ["orders.view", "See orders"],
  ["orders.edit", "Edit orders"],
  ["orders.pricing", "Change order prices"],
  ["proofs.manage", "Proofs"],
  ["production.manage", "Production"],
  ["products.manage", "Products and pricing"],
  ["customers.view", "See customers"],
  ["customers.edit", "Edit customers"],
  ["reports.view", "Reports"],
  ["settings.manage", "Settings"],
  ["staff.manage", "Staff"],
];

interface Draft {
  id: string | null;
  email: string;
  name: string;
  password: string;
  full: boolean;
  permissions: StaffPermission[];
}

const blank: Draft = { id: null, email: "", name: "", password: "", full: false, permissions: ["orders.view", "orders.edit"] };

export function StaffTab({ staff, meId }: { staff: StaffRow[]; meId: string | null }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState<StaffRow | null>(null);

  const run = (work: () => Promise<{ error?: string }>, done: string) =>
    start(async () => {
      const res = await work();
      if (res.error) {
        toast({ title: "Not saved", description: res.error, variant: "error" });
        return;
      }
      toast({ title: done, variant: "success" });
      setDraft(null);
      setRemoving(null);
      router.refresh();
    });

  function save() {
    if (!draft) return;
    const input = { role: draft.full ? ("staff_admin" as const) : ("staff" as const), permissions: draft.permissions };
    run(
      () =>
        draft.id
          ? updateStaffAction(draft.id, input)
          : addStaffAction({ ...input, email: draft.email, name: draft.name, password: draft.password }),
      draft.id ? "Saved" : "Staff added",
    );
  }

  const toggle = (p: StaffPermission) =>
    draft &&
    setDraft({
      ...draft,
      permissions: draft.permissions.includes(p) ? draft.permissions.filter((x) => x !== p) : [...draft.permissions, p],
    });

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
            {staff.map((s) => (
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
                        permissions: s.permissions,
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
                    <Input
                      id="staff-password"
                      type="text"
                      autoComplete="off"
                      value={draft.password}
                      onChange={(e) => setDraft({ ...draft, password: e.target.value })}
                    />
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
              onClick={() => removing && run(() => removeStaffAction(removing.id), "Removed")}
            >
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
