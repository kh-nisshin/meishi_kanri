"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { PHONE_TYPE_LABEL, type Address, type Card, type Phone, type PhoneType } from "@/lib/types";
import { addressText, formatDateSlash, formatPhone, mapsHref, subtitle, telHref } from "@/lib/format";
import { useToast } from "./Toast";
import {
  AlertIcon,
  BuildingIcon,
  CheckIcon,
  ChevronLeftIcon,
  CloseIcon,
  CopyIcon,
  FaxIcon,
  GlobeIcon,
  MailIcon,
  MobileIcon,
  PencilIcon,
  PersonIcon,
  PhoneIcon,
  PlusIcon,
  TrashIcon,
} from "./icons";

type Props = {
  card: Card;
  allCards: Card[];
  thumbs: Record<string, string>;
  onClose: () => void;
  onSelect: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Card>) => Promise<boolean>;
  onDelete: () => void;
  onVCard: () => void;
};

const inputCls =
  "w-full rounded-md border border-gray-300 px-2.5 py-1.5 text-[15px] outline-none focus:border-accent focus:ring-2 focus:ring-blue-100";

export default function CardDetail({ card, allCards, thumbs, onClose, onSelect, onUpdate, onDelete, onVCard }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const update = (patch: Partial<Card>) => onUpdate(card.id, patch);

  // 名刺画像（表・裏）の署名付きURL
  const [images, setImages] = useState<{ front?: string; back?: string; pdf?: string }>({});
  const [side, setSide] = useState<"front" | "back">("front");
  useEffect(() => {
    const paths = [card.front_path, card.back_path, card.pdf_path];
    const valid = paths.filter((p): p is string => !!p);
    if (!valid.length) return;
    supabase.storage
      .from("cards")
      .createSignedUrls(valid, 60 * 60)
      .then(({ data }) => {
        const url = (p: string | null) => (p ? data?.find((d) => d.path === p)?.signedUrl ?? undefined : undefined);
        setImages({ front: url(card.front_path), back: url(card.back_path), pdf: url(card.pdf_path) });
      });
  }, [supabase, card.front_path, card.back_path, card.pdf_path]);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast("コピーしました");
    } catch {
      toast("コピーできませんでした");
    }
  };

  // 同じ人の過去の名刺・「同じ人かも？」の候補
  const history = allCards
    .filter((c) => c.person_id === card.person_id && c.id !== card.id)
    .sort((a, b) => (a.exchanged_on < b.exchanged_on ? 1 : -1));
  const candidate = card.duplicate_candidate_id ? allCards.find((c) => c.id === card.duplicate_candidate_id) : undefined;

  const [editingHead, setEditingHead] = useState(false);
  const [adding, setAdding] = useState<null | "phone" | "email" | "url" | "address">(null);
  const [addMenu, setAddMenu] = useState(false);

  return (
    <aside className="fixed inset-0 z-40 overflow-y-auto bg-white lg:static lg:z-auto lg:my-2 lg:h-[calc(100dvh-72px)] lg:max-w-[720px] lg:flex-1 lg:rounded-sm lg:shadow-[0_1px_6px_rgba(0,0,0,0.12)]">
      {/* ヘッダー帯 */}
      <div className="relative h-36 bg-gradient-to-r from-sky-600/80 to-violet-500/80 sm:h-44">
        <button onClick={onClose} className="absolute left-3 top-3 rounded-full p-2 text-white/90 hover:bg-white/15" aria-label="閉じる">
          <ChevronLeftIcon className="lg:hidden" width={26} height={26} />
          <CloseIcon className="hidden lg:block" width={24} height={24} />
        </button>
        <button onClick={onDelete} className="absolute right-3 top-3 rounded-full p-2 text-white/70 hover:bg-white/15" aria-label="削除">
          <TrashIcon width={22} height={22} />
        </button>
        <div className="absolute -bottom-12 left-6 h-24 w-24 overflow-hidden rounded-full border-4 border-white bg-gray-100 shadow sm:left-16">
          {card.thumb_path && thumbs[card.thumb_path] ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={thumbs[card.thumb_path]} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-sky-200 to-violet-200 text-white">
              <PersonIcon width={48} height={48} />
            </span>
          )}
        </div>
      </div>

      <div className="px-6 pb-16 pt-16 sm:px-16">
        {/* 要確認・同一人物の確認 */}
        {card.needs_review && (
          <div className="mb-4 flex items-start gap-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
            <AlertIcon className="mt-0.5 shrink-0" width={18} height={18} />
            <div className="flex-1">
              <p className="font-bold">読み取りを確認してください</p>
              {card.review_reason && <p className="mt-0.5">{card.review_reason}</p>}
            </div>
            <button
              onClick={() => update({ needs_review: false, review_reason: "" })}
              className="shrink-0 rounded-full bg-amber-600 px-3 py-1 text-xs font-bold text-white hover:bg-amber-700"
            >
              確認済みにする
            </button>
          </div>
        )}
        {candidate && (
          <div className="mb-4 rounded-lg bg-blue-50 px-4 py-3 text-sm text-blue-900">
            <p>
              <button className="font-bold underline" onClick={() => onSelect(candidate.id)}>
                {candidate.name}（{subtitle(candidate) || "所属なし"}・{formatDateSlash(candidate.exchanged_on)}）
              </button>
              と同じ人の名刺ですか？
            </p>
            <div className="mt-2 flex gap-2">
              <button
                onClick={() => update({ person_id: candidate.person_id, duplicate_candidate_id: null })}
                className="rounded-full bg-accent px-3 py-1 text-xs font-bold text-white"
              >
                同じ人（履歴にまとめる）
              </button>
              <button onClick={() => update({ duplicate_candidate_id: null })} className="rounded-full bg-white px-3 py-1 text-xs font-bold text-blue-900">
                別の人
              </button>
            </div>
          </div>
        )}

        {/* 氏名・所属 */}
        {editingHead ? (
          <HeadEditor card={card} onCancel={() => setEditingHead(false)} onSave={async (p) => (await update(p)) && setEditingHead(false)} />
        ) : (
          <div>
            {(card.name_kana || card.name_romaji) && (
              <p className="flex items-center gap-2 text-sm text-sub">
                {card.name_kana || card.name_romaji}
                {card.name_kana && card.name_kana_estimated && (
                  <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-500">推定</span>
                )}
              </p>
            )}
            <h1 className="mt-0.5 text-3xl font-bold leading-tight">{card.name || "（氏名なし）"}</h1>
            <button onClick={() => setEditingHead(true)} className="mt-1 p-1 text-gray-300 hover:text-gray-500" aria-label="氏名・所属を編集">
              <PencilIcon width={16} height={16} />
            </button>
            <p className="mt-2 text-[15px] text-sub">{subtitle(card) || "所属未登録"}</p>
            <button onClick={() => setEditingHead(true)} className="mt-1 p-1 text-gray-300 hover:text-gray-500" aria-label="所属を編集">
              <PencilIcon width={16} height={16} />
            </button>
          </div>
        )}

        <label className="mt-4 inline-flex items-center gap-1 text-xs text-gray-400">
          追加日:
          <input
            type="date"
            value={card.exchanged_on}
            onChange={(e) => e.target.value && update({ exchanged_on: e.target.value })}
            className="rounded px-1 text-xs text-gray-400 hover:bg-gray-50"
          />
        </label>

        {/* 連絡先 */}
        <div className="mt-8 flex items-center justify-between">
          <h2 className="text-sm font-bold text-gray-500">連絡先</h2>
          <div className="relative">
            <button onClick={() => setAddMenu(!addMenu)} className="flex items-center gap-1 rounded-full px-2 py-1 text-xs text-accent hover:bg-blue-50">
              <PlusIcon width={16} height={16} />
              追加
            </button>
            {addMenu && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setAddMenu(false)} />
                <div className="absolute right-0 top-8 z-20 w-36 rounded-xl border border-line bg-white py-2 text-sm shadow-lg">
                  {(
                    [
                      ["phone", "電話・FAX"],
                      ["email", "メール"],
                      ["address", "住所"],
                      ["url", "URL"],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      onClick={() => {
                        setAdding(k);
                        setAddMenu(false);
                      }}
                      className="block w-full px-4 py-2 text-left hover:bg-gray-50"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        <ul className="mt-1">
          {card.phones.map((p, i) => (
            <PhoneRow
              key={`p${i}`}
              phone={p}
              onCopy={() => copy(formatPhone(p.number))}
              onSave={(np) => update({ phones: card.phones.map((x, j) => (j === i ? np : x)) })}
              onRemove={() => update({ phones: card.phones.filter((_, j) => j !== i) })}
            />
          ))}
          {card.emails.map((e, i) => (
            <TextRow
              key={`e${i}`}
              icon={<MailIcon />}
              value={e}
              href={`mailto:${e}`}
              type="email"
              onCopy={() => copy(e)}
              onSave={(v) => update({ emails: card.emails.map((x, j) => (j === i ? v : x)) })}
              onRemove={() => update({ emails: card.emails.filter((_, j) => j !== i) })}
            />
          ))}
          {card.urls.map((u, i) => (
            <TextRow
              key={`u${i}`}
              icon={<GlobeIcon />}
              value={u}
              href={/^https?:\/\//.test(u) ? u : `https://${u}`}
              external
              type="url"
              onCopy={() => copy(u)}
              onSave={(v) => update({ urls: card.urls.map((x, j) => (j === i ? v : x)) })}
              onRemove={() => update({ urls: card.urls.filter((_, j) => j !== i) })}
            />
          ))}
          {card.addresses.map((a, i) => (
            <AddressRow
              key={`a${i}`}
              address={a}
              onCopy={() => copy(addressText(a))}
              onSave={(na) => update({ addresses: card.addresses.map((x, j) => (j === i ? na : x)) })}
              onRemove={() => update({ addresses: card.addresses.filter((_, j) => j !== i) })}
            />
          ))}

          {adding === "phone" && (
            <PhoneRow
              phone={{ type: "tel", number: "", label: "" }}
              startEditing
              onCopy={() => {}}
              onSave={async (np) => (await update({ phones: [...card.phones, np] })) && setAdding(null)}
              onRemove={() => setAdding(null)}
            />
          )}
          {(adding === "email" || adding === "url") && (
            <TextRow
              icon={adding === "email" ? <MailIcon /> : <GlobeIcon />}
              value=""
              type={adding}
              startEditing
              onCopy={() => {}}
              onSave={async (v) =>
                (await update(adding === "email" ? { emails: [...card.emails, v] } : { urls: [...card.urls, v] })) && setAdding(null)
              }
              onRemove={() => setAdding(null)}
            />
          )}
          {adding === "address" && (
            <AddressRow
              address={{ label: "", postal_code: "", address: "" }}
              startEditing
              onCopy={() => {}}
              onSave={async (na) => (await update({ addresses: [...card.addresses, na] })) && setAdding(null)}
              onRemove={() => setAdding(null)}
            />
          )}

          {!card.phones.length && !card.emails.length && !card.addresses.length && !card.urls.length && !adding && (
            <li className="py-4 text-sm text-gray-400">連絡先は登録されていません</li>
          )}
        </ul>

        {/* 名刺画像 */}
        <div className="mt-10 flex items-center justify-between">
          <h2 className="text-sm font-bold text-gray-500">名刺画像</h2>
          {images.back && (
            <div className="flex rounded-full bg-gray-100 p-0.5 text-xs">
              {(["front", "back"] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setSide(s)}
                  className={`rounded-full px-3 py-1 ${side === s ? "bg-white font-bold shadow-sm" : "text-gray-500"}`}
                >
                  {s === "front" ? "表" : "裏"}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="mt-3">
          {images.front ? (
            <a href={side === "back" && images.back ? images.back : images.front} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={side === "back" && images.back ? images.back : images.front}
                alt={side === "back" ? "名刺の裏面" : "名刺の表面"}
                className="w-full rounded border border-line"
              />
            </a>
          ) : card.source === "csv" ? (
            <p className="text-sm text-gray-400">画像なし（Wantedly Peopleから移行）</p>
          ) : images.pdf ? (
            <a href={images.pdf} target="_blank" rel="noreferrer" className="text-sm text-accent underline">
              スキャンしたPDFを開く
            </a>
          ) : (
            <p className="text-sm text-gray-400">画像なし</p>
          )}
          {images.front && images.pdf && (
            <a href={images.pdf} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs text-gray-400 underline">
              元のPDFを開く
            </a>
          )}
        </div>

        {/* 裏面・その他 */}
        {(card.back_text || card.source === "scan") && (
          <>
            <h2 className="mt-10 text-sm font-bold text-gray-500">裏面・その他の情報</h2>
            <AutoSaveTextarea value={card.back_text} placeholder="なし" onSave={(v) => update({ back_text: v })} />
          </>
        )}

        {/* メモ */}
        <h2 className="mt-10 text-sm font-bold text-gray-500">メモ</h2>
        <AutoSaveTextarea value={card.memo} placeholder="会った場所、話した内容など" onSave={(v) => update({ memo: v })} />

        {/* 過去の名刺 */}
        {history.length > 0 && (
          <>
            <h2 className="mt-10 text-sm font-bold text-gray-500">同じ人の名刺（{history.length}）</h2>
            <ul className="mt-2">
              {history.map((h) => (
                <li key={h.id}>
                  <button onClick={() => onSelect(h.id)} className="flex w-full items-center gap-3 border-b border-line py-3 text-left hover:bg-gray-50">
                    <span className="w-24 shrink-0 text-xs text-gray-400">{formatDateSlash(h.exchanged_on)}</span>
                    <span className="truncate text-sm">{subtitle(h) || h.name}</span>
                  </button>
                </li>
              ))}
            </ul>
            <button
              onClick={() => update({ person_id: crypto.randomUUID() })}
              className="mt-2 text-xs text-gray-400 underline"
            >
              この名刺を別の人として分ける
            </button>
          </>
        )}

        <div className="mt-12 flex flex-wrap gap-3">
          <button onClick={onVCard} className="rounded-full border border-line px-4 py-2 text-sm hover:bg-gray-50">
            連絡先に追加（vCard）
          </button>
        </div>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------

function RowActions({ onEdit, onCopy }: { onEdit: () => void; onCopy: () => void }) {
  return (
    <span className="flex shrink-0 items-center gap-1 self-start text-gray-300">
      <button onClick={onEdit} className="rounded p-1.5 hover:bg-gray-100 hover:text-gray-500" aria-label="編集">
        <PencilIcon width={18} height={18} />
      </button>
      <button onClick={onCopy} className="rounded p-1.5 hover:bg-gray-100 hover:text-gray-500" aria-label="コピー">
        <CopyIcon width={18} height={18} />
      </button>
    </span>
  );
}

function EditButtons({ onSave, onCancel, onRemove }: { onSave: () => void; onCancel: () => void; onRemove?: () => void }) {
  return (
    <div className="mt-2 flex items-center gap-2">
      <button onClick={onSave} className="flex items-center gap-1 rounded-full bg-accent px-3 py-1 text-xs font-bold text-white">
        <CheckIcon width={14} height={14} />
        保存
      </button>
      <button onClick={onCancel} className="rounded-full px-3 py-1 text-xs text-gray-500 hover:bg-gray-100">
        キャンセル
      </button>
      {onRemove && (
        <button onClick={onRemove} className="ml-auto rounded-full px-3 py-1 text-xs text-red-500 hover:bg-red-50">
          この項目を削除
        </button>
      )}
    </div>
  );
}

const PHONE_ICON: Record<PhoneType, React.ReactNode> = {
  tel: <PhoneIcon />,
  fax: <FaxIcon />,
  mobile: <MobileIcon />,
  other: <PhoneIcon />,
};

function PhoneRow({
  phone,
  startEditing = false,
  onSave,
  onRemove,
  onCopy,
}: {
  phone: Phone;
  startEditing?: boolean;
  onSave: (p: Phone) => void;
  onRemove: () => void;
  onCopy: () => void;
}) {
  const [editing, setEditing] = useState(startEditing);
  const [draft, setDraft] = useState(phone);
  const num = formatPhone(phone.number);

  return (
    <li className="flex items-center gap-5 border-b border-line py-3.5">
      <span className="self-start pt-0.5 text-gray-600">{PHONE_ICON[editing ? draft.type : phone.type]}</span>
      {editing ? (
        <div className="flex-1">
          <div className="flex gap-2">
            <select
              value={draft.type}
              onChange={(e) => setDraft({ ...draft, type: e.target.value as PhoneType })}
              className={`${inputCls} w-24`}
            >
              {(Object.keys(PHONE_TYPE_LABEL) as PhoneType[]).map((t) => (
                <option key={t} value={t}>
                  {PHONE_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
            <input
              value={draft.number}
              onChange={(e) => setDraft({ ...draft, number: e.target.value })}
              placeholder="番号"
              inputMode="tel"
              className={inputCls}
              autoFocus
            />
          </div>
          <input
            value={draft.label ?? ""}
            onChange={(e) => setDraft({ ...draft, label: e.target.value })}
            placeholder="拠点名（例: 大阪オフィス）"
            className={`${inputCls} mt-2`}
          />
          <EditButtons
            onSave={() => {
              if (!draft.number.trim()) return onRemove();
              onSave({ ...draft, number: draft.number.trim(), label: draft.label?.trim() });
              setEditing(false);
            }}
            onCancel={() => {
              setDraft(phone);
              setEditing(false);
              if (startEditing) onRemove();
            }}
            onRemove={startEditing ? undefined : onRemove}
          />
        </div>
      ) : (
        <>
          <div className="min-w-0 flex-1">
            {phone.type === "fax" ? (
              <span className="text-[15px]">{num}</span>
            ) : (
              <a href={telHref(phone.number)} className="text-[15px] hover:underline">
                {num}
              </a>
            )}
            <span className="mt-0.5 block text-xs text-gray-400">
              {PHONE_TYPE_LABEL[phone.type]}
              {phone.label ? `・${phone.label}` : ""}
            </span>
          </div>
          <RowActions onEdit={() => setEditing(true)} onCopy={onCopy} />
        </>
      )}
    </li>
  );
}

function TextRow({
  icon,
  value,
  href,
  external,
  type,
  startEditing = false,
  onSave,
  onRemove,
  onCopy,
}: {
  icon: React.ReactNode;
  value: string;
  href?: string;
  external?: boolean;
  type: "email" | "url";
  startEditing?: boolean;
  onSave: (v: string) => void;
  onRemove: () => void;
  onCopy: () => void;
}) {
  const [editing, setEditing] = useState(startEditing);
  const [draft, setDraft] = useState(value);
  return (
    <li className="flex items-center gap-5 border-b border-line py-3.5">
      <span className="self-start pt-0.5 text-gray-600">{icon}</span>
      {editing ? (
        <div className="flex-1">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            type={type === "email" ? "email" : "url"}
            placeholder={type === "email" ? "メールアドレス" : "URL"}
            className={inputCls}
            autoFocus
          />
          <EditButtons
            onSave={() => {
              if (!draft.trim()) return onRemove();
              onSave(draft.trim());
              setEditing(false);
            }}
            onCancel={() => {
              setDraft(value);
              setEditing(false);
              if (startEditing) onRemove();
            }}
            onRemove={startEditing ? undefined : onRemove}
          />
        </div>
      ) : (
        <>
          <a
            href={href}
            target={external ? "_blank" : undefined}
            rel={external ? "noreferrer" : undefined}
            className="min-w-0 flex-1 break-all text-[15px] hover:underline"
          >
            {value}
          </a>
          <RowActions onEdit={() => setEditing(true)} onCopy={onCopy} />
        </>
      )}
    </li>
  );
}

function AddressRow({
  address,
  startEditing = false,
  onSave,
  onRemove,
  onCopy,
}: {
  address: Address;
  startEditing?: boolean;
  onSave: (a: Address) => void;
  onRemove: () => void;
  onCopy: () => void;
}) {
  const [editing, setEditing] = useState(startEditing);
  const [draft, setDraft] = useState(address);
  return (
    <li className="flex items-center gap-5 border-b border-line py-3.5">
      <span className="self-start pt-0.5 text-gray-600">
        <BuildingIcon />
      </span>
      {editing ? (
        <div className="flex-1 space-y-2">
          <input
            value={draft.label ?? ""}
            onChange={(e) => setDraft({ ...draft, label: e.target.value })}
            placeholder="拠点名（例: 本社）"
            className={inputCls}
          />
          <input
            value={draft.postal_code ?? ""}
            onChange={(e) => setDraft({ ...draft, postal_code: e.target.value })}
            placeholder="郵便番号"
            inputMode="numeric"
            className={inputCls}
          />
          <textarea
            value={draft.address}
            onChange={(e) => setDraft({ ...draft, address: e.target.value })}
            placeholder="住所"
            rows={2}
            className={inputCls}
            autoFocus
          />
          <EditButtons
            onSave={() => {
              if (!draft.address.trim()) return onRemove();
              onSave({ label: draft.label?.trim(), postal_code: draft.postal_code?.trim(), address: draft.address.trim() });
              setEditing(false);
            }}
            onCancel={() => {
              setDraft(address);
              setEditing(false);
              if (startEditing) onRemove();
            }}
            onRemove={startEditing ? undefined : onRemove}
          />
        </div>
      ) : (
        <>
          <div className="min-w-0 flex-1">
            {address.label && <span className="block text-xs text-gray-400">{address.label}</span>}
            <a href={mapsHref(address)} target="_blank" rel="noreferrer" className="block text-[15px] leading-relaxed hover:underline">
              {address.postal_code && <span className="block">{addressText({ postal_code: address.postal_code, address: "" })}</span>}
              <span className="whitespace-pre-wrap">{address.address}</span>
            </a>
          </div>
          <RowActions onEdit={() => setEditing(true)} onCopy={onCopy} />
        </>
      )}
    </li>
  );
}

function HeadEditor({ card, onSave, onCancel }: { card: Card; onSave: (p: Partial<Card>) => void; onCancel: () => void }) {
  const [d, setD] = useState({
    name: card.name,
    name_kana: card.name_kana,
    name_romaji: card.name_romaji,
    company: card.company,
    department: card.department,
    title: card.title,
  });
  const field = (key: keyof typeof d, label: string) => (
    <label className="block">
      <span className="text-xs text-gray-400">{label}</span>
      <input value={d[key]} onChange={(e) => setD({ ...d, [key]: e.target.value })} className={inputCls} />
    </label>
  );
  return (
    <div className="space-y-2.5 rounded-lg border border-line p-4">
      {field("name", "氏名")}
      {field("name_kana", "ふりがな")}
      {field("name_romaji", "ローマ字")}
      {field("company", "会社名")}
      {field("department", "部署")}
      {field("title", "役職")}
      <EditButtons
        onSave={() =>
          onSave({
            ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.trim()])),
            ...(d.name_kana !== card.name_kana ? { name_kana_estimated: false } : {}),
          })
        }
        onCancel={onCancel}
      />
    </div>
  );
}

function AutoSaveTextarea({ value, placeholder, onSave }: { value: string; placeholder: string; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <textarea
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onSave(draft)}
      placeholder={placeholder}
      rows={Math.max(3, draft.split("\n").length)}
      className="mt-2 w-full resize-none rounded-md border border-transparent bg-gray-50 px-3 py-2 text-[15px] leading-relaxed outline-none placeholder:text-gray-300 focus:border-gray-200 focus:bg-white"
    />
  );
}
