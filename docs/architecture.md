# 共通設計

[索引](design-index.md) / [DB](data-model.md) / [API](api.md) / [画像](images.md)

## 構成と責務

React 19・TypeScript・Vite 7のSPA。React Router 7のBrowserRouterを使用し、認証・DB・非公開Storage・管理APIはSupabaseが担当します。GitHub Pagesは静的成果物を配信し、アプリ独自の常駐Webサーバーはありません。

```mermaid
flowchart LR
  Browser[React SPA] --> Auth[Supabase Auth]
  Browser --> DB[PostgreSQL / RPC / RLS]
  Browser --> Storage[Private Storage]
  Browser --> Functions[Edge Functions]
  Functions --> DB
  Functions --> Storage
  Functions --> Actions[GitHub Actions]
  Actions --> Pages[GitHub Pages]
  Pages --> Browser
```

| 配置 | 責務 |
| --- | --- |
| `src/main.tsx` | StrictMode、BrowserRouter、AuthProvider、AppRoutesを組み立て |
| `src/pages/` | 6画面の状態管理と通信 |
| `src/components/` | Header、Modal、画面内のフォーム・一覧・画像編集 |
| `src/contexts/AuthContext.tsx` | セッションとプロフィール |
| `src/lib/` | 入力検証、保存、ランキング、画像圧縮・設定 |
| `src/hooks/useReviewImages.ts` | 管理画面の画像取得・メモリキャッシュ |
| `src/types.ts` | Role、CharacterOption、EventEdition、Submission、Review等 |
| `supabase/migrations/` | 順番に適用するDBスキーマ・関数・権限 |
| `supabase/functions/` | 管理操作とPages連携 |

`Category` は固定2値のenumではなくstring。開催回のcharacter_selection_modeはpair（既定、2名指定）/free（1〜13名）で、対象配列をcharacter_optionsに保持します。全員対象のfree回答は__unspecified__専用IDで指定なしを保存します。応募部門は開催回のdivision_settingsに保持する1〜10部門で、EntryDivisionはstringです。既存のopen / switch_off / beginnerは維持し、新規部門はUUIDを採番します。レビュー状態はpending / verified / invalidです。

## 認証とルーティング

Supabaseクライアントは `VITE_SUPABASE_URL` と `VITE_SUPABASE_ANON_KEY` を使用。セッション永続化、自動トークン更新、URLからのセッション検出を有効化します。環境変数不足時はダミー値でクライアントを作り、ログイン画面で警告し送信を無効化します。

AuthProviderはgetSession後に自身のprofiles行を読み、loadingを解除します。onAuthStateChangeでもセッションを更新し、プロフィール取得をsetTimeoutで遅延実行します。プロフィール取得エラー専用の表示・再試行UIはありません。

- 全ページをlazy importし、Suspense中はスピナーを表示。
- Protected：認証読込中はスピナー、未認証は `/login` へreplace。元パスをstate.fromに保存しますが、LoginPageは復帰先として使用しません。
- 認証済み領域はHeaderとOutletを表示。
- `/admin/responses` は互換URLを維持した認証必須の「ランキング」。AdminOnlyの外で、プロフィール確定後に一般向け/管理向けのビューを分けます。一般向けは公開回と限定ランキングRPCだけを取得し、管理用データ・画像を取得しません。
- AdminOnly：プロフィール読込中または未取得ならスピナー。userはdeniedフラグ付きで `/entry` へreplaceし、そこで権限エラーを表示。
- `/admin/rules` は管理者ガード内で `/admin/settings` へ転送。
- 未定義URLは `/entry` へ転送。ログイン成功時も常に `/entry`。

basenameはViteのBASE_URLから末尾スラッシュを除いて使用します。Pagesの直接アクセスは404.htmlが元URL（query/hashを含む）をsessionStorageのspa-redirectへ保存し、index.htmlがhistory.replaceStateで復元します。404側はURLの先頭パスをリポジトリ名とする計算です。

## 共通UI

Headerは回答入力・参加履歴・ランキングを全認証ユーザーへ、ユーザー登録・設定をadminへ表示します。参加履歴は `/history` で現在回を含む本人の回答を閲覧する専用画面です。ログアウトはsignOut完了後に `/login` へ移動。管理者用の折りたたみメニューはクリック、ナビゲーション選択、Escapeで開閉します。一般ユーザーの狭い画面は既存の横並びナビのスクロールを維持します。テーマ切替は全認証画面のHeaderとログイン画面右上に表示します。

Modalはrole=dialog、aria-modal、見出し参照と初期フォーカスを持ち、Escape・背景クリック・×でonCloseを呼びます。wideで横幅を変更します。フォーカストラップや閉じた際の元要素へのフォーカス復元は実装されていません。処理中に閉じられるかは各呼出元のonCloseに依存します。

