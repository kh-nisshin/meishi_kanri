import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import CardsApp from "@/components/CardsApp";
import { ToastProvider } from "@/components/Toast";

export default async function Home() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login");

  return (
    <ToastProvider>
      <CardsApp
        userEmail={data.user.email ?? ""}
        avatarUrl={(data.user.user_metadata?.avatar_url as string | undefined) ?? undefined}
      />
    </ToastProvider>
  );
}
