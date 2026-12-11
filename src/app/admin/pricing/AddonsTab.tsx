"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/Input";
import { Field } from "@/components/ui/Field";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { useToast } from "@/components/ui/use-toast";
import type { AddonSettings } from "@/lib/addonSettings";
import { updateAddonSettingsAction } from "@/app/admin/settings/actions";
import { StickySave } from "./StickySave";

export function AddonsTab({ settings }: { settings: AddonSettings }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [bagging, setBagging] = useState(String(settings.baggingPerUnit));
  const [sewnTags, setSewnTags] = useState(String(settings.sewnTagsPerUnit));
  const [spotProcess, setSpotProcess] = useState(String(settings.spotProcessPerUnit));

  function save() {
    start(async () => {
      const res = await updateAddonSettingsAction({
        baggingPerUnit: Number(bagging) || 0,
        sewnTagsPerUnit: Number(sewnTags) || 0,
        spotProcessPerUnit: Number(spotProcess) || 0,
      });
      if (res.error) toast({ title: "Failed", description: res.error, variant: "error" });
      else {
        toast({ title: "Add-on charges saved", variant: "success" });
        router.refresh();
      }
    });
  }

  const fields: { label: string; hint: string; value: string; onChange: (v: string) => void; id: string }[] = [
    { id: "addon-bagging", label: "Individual bagging", hint: "Per garment, when the line is bagged individually.", value: bagging, onChange: setBagging },
    { id: "addon-tags", label: "Sewn-on size tags", hint: "Per garment, when the line has sewn-on tags.", value: sewnTags, onChange: setSewnTags },
    { id: "addon-spot", label: "Spot process", hint: "Per garment, for each print spot marked spot process.", value: spotProcess, onChange: setSpotProcess },
  ];

  return (
    <div className="space-y-6">
      <p className="text-sm text-dream-muted">
        Per-garment charges added to an order when you tick the matching option on a line (bagging, sewn tags, spot
        process). They fold into the order total and the customer&apos;s invoice. The customer&apos;s self-serve quote is
        not affected.
      </p>
      <Card>
        <CardHeader>
          <CardTitle>Add-on charges</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            {fields.map((f) => (
              <Field key={f.id} label={f.label} htmlFor={f.id}>
                <div className="flex items-center gap-1.5">
                  <span className="text-sm text-dream-muted">$</span>
                  <Input
                    id={f.id}
                    type="number"
                    min={0}
                    step="0.01"
                    value={f.value}
                    onChange={(e) => f.onChange(e.target.value)}
                  />
                </div>
                <p className="mt-1 text-xs text-dream-muted">{f.hint}</p>
              </Field>
            ))}
          </div>
        </CardContent>
      </Card>
      <StickySave label="Save add-on charges" pending={pending} onClick={save} />
    </div>
  );
}

