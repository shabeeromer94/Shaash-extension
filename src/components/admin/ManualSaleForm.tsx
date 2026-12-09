"use client";

import { useActionState, useState } from "react";
import { recordManualSaleAction, type ActionState } from "@/app/admin/actions";
import { Button } from "@/components/ui/Button";

export interface SaleProductOption {
  id: string;
  code: string;
  name: string;
  price: number;
  stock: number;
  variants: { id: string; label: string; price: number; stock: number }[];
}

const initial: ActionState = { ok: false, message: "" };
const field =
  "h-11 rounded-lg border border-line bg-white px-3 text-sm focus:border-charcoal focus:outline-none focus:ring-1 focus:ring-charcoal";
const labelCls = "flex flex-col gap-1.5 text-sm font-medium text-charcoal-soft";

export function ManualSaleForm({ products, today }: { products: SaleProductOption[]; today: string }) {
  const [productId, setProductId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [price, setPrice] = useState("");
  const [state, action, pending] = useActionState(async (prev: ActionState, form: FormData) => {
    const result = await recordManualSaleAction(prev, form);
    if (result.ok) {
      // React resets the form's plain inputs after a successful action; clear our own fields too.
      setProductId("");
      setVariantId("");
      setPrice("");
    }
    return result;
  }, initial);

  const product = products.find((p) => p.id === productId);
  const variant = product?.variants.find((v) => v.id === variantId);
  const stockLeft = variant ? variant.stock : product && product.variants.length === 0 ? product.stock : null;

  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <label className={`${labelCls} sm:col-span-2`}>
        Product
        <select
          name="productId"
          required
          className={field}
          value={productId}
          onChange={(e) => {
            const p = products.find((x) => x.id === e.target.value);
            setProductId(e.target.value);
            setVariantId("");
            setPrice(p && p.variants.length === 0 ? String(p.price) : "");
          }}
        >
          <option value="">Choose a product…</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} — {p.name}
            </option>
          ))}
        </select>
      </label>

      <label className={labelCls}>
        Size
        <select
          name="variantId"
          className={field}
          value={variantId}
          required={!!product && product.variants.length > 0}
          disabled={!product || product.variants.length === 0}
          onChange={(e) => {
            const v = product?.variants.find((x) => x.id === e.target.value);
            setVariantId(e.target.value);
            if (v) setPrice(String(v.price));
          }}
        >
          <option value="">{product && product.variants.length > 0 ? "Choose a size…" : "No sizes"}</option>
          {product?.variants.map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
            </option>
          ))}
        </select>
      </label>

      <label className={labelCls}>
        Sale date
        <input type="date" name="date" required max={today} defaultValue={today} className={field} />
      </label>

      <label className={labelCls}>
        Quantity
        <input type="number" name="quantity" required min={1} step={1} defaultValue={1} className={field} />
        {stockLeft !== null && <span className="text-xs font-normal text-taupe">In stock now: {stockLeft}</span>}
      </label>

      <label className={labelCls}>
        Price per piece (₹)
        <input
          type="number"
          name="unitPrice"
          required
          min={0}
          step="0.01"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          className={field}
        />
      </label>

      <label className={labelCls}>
        Sold through
        <select name="channel" required defaultValue="Instagram" className={field}>
          <option>Instagram</option>
          <option>WhatsApp</option>
          <option>In person</option>
          <option>Other</option>
        </select>
      </label>

      <label className={labelCls}>
        Customer name <span className="font-normal text-taupe">(optional)</span>
        <input type="text" name="customerName" maxLength={120} className={field} />
      </label>

      <label className={labelCls}>
        Customer phone <span className="font-normal text-taupe">(optional)</span>
        <input type="tel" name="customerPhone" maxLength={30} className={field} />
      </label>

      <label className={`${labelCls} sm:col-span-2 lg:col-span-3`}>
        Note <span className="font-normal text-taupe">(optional)</span>
        <input type="text" name="notes" maxLength={300} className={field} />
      </label>

      <div className="flex flex-col justify-end gap-3 sm:col-span-2 lg:col-span-4 sm:flex-row sm:items-center sm:justify-between">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="deductStock" defaultChecked className="h-4 w-4 accent-charcoal" />
          Take these pieces out of stock
        </label>
        <div className="flex items-center gap-4">
          {state.message && (
            <p className={state.ok ? "text-sm text-green-700" : "text-sm text-red-600"}>{state.message}</p>
          )}
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Record sale"}
          </Button>
        </div>
      </div>
    </form>
  );
}
