import { getShopFacts } from "@/lib/shopFacts";
import ContactClient from "./ContactClient";

export default async function ContactPage() {
  const { minQty, ready } = await getShopFacts();
  return <ContactClient minQty={minQty} ready={ready} />;
}
