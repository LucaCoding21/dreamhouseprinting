import type { StaffPermission } from "@/lib/auth";

export type IconProps = { className?: string };
export type Icon = (p: IconProps) => React.ReactElement;

export interface NavItem {
  label: string;
  href: string;
  perm?: StaffPermission;
  Icon: Icon;
}

const svg = (paths: React.ReactNode): Icon =>
  function NavIcon({ className }: IconProps) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden
      >
        {paths}
      </svg>
    );
  };

export const IconDashboard = svg(
  <>
    <rect x="3" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="14" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" />
  </>
);
export const IconOrders = svg(
  <>
    <rect x="4" y="3" width="16" height="18" rx="2" />
    <path d="M8 8h8M8 12h8M8 16h5" />
  </>
);
export const IconProducts = svg(
  <>
    <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
    <path d="M3 6h18" />
    <path d="M16 10a4 4 0 0 1-8 0" />
  </>
);
export const IconPricing = svg(
  <>
    <path d="M12 1v22" />
    <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
  </>
);
export const IconCustomers = svg(
  <>
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </>
);
export const IconSettings = svg(
  <>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </>
);

/** House, the customer-facing shop. */
export const IconShop = svg(
  <>
    <path d="M3 10.5 12 3l9 7.5" />
    <path d="M5 9.8V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.8" />
    <path d="M9.5 21v-6h5v6" />
  </>
);
export const IconMore = svg(
  <>
    <circle cx="5" cy="12" r="1.4" />
    <circle cx="12" cy="12" r="1.4" />
    <circle cx="19" cy="12" r="1.4" />
  </>
);
export const IconSignOut = svg(
  <>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <path d="M16 17l5-5-5-5M21 12H9" />
  </>
);

export const NAV: NavItem[] = [
  { label: "Dashboard", href: "/admin", Icon: IconDashboard },
  { label: "Orders", href: "/admin/orders", perm: "orders.view", Icon: IconOrders },
  { label: "Products", href: "/admin/products", perm: "products.manage", Icon: IconProducts },
  { label: "Pricing", href: "/admin/pricing", perm: "products.manage", Icon: IconPricing },
  { label: "Customers", href: "/admin/customers", perm: "customers.view", Icon: IconCustomers },
  { label: "Settings", href: "/admin/settings", perm: "settings.manage", Icon: IconSettings },
];

/** What each permission is called on screen (the Staff tab and the "no access" notes). */
export const PERMISSION_LABELS: Record<StaffPermission, string> = {
  "orders.view": "See orders",
  "orders.edit": "Edit orders",
  "orders.pricing": "Change order prices",
  "proofs.manage": "Proofs",
  "production.manage": "Production",
  "products.manage": "Products and pricing",
  "quotes.manage": "Quotes",
  "customers.view": "See customers",
  "customers.edit": "Edit customers",
  "reports.view": "Reports",
  "settings.manage": "Settings",
  "staff.manage": "Staff",
};

/**
 * Permissions that are useless without another one: editing an order needs
 * seeing it. Ticking one ticks what it needs; unticking that unticks it.
 */
export const PERMISSION_NEEDS: Partial<Record<StaffPermission, StaffPermission>> = {
  "orders.edit": "orders.view",
  "orders.pricing": "orders.view",
  "proofs.manage": "orders.view",
  "production.manage": "orders.view",
  "customers.edit": "customers.view",
};

/** Dashboard is the only href that is a prefix of every other admin route. */
export const isNavActive = (href: string, pathname: string) =>
  href === "/admin" ? pathname === "/admin" : pathname.startsWith(href);
