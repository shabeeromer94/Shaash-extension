import type { Metadata } from "next";
import Link from "next/link";
import { Container } from "@/components/ui/Container";
import { ManualSaleForm, type SaleProductOption } from "@/components/admin/ManualSaleForm";
import { StockCorrectionForm } from "@/components/admin/StockCorrectionForm";
import { DeleteSaleButton } from "@/components/admin/DeleteSaleButton";
import { requireAdmin } from "@/lib/admin/auth";
import { logoutAction } from "@/app/admin/actions";
import {
  EXTENSIONS_CATEGORY_SLUG,
  addSale,
  dayLabel,
  emptyTotals,
  firstOfMonth,
  istDate,
  isValidDay,
  loadSales,
  loadStock,
  monthKeysBetween,
  monthLabel,
  shiftDay,
  soldKey,
  type SaleLine,
  type Totals,
} from "@/lib/admin/reports";
import { formatINR } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";

export const metadata: Metadata = {
  title: "Admin — Sales & Stock",
  robots: { index: false, follow: false },
};

type Search = Promise<{ from?: string; to?: string; stock?: string }>;

function presets(today: string) {
  return [
    { label: "This month", from: firstOfMonth(today), to: today },
    { label: "Last 3 months", from: firstOfMonth(shiftDay(today, { months: -2 })), to: today },
    { label: "Last 6 months", from: firstOfMonth(shiftDay(today, { months: -5 })), to: today },
    { label: "Last 12 months", from: firstOfMonth(shiftDay(today, { months: -11 })), to: today },
    { label: `This year (${today.slice(0, 4)})`, from: `${today.slice(0, 4)}-01-01`, to: today },
  ];
}

