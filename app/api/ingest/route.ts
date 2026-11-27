import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { ingestPdf } from "@/lib/ingest";

export const runtime = "nodejs";
export const maxDuration = 60;

function validSecret(given: string | null): boolean {
  const expected = process.env.INGEST_SECRET ?? "";
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** GAS から呼ばれる取り込みAPI */
export async function POST(req: Request) {
  if (!validSecret(req.headers.get("x-ingest-secret"))) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  let body: { fileId?: string; fileName?: string; createdAt?: string; pdfBase64?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400 });
  }
  if (!body.fileId || !body.pdfBase64) {
    return NextResponse.json({ ok: false, error: "fileId と pdfBase64 が必要です" }, { status: 400 });
  }
  const result = await ingestPdf({
    fileId: body.fileId,
    fileName: body.fileName ?? "",
    createdAt: body.createdAt,
    pdfBase64: body.pdfBase64,
  });
  // 処理の失敗は 422（GAS はエラーフォルダへ移す）
  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}
