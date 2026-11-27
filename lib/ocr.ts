import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { Address, Phone } from "./types";

export interface OcrResult {
  name: string;
  name_kana: string;
  name_kana_estimated: boolean;
  name_romaji: string;
  company: string;
  department: string;
  title: string;
  phones: Phone[];
  emails: string[];
  urls: string[];
  addresses: Address[];
  back_text: string;
  needs_review: boolean;
  review_reason: string;
}

const TOOL: Anthropic.Tool = {
  name: "save_business_card",
  description: "名刺から読み取った情報を保存する",
  input_schema: {
    type: "object",
    properties: {
      name: { type: "string", description: "氏名。姓と名の間に半角スペース。例: 大塚 晃" },
      name_kana: { type: "string", description: "氏名のふりがな（ひらがな、姓と名の間に半角スペース）" },
      name_kana_estimated: {
        type: "boolean",
        description: "名刺にふりがなもローマ字も印刷されておらず、漢字から読みを推測した場合は true",
      },
      name_romaji: { type: "string", description: "名刺に印刷されたローマ字表記（なければ空文字）" },
      company: { type: "string", description: "会社名（株式会社などの位置も名刺どおり）" },
      department: { type: "string", description: "部署・支店・営業所など" },
      title: { type: "string", description: "役職" },
      phones: {
        type: "array",
        items: {
          type: "object",
          properties: {
            type: { type: "string", enum: ["tel", "fax", "mobile", "other"] },
            number: { type: "string", description: "名刺どおりのハイフン位置で。例: 06-6453-2301" },
            label: { type: "string", description: "どの拠点の番号か（例: 大阪オフィス）。なければ空文字" },
          },
          required: ["type", "number"],
        },
      },
      emails: { type: "array", items: { type: "string" } },
      urls: { type: "array", items: { type: "string" } },
      addresses: {
        type: "array",
        items: {
          type: "object",
          properties: {
            label: { type: "string", description: "拠点名（例: 本社、大阪オフィス）。なければ空文字" },
            postal_code: { type: "string", description: "例: 553-0001。なければ空文字" },
            address: { type: "string", description: "都道府県から建物名・階数まで" },
          },
          required: ["address"],
        },
      },
      back_text: {
        type: "string",
        description:
          "上の項目に入らなかった情報の要約（裏面の営業所一覧、事業内容、資格、SNSなど）。表面の英語版にすぎない場合は「裏面：英語表記」程度でよい",
      },
      needs_review: {
        type: "boolean",
        description: "かすれ・小さい文字・特殊な書体などで、読み取りに自信のない項目がある場合は true",
      },
      review_reason: { type: "string", description: "needs_review が true のとき、どの項目が怪しいか短く" },
    },
    required: [
      "name",
      "name_kana",
      "name_kana_estimated",
      "company",
      "phones",
      "emails",
      "addresses",
      "needs_review",
    ],
  },
};

const PROMPT = `これは日本のビジネス名刺をスキャンしたPDFです。1ページ目が表面、2ページ目があれば裏面です。
名刺の内容を読み取り、save_business_card ツールで保存してください。

ルール:
- 印刷されている文字を正確に写す。推測で補わない（ふりがなを除く）。
- 電話番号は TEL / FAX / 携帯(mobile) を区別する。「M」「Mobile」「携帯」「070/080/090」は mobile。
- 都道府県が省略されている住所は、郵便番号や市区町村から明らかなら都道府県を補ってよい。
- ふりがなが印刷されていればそれを使う。ローマ字が印刷されていればそこから読みを決める（この2つは推定ではない）。どちらもなければ一般的な読みを推測し name_kana_estimated を true にする。
- 裏面が表面の英語版なら、英語の情報で項目を上書きしない。
- 名刺ではない書類の場合は、name を空にし needs_review を true、review_reason に「名刺ではない可能性」と書く。`;

export async function readBusinessCard(pdfBase64: string): Promise<OcrResult> {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const res = await client.messages.create({
    model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
    max_tokens: 2000,
    tools: [TOOL],
    tool_choice: { type: "tool", name: TOOL.name },
    messages: [
      {
        role: "user",
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdfBase64 } },
          { type: "text", text: PROMPT },
        ],
      },
    ],
  });

  const block = res.content.find((b) => b.type === "tool_use");
  if (!block || block.type !== "tool_use") throw new Error("AIの読み取り結果が空でした");
  const r = block.input as Partial<OcrResult>;

  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  return {
    name: str(r.name),
    name_kana: str(r.name_kana),
    name_kana_estimated: Boolean(r.name_kana_estimated),
    name_romaji: str(r.name_romaji),
    company: str(r.company),
    department: str(r.department),
    title: str(r.title),
    phones: (r.phones ?? [])
      .filter((p) => p && str(p.number))
      .map((p) => ({
        type: (["tel", "fax", "mobile", "other"] as const).includes(p.type) ? p.type : "other",
        number: str(p.number),
        label: str(p.label),
      })),
    emails: (r.emails ?? []).map(str).filter(Boolean),
    urls: (r.urls ?? []).map(str).filter(Boolean),
    addresses: (r.addresses ?? [])
      .filter((a) => a && str(a.address))
      .map((a) => ({ label: str(a.label), postal_code: str(a.postal_code), address: str(a.address) })),
    back_text: str(r.back_text),
    needs_review: Boolean(r.needs_review) || !str(r.name),
    review_reason: str(r.review_reason) || (!str(r.name) ? "氏名を読み取れませんでした" : ""),
  };
}
