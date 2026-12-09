import "server-only";
import { getAdminClient } from "@/lib/supabase/admin";

/**
 * Sales and stock figures for the /admin dashboard.
 *
 * A "sale" is any order with payment_status = 'paid' that isn't cancelled —
 * website orders paid through Razorpay, plus manual sales recorded in the
 * admin panel (payment_provider = 'manual'). Months and dates are counted in
 * India time (Asia/Kolkata), not UTC.
 */

export const SHOP_TZ = "Asia/Kolkata";
const IST_OFFSET = "+05:30";
export const EXTENSIONS_CATEGORY_SLUG = "hair-extensions";

// ---------------------------------------------------------------- dates

/** "YYYY-MM-DD" for the given instant in India time. */
export function istDate(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SHOP_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function isValidDay(value: string | undefined): value is string {
  return !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

/** Shifts a "YYYY-MM-DD" by whole months/days using plain calendar maths. */
export function shiftDay(day: string, { months = 0, days = 0 }: { months?: number; days?: number }): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1 + months, d + days));
  return date.toISOString().slice(0, 10);
}

export function firstOfMonth(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

export function monthKeysBetween(from: string, to: string): string[] {
  const keys: string[] = [];
  let cursor = firstOfMonth(from);
  const end = to.slice(0, 7);
  while (cursor.slice(0, 7) <= end && keys.length < 240) {
    keys.push(cursor.slice(0, 7));
    cursor = shiftDay(cursor, { months: 1 });
  }
  return keys;
}

export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 1))
  );
}

export function dayLabel(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d))
  );
}

/** Start-of-day instant in India time, for storing a manual sale's date. */
export function istNoon(day: string): string {
  return `${day}T12:00:00${IST_OFFSET}`;
}

// ---------------------------------------------------------------- data

export interface SaleLine {
  product_id: string | null;
  product_code: string;
  product_name: string;
  variant_label: string | null;
  quantity: number;
  line_total: number;
}

export interface Sale {
  id: string;
  order_number: string;
  created_at: string;
  day: string; // YYYY-MM-DD, India time
  total: number;
  shipping_fee: number;
  payment_provider: string;
  payment_reference: string | null;
  shipping_name: string;
  notes: string | null;
  items: SaleLine[];
}

export interface StockVariant {
  id: string;
  label: string;
  price_inr: number;
  stock_quantity: number;
}

export interface StockProduct {
  id: string;
  code: string;
  name: string;
  price_inr: number;
  stock_quantity: number;
  low_stock_threshold: number;
  is_hidden: boolean;
  stock_group: string | null;
  category_slug: string | null;
  category_name: string | null;
  variants: StockVariant[];
}

/** All paid, non-cancelled orders with their items, oldest first. */
export async function loadSales(): Promise<Sale[]> {
  const supabase = getAdminClient();
  const pageSize = 1000;
  const rows: Sale[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from("orders")
      .select(
        "id, order_number, created_at, total, shipping_fee, payment_provider, payment_reference, shipping_name, notes, order_items (product_id, product_code, product_name, variant_label, quantity, line_total)"
      )
      .eq("payment_status", "paid")
      .neq("status", "cancelled")
      .order("created_at", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw new Error(`Could not load orders: ${error.message}`);
    for (const o of data ?? []) {
      rows.push({
        id: o.id,
        order_number: o.order_number,
        created_at: o.created_at,
        day: istDate(new Date(o.created_at)),
        total: Number(o.total),
        shipping_fee: Number(o.shipping_fee),
        payment_provider: o.payment_provider,
        payment_reference: o.payment_reference,
        shipping_name: o.shipping_name,
        notes: o.notes,
        items: (o.order_items ?? []).map((i) => ({
          product_id: i.product_id,
          product_code: i.product_code,
          product_name: i.product_name,
          variant_label: i.variant_label,
          quantity: i.quantity,
          line_total: Number(i.line_total),
        })),
      });
    }
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

export async function loadStock(): Promise<StockProduct[]> {
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("products")
    .select(
      "id, code, name, price_inr, stock_quantity, low_stock_threshold, is_hidden, stock_group, category:categories (slug, name), variants:product_variants (id, label, price_inr, stock_quantity, sort_order)"
    )
    .order("code", { ascending: true });
  if (error) throw new Error(`Could not load products: ${error.message}`);

  return (data ?? []).map((p) => {
    const category = (Array.isArray(p.category) ? p.category[0] : p.category) as
      | { slug: string; name: string }
      | null
      | undefined;
    return {
      id: p.id,
      code: p.code,
      name: p.name,
      price_inr: Number(p.price_inr),
      stock_quantity: p.stock_quantity,
      low_stock_threshold: p.low_stock_threshold,
      is_hidden: p.is_hidden,
      stock_group: p.stock_group,
      category_slug: category?.slug ?? null,
      category_name: category?.name ?? null,
      variants: [...(p.variants ?? [])]
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((v) => ({ id: v.id, label: v.label, price_inr: Number(v.price_inr), stock_quantity: v.stock_quantity })),
    };
  });
}

// ---------------------------------------------------------------- summaries

export interface Totals {
  orders: number;
  units: number;
  extensionUnits: number;
  otherUnits: number;
  revenue: number;
  websiteOrders: number;
  manualOrders: number;
}

export function emptyTotals(): Totals {
  return { orders: 0, units: 0, extensionUnits: 0, otherUnits: 0, revenue: 0, websiteOrders: 0, manualOrders: 0 };
}

export function addSale(t: Totals, sale: Sale, isExtension: (line: SaleLine) => boolean) {
  t.orders += 1;
  t.revenue += sale.total;
  if (sale.payment_provider === "manual") t.manualOrders += 1;
  else t.websiteOrders += 1;
  for (const line of sale.items) {
    t.units += line.quantity;
    if (isExtension(line)) t.extensionUnits += line.quantity;
    else t.otherUnits += line.quantity;
  }
}

/** Key for "sold" counts: product id + size label (codes can be re-used, ids can't). */
export function soldKey(productIdOrCode: string, variantLabel: string | null): string {
  return `${productIdOrCode}::${variantLabel ?? ""}`;
}