styles.cssに日本語フォント、ライト／ダーク配色、共通カード・通知・入力・表・ランキングを集約し、900px以下と620px以下のメディアクエリーで配置を調整します。紫とシアンを両テーマのアクセントに使用します。ルール説明は改行を保持して表示します。設定画面の画像調整はcanvasを使用します。

初回表示はインラインスクリプトで `prefers-color-scheme` を読み、描画前にhtml要素の `data-theme` と `color-scheme` を設定します。`localStorage` の `gakumasu-theme` に有効な手動選択があればそちらを優先します。手動選択前は端末設定の変更へ追従し、切替ボタンを押すと選択したテーマを保存します。Storageを利用できない場合も表示中のページには反映します。

## データ境界と既存の制限

本人の回答・画像、管理者のレビュー、認証ユーザーが閲覧可能な開催回設定をRLSで区分します。画面ガードだけを認可に使用しません。受付判定はDBでも実施します。提出画像は確認状態にかかわらず差し替え可能で、キャラクター・結果画像の変更時はDBが確認状態を未確認へ戻します。詳細はDB設計を参照。

ランキングは開催回のranking_publishedで公開を管理し、既存回・新規回の既定は非公開。公開回選択と上位10名の専用RPCは認証と公開条件をDBで検証し、順位・表示名・確認済み得点だけを返します。公開は受付期間に依存しません。管理者は非公開回も既存の管理APIで閲覧・CSV出力できます。既存の回答・レビュー・StorageのRLSは緩和せず、一般ユーザーへ全回答を返してからUIで隠す方式は使用しません。

参加履歴は専用RPCがauth.uid()で本人の回答だけに制限し、レビューから確認状態と確認済み得点を返し、サーバーで計算した本人順位rankも含めます。管理者メモ・確認者・未確認/無効の得点は公開しません。レビュー表の既存RLSは維持します。

エラーは各画面で日本語の固定文言へ変換します。ただしすべての例外を一括捕捉する共通Error Boundaryはありません。開催回や回答は画面取得時・保存後等に更新し、Realtime購読による全画面の自動同期はありません。

回答入力の「入賞ライン」は専用RPCが本人の保存済み回答を起点に同じ分類のN位の確認済み得点を返します。開催回のaward_rank_limit（任意1〜100、初期3）を参照し、受付中・回答保存済み・N設定ありなら本人未確認でも表示。本人の入賞内外によらず同じボーダー得点を表示。人数不足は最下位の確認済み得点、0件は半角ハイフン「-」。見出しに小さな「（暫定）」を添えます。公開設定に依存しません。表示時・保存成功後に更新し、本人ID・開催回ID・N・保存番号で旧応答を破棄します。既存の直前順位RPCは互換用に残りますが本画面から呼びません。[回答入力](screens/entry.md) / [API](api.md)。

## 実装根拠

[main.tsx](../src/main.tsx)、[Routes.tsx](../src/components/Routes.tsx)、[AuthContext.tsx](../src/contexts/AuthContext.tsx)、[supabase.ts](../src/lib/supabase.ts)、[Header.tsx](../src/components/Header.tsx)、[ThemeToggle.tsx](../src/components/ThemeToggle.tsx)、[theme.ts](../src/lib/theme.ts)、[Modal.tsx](../src/components/Modal.tsx)、[types.ts](../src/types.ts)、[styles.css](../src/styles.css)、[index.html](../index.html)、[404.html](../public/404.html)。

## Mockの独立した入口

[フロントエンドmock](../mock/README.md) はPagesルート配下の `/mock` を直接入力して開く独立した静的画面です。本番のHeader・ログイン・その他画面にmockへのリンク・ボタン・メニューは表示しません。本番のルーティングへmockを登録せず、`dist/mock/index.html` を入口にします。内部の画面遷移はハッシュを使用し、認証・データ・画像・テーマをメモリー内だけで扱います。ビルドと配信の詳細は[運用設計](operations.md)を参照してください。

## タイトル・バナー画像の共通状態（2026-11-23）

ログイン・回答入力・設定のページ画像はPageImageStateとuseSiteConfigで未確定／準備中／表示可能／失敗を管理します。準備完了まではスピナー、失敗時はスケルトンです。画像元の変更時は旧画像を隠し、古い非同期応答を破棄します。モック専用のシナリオUI・模擬遅延は本体に含めません。[画像設計](images.md)を参照してください。全6画面・モーダル・旧URL・未定義URLのルート構成は維持しています。履歴・ユーザー登録・ランキングと各モーダルはこのページ画像処理を利用せず、既存の画像閲覧経路を維持します。

## 参加履歴の本人順位（2026-11-23）

