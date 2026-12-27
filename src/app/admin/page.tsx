import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerUser } from "@/lib/server-auth";
import { canAccessAdmin, normalizeRole, ROLE_LABELS } from "@/lib/rbac";
import { initials } from "@/lib/ui/format";
import AdminConsole from "@/components/AdminConsole";
import { Icon } from "@/components/Icons";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await getServerUser();
  if (!user) redirect("/login?next=%2Fadmin");

  const role = normalizeRole(user.role);
  if (!canAccessAdmin(role)) {
    return (
      <main id="main" className="page">
        <div className="container">
          <div className="card access-denied">
            <div className="access-denied-icon">
              <Icon name="lock" size={28} />
            </div>
            <span className="eyebrow">403 · Access denied</span>
            <h1>This console is for staff roles only</h1>
            <p>
              You are signed in as <strong>{user.displayName || user.email || "a customer"}</strong> with the{" "}
              <strong>{ROLE_LABELS[role]}</strong> role. The operations dashboard needs a Support or Admin role,
              and that check happens on the server.
            </p>
            <div className="access-denied-meta">
              <span className="badge badge-muted">{ROLE_LABELS[role]} account</span>
              <span className="badge badge-muted">{user.email || "No email"}</span>
            </div>
            <div className="row-gap center-row">
              <Link href="/dashboard" className="btn btn-primary btn-sm">
                Back to dashboard
              </Link>
              <Link href="/browse" className="btn btn-ghost btn-sm">
                Browse restaurants
              </Link>
            </div>
            <p className="hint mt-16">
              Demo staff accounts are listed on the{" "}
              <Link href="/login" style={{ textDecoration: "underline", fontWeight: 700 }}>
                login page
              </Link>
              .
            </p>
          </div>
        </div>
      </main>
    );
  }

  const displayName = user.displayName?.trim() || user.email?.split("@")[0] || "Staff";

  return (
    <main id="main" className="page admin-page">
      <div className="container-wide">
        <AdminConsole
          viewer={{
            id: user.id,
            displayName,
            email: user.email,
            role,
            initials: initials(user.displayName, user.email),
          }}
        />
      </div>
    </main>
  );
}
