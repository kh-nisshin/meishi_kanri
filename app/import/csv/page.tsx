"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Papa from "papaparse";
import { createClient } from "@/lib/supabase/client";
import type { Address, Phone } from "@/lib/types";
import { tokyoDate } from "@/lib/format";
import { ChevronLeftIcon } from "@/components/icons";

type Target =
  | ""
  | "name"
  | "name_family"
  | "name_given"
  | "name_kana"
  | "kana_family"
  | "kana_given"
  | "company"
  | "department"
  | "title"
  | "tel"
  | "fax"
  | "mobile"
  | "email"
  | "url"
  | "postal_code"
  | "address"
  | "memo"
  | "exchanged_on";

const TARGETS: { value: Target; label: string }[] = [
  { value: "", label: "（取り込まない）" },
  { value: "name", label: "氏名" },
  { value: "name_family", label: "姓" },
  { value: "name_given", label: "名" },
  { value: "name_kana", label: "ふりがな" },
  { value: "kana_family", label: "姓（ふりがな）" },
  { value: "kana_given", label: "名（ふりがな）" },
  { value: "company", label: "会社名" },
  { value: "department", label: "部署" },
  { value: "title", label: "役職" },
  { value: "tel", label: "電話（TEL）" },
  { value: "fax", label: "FAX" },
  { value: "mobile", label: "携帯" },
  { value: "email", label: "メール" },
  { value: "url", label: "URL" },
  { value: "postal_code", label: "郵便番号" },
  { value: "address", label: "住所" },
  { value: "memo", label: "メモ" },
  { value: "exchanged_on", label: "交換日・追加日" },
];

/** 列名から取り込み先を推測する */
function guess(header: string): Target {
  const h = header.normalize("NFKC").toLowerCase().replace(/\s/g, "");
  const has = (...ks: string[]) => ks.some((k) => h.includes(k));
  if (has("ふりがな", "フリガナ", "よみ", "ヨミ", "カナ", "kana", "読み")) {
    if (has("姓", "last", "family")) return "kana_family";
    if (has("名(", "first", "given") || /名$/.test(h)) return "kana_given";
    if (has("会社")) return "";
    return "name_kana";
  }
  if (has("会社", "company", "組織", "organization")) return "company";
  if (has("部署", "部門", "department", "division")) return "department";
  if (has("役職", "肩書", "title", "position")) return "title";
  if (has("fax", "ファックス", "ファクス")) return "fax";
  if (has("携帯", "mobile", "cell")) return "mobile";
  if (has("電話", "tel", "phone")) return "tel";
  if (has("mail", "メール")) return "email";
  if (has("url", "ホームページ", "web", "サイト")) return "url";
  if (has("郵便", "zip", "postal", "〒")) return "postal_code";
  if (has("住所", "address", "所在地")) return "address";
  if (has("メモ", "memo", "note", "備考")) return "memo";
  if (has("交換日", "登録日", "作成日", "追加日", "date", "日付")) return "exchanged_on";
  if (h === "姓" || has("lastname", "familyname")) return "name_family";
  if (h === "名" || has("firstname", "givenname")) return "name_given";
  if (has("氏名", "名前", "name")) return "name";
  return "";
}

async function decode(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("shift_jis").decode(buf);
  }
}

function parseDate(s: string): string | null {
  const m = s.normalize("NFKC").match(/(\d{4})[\/\-年.](\d{1,2})[\/\-月.](\d{1,2})/);
  if (!m) return null;
  return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
}

