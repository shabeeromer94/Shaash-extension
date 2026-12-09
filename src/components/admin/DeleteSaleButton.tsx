"use client";

import { deleteManualSaleAction } from "@/app/admin/actions";

export function DeleteSaleButton({ orderId, label }: { orderId: string; label: string }) {
  return (
    <form
      action={deleteManualSaleAction}
      onSubmit={(e) => {
        if (!confirm(`Remove ${label}? Any stock it took will be put back.`)) e.preventDefault();
      }}
    >
      <input type="hidden" name="orderId" value={orderId} />
      <button type="submit" className="text-xs text-red-600 underline-offset-2 hover:underline">
        Remove
      </button>
    </form>
  );
}
