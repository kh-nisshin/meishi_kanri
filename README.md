# 名刺管理アプリ

ScanSnapでスキャンした名刺PDF（表裏）を自動で読み取り、PC・スマホから見られる個人用の名刺管理アプリです。

```
ScanSnap → Googleドライブ「名刺」フォルダ
   ↓ 10分おき（GAS）
Vercel /api/ingest → Claude APIで読み取り ＋ PDFから表裏の画像を取り出す
   ↓
Supabase（DB・画像） ← アプリ（Next.js / Vercel）
```

## フォルダ構成

| パス | 内容 |
|---|---|
| `app/` | 画面（`/` 一覧＋詳細、`/login`、`/import/csv`）とAPI |
| `app/api/ingest` | GASから呼ばれる取り込みAPI |
| `app/api/gas` | アプリからGASを呼ぶ（今すぐ取り込む／再実行） |
| `components/` | 画面の部品（一覧、詳細パネル、取り込みログ） |
| `lib/ocr.ts` | Claude APIで名刺を読み取る処理（読み取りルールはここのプロンプト） |
| `lib/pdf.ts` | PDFから表裏の画像を取り出す処理 |
| `lib/ingest.ts` | 取り込みの流れ（読み取り → 画像保存 → 同一人物の判定 → DB保存） |
| `supabase/schema.sql` | DB定義 |
| `gas/` | Google Apps Script（ドライブ監視） |

---

## セットアップ手順

### 1. Supabase

1. 新しいプロジェクトを作る（リージョンは Tokyo）
2. **SQL Editor** に `supabase/schema.sql` を貼り付ける。最後の行のメールアドレスを自分のGoogleアカウントに書き換えてから実行
3. **Authentication → Sign In / Providers → Google** を有効にする
   - Google Cloud Console で OAuth クライアント（ウェブアプリケーション）を作成
   - 承認済みのリダイレクト URI に、Supabase の画面に表示される Callback URL（`https://xxxx.supabase.co/auth/v1/callback`）を登録
   - クライアントIDとシークレットを Supabase に入力
4. **Authentication → URL Configuration**
   - Site URL：Vercel の URL（例 `https://meishi-xxxx.vercel.app`）
   - Redirect URLs：`https://meishi-xxxx.vercel.app/auth/callback` と `http://localhost:3000/auth/callback`
5. **Project Settings → API** から URL、anon key、service_role key を控える

### 2. Anthropic（Claude API）

1. https://console.anthropic.com でAPIキーを発行
2. クレジットを購入（最初は5ドル程度で十分）。Limits で月の上限も設定しておくと安心

### 3. GitHub ＋ Vercel

1. このフォルダを GitHub の新しいリポジトリ（Private）に push
2. Vercel で Import → 環境変数を `.env.example` を見ながら設定
   - `INGEST_SECRET` と `GAS_WEBAPP_TOKEN` は手順4で GAS が作る値を入れる（先に仮の値でデプロイしてOK）
   - `GAS_WEBAPP_URL` も手順4のあとで入れる
3. デプロイ後、URLを Supabase の Site URL / Redirect URLs に反映（手順1-4）

### 4. Google Apps Script

1. https://script.google.com で新しいプロジェクトを作る（名前：名刺取り込み など）
2. `gas/Code.gs` の中身を貼り付ける
3. 左の歯車（プロジェクトの設定）→「appsscript.json をエディタで表示する」にチェック → `gas/appsscript.json` の中身で置き換える
4. プロジェクトの設定 → **スクリプト プロパティ** に2つ追加
   - `INBOX_FOLDER_ID`：名刺フォルダのID（ドライブでフォルダを開いたときのURLの `folders/` の後ろ）
   - `INGEST_URL`：`https://（VercelのURL）/api/ingest`
5. エディタで関数 `setup` を選んで実行 → 権限を許可
   - 実行ログに出る `INGEST_SECRET` と `GAS_WEBAPP_TOKEN` を Vercel の環境変数に設定
   - 名刺フォルダの中に「処理済み」「エラー」フォルダができ、10分おきのトリガーが登録される
6. 右上の **デプロイ → 新しいデプロイ → 種類：ウェブアプリ**
   - 次のユーザーとして実行：自分
   - アクセスできるユーザー：全員
   - 発行されたURLを Vercel の `GAS_WEBAPP_URL` に設定
7. Vercel で再デプロイ（環境変数を反映させるため）

### 5. 動作確認

1. アプリにGoogleでログイン
2. 名刺を1枚スキャン → 名刺フォルダにPDFが入ったことを確認
3. アプリ右上のアイコン →「取り込みログ」→「今すぐ取り込む」
4. 1〜2分後に一覧に出れば完了。以降は10分おきに自動で取り込まれます
5. iPhone：Safariで開いて「共有 → ホーム画面に追加」

### 6. Wantedly People からの移行

1. Wantedly People のPC版から名刺データをCSVで書き出す
2. アプリ右上のアイコン →「CSVインポート」→ ファイルを選択
3. 列の対応を確認して取り込む（同じCSVを2回取り込んでも重複しません）

---

## 仕組みのメモ

- **同一人物の判定**：メールアドレスが一致すれば自動で同じ人として履歴にまとめる。氏名だけ一致した場合は詳細画面で「同じ人ですか？」と確認を出す。一覧には各人の最新の名刺だけを表示
- **要確認**：AIが読み取りに自信のない名刺には印が付く。並び替えメニューの「要確認のみ表示」で絞り込める
- **失敗したとき**：PDFはドライブの「エラー」フォルダへ移り、アプリに通知が出る。取り込みログの「再実行」で名刺フォルダに戻して再処理
- **読み取りモデル**：環境変数 `ANTHROPIC_MODEL` で変更可（初期値 `claude-sonnet-5-5`。安くしたいときは `claude-haiku-5-5`）
- **画像**：ScanSnapのカラーPDFに埋め込まれたJPEGをそのまま取り出している。白黒モードでスキャンすると画像を取り出せない場合があり、そのときは「元のPDFを開く」リンクだけになる

## ローカルで動かす

```bash
cp .env.example .env.local   # 値を入れる
npm install
npm run dev                  # http://localhost:3000
```
