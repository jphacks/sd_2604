# 運用・緊急停止ランブック（もうつく / sd_2604）

一般公開後に障害・不正利用・権利侵害・位置情報データの緊急削除要請が発生した際、速やかに対応するための手順書です。

---

## 1. 対象リソース一覧

| コンポーネント | プラットフォーム | 名称 / ID | URL |
| :--- | :--- | :--- | :--- |
| フロントエンド | Cloudflare Pages | `sd2604-frontend` | `https://sd2604-frontend.pages.dev` |
| バックエンド API | Cloudflare Workers | `backend` | `https://backend.yonu33.workers.dev` |
| データストア | Cloudflare KV | `meetpoint_rooms` (`5adc26695ab243ef9cd74a8066137ec6`) | キー形式: `room:{roomId}` |

---

## 2. インシデント対応フロー

1. **受付・状況把握**: 連絡窓口（GitHub Issues / 運営メール）または監視から要請を受領し、対象の `roomId`・影響範囲・緊急度を確認する。
2. **一次対応**:
   - 特定ルームのデータ削除要請 → [3. KV データの個別消去](#3-kv-データの消去手順meetpoint_rooms) を実行する（オーナー本人が操作できる場合は、ルーム画面の「ルームを削除」ボタンからも即時削除可能）。
   - サービス全体に影響する障害・悪用・法的要請 → [4. バックエンドの緊急停止](#4-cloudflare-workersバックエンドの緊急停止) および [5. フロントエンドの緊急停止](#5-cloudflare-pagesフロントエンドの緊急停止) を実行する。
3. **記録・報告**: 対応時刻・実行コマンド・削除対象キー（個人情報は記載しない）をチーム内で共有し、必要に応じて要請元へ完了報告を行う。

---

## 3. KV データの消去手順（`meetpoint_rooms`）

事前準備: `backend/` ディレクトリで `npx wrangler whoami` を実行し、対象 Cloudflare アカウントにログイン済みであることを確認してください。

### 3-1. 特定のルームを即時削除する

```bash
cd backend
npx wrangler kv key delete "room:<roomId>" --binding=meetpoint_rooms --remote
```

削除確認（`null` または 404 相当になれば完了）:

```bash
npx wrangler kv key get "room:<roomId>" --binding=meetpoint_rooms --remote
```

### 3-2. 保存されているルーム一覧を確認する

```bash
cd backend
npx wrangler kv key list --binding=meetpoint_rooms --prefix="room:" --remote
```

### 3-3. 全ルームデータを一括消去する（緊急時）

`wrangler kv key list` で全キーを取得し、キー名の JSON 配列ファイルを作って `bulk delete` を実行します。

```bash
cd backend

# 1. キー一覧を JSON 配列として出力（PowerShell の例）
npx wrangler kv key list --binding=meetpoint_rooms --prefix="room:" --remote |
  ConvertFrom-Json |
  ForEach-Object { $_.name } |
  ConvertTo-Json -AsArray |
  Set-Content -Encoding utf8 keys-to-delete.json

# 2. 一括削除を実行
npx wrangler kv bulk delete keys-to-delete.json --binding=meetpoint_rooms --remote

# 3. 作業用ファイルを削除
Remove-Item keys-to-delete.json
```

> **注意**: `--remote` を付けないとローカルのエミュレータ KV に対して実行されるため、本番データ消去時は必ず `--remote` を指定してください。

---

## 4. Cloudflare Workers（バックエンド）の緊急停止

### 方法 A: Cloudflare ダッシュボードから停止（最短）

1. Cloudflare Dashboard → **Workers & Pages** → **`backend`** を開く。
2. **Settings → Domains & Routes** で公開ルート（`workers.dev` / カスタムドメイン）を無効化する。
   - または **Settings → General** から Worker を削除する（復旧時は `cd backend && npm run deploy` で再デプロイ可能）。

### 方法 B: CLI（Wrangler）から Worker を削除する

```bash
cd backend
npx wrangler delete --name backend
```

> **復旧方法**: `cd backend && npm run deploy` で再デプロイします（KV namespace `meetpoint_rooms` 自体は削除されません）。

---

## 5. Cloudflare Pages（フロントエンド）の緊急停止

### 方法 A: Cloudflare ダッシュボードから公開停止 / ロールバック

1. Cloudflare Dashboard → **Workers & Pages** → **`sd2604-frontend`** を開く。
2. 直前の正常デプロイへ戻す場合: **Deployments** タブから過去のデプロイを選び **Rollback to this deployment** を実行する。
3. 完全にアクセスを遮断する場合:
   - **Custom domains** を一時削除する、または **Settings → Access Policy** で Cloudflare Access を有効化して一般アクセスを遮断する。
   - 最終手段としてプロジェクトを削除する場合は、事前に環境変数（`VITE_API_BASE_URL`, `VITE_CONTACT_URL`, `VITE_CONTACT_EMAIL` 等）を控えておく。

---

## 6. 連絡先の設定方法

アプリ内フッターに表示される運営連絡窓口は、フロントエンドのビルド時環境変数で切り替えられます。

| 環境変数 | 用途 | デフォルト値 |
| :--- | :--- | :--- |
| `VITE_CONTACT_EMAIL` | 運営連絡先メールアドレス（設定時は `mailto:` リンクを表示） | 未設定 |
| `VITE_CONTACT_URL` | 連絡窓口 URL（`VITE_CONTACT_EMAIL` 未設定時に使用） | `https://github.com/jphacks/sd_2604/issues` |

---

## 7. 対応担当者・権限確認チェックリスト

一般公開前に以下をチーム内で埋め、最低 2 名以上が緊急対応できる体制を維持してください。

| 役割 | 担当者（GitHub ID） | Cloudflare Pages 権限 | Cloudflare Workers / KV 権限 | 連絡手段 |
| :--- | :--- | :--- | :--- | :--- |
| 主担当 | （要記入） | [ ] 確認済み | [ ] 確認済み | （要記入） |
| 副担当 | （要記入） | [ ] 確認済み | [ ] 確認済み | （要記入） |

### 公開前チェック
- [ ] Cloudflare ダッシュボードへのログイン・2FA 設定を主担当・副担当で確認済み
- [ ] `npx wrangler kv key list --binding=meetpoint_rooms --remote` が実行できることを確認済み
- [ ] 運営連絡先（`VITE_CONTACT_EMAIL` または `VITE_CONTACT_URL`）を本番環境変数に設定済み
