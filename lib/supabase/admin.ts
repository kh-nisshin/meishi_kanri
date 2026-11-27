import "server-only";
import { createClient } from "@supabase/supabase-js";

/** サービスロールキーで動くクライアント（サーバー側の取り込み処理専用） */
export function createAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
