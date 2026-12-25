import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { AuthLayout } from "@/components/site/auth-layout";
import { signOutStaff } from "@/lib/staff-auth";

export const Route = createFileRoute("/no-access")({
  ssr: false,
  component: NoAccess,
});

function NoAccess() {
  const { queryClient } = Route.useRouteContext();
  const navigate = useNavigate();
  const router = useRouter();

  async function useAnotherAccount() {
    await signOutStaff(queryClient);
    await router.invalidate();
    navigate({ to: "/login", search: {}, replace: true });
  }

  return (
    <AuthLayout>
      <h1>No access to the admin</h1>
      <p className="auth-lead">
        This account can't open the admin yet. Ask the owner to give it access, then sign in again.
      </p>
      <button type="button" className="auth-btn" onClick={useAnotherAccount}>
        Use another account
      </button>
    </AuthLayout>
  );
}
