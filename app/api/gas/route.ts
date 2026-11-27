import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isAllowedEmail } from "@/lib/auth";

export const runtime = "nodejs";

/** アプリから GAS を呼ぶ（今すぐ取り込む／再実行） */
export async function POST(req: Request) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user || !isAllowedEmail(data.user.email)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const { action, fileId } = (await req.json().catch(() => ({}))) as { action?: string; fileId?: string };
  if (action !== "run" && action !== "retry") {
    return NextResponse.json({ ok: false, error: "invalid action" }, { status: 400 });
  }
  const base = process.env.GAS_WEBAPP_URL;
  if (!base) return NextResponse.json({ ok: false, error: "GAS_WEBAPP_URL が未設定です" }, { status: 500 });

  const url = new URL(base);
  url.searchParams.set("action", action);
  url.searchParams.set("token", process.env.GAS_WEBAPP_TOKEN ?? "");
  if (fileId) url.searchParams.set("fileId", fileId);

  try {
    const res = await fetch(url, { redirect: "follow", cache: "no-store" });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) {
      return NextResponse.json({ ok: false, error: json?.error ?? `GASエラー (${res.status})` }, { status: 502 });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
