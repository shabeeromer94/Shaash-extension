import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Stock bookkeeping for the admin panel, following the same rules as
 * /api/checkout/verify:
 *   * products with variants are stocked per variant; the product row's own
 *     stock_quantity is just a display fallback, kept as the sum of its variants;
 *   * products sharing a stock_group are one physical pool — every member is
 *     kept at the same stock_quantity;
 *   * everything else is stocked on the product row.
 */

async function syncParentFromVariants(supabase: SupabaseClient, productId: string) {
  const { data: variants } = await supabase
    .from("product_variants")
    .select("stock_quantity")
    .eq("product_id", productId);
  const total = (variants ?? []).reduce((sum, v) => sum + (v.stock_quantity ?? 0), 0);
  await supabase.from("products").update({ stock_quantity: total }).eq("id", productId);
}

/** Sets the exact stock count (inventory correction). Returns an error message or null. */
export async function setStock(
  supabase: SupabaseClient,
  target: { productId: string; variantId?: string | null },
  quantity: number
): Promise<string | null> {
  if (target.variantId) {
    const { error } = await supabase
      .from("product_variants")
      .update({ stock_quantity: quantity })
      .eq("id", target.variantId)
      .eq("product_id", target.productId);
    if (error) return error.message;
    await syncParentFromVariants(supabase, target.productId);
    return null;
  }

  const { data: product, error: readError } = await supabase
    .from("products")
    .select("id, stock_group")
    .eq("id", target.productId)
    .single();
  if (readError || !product) return readError?.message ?? "Product not found.";

  const query = supabase.from("products").update({ stock_quantity: quantity });
  const { error } = product.stock_group
    ? await query.eq("stock_group", product.stock_group)
    : await query.eq("id", product.id);
  return error ? error.message : null;
}

/** Adds (positive) or removes (negative) stock, never going below zero. */
export async function adjustStock(
  supabase: SupabaseClient,
  target: { productId: string; variantId?: string | null },
  delta: number
): Promise<string | null> {
  if (target.variantId) {
    const { data: variant, error } = await supabase
      .from("product_variants")
      .select("stock_quantity")
      .eq("id", target.variantId)
      .single();
    if (error || !variant) return error?.message ?? "Size option not found.";
    return setStock(supabase, target, Math.max(variant.stock_quantity + delta, 0));
  }

  const { data: product, error } = await supabase
    .from("products")
    .select("stock_quantity, stock_group")
    .eq("id", target.productId)
    .single();
  if (error || !product) return error?.message ?? "Product not found.";

  let current = product.stock_quantity;
  if (product.stock_group) {
    // Take the minimum across the group in case of drift, like checkout does.
    const { data: members } = await supabase
      .from("products")
      .select("stock_quantity")
      .eq("stock_group", product.stock_group);
    current = Math.min(...(members ?? [product]).map((m) => m.stock_quantity));
  }
  return setStock(supabase, target, Math.max(current + delta, 0));
}
