export type PhoneType = "tel" | "fax" | "mobile" | "other";

export interface Phone {
  type: PhoneType;
  number: string;
  label?: string;
}

export interface Address {
  label?: string;
  postal_code?: string;
  address: string;
}

export interface Card {
  id: string;
  person_id: string;
  duplicate_candidate_id: string | null;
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
  memo: string;
  exchanged_on: string; // YYYY-MM-DD
  needs_review: boolean;
  review_reason: string;
  source: "scan" | "csv" | "manual";
  drive_file_id: string | null;
  front_path: string | null;
  back_path: string | null;
  thumb_path: string | null;
  pdf_path: string | null;
  created_at: string;
  updated_at: string;
}

export interface ImportLog {
  id: string;
  drive_file_id: string;
  file_name: string;
  status: "processing" | "success" | "error";
  error_message: string;
  card_id: string | null;
  dismissed: boolean;
  created_at: string;
  updated_at: string;
}

export const CARD_COLUMNS =
  "id,person_id,duplicate_candidate_id,name,name_kana,name_kana_estimated,name_romaji,company,department,title,phones,emails,urls,addresses,back_text,memo,exchanged_on,needs_review,review_reason,source,drive_file_id,front_path,back_path,thumb_path,pdf_path,created_at,updated_at";

export const PHONE_TYPE_LABEL: Record<PhoneType, string> = {
  tel: "TEL",
  fax: "FAX",
  mobile: "携帯",
  other: "電話",
};
