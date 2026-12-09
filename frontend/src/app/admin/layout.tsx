import { Suspense } from "react";
import AdminNav from "@/components/AdminNav";
import { AuthProvider } from "@/contexts/AuthContext";
import { AdminLoadingProvider } from "@/contexts/AdminLoadingContext";

/**
 * Layout chung cho toàn bộ /admin (kể cả /admin/login).
 * - Gate bảo vệ chỉ áp dụng cho các trang trong route group (protected).
 * - Login page đứng ngoài group (protected) nên không bị gate,
 *   vẫn được render trong khung AdminNav + nền chuẩn admin.
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense>
      <AdminLoadingProvider>
        <AuthProvider>
          <div className="min-h-screen bg-surface-muted md:flex">
            <AdminNav />
            <main className="min-w-0 flex-1">{children}</main>
          </div>
        </AuthProvider>
      </AdminLoadingProvider>
    </Suspense>
  );
}