export default function CsvImportPage() {
  const supabase = useMemo(() => createClient(), []);
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Target[]>([]);
  const [state, setState] = useState<"idle" | "importing" | "done">("idle");
  const [result, setResult] = useState("");

  const onFile = async (file: File) => {
    const text = await decode(file);
    const parsed = Papa.parse<string[]>(text, { skipEmptyLines: true });
    const [head, ...body] = parsed.data;
    setFileName(file.name);
    setHeaders(head ?? []);
    setRows(body);
    setMapping((head ?? []).map(guess));
    setState("idle");
    setResult("");
  };

  const toRecord = (row: string[]) => {
    const get = (t: Target) => mapping.map((m, i) => (m === t ? (row[i] ?? "").trim() : "")).filter(Boolean);
    const one = (t: Target) => get(t).join(" ");
    const phones: Phone[] = [
      ...get("tel").map((n) => ({ type: "tel" as const, number: n })),
      ...get("mobile").map((n) => ({ type: "mobile" as const, number: n })),
      ...get("fax").map((n) => ({ type: "fax" as const, number: n })),
    ];
    const addresses: Address[] = get("address").map((a, i) => ({ address: a, postal_code: get("postal_code")[i] ?? "" }));
    const name = one("name") || [one("name_family"), one("name_given")].filter(Boolean).join(" ");
    const name_kana = one("name_kana") || [one("kana_family"), one("kana_given")].filter(Boolean).join(" ");
    return {
      name,
      name_kana,
      company: one("company"),
      department: one("department"),
      title: one("title"),
      phones,
      emails: get("email"),
      urls: get("url"),
      addresses,
      memo: get("memo").join("\n"),
      exchanged_on: parseDate(one("exchanged_on")) ?? tokyoDate(),
      source: "csv" as const,
    };
  };

  const preview = rows.slice(0, 5).map(toRecord);
  const mappedCount = mapping.filter(Boolean).length;

  const runImport = async () => {
    setState("importing");
    const records = rows.map(toRecord).filter((r) => r.name || r.company);

    // 取り込み済みのものはスキップ（同じ CSV を2回取り込んでも重複しない）
    const { data: existing } = await supabase.from("cards").select("name,company,emails").eq("source", "csv");
    const key = (r: { name: string; company: string; emails: string[] }) => `${r.name}|${r.company}|${r.emails[0] ?? ""}`;
    const seen = new Set((existing ?? []).map(key));
    const fresh = records.filter((r) => !seen.has(key(r)));

    // メールが同じ人は同じ person_id にまとめる
    const personByEmail = new Map<string, string>();
    const withPerson = fresh.map((r) => {
      const email = r.emails[0]?.toLowerCase();
      let pid = email ? personByEmail.get(email) : undefined;
      if (!pid) {
        pid = crypto.randomUUID();
        if (email) personByEmail.set(email, pid);
      }
      return { ...r, person_id: pid };
    });

    let ok = 0;
    for (let i = 0; i < withPerson.length; i += 200) {
      const { error } = await supabase.from("cards").insert(withPerson.slice(i, i + 200));
      if (error) {
        setResult(`${ok}件を取り込んだところでエラーになりました: ${error.message}`);
        setState("done");
        return;
      }
      ok += Math.min(200, withPerson.length - i);
    }
    setResult(
      `${ok}件を取り込みました。` + (records.length - fresh.length > 0 ? `（取り込み済みの${records.length - fresh.length}件はスキップ）` : ""),
    );
    setState("done");
  };

  return (
    <main className="mx-auto max-w-3xl px-4 pb-24 pt-4">
      <Link href="/" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800">
        <ChevronLeftIcon width={18} height={18} />
        一覧に戻る
      </Link>
      <h1 className="mt-4 text-xl font-bold">CSVインポート</h1>
      <p className="mt-1 text-sm text-sub">Wantedly People などから書き出したCSVを取り込みます（文字コードは自動判別）。</p>

      <label className="mt-6 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-200 px-4 py-10 text-sm text-gray-500 hover:bg-gray-50">
        {fileName || "CSVファイルを選択"}
        <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      </label>

      {headers.length > 0 && (
        <>
          <h2 className="mt-8 font-bold">1. 列の対応を確認（{rows.length}件）</h2>
          <p className="mt-1 text-xs text-sub">自動で推測しています。違っていれば選び直してください。同じ項目を複数の列に割り当てると両方取り込みます。</p>
          <div className="mt-3 overflow-hidden rounded-lg border border-line">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs text-gray-500">
                <tr>
                  <th className="px-3 py-2">CSVの列</th>
                  <th className="px-3 py-2">1件目の値</th>
                  <th className="px-3 py-2">取り込み先</th>
                </tr>
              </thead>
              <tbody>
                {headers.map((h, i) => (
                  <tr key={i} className="border-t border-line">
                    <td className="px-3 py-2 font-medium">{h}</td>
                    <td className="max-w-[200px] truncate px-3 py-2 text-gray-500">{rows[0]?.[i]}</td>
                    <td className="px-3 py-2">
                      <select
                        value={mapping[i]}
                        onChange={(e) => setMapping(mapping.map((m, j) => (j === i ? (e.target.value as Target) : m)))}
                        className="w-full rounded border border-gray-300 px-2 py-1"
                      >
                        {TARGETS.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2 className="mt-8 font-bold">2. プレビュー（先頭5件）</h2>
          <ul className="mt-3 space-y-2">
            {preview.map((r, i) => (
              <li key={i} className="rounded-lg border border-line px-4 py-3 text-sm">
                <p className="text-xs text-gray-400">{r.name_kana}</p>
                <p className="font-bold">{r.name || "（氏名なし）"}</p>
                <p className="text-gray-500">{[r.company, r.department, r.title].filter(Boolean).join(" / ")}</p>
                <p className="mt-1 text-xs text-gray-500">
                  {[...r.phones.map((p) => `${p.type === "fax" ? "FAX" : p.type === "mobile" ? "携帯" : "TEL"} ${p.number}`), ...r.emails].join("　")}
                </p>
                {r.addresses.map((a, j) => (
                  <p key={j} className="text-xs text-gray-500">
                    {a.postal_code} {a.address}
                  </p>
                ))}
                <p className="mt-1 text-[11px] text-gray-400">追加日: {r.exchanged_on}</p>
              </li>
            ))}
          </ul>

          <div className="mt-8">
            {state === "done" ? (
              <div className="rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800">
                {result}{" "}
                <Link href="/" className="font-bold underline">
                  一覧を見る
                </Link>
              </div>
            ) : (
              <button
                onClick={runImport}
                disabled={state === "importing" || mappedCount === 0}
                className="w-full rounded-full bg-accent py-3 text-sm font-bold text-white disabled:opacity-50"
              >
                {state === "importing" ? "取り込み中…" : `${rows.length}件を取り込む`}
              </button>
            )}
          </div>
        </>
      )}
    </main>
  );
}
