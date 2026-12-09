"use client";

import { useActionState } from "react";
import { correctStockAction, type ActionState } from "@/app/admin/actions";

const initial: ActionState = { ok: false, message: "" };

/** Inline "set stock to exact number" form for one product or one size. */
export function StockCorrectionForm({
  productId,
  variantId,
  current,
}: {
  productId: string;
  variantId?: string | null;
  current: number;
}) {
  const [state, action, pending] = useActionState(correctStockAction, initial);
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="productId" value={productId} />
      {variantId && <input type="hidden" name="variantId" value={variantId} />}
      <input
        key={current}
        type="number"
        name="quantity"
        min={0}
        step={1}
        defaultValue={current}
        aria-label="Correct stock count"
        className="h-9 w-20 rounded-lg border border-line bg-white px-2 text-sm tabular-nums focus:border-charcoal focus:outline-none"
      />
      <button
        type="submit"
        disabled={pending}
        className="h-9 rounded-full border border-charcoal/70 px-3 text-xs font-medium hover:bg-charcoal hover:text-ivory disabled:opacity-50"
      >
        {pending ? "…" : "Save"}
      </button>
      {state.message && (
        <span className={state.ok ? "text-xs text-green-700" : "text-xs text-red-600"}>
          {state.ok ? "✓ Saved" : state.message}
        </span>
      )}
    </form>
  );
}
