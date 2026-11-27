import "server-only";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "./supabase/admin";
import { extractPageImages, makeThumbnail } from "./pdf";
import { readBusinessCard } from "./ocr";
import { tokyoDate } from "./format";

export interface IngestInput {
  fileId: string;
  fileName: string;
  createdAt?: string; // ISO。スキャン日時（交換日の初期値）
  pdfBase64: string;
}

export type IngestResult =
  | { ok: true; cardId: string; duplicate?: boolean }
  | { ok: false; error: string };

const BUCKET = "cards";

const compactName = (s: string) => s.normalize("NFKC").replace(/\s/g, "");

export async function ingestPdf(input: IngestInput): Promise<IngestResult> {
  const db = createAdminClient();

  // 同じファイルを二重に取り込まない
  const { data: existing } = await db
    .from("cards")
    .select("id")
    .eq("drive_file_id", input.fileId)
    .maybeSingle();
  if (existing) return { ok: true, cardId: existing.id, duplicate: true };

  const { data: log } = await db
    .from("import_logs")
    .insert({ drive_file_id: input.fileId, file_name: input.fileName, status: "processing" })
    .select("id")
    .single();

  const cardId = randomUUID();
  const uploaded: string[] = [];

  try {
    const pdf = Buffer.from(input.pdfBase64, "base64");
    if (pdf.subarray(0, 4).toString() !== "%PDF") throw new Error("PDFファイルではありません");

    // 画像の取り出しとAIの読み取りを並行して行う
    const [images, ocr] = await Promise.all([extractPageImages(pdf), readBusinessCard(input.pdfBase64)]);

    const upload = async (path: string, body: Buffer, contentType: string) => {
      const { error } = await db.storage.from(BUCKET).upload(path, body, { contentType, upsert: true });
      if (error) throw new Error(`画像の保存に失敗しました: ${error.message}`);
      uploaded.push(path);
      return path;
    };

    const pdfPath = await upload(`${cardId}/original.pdf`, pdf, "application/pdf");
    const [front, back] = images;
    const frontPath = front ? await upload(`${cardId}/front.jpg`, front, "image/jpeg") : null;
    const backPath = back ? await upload(`${cardId}/back.jpg`, back, "image/jpeg") : null;
    const thumbPath = front
      ? await upload(`${cardId}/thumb.jpg`, await makeThumbnail(front), "image/jpeg")
      : null;

    // 同一人物の判定：メールが一致 → 自動で同じ人に。氏名だけ一致 → 「同じ人かも？」の候補にする
    let personId: string = randomUUID();
    let duplicateCandidateId: string | null = null;
    if (ocr.emails.length) {
      const { data: sameEmail } = await db
        .from("cards")
        .select("person_id")
        .overlaps("emails", ocr.emails)
        .order("exchanged_on", { ascending: false })
        .limit(1);
      if (sameEmail?.[0]) personId = sameEmail[0].person_id;
    }
    if (ocr.name) {
      const { data: all } = await db.from("cards").select("id,name,person_id,exchanged_on");
      const target = compactName(ocr.name);
      const match = (all ?? [])
        .filter((c) => compactName(c.name) === target && c.person_id !== personId)
        .sort((a, b) => (a.exchanged_on < b.exchanged_on ? 1 : -1))[0];
      if (match) duplicateCandidateId = match.id;
    }

    const exchangedOn = tokyoDate(input.createdAt ? new Date(input.createdAt) : new Date());

    const { error: insertError } = await db.from("cards").insert({
      id: cardId,
      person_id: personId,
      duplicate_candidate_id: duplicateCandidateId,
      ...ocr,
      exchanged_on: exchangedOn,
      source: "scan",
      drive_file_id: input.fileId,
      front_path: frontPath,
      back_path: backPath,
      thumb_path: thumbPath,
      pdf_path: pdfPath,
      raw_ocr: ocr,
    });
    if (insertError) throw new Error(`データの保存に失敗しました: ${insertError.message}`);

    if (log) {
      await db.from("import_logs").update({ status: "success", card_id: cardId }).eq("id", log.id);
    }
    // 同じファイルの過去の失敗ログは通知から消す
    await db
      .from("import_logs")
      .update({ dismissed: true })
      .eq("drive_file_id", input.fileId)
      .eq("status", "error");

    return { ok: true, cardId };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (uploaded.length) await db.storage.from(BUCKET).remove(uploaded);
    if (log) {
      await db.from("import_logs").update({ status: "error", error_message: message }).eq("id", log.id);
    }
    return { ok: false, error: message };
  }
}
