"use client";

import { useState } from "react";
import { AdminHeader } from "@/components/admin/AdminHeader";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/Tabs";
import type { PricingRecipe } from "@/lib/pricing/recipe";
import type { TurnaroundSettings } from "@/lib/pricing/turnaroundSettings";
import type { AddonSettings } from "@/lib/addonSettings";
import { PricesTab, type CheckerProduct } from "./PricesTab";
import { RushTab } from "./RushTab";
import { AddonsTab } from "./AddonsTab";

/** Every number that moves a customer's price, on one screen. */
export function PricingClient({
  recipe,
  products,
  turnaround,
  addons,
}: {
  recipe: PricingRecipe;
  products: CheckerProduct[];
  turnaround: TurnaroundSettings;
  addons: AddonSettings;
}) {
  const [tab, setTab] = useState("prices");
  return (
    <div>
      <AdminHeader title="Pricing" />
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="prices">Prices</TabsTrigger>
            <TabsTrigger value="rush">Rush</TabsTrigger>
            <TabsTrigger value="addons">Add-ons</TabsTrigger>
          </TabsList>

          {/* Hidden rather than unmounted, so a look at Rush doesn't throw
              away numbers that haven't been saved yet. */}
          <div className="mt-4" hidden={tab !== "prices"}>
            <PricesTab recipe={recipe} products={products} />
          </div>
          <TabsContent value="rush" className="mt-4">
            <RushTab settings={turnaround} />
          </TabsContent>
          <TabsContent value="addons" className="mt-4">
            <AddonsTab settings={addons} />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
