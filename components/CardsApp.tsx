"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { CARD_COLUMNS, type Card } from "@/lib/types";
import { cardSearchText, formatDateSlash, normalizeForSearch, subtitle, toVCard } from "@/lib/format";
import CardDetail from "./CardDetail";
import ImportLogs from "./ImportLogs";
import { useToast } from "./Toast";
import { AlertIcon, CloseIcon, MoreIcon, PersonIcon, SearchIcon, SortIcon } from "./icons";

type SortKey = "date_desc" | "date_asc" | "kana" | "company";

const SORT_LABEL: Record<SortKey, string> = {
  date_desc: "追加日（新しい順）",
  date_asc: "追加日（古い順）",
  kana: "氏名（あいうえお順）",
  company: "会社名順",
};

const newer = (a: Card, b: Card) =>
  a.exchanged_on !== b.exchanged_on ? a.exchanged_on > b.exchanged_on : a.created_at > b.created_at;

export default function CardsApp({ userEmail, avatarUrl }: { userEmail: string; avatarUrl?: string }) {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();

  const [cards, setCards] = useState<Card[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("date_desc");
  const [reviewOnly, setReviewOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [menu, setMenu] = useState<"sort" | "account" | null>(null);
  const [logsOpen, setLogsOpen] = useState(false);
  const [importStatus, setImportStatus] = useState({ failed: 0, processing: 0 });

  // ---------- 読み込み ----------
  const loadThumbs = useCallback(
    async (list: Card[]) => {
      const paths = list.map((c) => c.thumb_path).filter((p): p is string => !!p);
      const missing = paths.filter((p) => !thumbs[p]);
      if (!missing.length) return;
      const next: Record<string, string> = {};
      for (let i = 0; i < missing.length; i += 200) {
        const { data } = await supabase.storage.from("cards").createSignedUrls(missing.slice(i, i + 200), 60 * 60 * 6);
        data?.forEach((d) => d.path && d.signedUrl && (next[d.path] = d.signedUrl));
      }
      setThumbs((t) => ({ ...t, ...next }));
    },
    [supabase, thumbs],
  );

  const loadImportStatus = useCallback(async () => {
    const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const [failed, processing] = await Promise.all([
      supabase.from("import_logs").select("id", { count: "exact", head: true }).eq("status", "error").eq("dismissed", false),
      supabase.from("import_logs").select("id", { count: "exact", head: true }).eq("status", "processing").gte("created_at", since),
    ]);
    setImportStatus({ failed: failed.count ?? 0, processing: processing.count ?? 0 });
  }, [supabase]);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("cards")
      .select(CARD_COLUMNS)
      .order("exchanged_on", { ascending: false })
      .order("created_at", { ascending: false });
    if (error) {
      toast("名刺の読み込みに失敗しました");
    } else {
      setCards((data ?? []) as Card[]);
      loadThumbs((data ?? []) as Card[]);
    }
    setLoading(false);
    loadImportStatus();
  }, [supabase, toast, loadThumbs, loadImportStatus]);

  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    loadRef.current();
    // アプリに戻ってきたときに最新化（スキャン後に開いたとき用）
    const onVisible = () => document.visibilityState === "visible" && loadRef.current();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  // ---------- 選択（URLと連動させてスマホの「戻る」で閉じられるように） ----------
  useEffect(() => {
    setSelectedId(new URLSearchParams(window.location.search).get("card"));
    const onPop = () => {
      pushedRef.current = false;
      setSelectedId(new URLSearchParams(window.location.search).get("card"));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const pushedRef = useRef(false); // 詳細を開いたときに履歴を1つ積んだか
  const select = useCallback((id: string | null) => {
    if (id) {
      const url = `/?card=${id}`;
      if (pushedRef.current) window.history.replaceState(window.history.state, "", url);
      else {
        window.history.pushState(window.history.state, "", url);
        pushedRef.current = true;
      }
    } else if (pushedRef.current) {
      pushedRef.current = false;
      window.history.back();
    } else {
      window.history.replaceState(window.history.state, "", "/");
    }
    setSelectedId(id);
  }, []);

  // ---------- 更新・削除 ----------
  const updateCard = useCallback(
    async (id: string, patch: Partial<Card>) => {
      const before = cards.find((c) => c.id === id);
      setCards((list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c)));
      const { error } = await supabase.from("cards").update(patch).eq("id", id);
      if (error) {
        if (before) setCards((list) => list.map((c) => (c.id === id ? before : c)));
        toast("保存に失敗しました");
        return false;
      }
      return true;
    },
    [cards, supabase, toast],
  );

  const deleteCard = useCallback(
    async (card: Card) => {
      if (!window.confirm(`${card.name || "この名刺"}を削除しますか？\n（元に戻せません）`)) return;
      const paths = [card.front_path, card.back_path, card.thumb_path, card.pdf_path].filter((p): p is string => !!p);
      const { error } = await supabase.from("cards").delete().eq("id", card.id);
      if (error) return toast("削除に失敗しました");
      if (paths.length) await supabase.storage.from("cards").remove(paths);
      setCards((list) => list.filter((c) => c.id !== card.id));
      if (selectedId === card.id) select(null);
      toast("削除しました");
    },
    [supabase, toast, selectedId, select],
  );

  const downloadVCard = (card: Card) => {
    const blob = new Blob([toVCard(card)], { type: "text/vcard;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${card.name || "contact"}.vcf`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // ---------- 表示用の並び ----------
  // 同じ人の名刺は最新の1枚だけ一覧に出す（古い名刺は詳細の「過去の名刺」に）
  const latestCards = useMemo(() => {
    const latest = new Map<string, Card>();
    for (const c of cards) {
      const cur = latest.get(c.person_id);
      if (!cur || newer(c, cur)) latest.set(c.person_id, c);
    }
    return cards.filter((c) => latest.get(c.person_id)?.id === c.id);
  }, [cards]);

  const filtered = useMemo(() => {
    const q = normalizeForSearch(query);
    const terms = q ? query.trim().split(/[\s　]+/).map(normalizeForSearch).filter(Boolean) : [];
    let list = latestCards.filter((c) => (!reviewOnly || c.needs_review || c.duplicate_candidate_id));
    if (terms.length) {
      list = list.filter((c) => {
        const text = cardSearchText(c);
        return terms.every((t) => text.includes(t));
      });
    }
    const coll = new Intl.Collator("ja");
    const sorted = [...list];
    if (sort === "date_asc") sorted.sort((a, b) => (newer(a, b) ? 1 : -1));
    else if (sort === "date_desc") sorted.sort((a, b) => (newer(a, b) ? -1 : 1));
    else if (sort === "kana") sorted.sort((a, b) => coll.compare(a.name_kana || a.name, b.name_kana || b.name));
    else sorted.sort((a, b) => coll.compare(a.company, b.company) || coll.compare(a.name_kana, b.name_kana));
    return sorted;
  }, [latestCards, query, reviewOnly, sort]);

  const groups = useMemo(() => {
    if (sort !== "date_desc" && sort !== "date_asc") return [{ key: "", cards: filtered }];
    const out: { key: string; cards: Card[] }[] = [];
    for (const c of filtered) {
      const last = out[out.length - 1];
      if (last && last.key === c.exchanged_on) last.cards.push(c);
      else out.push({ key: c.exchanged_on, cards: [c] });
    }
    return out;
  }, [filtered, sort]);

  const selected = cards.find((c) => c.id === selectedId) ?? null;
  const reviewCount = latestCards.filter((c) => c.needs_review || c.duplicate_candidate_id).length;

  const signOut = async () => {
    await supabase.auth.signOut();
    window.location.href = "/login";
  };

  // ---------- 画面 ----------
  return (
    <div className="flex h-full flex-col">
      {/* ヘッダー */}
      <header className="sticky top-0 z-30 flex items-center gap-3 bg-white/95 px-3 py-2 backdrop-blur sm:px-4">
        <span className="hidden w-40 shrink-0 text-lg font-semibold tracking-wide text-gray-500 md:block">名刺管理</span>
        <div className="relative mx-auto flex w-full max-w-xl items-center">
          <SearchIcon className="pointer-events-none absolute left-4 text-gray-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="名前や会社名、電話番号で検索"
            className="w-full rounded-full bg-gray-100 py-2.5 pl-12 pr-10 text-[15px] outline-none placeholder:text-gray-400 focus:bg-gray-50 focus:ring-2 focus:ring-blue-100"
            enterKeyHint="search"
          />
          {query && (
            <button onClick={() => setQuery("")} className="absolute right-3 rounded-full p-1 text-gray-400 hover:bg-gray-200" aria-label="クリア">
              <CloseIcon width={18} height={18} />
            </button>
          )}
        </div>
        <div className="relative flex shrink-0 items-center gap-1 md:w-40 md:justify-end">
          <button
            onClick={() => setMenu(menu === "sort" ? null : "sort")}
            className={`rounded-full p-2 hover:bg-gray-100 ${reviewOnly || sort !== "date_desc" ? "text-accent" : "text-gray-500"}`}
            aria-label="並び替え"
          >
            <SortIcon />
          </button>
          <button onClick={() => setMenu(menu === "account" ? null : "account")} className="rounded-full p-1" aria-label="アカウント">
            {avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={avatarUrl} alt="" className="h-8 w-8 rounded-full" referrerPolicy="no-referrer" />
            ) : (
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-sky-400 to-violet-400 text-white">
                <PersonIcon width={18} height={18} />
              </span>
            )}
          </button>

          {menu && <div className="fixed inset-0 z-10" onClick={() => setMenu(null)} />}
          {menu === "sort" && (
            <div className="absolute right-0 top-11 z-20 w-60 rounded-xl border border-line bg-white py-2 text-sm shadow-lg">
              {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => (
                <button
                  key={k}
                  onClick={() => {
                    setSort(k);
                    setMenu(null);
                  }}
                  className={`block w-full px-4 py-2 text-left hover:bg-gray-50 ${sort === k ? "font-bold text-accent" : ""}`}
                >
                  {SORT_LABEL[k]}
                </button>
              ))}
              <div className="my-1 border-t border-line" />
              <label className="flex cursor-pointer items-center gap-2 px-4 py-2 hover:bg-gray-50">
                <input type="checkbox" checked={reviewOnly} onChange={(e) => setReviewOnly(e.target.checked)} />
                要確認のみ表示{reviewCount ? `（${reviewCount}）` : ""}
              </label>
            </div>
          )}
          {menu === "account" && (
            <div className="absolute right-0 top-11 z-20 w-60 rounded-xl border border-line bg-white py-2 text-sm shadow-lg">
              <div className="truncate px-4 pb-2 text-xs text-sub">{userEmail}</div>
              <button
                onClick={() => {
                  setLogsOpen(true);
                  setMenu(null);
                }}
                className="block w-full px-4 py-2 text-left hover:bg-gray-50"
              >
                取り込みログ
              </button>
              <Link href="/import/csv" className="block px-4 py-2 hover:bg-gray-50">
                CSVインポート
              </Link>
              <button onClick={signOut} className="block w-full px-4 py-2 text-left hover:bg-gray-50">
                ログアウト
              </button>
            </div>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 justify-center gap-4 px-0 lg:px-6">
        {/* 一覧 */}
        <main className={`w-full ${selected ? "lg:w-[460px] lg:shrink-0" : "max-w-[640px]"}`}>
          {(importStatus.failed > 0 || importStatus.processing > 0) && (
            <button
              onClick={() => setLogsOpen(true)}
              className={`mx-3 mt-2 flex w-[calc(100%-1.5rem)] items-center gap-2 rounded-lg px-4 py-2.5 text-left text-sm ${
                importStatus.failed ? "bg-red-50 text-red-700" : "bg-blue-50 text-blue-700"
              }`}
            >
              <AlertIcon width={18} height={18} />
              <span className="flex-1">
                {importStatus.failed > 0 && `取り込みに失敗した名刺が${importStatus.failed}件あります`}
                {importStatus.failed > 0 && importStatus.processing > 0 && " / "}
                {importStatus.processing > 0 && `${importStatus.processing}件を読み取り中`}
              </span>
              <span className="text-xs underline">確認</span>
            </button>
          )}

          {loading ? (
            <p className="py-20 text-center text-sm text-sub">読み込み中…</p>
          ) : filtered.length === 0 ? (
            <p className="py-20 text-center text-sm text-sub">
              {cards.length === 0 ? "まだ名刺がありません。ScanSnapでスキャンすると、数分でここに表示されます。" : "見つかりませんでした"}
            </p>
          ) : (
            <div className="pb-24">
              {query && <p className="px-6 pt-3 text-xs text-sub">{filtered.length}件</p>}
              {groups.map((g) => (
                <section key={g.key || "all"}>
                  {g.key && <h2 className="px-6 pb-2 pt-6 text-2xl font-semibold text-gray-400">{formatDateSlash(g.key)}</h2>}
                  <ul>
                    {g.cards.map((c) => (
                      <CardRow
                        key={c.id}
                        card={c}
                        thumb={c.thumb_path ? thumbs[c.thumb_path] : undefined}
                        active={c.id === selectedId}
                        onOpen={() => select(c.id)}
                        onDelete={() => deleteCard(c)}
                        onVCard={() => downloadVCard(c)}
                      />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </main>

        {/* 詳細 */}
        {selected && (
          <CardDetail
            key={selected.id}
            card={selected}
            allCards={cards}
            thumbs={thumbs}
            onClose={() => select(null)}
            onSelect={select}
            onUpdate={updateCard}
            onDelete={() => deleteCard(selected)}
            onVCard={() => downloadVCard(selected)}
          />
        )}
      </div>

      {logsOpen && (
        <ImportLogs
          onClose={() => {
            setLogsOpen(false);
            loadImportStatus();
          }}
          onChanged={load}
          onOpenCard={(id) => {
            setLogsOpen(false);
            select(id);
          }}
        />
      )}
    </div>
  );
}

function CardRow({
  card,
  thumb,
  active,
  onOpen,
  onDelete,
  onVCard,
}: {
  card: Card;
  thumb?: string;
  active: boolean;
  onOpen: () => void;
  onDelete: () => void;
  onVCard: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li className={`group relative border-b border-line ${active ? "bg-gray-100" : "hover:bg-gray-50"}`}>
      <button onClick={onOpen} className="flex w-full items-center gap-4 px-4 py-3.5 pr-12 text-left sm:px-6 sm:pr-14">
        <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-full border border-line bg-gray-50">
          {thumb ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={thumb} alt="" className="h-full w-full object-cover" loading="lazy" />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-gray-300">
              <PersonIcon width={28} height={28} />
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-[17px] font-bold">{card.name || "（氏名なし）"}</span>
            {(card.needs_review || card.duplicate_candidate_id) && (
              <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">要確認</span>
            )}
          </span>
          <span className="mt-0.5 block truncate text-[13px] text-sub">{subtitle(card)}</span>
        </span>
      </button>
      <button
        onClick={() => setOpen(!open)}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-2 text-gray-400 hover:bg-gray-200 sm:right-4"
        aria-label="メニュー"
      >
        <MoreIcon />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute right-4 top-12 z-20 w-48 rounded-xl border border-line bg-white py-2 text-sm shadow-lg">
            <button onClick={() => { setOpen(false); onVCard(); }} className="block w-full px-4 py-2 text-left hover:bg-gray-50">
              連絡先に追加（vCard）
            </button>
            <button onClick={() => { setOpen(false); onDelete(); }} className="block w-full px-4 py-2 text-left text-red-600 hover:bg-gray-50">
              削除
            </button>
          </div>
        </>
      )}
    </li>
  );
}
