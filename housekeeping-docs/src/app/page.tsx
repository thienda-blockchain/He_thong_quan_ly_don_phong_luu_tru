import { redirect } from "next/navigation";
import { homePathForRole } from "../domain/auth/routing";
import { getSession } from "../server/auth/session";

export default async function Home() {
  const s = await getSession();
  if (s.status === "anonymous") redirect("/login");
  if (s.status !== "ok") redirect("/no-access");
  redirect(homePathForRole(s.profile.role));
}