export default async function AdminPage({ searchParams }: { searchParams: Search }) {
  await requireAdmin();
  const params = await searchParams;
  const today = istDate();

  // Default range: last 6 months, including this month.
  let from = isValidDay(params.from) ? params.from : firstOfMonth(shiftDay(today, { months: -5 }));
  let to = isValidDay(params.to) ? params.to : today;
  if (from > to) [from, to] = [to, from];
  const stockFilter = params.stock === "low" ? "low" : "all";

  const [sales, stock] = await Promise.all([loadSales(), loadStock()]);

  // ---- classify lines as extension / other via the product's category
  const categoryByProduct = new Map(stock.map((p) => [p.id, p.category_slug]));
  const isExtension = (line: SaleLine) =>
    !!line.product_id && categoryByProduct.get(line.product_id) === EXTENSIONS_CATEGORY_SLUG;

  // ---- totals
  const allTime = emptyTotals();
  const inRange = emptyTotals();
  const months = new Map<string, Totals>(monthKeysBetween(from, to).map((k) => [k, emptyTotals()]));
  const soldAllTime = new Map<string, number>();
  const soldInRange = new Map<string, number>();
  const productRows = new Map<
    string,
    { code: string; name: string; size: string | null; units: number; revenue: number; extension: boolean }
  >();

  for (const sale of sales) {
    addSale(allTime, sale, isExtension);
    for (const line of sale.items) {
      const key = soldKey(line.product_id ?? line.product_code, line.variant_label);
      soldAllTime.set(key, (soldAllTime.get(key) ?? 0) + line.quantity);
    }
    if (sale.day < from || sale.day > to) continue;
    addSale(inRange, sale, isExtension);
    const month = months.get(sale.day.slice(0, 7));
    if (month) addSale(month, sale, isExtension);
    for (const line of sale.items) {
      const key = soldKey(line.product_id ?? line.product_code, line.variant_label);
      soldInRange.set(key, (soldInRange.get(key) ?? 0) + line.quantity);
      const row = productRows.get(key) ?? {
        code: line.product_code,
        name: line.product_name,
        size: line.variant_label,
        units: 0,
        revenue: 0,
        extension: isExtension(line),
      };
      row.units += line.quantity;
      row.revenue += line.line_total;
      productRows.set(key, row);
    }
  }
  const topProducts = [...productRows.values()].sort((a, b) => b.units - a.units || b.revenue - a.revenue);
  const monthRows = [...months.entries()].reverse();

  // ---- stock rows (one per product, or one per size)
  type StockRow = {
    key: string;
    productId: string;
    variantId: string | null;
    code: string;
    name: string;
    size: string | null;
    category: string | null;
    stock: number;
    threshold: number;
    hidden: boolean;
    group: string | null;
  };
  const stockRows: StockRow[] = stock.flatMap((p): StockRow[] =>
    p.variants.length > 0
      ? p.variants.map((v) => ({
          key: soldKey(p.id, v.label),
          productId: p.id,
          variantId: v.id,
          code: p.code,
          name: p.name,
          size: v.label,
          category: p.category_name,
          stock: v.stock_quantity,
          threshold: p.low_stock_threshold,
          hidden: p.is_hidden,
          group: null,
        }))
      : [
          {
            key: soldKey(p.id, null),
            productId: p.id,
            variantId: null,
            code: p.code,
            name: p.name,
            size: null,
            category: p.category_name,
            stock: p.stock_quantity,
            threshold: p.low_stock_threshold,
            hidden: p.is_hidden,
            group: p.stock_group,
          },
        ]
  );
  const status = (r: StockRow) =>
    r.stock <= 0 ? "out" : r.stock <= r.threshold ? "low" : "ok";
  const outCount = stockRows.filter((r) => status(r) === "out").length;
  const lowCount = stockRows.filter((r) => status(r) === "low").length;
  const unitsInStock = (() => {
    // Shared-stock codes are one physical pool: count each group once.
    const seen = new Set<string>();
    let total = 0;
    for (const r of stockRows) {
      if (r.group) {
        if (seen.has(r.group)) continue;
        seen.add(r.group);
      }
      total += Math.max(r.stock, 0);
    }
    return total;
  })();
  const extensionUnitsInStock = (() => {
    const seen = new Set<string>();
    let total = 0;
    for (const r of stockRows) {
      if (categoryByProduct.get(r.productId) !== EXTENSIONS_CATEGORY_SLUG) continue;
      if (r.group) {
        if (seen.has(r.group)) continue;
        seen.add(r.group);
      }
      total += Math.max(r.stock, 0);
    }
    return total;
  })();
  const groupMembers = new Map<string, string[]>();
  for (const p of stock) if (p.stock_group) groupMembers.set(p.stock_group, [...(groupMembers.get(p.stock_group) ?? []), p.code]);
  const visibleStockRows = stockFilter === "low" ? stockRows.filter((r) => status(r) !== "ok") : stockRows;

  const saleOptions: SaleProductOption[] = stock.map((p) => ({
    id: p.id,
    code: p.code,
    name: p.name,
    price: p.price_inr,
    stock: p.stock_quantity,
    variants: p.variants.map((v) => ({ id: v.id, label: v.label, price: v.price_inr, stock: v.stock_quantity })),
  }));
  const manualSales = sales.filter((s) => s.payment_provider === "manual").slice(-15).reverse();

  const rangeQuery = (extra: Record<string, string> = {}) =>
    "?" + new URLSearchParams({ from, to, ...extra }).toString();

  return (
    <Container className="py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl">Sales & Stock</h1>
          <p className="text-sm text-taupe">Paid website orders + manual sales. Dates in India time.</p>
        </div>
        <form action={logoutAction}>
          <button className="text-sm text-taupe underline-offset-2 hover:text-charcoal hover:underline">Log out</button>
        </form>
      </div>

      {/* ---------------- All time */}
      <Section title="Till now (all time)">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Hair extensions sold" value={allTime.extensionUnits.toLocaleString("en-IN")} big />
          <Stat label="Accessories & other items sold" value={allTime.otherUnits.toLocaleString("en-IN")} />
          <Stat label="Orders" value={allTime.orders.toLocaleString("en-IN")} sub={`${allTime.websiteOrders} website · ${allTime.manualOrders} manual`} />
          <Stat label="Revenue" value={formatINR(allTime.revenue)} />
        </div>
      </Section>

      {/* ---------------- Range */}
      <Section title="Date range">
        <div className="flex flex-wrap gap-2">
          {presets(today).map((p) => {
            const active = p.from === from && p.to === to;
            return (
              <Link
                key={p.label}
                href={`?${new URLSearchParams({ from: p.from, to: p.to })}`}
                className={cn(
                  "rounded-full border px-4 py-1.5 text-sm",
                  active ? "border-charcoal bg-charcoal text-ivory" : "border-line hover:border-charcoal"
                )}
              >
                {p.label}
              </Link>
            );
          })}
        </div>
        <form className="mt-4 flex flex-wrap items-end gap-3" method="get">
          <label className="flex flex-col gap-1 text-sm text-charcoal-soft">
            From
            <input type="date" name="from" defaultValue={from} max={today} className="h-10 rounded-lg border border-line px-3" />
          </label>
          <label className="flex flex-col gap-1 text-sm text-charcoal-soft">
            To
            <input type="date" name="to" defaultValue={to} max={today} className="h-10 rounded-lg border border-line px-3" />
          </label>
          <button className="h-10 rounded-full bg-charcoal px-5 text-sm text-ivory hover:bg-charcoal-soft">Show</button>
        </form>
        <p className="mt-4 text-sm text-taupe">
          Showing <strong className="text-charcoal">{dayLabel(from)}</strong> to{" "}
          <strong className="text-charcoal">{dayLabel(to)}</strong>
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Hair extensions sold" value={inRange.extensionUnits.toLocaleString("en-IN")} big />
          <Stat label="Accessories & other items" value={inRange.otherUnits.toLocaleString("en-IN")} />
          <Stat label="Orders" value={inRange.orders.toLocaleString("en-IN")} sub={`${inRange.websiteOrders} website · ${inRange.manualOrders} manual`} />
          <Stat label="Revenue" value={formatINR(inRange.revenue)} />
        </div>
      </Section>

      {/* ---------------- Monthly */}
      <Section title="Monthly summary">
        <Table>
          <thead>
            <tr>
              <Th>Month</Th>
              <Th right>Orders</Th>
              <Th right>Website / Manual</Th>
              <Th right>Extensions sold</Th>
              <Th right>Other items</Th>
              <Th right>Revenue</Th>
            </tr>
          </thead>
          <tbody>
            {monthRows.map(([key, m]) => (
              <tr key={key} className="border-t border-line">
                <Td>{monthLabel(key)}</Td>
                <Td right>{m.orders}</Td>
                <Td right muted>
                  {m.websiteOrders} / {m.manualOrders}
                </Td>
                <Td right strong>{m.extensionUnits}</Td>
                <Td right>{m.otherUnits}</Td>
                <Td right>{formatINR(m.revenue)}</Td>
              </tr>
            ))}
            <tr className="border-t-2 border-charcoal font-semibold">
              <Td>Total</Td>
              <Td right>{inRange.orders}</Td>
              <Td right muted>
                {inRange.websiteOrders} / {inRange.manualOrders}
              </Td>
              <Td right>{inRange.extensionUnits}</Td>
              <Td right>{inRange.otherUnits}</Td>
              <Td right>{formatINR(inRange.revenue)}</Td>
            </tr>
          </tbody>
        </Table>
      </Section>

      {/* ---------------- Products sold in range */}
      <Section title="What sold in this range">
        {topProducts.length === 0 ? (
          <p className="text-sm text-taupe">No sales in this range.</p>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Code</Th>
                <Th>Product</Th>
                <Th>Size</Th>
                <Th right>Pieces sold</Th>
                <Th right>Revenue</Th>
              </tr>
            </thead>
            <tbody>
              {topProducts.map((p) => (
                <tr key={`${p.code}-${p.size}`} className="border-t border-line">
                  <Td strong>{p.code}</Td>
                  <Td>
                    {p.name}
                    {!p.extension && <span className="ml-2 text-xs text-taupe">accessory</span>}
                  </Td>
                  <Td muted>{p.size ?? "—"}</Td>
                  <Td right strong>{p.units}</Td>
                  <Td right>{formatINR(p.revenue)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Section>

      {/* ---------------- Stock */}
      <Section title="Stock check">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Hair extensions in stock" value={extensionUnitsInStock.toLocaleString("en-IN")} big />
          <Stat label="All pieces in stock" value={unitsInStock.toLocaleString("en-IN")} />
          <Stat label="Low stock" value={String(lowCount)} warn={lowCount > 0} />
          <Stat label="Out of stock" value={String(outCount)} warn={outCount > 0} />
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-2 text-sm">
          <Link
            href={rangeQuery()}
            className={cn("rounded-full border px-4 py-1.5", stockFilter === "all" ? "border-charcoal bg-charcoal text-ivory" : "border-line")}
          >
            All products
          </Link>
          <Link
            href={rangeQuery({ stock: "low" })}
            className={cn("rounded-full border px-4 py-1.5", stockFilter === "low" ? "border-charcoal bg-charcoal text-ivory" : "border-line")}
          >
            Low & out of stock ({lowCount + outCount})
          </Link>
          <span className="text-taupe">To correct a count, type the real number you have and press Save.</span>
        </div>
        <Table className="mt-4">
          <thead>
            <tr>
              <Th>Code</Th>
              <Th>Product</Th>
              <Th>Size</Th>
              <Th>Status</Th>
              <Th right>Sold (range)</Th>
              <Th right>Sold (all time)</Th>
              <Th>In stock — correct it here</Th>
            </tr>
          </thead>
          <tbody>
            {visibleStockRows.map((r) => {
              const s = status(r);
              return (
                <tr key={r.key} className={cn("border-t border-line", s === "out" && "bg-red-50", s === "low" && "bg-amber-50")}>
                  <Td strong>{r.code}</Td>
                  <Td>
                    {r.name}
                    {r.category && <span className="block text-xs text-taupe">{r.category}</span>}
                    {r.group && (
                      <span className="block text-xs text-taupe">
                        Shares stock with {groupMembers.get(r.group)?.filter((c) => c !== r.code).join(", ")}
                      </span>
                    )}
                  </Td>
                  <Td muted>{r.size ?? "—"}</Td>
                  <Td>
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-xs font-medium",
                        s === "out" && "bg-red-100 text-red-700",
                        s === "low" && "bg-amber-100 text-amber-800",
                        s === "ok" && "bg-green-100 text-green-800"
                      )}
                    >
                      {s === "out" ? "Out of stock" : s === "low" ? "Low" : "In stock"}
                    </span>
                    {r.hidden && <span className="ml-1 text-xs text-taupe">(hidden)</span>}
                  </Td>
                  <Td right>{soldInRange.get(r.key) ?? 0}</Td>
                  <Td right>{soldAllTime.get(r.key) ?? 0}</Td>
                  <Td>
                    <StockCorrectionForm productId={r.productId} variantId={r.variantId} current={r.stock} />
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Section>

      {/* ---------------- Manual sale */}
      <Section title="Record a sale made outside the website">
        <p className="mb-4 text-sm text-taupe">
          For Instagram, WhatsApp or in-person sales. It is added to the summaries above and, if ticked, taken out of stock.
        </p>
        <div className="rounded-2xl border border-line bg-white p-5">
          <ManualSaleForm products={saleOptions} today={today} />
        </div>

        {manualSales.length > 0 && (
          <>
            <h3 className="mt-8 text-sm font-semibold">Recent manual sales</h3>
            <Table className="mt-2">
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Order</Th>
                  <Th>Items</Th>
                  <Th>Through</Th>
                  <Th>Customer</Th>
                  <Th right>Total</Th>
                  <Th> </Th>
                </tr>
              </thead>
              <tbody>
                {manualSales.map((s) => (
                  <tr key={s.id} className="border-t border-line">
                    <Td>{dayLabel(s.day)}</Td>
                    <Td muted>{s.order_number}</Td>
                    <Td>
                      {s.items
                        .map((i) => `${i.quantity} × ${i.product_code}${i.variant_label ? ` (${i.variant_label})` : ""}`)
                        .join(", ")}
                    </Td>
                    <Td>{s.payment_reference}</Td>
                    <Td muted>{s.shipping_name}</Td>
                    <Td right>{formatINR(s.total)}</Td>
                    <Td>
                      <DeleteSaleButton orderId={s.id} label={s.order_number} />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </>
        )}
      </Section>
    </Container>
  );
}

// ---------------------------------------------------------------- small UI bits

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="mb-4 font-serif text-xl">{title}</h2>
      {children}
    </section>
  );
}

function Stat({ label, value, sub, big, warn }: { label: string; value: string; sub?: string; big?: boolean; warn?: boolean }) {
  return (
    <div className={cn("rounded-2xl border p-5", big ? "border-charcoal bg-charcoal text-ivory" : "border-line bg-white", warn && "border-amber-300 bg-amber-50")}>
      <p className={cn("text-xs uppercase tracking-wide", big ? "text-ivory/70" : "text-taupe")}>{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {sub && <p className={cn("mt-1 text-xs", big ? "text-ivory/70" : "text-taupe")}>{sub}</p>}
    </div>
  );
}

function Table({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("overflow-x-auto rounded-2xl border border-line bg-white", className)}>
      <table className="w-full min-w-[640px] text-sm">{children}</table>
    </div>
  );
}

function Th({ children, right }: { children: React.ReactNode; right?: boolean }) {
  return (
    <th className={cn("bg-cream px-4 py-3 text-xs font-semibold uppercase tracking-wide text-taupe", right ? "text-right" : "text-left")}>
      {children}
    </th>
  );
}

function Td({ children, right, strong, muted }: { children: React.ReactNode; right?: boolean; strong?: boolean; muted?: boolean }) {
  return (
    <td className={cn("px-4 py-3 align-middle", right && "text-right tabular-nums", strong && "font-semibold", muted && "text-taupe")}>
      {children}
    </td>
  );
}
