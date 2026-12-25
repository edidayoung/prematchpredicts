import { supabase } from "@/integrations/supabase/client";

/** fetch() for the admin's own API routes: sends the signed-in staff session so the route can check the role. */
export async function staffFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  const headers = new Headers(init.headers);
  const token = data.session?.access_token;
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return fetch(input, { ...init, headers });
}
