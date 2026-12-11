import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getAdminProduct, getAllCategories, getAllDecorationMethods } from "@/lib/admin/queries";
import { getPricingContext } from "@/lib/pricing/recipeServer";
import { ProductEditor } from "./ProductEditor";

export const metadata = { title: "Edit product | Admin" };

export default async function AdminProductEditPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const [, loaded, categories, methods, { recipe }] = await Promise.all([
    requirePermission("products.manage"),
    getAdminProduct(id),
    getAllCategories(),
    getAllDecorationMethods(),
    getPricingContext(),
  ]);
  if (!loaded) notFound();

  return (
    <ProductEditor
      product={loaded.product}
      printAreas={loaded.printAreas}
      categories={categories}
      methods={methods}
      recipe={recipe}
    />
  );
}