参加履歴は得点直後に本人順位を表示し、確認状態の独立した列は表示しません。非公開回も本人順位を表示し、他人の回答を取得せずRPC内で分類別に集計します。1〜3位/ランク外/—の表示規則は[参加履歴](screens/history.md)、認可と集計は[API](api.md)を参照。全6画面・所属モーダル・旧URL・未定義URLのルーティング構成を維持。全152テスト・DB109項目・HTTP37項目は成功、実ブラウザー手動回帰は保留です。


## 開催回別の応募部門（2026-11-24）

設定画面はdivision_settingsを編集し、回答入力・履歴・管理/一般ランキング・管理表・CSVが同じ設定から名称を解決します。部門の表示順は各項目のorderで維持し、JSONBのキー順に依存しません。初回は1部門の空欄、新規開催は作成日時最新の開催回の保存値をコピーします。新規部門の証明必須はオフ。

回答済み部門の削除と証明要件変更をDBでも拒否します。応募処理は開催回行をFOR NO KEY UPDATEでロックし、設定更新との競合を直列化。動的部門の所属と証明2点を検証します。既存の本人回答RLS・管理者設定RLS・公開条件・回答後部門変更禁止は維持します。[部門設定](screens/admin-settings.md) / [DB](data-model.md) / [API](api.md)。

全6画面とモーダル、旧/admin/rules、未定義URLをソースで再照合。ルート追加/変更なし。全173テスト、DB155項目、ローカルAPI21項目、競合6項目、lint/build/DB lint成功。実ブラウザー全画面手動回帰とPC/スマホ描画は保留。[検証記録](verification.md)。


2026-11-24 v13: 回答入力の設定/本人回答読込後、新規かつ部門1件なら唯一のIDを自動選択。既存回答と他入力は保持し、複数部門・保存API・DB制御は維持。[回答入力](screens/entry.md)。全6画面とモーダル・旧/admin/rules・未定義URLを再照合、ルート変更なし。全178テスト・lint/build成功。実ブラウザー手動回帰は保留。


## キャラクターモードの共通境界（2026-12-14）
設定・回答入力・ランキング・本人履歴で共通のキャラ定義とモードを使用。freeはキャラ合同/部門別、pairはキャラ別/部門別。指定なしはfree合同だけで順位に含め、履歴/管理表/CSVでは指定なし表示。設定変更だけでは既存回答を書き換えず、全員対象で本人再送信すると指定なしへ変わります。
新migrationでevent_editionsにmode追加、管理者限定件数RPC/検証トリガー/既存の公開・本人RPCを更新。テーブルとStorageのRLSは維持。部門回答済み保護も維持します。全6画面と所属モーダル・旧URL転送を再照合し、ルート変更なし。[検証記録](verification.md)。

## 表彰設定の共通データ（2026-12-15）
event_editions.award_rank_limitを管理者だけが保存。get_event_settings・本人履歴・公開ランキング候補はN/nullを返します。履歴はN以内を順位/それ以外ランク外、nullなら実順位。ランキング強調はN??3、表示上限10名は維持。get_my_award_lineはauthenticatedかつauth.uid本人分類だけを集計し、他人の名前・画像・ID・メモを新たに返しません。RLS/Storageは緩和していません。
全6画面・所属モーダル・旧/admin/rules転送・未定義URLをRoutes.tsxと照合し、ルート変更なし。ログインとユーザー管理、画像処理の変更なし。自動検証と実ブラウザー保留は[検証記録](verification.md)に区別して記録。

## Botからの一般ユーザー登録・パスワード再生成（v24）
register-bot-userとreset-bot-user-passwordは同じBot専用キーで認証するサーバー間APIです。既存の管理者JWTによる登録・再発行とは別の認証境界で、Botキーは既存管理APIの代替認証になりません。新APIは一般ユーザーだけを作成・再生成し、管理者の外部再生成は403です。

両APIにuserId（Discord IDの数値文字列）とuserName（ログインID）を必須とします。userIdは成功応答へ返すだけで保存・紐付け・本人照合をしません。userNameを正規化しAuth内部メールとprofiles.user_idに対応させます。既存のログイン画面・ユーザー一覧・回答・履歴・権限境界は共通のまま、既存アカウントのログインIDは改名しません。

各APIの直近60秒10回は独立。対象の処理中予約は既存の所有者付き5分リースを共用し、新API同士の競合を抑止します。再生成はAuthパスワードだけを更新し、新しい12文字を成功応答へ返します。追加のsignOutはありませんがAuth自身が既存セッションを失効させる場合があります。通常の再送は新しい値を生成します。

本番6画面と全ルートをRoutes.tsx、各pageと所属モーダル、AuthContext、Headerから再照合し、追加・削除はありません。モックのAPI確認パネルは本番へ含めません。[API](api.md) / [DB](data-model.md) / [運用](operations.md#discord-bot登録apiの運用) / [検証と保留事項](verification.md)。
