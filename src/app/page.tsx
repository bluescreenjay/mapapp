import { redirect } from "next/navigation";
import SpottedApp from "@/components/SpottedApp";
import { supabaseServer } from "@/lib/supabase/server";

export default async function Home() {
  const sb = await supabaseServer();
  const { data } = await sb.auth.getUser();
  if (!data.user) redirect("/login");
  return <SpottedApp userId={data.user.id} />;
}
