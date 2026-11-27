import type { Address, Card, Phone } from "./types";

/** 検索用の正規化：全角半角・大文字小文字・カタカナ/ひらがな・空白やハイフンの違いを吸収 */
export function normalizeForSearch(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s\-‐‑–—−()（）]/g, "");
}

export function cardSearchText(c: Card): string {
  return normalizeForSearch(
    [
      c.name,
      c.name_kana,
      c.name_romaji,
      c.company,
      c.department,
      c.title,
      ...c.phones.map((p) => `${p.number} ${p.label ?? ""}`),
      ...c.emails,
      ...c.urls,
      ...c.addresses.map((a) => `${a.label ?? ""} ${a.postal_code ?? ""} ${a.address}`),
      c.back_text,
      c.memo,
    ].join(" "),
  );
}

/** ハイフンなしの電話番号を見やすく整形（ハイフン付きならそのまま） */
export function formatPhone(raw: string): string {
  const s = raw.normalize("NFKC").trim();
  if (/[-‐‑–—−]/.test(s)) return s.replace(/[‐‑–—−]/g, "-");
  const d = s.replace(/\D/g, "");
  if (/^0[5789]0\d{8}$/.test(d)) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (/^0120\d{6}$/.test(d) || /^0800\d{7}$/.test(d)) return `${d.slice(0, 4)}-${d.slice(4, 7)}-${d.slice(7)}`;
  if (/^0[36]\d{8}$/.test(d)) return `${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6)}`;
  return s;
}

export function telHref(raw: string): string {
  return `tel:${raw.normalize("NFKC").replace(/[^\d+]/g, "")}`;
}

export function formatPostal(raw?: string): string {
  if (!raw) return "";
  const d = raw.normalize("NFKC").replace(/\D/g, "");
  return d.length === 7 ? `〒${d.slice(0, 3)}-${d.slice(3)}` : raw;
}

export function addressText(a: Address): string {
  return [formatPostal(a.postal_code), a.address].filter(Boolean).join(" ");
}

export function mapsHref(a: Address): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(a.address)}`;
}

export function subtitle(c: Card): string {
  const role = [c.department, c.title].filter(Boolean).join(" ");
  return [c.company, role].filter(Boolean).join(", ");
}

export function formatDateSlash(ymd: string): string {
  return ymd.replaceAll("-", "/");
}

/** 東京時間の YYYY-MM-DD */
export function tokyoDate(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(d);
}

/** iPhoneの連絡先に取り込める vCard を作る */
export function toVCard(c: Card): string {
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
  const [family = "", ...given] = c.name.split(/[\s　]+/);
  const [kFamily = "", ...kGiven] = c.name_kana.split(/[\s　]+/);
  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${esc(family)};${esc(given.join(" "))};;;`,
    `FN:${esc(c.name)}`,
  ];
  if (c.name_kana) {
    lines.push(`X-PHONETIC-LAST-NAME:${esc(kFamily)}`, `X-PHONETIC-FIRST-NAME:${esc(kGiven.join(" "))}`);
  }
  if (c.company || c.department) lines.push(`ORG:${esc(c.company)};${esc(c.department)}`);
  if (c.title) lines.push(`TITLE:${esc(c.title)}`);
  const typeMap: Record<Phone["type"], string> = { tel: "WORK,VOICE", fax: "WORK,FAX", mobile: "CELL", other: "VOICE" };
  c.phones.forEach((p) => lines.push(`TEL;TYPE=${typeMap[p.type]}:${p.number}`));
  c.emails.forEach((e) => lines.push(`EMAIL;TYPE=WORK:${e}`));
  c.urls.forEach((u) => lines.push(`URL:${u}`));
  c.addresses.forEach((a) =>
    lines.push(`ADR;TYPE=WORK:;;${esc(a.address)};;;${esc(a.postal_code ?? "")};`),
  );
  if (c.memo) lines.push(`NOTE:${esc(c.memo)}`);
  lines.push("END:VCARD");
  return lines.join("\r\n");
}
