"use server";

import { revalidatePath } from "next/cache";
import { getUser, requirePermission, STAFF_PERMISSIONS, type StaffPermission } from "@/lib/auth";
import { requireSupabaseServiceClient } from "@/lib/supabase/service";
import { PERMISSION_NEEDS } from "@/components/admin/adminNav";

export interface StaffInput {
  role: "staff" | "staff_admin";
  /** Ignored for staff_admin, who can do everything. */
  permissions: StaffPermission[];
}

/** Known flags only, plus whatever a ticked one needs (editing orders needs seeing them). */
const cleanPermissions = (p: StaffPermission[]) => {
  const wanted = new Set(p.filter((x) => STAFF_PERMISSIONS.includes(x)));
  for (const x of [...wanted]) {
    const needs = PERMISSION_NEEDS[x];
    if (needs) wanted.add(needs);
  }
  return STAFF_PERMISSIONS.filter((x) => wanted.has(x));
};

/** Admins left after a change, so the shop can never lock itself out. */
async function adminsBesides(id: string): Promise<number> {
  const service = requireSupabaseServiceClient();
  const { count } = await service
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .eq("role", "staff_admin")
    .neq("id", id);
  return count ?? 0;
}

/**
 * Give someone access. An existing account (a customer who already signed up)
 * is promoted; otherwise an account is made with the password Julian chose.
 * No email is sent: he tells them the password.
 */
export async function addStaffAction(
  input: StaffInput & { email: string; name: string; password: string },
): Promise<{ ok?: boolean; error?: string; id?: string }> {
  await requirePermission("staff.manage");
  const service = requireSupabaseServiceClient();
  const email = input.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter their email." };

  const { data: existing } = await service.from("profiles").select("id, role").ilike("email", email).maybeSingle();
  let id = existing?.id;
  if (existing && existing.role !== "customer") return { error: "They already have staff access." };
  if (!id) {
    if (input.password.length < 8) return { error: "Pick a password of at least 8 characters." };
    const { data, error } = await service.auth.admin.createUser({
      email,
      password: input.password,
      email_confirm: true,
      user_metadata: { name: input.name.trim() },
    });
    if (error || !data.user) return { error: error?.message ?? "Couldn't create the account." };
    id = data.user.id;
  }

  const { error } = await service
    .from("profiles")
    .update({
      role: input.role,
      staff_permissions: input.role === "staff_admin" ? [] : cleanPermissions(input.permissions),
      ...(input.name.trim() ? { name: input.name.trim() } : {}),
    })
    .eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/admin/settings");
  return { ok: true, id };
}

export async function updateStaffAction(id: string, input: StaffInput): Promise<{ ok?: boolean; error?: string }> {
  await requirePermission("staff.manage");
  if (input.role !== "staff_admin" && (await adminsBesides(id)) === 0) {
    return { error: "Someone has to keep full access." };
  }
  const service = requireSupabaseServiceClient();
  const { error } = await service
    .from("profiles")
    .update({
      role: input.role,
      staff_permissions: input.role === "staff_admin" ? [] : cleanPermissions(input.permissions),
    })
    .eq("id", id)
    .in("role", ["staff", "staff_admin"]);
  if (error) return { error: error.message };
  revalidatePath("/admin/settings");
  return { ok: true };
}

/** Take away staff access. Their account stays, as a customer. */
export async function removeStaffAction(id: string): Promise<{ ok?: boolean; error?: string }> {
  await requirePermission("staff.manage");
  const me = await getUser();
  if (me?.id === id) return { error: "You can't remove yourself." };
  if ((await adminsBesides(id)) === 0) return { error: "Someone has to keep full access." };
  const service = requireSupabaseServiceClient();
  const { error } = await service
    .from("profiles")
    .update({ role: "customer", staff_permissions: [] })
    .eq("id", id)
    .in("role", ["staff", "staff_admin"]);
  if (error) return { error: error.message };
  revalidatePath("/admin/settings");
  return { ok: true };
}
