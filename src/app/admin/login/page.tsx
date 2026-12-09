import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Container } from "@/components/ui/Container";
import { LoginForm } from "@/components/admin/LoginForm";
import { isAdmin, isAdminConfigured } from "@/lib/admin/auth";

export const metadata: Metadata = {
  title: "Admin login",
  robots: { index: false, follow: false },
};

export default async function AdminLoginPage() {
  if (await isAdmin()) redirect("/admin");

  return (
    <Container className="flex justify-center py-20">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-white p-8">
        <h1 className="font-serif text-2xl">Shop admin</h1>
        <p className="mt-1 text-sm text-taupe">Sales summary and stock. Owner only.</p>
        {isAdminConfigured() ? (
          <LoginForm />
        ) : (
          <p className="mt-6 rounded-lg bg-beige p-4 text-sm">
            Admin is switched off: set <code>ADMIN_PASSWORD</code> (at least 8 characters) in <code>.env.local</code>{" "}
            and in your Vercel project settings, then restart the site.
          </p>
        )}
      </div>
    </Container>
  );
}
