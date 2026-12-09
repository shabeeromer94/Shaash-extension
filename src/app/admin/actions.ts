"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  ADMIN_COOKIE,
  ADMIN_SESSION_DAYS,
  checkPassword,
  expectedSessionToken,
  isAdmin,
  isAdminConfigured,
} from "@/lib/admin/auth";
import { adjustStock, setStock } from "@/lib/admin/stock";
import { istDate, istNoon, isValidDay } from "@/lib/admin/reports";

export interface ActionState {
  ok: boolean;
  message: string;
}

const MANUAL_CHANNELS = ["Instagram", "WhatsApp", "In person", "Other"] as const;

function text(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v.trim() : "";
}

// ---------------------------------------------------------------- login

export async function loginAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  if (!isAdminConfigured()) {
    return { ok: false, message: "ADMIN_PASSWORD is not set (at least 8 characters). Add it to .env.local / Vercel." };
  }
  if (!checkPassword(text(form, "password"))) {
    // Small delay to slow down password guessing.
    await new Promise((r) => setTimeout(r, 800));
    return { ok: false, message: "Wrong password." };
  }
  (await cookies()).set(ADMIN_COOKIE, expectedSessionToken()!, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/admin",
    maxAge: ADMIN_SESSION_DAYS * 24 * 60 * 60,
  });
  redirect("/admin");
}

export async function logoutAction() {
  (await cookies()).set(ADMIN_COOKIE, "", { path: "/admin", maxAge: 0 });
  redirect("/admin/login");
}

// ---------------------------------------------------------------- manual sale

export async function recordManualSaleAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  if (!(await isAdmin())) return { ok: false, message: "Your login has expired — please log in again." };

  const productId = text(form, "productId");
  const variantId = text(form, "variantId") || null;
  const quantity = Number(text(form, "quantity"));
  const unitPrice = Number(text(form, "unitPrice"));
  const day = text(form, "date");
  const channel = text(form, "channel");
  const customerName = text(form, "customerName");
  const customerPhone = text(form, "customerPhone");
  const notes = text(form, "notes");
  const deductStock = form.get("deductStock") === "on";

  if (!productId) return { ok: false, message: "Choose a product." };
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) return { ok: false, message: "Quantity must be a whole number from 1." };
  if (!Number.isFinite(unitPrice) || unitPrice < 0) return { ok: false, message: "Enter a valid price per piece." };
  if (!isValidDay(day) || day > istDate()) return { ok: false, message: "Choose a valid sale date (not in the future)." };
  if (!(MANUAL_CHANNELS as readonly string[]).includes(channel)) return { ok: false, message: "Choose where it was sold." };

  const supabase = getAdminClient();
  const { data: product, error: productError } = await supabase
    .from("products")
    .select("id, code, name, variants:product_variants (id, label)")
    .eq("id", productId)
    .single();
  if (productError || !product) return { ok: false, message: "Product not found." };

  const variants = product.variants ?? [];
  if (variants.length > 0 && !variantId) return { ok: false, message: "Choose a size for this product." };
  const variant = variantId ? variants.find((v) => v.id === variantId) : null;
  if (variantId && !variant) return { ok: false, message: "That size doesn't belong to this product." };

  const lineTotal = Math.round(unitPrice * quantity * 100) / 100;
  const { data: order, error: orderError } = await supabase
    .from("orders")
    .insert({
      delivery_method: "local",
      shipping_name: customerName || "Walk-in customer",
      shipping_phone: customerPhone || "-",
      shipping_address_line1: `Manual sale (${channel})`,
      shipping_city: "-",
      shipping_state: "-",
      shipping_pincode: "-",
      subtotal: lineTotal,
      shipping_fee: 0,
      total: lineTotal,
      status: "delivered",
      payment_provider: "manual",
      payment_status: "paid",
      payment_reference: channel,
      // The marker tells "Undo" whether there is stock to put back.
      notes: [notes, deductStock ? null : "[stock not deducted]"].filter(Boolean).join(" ") || null,
      created_at: istNoon(day),
    })
    .select("id, order_number")
    .single();
  if (orderError || !order) return { ok: false, message: `Could not save the sale: ${orderError?.message}` };

  const { error: itemError } = await supabase.from("order_items").insert({
    order_id: order.id,
    product_id: product.id,
    product_code: product.code,
    product_name: product.name,
    variant_label: variant?.label ?? null,
    unit_price: unitPrice,
    quantity,
    line_total: lineTotal,
  });
  if (itemError) {
    await supabase.from("orders").delete().eq("id", order.id);
    return { ok: false, message: `Could not save the sale: ${itemError.message}` };
  }

  if (deductStock) {
    const stockError = await adjustStock(supabase, { productId: product.id, variantId: variant?.id ?? null }, -quantity);
    if (stockError) {
      revalidatePath("/admin");
      return { ok: false, message: `Sale ${order.order_number} saved, but stock was not updated: ${stockError}` };
    }
  }
  revalidatePath("/admin");
  return {
    ok: true,
    message: `Saved ${order.order_number}: ${quantity} × ${product.code}${variant ? ` (${variant.label})` : ""}${deductStock ? " — stock reduced." : "."}`,
  };
}

export async function deleteManualSaleAction(form: FormData) {
  if (!(await isAdmin())) redirect("/admin/login");
  const orderId = text(form, "orderId");
  const supabase = getAdminClient();
  const { data: order } = await supabase
    .from("orders")
    .select("id, payment_provider, notes, order_items (product_id, variant_label, quantity)")
    .eq("id", orderId)
    .single();
  // Only manual sales can be removed here — website orders are real payments.
  if (!order || order.payment_provider !== "manual") return;

  const stockWasDeducted = !(order.notes ?? "").includes("[stock not deducted]");
  if (stockWasDeducted) {
    for (const item of order.order_items ?? []) {
      if (!item.product_id) continue;
      let variantId: string | null = null;
      if (item.variant_label) {
        const { data: v } = await supabase
          .from("product_variants")
          .select("id")
          .eq("product_id", item.product_id)
          .eq("label", item.variant_label)
          .maybeSingle();
        variantId = v?.id ?? null;
        if (!variantId) continue;
      }
      await adjustStock(supabase, { productId: item.product_id, variantId }, item.quantity);
    }
  }
  await supabase.from("orders").delete().eq("id", order.id);
  revalidatePath("/admin");
}

// ---------------------------------------------------------------- stock correction

export async function correctStockAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  if (!(await isAdmin())) return { ok: false, message: "Your login has expired — please log in again." };
  const productId = text(form, "productId");
  const variantId = text(form, "variantId") || null;
  const raw = text(form, "quantity");
  const quantity = Number(raw);
  if (raw === "" || !Number.isInteger(quantity) || quantity < 0 || quantity > 100000) {
    return { ok: false, message: "Enter a whole number, 0 or more." };
  }
  const error = await setStock(getAdminClient(), { productId, variantId }, quantity);
  if (error) return { ok: false, message: error };
  revalidatePath("/admin");
  revalidatePath("/shop");
  return { ok: true, message: `Saved: ${quantity}` };
}
