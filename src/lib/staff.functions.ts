import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

export type Me = {
  userId: string;
  email: string;
  role: "super_admin" | "admin";
};

/**
 * Who is signed in, and their admin-site role.
 * 2-step may still be pending here; the sign-in pages check that in the browser.
 */
export const getMe = createServerFn({ method: "GET" }).handler(async (): Promise<Me> => {
  const { verifyAdminStaff } = await import("./admin-staff.server");
  const staff = await verifyAdminStaff(getRequest().headers.get("authorization"), {
    requireTwoStep: false,
  });
  return { userId: staff.userId, email: staff.email, role: staff.role };
});

/** Remembered for a few minutes, so moving between pages doesn't ask the server each time. */
export const meQuery = (userId: string) =>
  queryOptions({
    queryKey: ["me", userId],
    queryFn: () => getMe(),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
