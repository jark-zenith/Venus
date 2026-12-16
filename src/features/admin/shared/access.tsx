import type { ReactNode } from "react";
import { ButtonLink, Card, IconShield } from "@/components/ui";
import { useAuth, type Permission } from "@/lib/auth";
import { permissionLabel } from "./labels";

/** Explains a missing permission without loading any data. */
export function NoPermission({ title = "This page needs extra access", children }: { title?: string; children?: ReactNode }) {
  return (
    <Card className="mx-auto mt-6 max-w-xl p-6 text-center sm:p-8">
      <div className="mx-auto grid size-12 place-items-center rounded-full bg-card text-mut">
        <IconShield size={22} />
      </div>
      <h1 className="mt-4 text-xl font-semibold tracking-tight text-ink">{title}</h1>
      <div className="mt-2 text-sm leading-relaxed text-mut">
        {children ?? "Ask a Venus owner to grant the permission you need. Every grant is recorded in the audit log."}
      </div>
      <div className="mt-5 flex justify-center">
        <ButtonLink to="/admin/saas" variant="secondary" size="sm">
          Back to the overview
        </ButtonLink>
      </div>
    </Card>
  );
}

/**
 * Renders its children only for owners or staff holding one of the listed
 * permissions. This only shapes the interface: the database enforces every
 * permission again on each read and write.
 */
export function RequirePermission({ anyOf, children }: { anyOf: Permission[]; children: ReactNode }) {
  const { can } = useAuth();
  if (!anyOf.some((permission) => can(permission))) {
    return (
      <NoPermission>
        This page needs {anyOf.map((permission) => `"${permissionLabel(permission)}"`).join(" or ")} access. Ask a Venus owner to grant it if your
        role needs it. Every grant is recorded in the audit log.
      </NoPermission>
    );
  }
  return <>{children}</>;
}

export function RequireOwner({ children, what = "This page" }: { children: ReactNode; what?: string }) {
  const { access } = useAuth();
  if (!access.isOwner) {
    return <NoPermission title="Owners only">{what} is limited to Venus owners.</NoPermission>;
  }
  return <>{children}</>;
}
