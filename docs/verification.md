# 実装と設計書の照合記録

[索引](design-index.md)

## 2026-11-23 公開ランキング

モックv7への「v7を承認し、本実装へ進める」を受領し、既存の回答結果を「ランキング」へ改名して一般ユーザーにも開放しました。一般ビューは公開回の選択・ランキングだけ。設定画面の公開チェックは「設定を保存」で反映し、既存回・新規回とも初期非公開。受付期間と独立しています。管理者の全回確認・集計・CSVは維持します。

- Node.js 22.14.0の既存Docker環境で `npm run test` は16ファイル130件成功。ランキング14件、設定の公開操作4件、認証・メニュー・既存URLを追加検証。一般ユーザーから管理用APIを呼ばないこと、公開回の初期選択、0点・空・失敗、回切替中の旧表示消去・遅延応答破棄、管理者ビューから一般ビューへの切替を確認しました。設定テストは初期フォーム反映前に操作して失敗したため、初期値反映を待つよう修正し、対象11件と全130件を再実行して成功しました。
- `npm run lint`、`npm run build`成功。型検査・Vite・mock同梱を確認。画像変換依存の既存chunkサイズ警告があります。ビルド成果物は生成のみで公開していません。
- ローカルDBへ[追加migration](../supabase/migrations/20261123000000_add_public_rankings.sql)だけを `supabase migration up --local`で適用し、resetは行っていません。DB lintはNo schema errors found。
- [公開ランキングDBテスト](../supabase/tests/public_rankings.sql)38件、既存の履歴13・切替11・本人ポイント25件、計87件すべて成功。全件rollback。匿名・本人情報なし・非公開/不存在/null拒否、一般の公開UPDATE拒否、admin保存、公開候補/返却項目、各部門10名、同点順・0点・未確認/無効/null/レビューなし・他回/旧キャラ除外、期間独立、既存RLSと管理データ制限、公開解除後拒否を実SQLで確認。Supabase Workflowへ追加しました。
- ローカルの実Auth/PostgRESTで28項目成功。adminの公開保存→別userセッションの取得→解除→再取得拒否、既存管理APIと一般メモSELECT制限、5項目の公開候補・6項目のランキング、管理側と同じ表示値/順序を確認。テストで一時変更した公開フラグはfinallyで元へ戻し、復元も確認しました。鍵・JWTはメモリー内だけに保持し記録していません。
- 全6画面・所属モーダルとRoutes.tsxを再照合。URL追加はなく、`/admin/responses`だけをProtected直下へ移しました。他管理ルートはAdminOnly、旧admin/rulesと未定義URL転送を維持。全画面設計・共通設計・DB/API/画像/運用と索引を現行ソースに合わせて更新しました。

実ブラウザーの手動検証は保留です。モック確認時のbrowser access host unavailableに加え、実Chrome操作は `Computer Use was not approved to use Google Chrome` で拒否されました。利用拒否を別経路で回避していません。PC/スマートフォン・ライト/ダークの実描画、全画面手動回帰、実CSV保存・実フォーム保存から再読込までの一連のブラウザー操作は未検証です。自動・実DB・実HTTPの成功を手動確認済みとは扱いません。

再開先はローカル `http://localhost:5173/admin/responses`。READMEのローカル一般/管理アカウントで、公開設定・限定表示・CSV権限と全画面遷移を確認してください。本番migration適用、デプロイ、pushは行っていません。作業状態はブラウザー検証保留です。

## 2026-10-04 初回照合の対象

確認日：2026-10-04。対象は作業ツリー内のsrc、supabase/migrations、supabase/functions、公開ファイル、Docker・Vite設定、GitHub Workflowsです。実装を正本とし、相違は文書側を修正します。READMEにある旧説明をそのまま仕様の根拠にしません。

## 第1回：画面・処理・設定の照合

初稿作成後に全5画面の文書を読み直し、画面内の入力制約、disabled条件、状態変更、RPC/テーブル呼出を突き合わせました。開催回SQL、Storage経路、Pages/Supabase Workflow条件も確認しました。

- 修正：レビュー保存の確認日時・確認者は常に更新するわけではありません。画像未提出で編集不可かつ既存verifiedの場合は既存値を保持するため、回答結果の設計書を修正しました。
- 確認：部門は登録後固定、キャラクターは開催回ごとの2名、ランキングはキャラクター×3部門、レビューなしは未確認です。
- 確認：全5画面に根拠ファイル・通常/失敗分岐を記載し、旧ルートと未定義ルートも索引へ対応付けました。

## 第2回：データ・権限・画像経路の再照合

共通設計、全テーブル、RPC/4つのFunction、画像処理、実行設定を読み直し、最終migrationによる上書きとクライアントの呼出順を再照合しました。画面設計も保存・読取契約の観点で見直しました。

- 修正：DEVのactive画像保存は生成済みBlobを直接キャッシュし、開催回切替はZIPを取得・展開します。images.mdで両経路を分けました。
- 修正：APIのJSON応答はjsonヘルパーの応答に限定し、OPTIONSの本文はokと明記。JWTゲートウェイによる先行拒否とハンドラーの403も区別しました。
- 確認：レビュー画像の上書き禁止、未参照画像だけの削除、beginner証明制約のNOT VALID、最終set_active_event権限、service_roleと呼出元JWTの扱いを現行コードに合わせて記載しています。

## 第3回：全体の対応関係・文書間整合・参照の最終照合

全画面・共通設計を横断して、件数、期間、画像サイズ、URL期限、キャッシュ、認証、保存順序の説明を再確認しました。前2回の修正も元の分岐へ戻って再確認し、索引・実装根拠・スキル参照の機械的チェックを併用しました。

- 修正：画像JSON取得失敗時に保持するのは常に既定画像ではなく「現在の画像」です。DEVではローカルキャッシュを優先することと、既定画像の完全なパスをimages.mdへ反映しました。
- 修正：Composeの公開キー変数名を省略せず `VITE_SUPABASE_ANON_KEY` と記載しました。
- 確認：設計書12ファイル、実画面5件、ルート7件（旧URL・未定義URLを含む）、Edge Functions4件、テーブル5件の対応を確認しました。
- 確認：README・設計書・SKILL.mdのローカルリンク153件に欠落なし。コードフェンスの対応、git diff --check、skill-creatorのquick_validate.pyも合格しました。
- 結果：3回の静的照合で見つけた文書の相違は修正済みです。実装側の制限・例外経路を文書へ明記し、アプリのコードは変更していません。

確認時HEAD：`b5be24772e6542e7a4ed825ecf70625e6a4ca645`。対象はHEADだけでなく当日の作業ツリーです。

## 確認方法の限界

本記録はソースコードと文書の静的照合です。今回、ブラウザー操作、実DBへのmigration適用、RLSの実行検証、本番デプロイ、既存テストの実行は行っていません。画面文書の照合シナリオは手動テスト合格記録ではありません。実装内で環境依存の成功が確定できない箇所は、成功を断定せず現行の処理と未検証事項を記載しています。

## 2026-10-05 テーマ機能の検証

ライト／ダークテーマ、端末設定との連動、手動選択の保存を追加し、実装と共通設計・ログイン画面設計を同期しました。`npm run docker:lint`、`npm run docker:test`（8ファイル・51件）、`npm run docker:build` は成功しています。テーマの単体テストは端末設定の取得、手動選択の保存とDOM反映、無効な保存値の除外を確認します。

Docker開発環境は `http://localhost:5173/` で起動できましたが、このセッションに操作可能なブラウザーが接続されていなかったため、全5画面のブラウザー手動確認は未実施です。

## 2026-10-06 参加履歴の実装・検証（ブラウザー確認保留）

本人の全参加回・確認済み得点・提出画像を表示する `/history` を追加しました。既存5画面と新規履歴、旧 `/admin/rules`、未定義URLの計8ルートを索引へ対応付け、共通Header・認証・API・DB・画像設計を更新しました。既存画面の実装とモーダル・RPC呼出も静的に再照合しています。

- Dockerの `npm run test`：11ファイル76件成功。履歴9件、画像4件、認証/遷移12件を含みます。画面遷移テストは各ページを簡略表示へ置き換えたガード/ルーティングの検証であり、実画面の描画検証ではありません。
- `npm run lint` / `npm run build`：成功。既存heic2anyの大きなチャンクに関するビルド警告あり。
- 新しいmigrationを `supabase migration up --local` でローカルDBへ適用。DB resetは未実施。`supabase db lint --local --level warning --fail-on warning`：成功。
- [DBテスト](../supabase/tests/submission_history.sql)：psql経由で13件すべてok、最後にrollback。本人/他人/adminの範囲、匿名権限、並び順、現在回、レビューなし、0点、未確認/無効得点の非公開、管理メモ/確認者の非公開を実DBで確認。
- Docker内Supabase CLIによるtest dbはホスト側のパスマウント問題でNOTESTSとなったため、成功とは扱わず同一SQLをDBへ直接渡して検証しました。
- 初回の追加UIテストではDOMの後片付け不足で3件失敗。各テストのcleanupを追加後、全76件成功。
- ローカル文書リンクとgit diff --checkを確認。

ブラウザーの初期接続は「No browser is available」、復旧手順による一覧も空でした。AC-01〜06の自動/DB検証は実施済みですが、実ブラウザーの画像描画・再読込・PC/スマートフォン表示と全画面の手動回帰（AC-07を含む）は未実施です。操作可能なブラウザーを接続し、ローカル `http://localhost:5173/` で一般ユーザーと管理者の確認を再開する必要があります。手動検証完了とは扱いません。本番反映・pushは行っていません。

## 2026-10-12 開催回切替の管理者認証修正

activate-eventがservice_roleクライアントでset_active_eventを呼んでいたため、DB側のauth.uid()による管理者判定で `administrator required` が発生していました。requireAdminに返却クライアントの種別を追加し、activate-eventの開催回読取・切替・復元では検証済み呼出元JWTをAuthorizationへ設定します。ユーザー作成・パスワード再発行は従来のservice_roleクライアントを使用します。DB関数の管理者チェック・実行権限は変更していません。

- Dockerの `npm run test`：14ファイル99件成功。追加したEdge Functionテスト10件は実SDKとHTTP応答スタブを使い、JWT引継ぎ、復元、一般ユーザー/無効JWT/未認証の拒否、画像必須、ローカル切替、既存service_role経路、エラーログを確認します。
- [DBテスト](../supabase/tests/event_activation.sql)：ローカルDBへpsql経由で実行して11件すべてok、最後にrollback。管理者の切替・復元、一般ユーザーの拒否、本人情報なしservice_roleの拒否、active一件制約、存在しない開催回の拒否を確認。Supabase Workflowにも実行を追加しました。
- Deno 2.4.5の `deno check --frozen`：Edge Functions4件成功。
- `npm run lint` と `git diff --check`：成功。

本番への反映・pushは未実施です。ブラウザー操作と本番での切替確認は未実施で、ローカルのDB権限テストとHTTP応答スタブによるFunction検証を行っています。

## 2026-10-12 SupabaseデプロイのIPv4接続修正

Actionsのdb push --linkedがIPv6へ接続して失敗するため、Management APIからPRIMARYの共有poolerを取得し、Session modeの5432番・TLS必須の接続URLを明示してdb push --db-urlを実行するようWorkflowを変更しました。既存のSecretsを使用し、URL内パスワードをエンコードしてURL全体をActionsログでマスクします。API取得・接続先検証の失敗はDB更新前に停止します。inbucketの非推奨警告は今回の接続失敗原因ではなく、設定は変更していません。

- 接続設定テスト14件と既存自動マージ保護テスト21件、計35件成功。API応答・ネットワークはスタブで、対象プロジェクト/PRIMARYの選択、Session modeへの変換、秘密情報のマスク、API403/不正JSON等の停止を検証。
- 同じSupabase CLI 2.109.1でローカルDBへ明示URLによるdb push --dry-runを実行し、Local database is up to dateを確認。DBへの適用は行っていません。
- Workflow YAMLの解析、Lint、git diff --checkは成功。

本番APIからのpooler取得、本番DBへの接続・適用、Actionsの再実行、pushは未実施です。ローカルdry-runは本番pooler接続成功の証明ではありません。

## 2026-10-12 pooler設定取得APIの403対応

本番Actionsでpooler設定取得APIがHTTP403を返したため、SUPABASE_DB_POOLER_HOST指定時はAPIを呼ばずに接続URLを作成する経路を追加しました。ユーザーがDashboardのSession poolerで確認した `aws-0-ap-northeast-1.pooler.supabase.com` をWorkflowの標準値に設定し、任意の同名Actions Variableで上書きできます。DBパスワードは既存Secretを使用し、URLエンコード・ログのマスク・TLS必須・対象プロジェクトの検証を維持しています。

- 接続設定22件と自動マージ保護21件、計43件成功。Host指定経路はAPIが呼ばれると失敗するスタブで検証し、API読取トークンなしでも接続URLを作成できること、不正Hostの拒否を確認。
- ユーザーが確認したHostのIPv4 DNS解決とTCP5432番への接続は成功。認証情報は送信せず、DBへのログイン・更新は未実施です。
- Workflow YAML解析、Lint、git diff --checkは成功。

本番Actionsの再実行、実DB認証、Function配信、pushは未実施です。Function配信には引き続き対象プロジェクトへデプロイできるトークンが必要です。

## 2026-10-20 回答入力：1つ上の順位のポイント

モックv6に対するユーザーの「承認する」を受領し、本体の回答入力にポイント欄を追加しました。同じ開催回・キャラクター・応募部門の本人の保存済み回答を基準とし、受付中だけ表示します。追加RPCは相手の得点だけを返し、既存RLS・回答保存ルールは変更していません。

- Node.js 22.14.0のローカルDocker環境で `npm run test` は15ファイル110件成功。追加した[画面テスト](../src/pages/EntryPage.test.tsx)11件は通常・0点・1位・非表示、未保存選択、保存後更新、期間終了時の更新、失敗時の入力保持・再試行ボタンなし、古い応答の破棄を確認。型・lint指摘のあったテスト記述を修正後、この11件を再実行して成功。
- `npm run lint`、`npm run build`、`git diff --check`成功。本番向けビルドは生成のみで公開していません。画像変換依存を含む大きなchunkの既存サイズ警告があります。
- ローカルDBへ追加migrationのみ `supabase migration up --local`で適用。DB resetは実行せず、既存データを維持。`supabase db lint --local --level warning --fail-on warning`はエラーなし。
- [ポイントDBテスト](../supabase/tests/entry_rank_neighbor.sql)25件、既存参加履歴13件・受付対象切替11件の計49件成功。同点・0点・11位以下・グループ分離・未確認/無効/null除外・匿名/本人/管理者・期間境界を確認し、最後にrollback。Compose内CLIからはテストSQLのマウントに失敗したため、ホストのプロジェクトを直接read-onlyマウントしたpg_proveコンテナーで同じSQLを実行しました。
- 実際のローカルAuthとPostgRESTを使用したHTTP検査18項目成功。READMEの一般・管理者アカウントでログインし、限定レスポンス・未認証拒否・任意user_id指定拒否・一般ユーザーの管理メモSELECT拒否を確認。トークン・鍵は記録していません。ローカルアプリは `http://localhost:5173/entry` で応答し、追加コンポーネントを配信しています。

全6画面とRoutes.tsxの対応を再照合しました。`/login`、`/entry`、`/history`、`/admin/users`、`/admin/responses`、`/admin/settings`、旧`/admin/rules`転送、未定義URLの転送は維持。変更した回答入力・API・DB・共通設計・運用を既存の正本へ統合し、その他の画面設計は既存ソースを参照しました。認証と主要遷移は既存Routesテスト12件、履歴・設定・画像UI等は同じ110件のテスト一式で回帰確認しています。全画面を実ブラウザーで手動確認した記録ではありません。

**ブラウザー手動検証は保留**です。Browserスキルの接続確認で利用可能なブラウザーは0件。PC／スマートフォン・ライト／ダークの実描画、全画面の手動操作、画像選択から実保存・再読込までの一連の操作は未確認です。自動テスト・HTTP検査を手動検証済みとは扱いません。ブラウザー接続が復旧したら回答入力の表示・保存・再訪・期間境界と全画面の主要遷移を確認します。本番へのmigration適用・デプロイ・pushは行っていません。

## 2026-11-23：v8画像ローディングの本実装

対象は設定のタイトル／バナープレビュー、ログインタイトル、回答入力バナー。v8承認後に実装し、既定・旧画像の暫定表示を止め、準備中のスピナー／失敗時のスケルトンを追加しました。

- Node22.14.0の既存web Dockerイメージと既存依存Volumeで全18ファイル142テスト、lint、tsc/Vite build成功。buildは既存画像変換依存のchunkサイズ警告あり。
- 新規PageImageState4件: no-store取得・decode待ち・旧応答破棄・同じURLへ戻る場合の再取得・取得/デコード失敗・Object URL解放。
- 新規siteConfig4件: DEV読込確定待ち・既定画像非表示・JSON取得失敗・旧応答破棄・本番はDEVキャッシュ不使用。
- 設定15件: 保存/再訪の既存検査に加え、切替直後の旧画像非表示・連続切替の遅延応答破棄・失敗スケルトン・切替API失敗時のキャッシュ非更新・成功後の画像ペア更新を確認。
- ルート14、回答入力11、履歴9、ランキング14等の既存テストも成功。Routesと全6画面・モーダル・旧rules転送・未定義URLの対応をソースで再照合。認証・RLS・API契約・ルート・モーダルの追加はありません。
- ホストNode18の全検査では既存activate-event9件がnative WebSocket不足で失敗。Node22で同じ検査を全件再実行し142件成功したため、環境由来と確認。
- 実ブラウザーは再接続インベントリーでもbrowser access host unavailable。前段のネイティブChrome接続はapproval timed out。PC/スマホ・ライト/ダークの実描画、実際のHTTPキャッシュ・IndexedDB・Storage操作、保存後再読込、全画面手動回帰は未確認。自動検査成功を手動受入テスト済みとは扱いません。

本体の確認場所はローカル開発 http://localhost:5173 。専用の本実装確認にはログイン、回答入力、設定を使用します。再開に必要なのは操作可能なブラウザー接続です。push・デプロイ・本番データ変更は実施していません。

### siteConfigテストのCI配信パス修正

2026-11-23: GitHub Actions相当（GITHUB_ACTIONS=true、GITHUB_REPOSITORY=lonslough/gakumasu-discord-event-app）で、siteConfig.test.tsxの期待URLが/site-config.jsonに固定されていた失敗を再現。BASE_URLが/の場合と/gakumasu-discord-event-app/の場合をパラメーター化して検査するよう修正。通常ローカルで対象5件、Node22のCI相当設定で全143件成功。本体の取得処理・表示仕様は変更していません。


## 2026-11-23：参加履歴の本人順位（モックv10承認後）

参加履歴の得点直後へ順位を追加、確認状態の独立した列を削除。新規migrationで同じ開催回・キャラクター・応募部門の確認済み得点を順位付けし、公開状態・受付期間を問わず本人結果だけを返す。[画面設計](screens/history.md) / [RPC](api.md)。

既存Node22環境で18ファイル152テスト（履歴18、画像4、Routes14と既存全画面）・lint・型検査/ビルド成功。ローカルSupabaseに新規migrationのみ適用、resetなし。DB lint成功。pg_proveで4SQL109項目（履歴35、既存74）成功し、全fixture/設定変更はrollback。DBで1/2/3/4/11位・同点更新順・0点・分類分離・未確認/無効/得点なし/レビューなし・設定外キャラ・公開/非公開・inactive/終了済み・本人/管理者/匿名・機密なし・更新後再取得を確認。

実HTTP37項目成功、書き込み0。本人の全参加回答と順位が管理者側全回答の期待集計に一致し、非公開回も取得、再取得一致、管理者本人限定・匿名拒否・review RLSを確認。全8URLのHTTP200も確認したが、認証転送や実描画を証明するものではない。既存heic2anyのchunk警告のみ、検査失敗なし。

全6画面・所属モーダル・旧/admin/rules・未定義URLをソースと照合し、各画面の正本を更新。Chromeの操作接続利用拒否が継続しており、PC/スマートフォン・テーマ別描画、実ブラウザー手動操作、全画面手動回帰は検証保留。自動/DB/HTTP成功を手動確認済みとは扱わない。本番への適用・push・デプロイは未実施。


## 可変応募部門 v12承認後（2026-11-24）

設定から開催回別に1〜10部門、名称/補足/参加条件/証明画像必須を編集可能にしました。回答済み部門の削除・証明要件変更をUIとDBで禁止。固定3部門のCHECK/証明制約を動的トリガーへ移行し、既存回答とIDは維持。新規migrationをローカルにだけ適用し、reset/本番適用/デプロイは未実施。

- Node22・既存依存Volumeで21ファイル173テスト成功。設定の追加/保存/回別コピー/空初期値/失敗保持/遅延応答、editorの1/10境界/削除確認/保護、文字数/Unicode/trim/動的証明/保存前検証を追加。既存全画面と認証/主要遷移も自動回帰。
- lint・TypeScript/Vite build・DB lint成功。既存heic2anyの大きいchunk警告あり、ビルド失敗なし。
- ローカルDBの5ファイル155項目成功（新規部門46＋既存109）。Unicode/入力形状/数/表示順、一般更新拒否、管理者限定usage、動的所属/証明2点、回答済み部門の削除/要件変更拒否、名称変更と各RPCの公開境界を確認。すべてrollback。
- 実API21項目成功。ローカルhostを検証して接続、使い捨て開催回で実保存/別ログイン再取得・Unicode trim・設定上限/重複・公開/解除・usage権限を確認。fixture削除済み。鍵とJWTはメモリーのみ。
- 独立した実DBトランザクションの競合6項目成功。応募先行の部門削除・証明要件変更を拒否、削除先行の応募を拒否。fixtureだけを除去し元のactive回を復元。
- 全6画面の現行ソース・Header/Routesとモーダルを再照合。ルート8パターンは既存設計と一致。login/admin-usersの認証/画像/発行処理は維持、設定に削除確認、回答/履歴/ランキングに可変部門を反映。

実ブラウザーのPC/スマホ・両テーマ・全画面手動回帰、クリック/入力/送信/再読込の実操作、実CSVファイル保存・Storageへの新規画像送信は未確認。この作業のモック段階でbrowser access host unavailable、Chrome選択はComputer Use was not approved to use Google Chrome。拒否を別方式で迂回していません。自動/DB/API成功はブラウザー手動テストの代用ではなく、作業段階は検証中（ブラウザー保留）。再開には操作が許可されたブラウザー接続が必要です。

[設定](screens/admin-settings.md) / [API](api.md) / [DB](data-model.md)。


## 単一部門の自動選択 v13承認後（2026-11-24）

ユーザーの「承認」を受領し、EntryPageに読込後の自動選択を実装。新規回答・部門1件のみ唯一のIDを選択し、複数部門と保存済み回答は維持。他入力を保持し、自動保存は行いません。モック専用の確認用回を本体へ持ち込んでいません。

- EntryPage16件（追加5件）成功。部門をクリックせず送信確認→同じIDで保存、複数部門未選択、本人回答の遅延読込と保存値維持、証明2点不足での拒否、設定再取得時の参加者名保持を確認。
- Node22で21ファイル178テスト、lint、TypeScript/Vite buildとmock同梱が成功。既存heic2anyの大chunk警告あり。
- DB/API・設定保存・順位計算に変更なし。v12のDB155/API21/競合6は過去の検証として参照し、今回再実行したとは扱わない。
- 全6画面の呼出し/モーダルとHeader/Routes、旧/admin/rulesと未定義URLを再照合。回答入力以外の動作とルートは維持し、正本設計を更新。
- 実ブラウザーPC/スマホ・両テーマの描画、全画面手動回帰・実クリック/入力/送信/再読込は引き続き未確認。モック時点の接続ホスト利用不能・Chrome利用拒否を迂回しない。自動検査は実手動確認の代用ではないため検証中（ブラウザー保留）。再開には許可されたブラウザー接続が必要。


## 2026-12-14: 承認済みv16の本体実装
モックv16への明示承認を受け、自由選択/全員対象の選択省略/指定なし/合同順位/全員対象のキャラ別参加数非表示を本体へ反映。[追加SQL](../supabase/migrations/20261214000000_add_character_selection_modes.sql)はローカルDBへ追加適用のみ実施、既存データをリセットしていません。本番適用・公開は未実施。

今回実行した検査:
- UI188件成功（新しい設定/回答/統計の検査を含む）。
- DB187項目成功: [character_selection](../supabase/tests/character_selection.sql)32、divisions46、entry_rank_neighbor25、event_activation11、public_rankings38、submission_history35。
- 実ローカルHTTP24項目: 管理/一般権限、設定保存、全員対象の指定なし正規化、公開順位/本人履歴、限定時の未指定再送信拒否、再ログイン後の保存値取得、公開解除、元受付対象の復元。
- 独立DB接続による競合8項目: 回答先行/設定先行の除外保護、指定なし確定後の限定許可、限定先行時の古い全員対象送信拒否、元受付対象復元。
- Node22のlint/build・DB lint成功。ビルドには大きなchunkの既存警告あり。dist/mock配布JS/CSSと承認済みモックのバイト一致、docs相互リンクと全6画面/所属モーダル/旧URL/未知URLの対応を再照合。

Chromeの対象ウィンドウ選択は「Computer Use was not approved to use Google Chrome」で拒否。実ブラウザーでのPC/スマホ・両テーマ描画と全画面手動回帰は保留。上記自動/HTTP/SQL検査を手動受入完了とは扱いません。[設定](screens/admin-settings.md) / [回答入力](screens/entry.md) / [ランキング](screens/admin-responses.md) / [履歴](screens/history.md)。


## 2026-12-15：表彰対象順位・入賞ライン（承認モックv17）
開催回共通の任意N（1〜100、null許可、既定3）と本人向け限定get_my_award_lineを実装。旧直前ポイント表示を置換し、参加履歴と管理/一般ランキングも同じNへ連動。全6画面、各所属モーダル、旧/admin/rules転送と未定義URLをRoutes.tsx/実装から再照合。ルート追加なし。ログイン/ユーザー管理/画像処理の境界維持をソースで確認。

- UI: 205件成功。設定入力/継承/null/保存/再訪、入賞ライン取得・非表示・保存後再取得・遅延応答、履歴判定、上位10名表示とN強調を確認。
- DB: 219項目成功（新規[表彰順位テスト](../supabase/tests/award_rank_limits.sql)32＋既存187）。権限・本人分類・0点・100位・同点・人数不足・設定なし・指定なし・開始/終了ちょうど・期間外・返却情報を確認。
- 実HTTP: ローカル127.0.0.1:54321で28項目成功。管理保存・一般変更拒否・匿名拒否・任意user_id拒否・非公開時取得・nullと再ログイン復元・公開候補Nを確認。テスト専用行は除去し元のactive回を復元。
- npm run lint、npm run build成功（既存chunkサイズ警告あり）。Supabase db lint --local --level warning --fail-on warning成功、No schema errors found。Node v24.22.3、既存のNode>=22.12要件内。
- [追加migration](../supabase/migrations/20261215010000_add_award_rank_limits.sql)はローカル適用済み。本番未適用・push/デプロイなし。ローカルの既存migration/データは保持しdb resetなし。
- 実ブラウザーは保留。接続ホストなし。ユーザーの許可後もタスク用Chromeの操作がツール側で拒否。PC/スマホ/両テーマ実描画、クリック・再読込後保存・全画面手動回帰、スクリーンショットは未確認。自動テスト/HTTP/ソース照合を手動テスト済みとは扱わない。

残件はブラウザー操作許可が利用できる環境での全ACと全画面手動回帰。実装済みの現状のみ設計へ反映し、検証完了とはしていません。

## 2026-12-15 v18：確認状態によらない提出画像の差し替え

ユーザーがモックv18を「承認」。origin/develop起点のfix/allow-reviewed-submission-imagesで、画像変更を拒否していたDBトリガー・関数を新規migrationで削除しました。既存migration・RLS・Storageポリシー・レビューリセット処理は改変していません。

- 修正前: 同じ追加DBテストで確認済み・無効の差し替え失敗を再現（31の検証不一致）。修正後: [新規DBテスト](../supabase/tests/submission_image_changes.sql)85項目成功。3状態×4画像の本人upsert、パス保存、得点・確認メタデータのリセット/維持、メモ保持、同一画像・名前保存、旧deck解消、レビューなし、他人・他人の画像パス・証明不足・部門変更・開始前/終了後/inactive拒否を検証。
- 新規DB: このブランチの全migrationを一時プロジェクトgakumasu-image-change-validationへ新規適用。全7SQL272項目成功、DB lint成功。既存ローカルDBには別ブランチのaward設定があり公開ランキングのキー数テストが1件不一致だったため、新規DBで全件成功を確認しました。既存の設定やデータをresetしていません。
- 実HTTP61項目: ローカルAuth/PostgREST/Storageで、pending/verified/invalidそれぞれの結果・PID・総出席日数画像を実アップロードし、ブラウザーと同じon_conflict upsert→新規GET→レビュー確認→旧画像削除→新画像downloadを確認。別ユーザーのupsert・受付終了後の拒否も成功。専用fixtureと画像を除去し元のactive回を復元済み。認証情報はログや文書へ保存していません。
- Node22で既存UI188件、lint、型検査/本番build成功。既存heic2anyの大きいchunk警告のみ。モックのメモリー検証10項目も成功。承認時のモック処理・JS/CSSは維持しました。
- 全6画面・モーダル・ルートをソースで照合。回答入力の保存、参加履歴とランキングへの次回取得時の反映を設計書へ更新。ログイン・ユーザー登録・設定、旧/admin/rules転送と未定義URL、認証ガードの変更はありません。

実ブラウザーのPC/スマホ・テーマ別描画、フォーム選択から再読込までの手動操作・全画面手動回帰は未確認です。IABはbrowser access host unavailable、Chrome操作は自動承認レビューがComputer Use was not approved to use Google Chromeとして拒否。前段で判明した同じ障害への反復・回避は行いません。実DB/API検証をブラウザー手動確認済みとは扱いません。本番migration適用・デプロイは未実施です。

## 2026-12-19 v21承認後：暫定ラベルとボーダー得点
回答入力の見出しに小さな（暫定）、人数不足時は最下位の確認済み得点、0件は半角「-」。本人の入賞内外でボーダーを変えません。[表示](screens/entry.md) / [RPC](api.md) / [新migration](../supabase/migrations/20261219000000_award_line_fallback_score.sql)。
Node22.14 DockerでUI全205件（23ファイル）・lint・build成功。既存の大きなchunk警告あり。ローカルPostgreSQL15で新関数を各テストのトランザクション内に適用し、8ファイル全308項目成功（入賞ライン36、キャラ32、部門46、旧直前順位25、開催11、公開38、履歴35、画像85）。各回rollbackし、既存ローカルデータと関数・migration履歴を保持。本番への適用・デプロイ未実施。
最初の追加DBテスト2件は、既存シナリオで本人回答の再送信に伴いレビューが未確認に戻る点を期待値へ反映して解消。部門テストの日本語6件はPowerShellのパイプ文字コードをUTF-8に明示して全件成功。
全6画面と所属モーダル、旧/admin/rules・未定義URLをRoutes.tsxと各画面ソースで再照合。自動テストにはログイン・認証/ロール遷移・履歴・管理画面を含みます。実ブラウザーはin-app browserで接続ホスト利用不可のため、PC/スマホ描画・手動操作・全画面回帰を検証済みとは扱いません。再開にはブラウザー接続ホストの復旧が必要です。

## 2026-12-29 v22承認後：Discord Bot専用登録API
既存の管理登録・再発行とは別のregister-bot-userを追加。専用キーで一般ユーザーを1名作成、指定パスワード（ASCII8〜64文字・大小英字数字必須）、毎分10回、重複409。レスポンス・ログにキー/パスワードを含めません。[API](api.md) / [運用](operations.md#discord-bot登録apiの運用) / [DB](data-model.md)。
全6画面、所属モーダル、旧/admin/rules転送と未定義URLをRoutes.tsx/画面ソースと再照合。新本番UI・ルートなし。ユーザー登録一覧とログインは従来のAuth/profilesを使用。既存登録/再発行の実HTTP9項目と既存認証/画面自動テストで互換性を確認。
Node22.14で全261テスト（新ハンドラー56を含む）・lint/build成功。DB9ファイル344項目成功。Deno2.4.5全5Functionの凍結ロック型検査、Supabase CLIのDB lint、CI接続設定22テスト成功。モックビルド・契約60項目成功。本番ビルドの大きなchunk警告は既存です。
実HTTPは実Supabase Auth/PostgRESTを接続先とし、Deno2.4.5とSupabase Edge Runtime v1.74.2のそれぞれで新API27項目成功。指定パスワード（空白を保持）でログイン、重複後の旧パスワード維持、権限付与拒否、同時16呼出しで10受付/6件429、期限経過、同一ID同時登録201+409を確認。既存create-user/reset-user-passwordの9項目も成功。試験ユーザーと一時DBオブジェクト、試験コンテナ、試験キーのファイルを除去し、既存データ/既存Supabaseサービスを保持。本番キー設定・DB適用・デプロイは未実施。
最初に見つかった同一ID競合の500は、所有者付き5分リースと存在再確認で新API間を直列化して解消。予約/解除のDB権限・所有者・期限回復をテスト。Deno実行時依存が旧lockに不足していたため固定済みSDKの依存を追記。Docker内CLIのfunctions serveはパス変換でentrypoint起動不能だったため、Edge Runtimeを直接起動してHTTP検証。ローカルSupabaseゲートウェイからの経路は未検証です。
ブラウザー操作はモック時点でNode18.18.0/必要22.22.0以上の不足により実行不能。PC/スマホ・テーマ別描画・全画面手動回帰を検証済みとは扱いません。ブラウザーツールのランタイム復旧後に再開する検証保留です。

2026-12-29 CI追記: node_modulesを空のマウントで隠したDeno2.4.5の全5Function型検査で、GitHub Actionsと同じ@types/node欠落を再現。Supabase validateジョブのNode22セットアップ後へnpm ciを追加。プロジェクト内の隔離コピーへpackage.json/package-lock.json/deno.lock/Functionソースだけをコピーし、空の状態からnpm ci→deno check --frozen（全5Function）を実行して成功。既存ローカルnode_modulesを使った前回検証とは区別する。API/DB/画面の実装変更なし、GitHub上での再実行は未確認。

## 2026-12-29 v23承認後：Bot登録のパスワード自動生成
入力をuserIdだけにし、既存_shared/admin.tsのgeneratePasswordで12文字（英大文字/英小文字/数字各1以上）を生成。Authへ渡した同じ値を成功Responseのpasswordで返す。passwordを含む旧入力は400、重複/失敗はパスワードなし。専用キー/毎分10回/同一ID予約/一般role/既存管理者登録と再発行は維持。[API](api.md) / [呼出し例](operations.md#discord-bot登録apiの運用)。
今回の検証: Node22で全251テスト（ハンドラー46）・lint/build成功。旧指定パスワードの入力条件テストを廃止/置換し、IDのみ入力/自動生成/成功時返却/生成失敗/失敗時非露出を確認。一時コピー内の旧テスト混入を発見してVitestで.tmp/**を除外。npm ciで構築した隔離環境に最新Functionソースを入れ、Deno2.4.5の全5Function check --frozen成功。DB/migration変更はなく、DB344項目はv22当時の結果として参照し今回再実行していません。
Supabase Edge Runtime v1.74.2＋実Auth/PostgRESTで69項目成功。返却値の長さ/文字集合/必須文字種・その値でログイン・重複409後の維持・別ID別生成・旧password入力拒否・一般role・並列16件の10受付/6件429・同一ID201+409・プロフィール失敗500でパスワードなし/新Auth削除を検証。生成値/専用キー/ローカルserviceキーがAPIログにないことを検査し、証跡にもパスワード値を保存していません。試験ユーザー/限定失敗トリガー/専用DBオブジェクト/試験コンテナ/試験キーファイルを除去。利用者向けに生成済みのAPIキーファイルと既存データは保持。
全6画面と所属モーダル、旧/admin/rules・未定義URLをソース再照合しルート・本番UIの変更なし。PC/スマホ描画と全画面手動回帰はブラウザーツールのNode18.18/必要22.22以上の不一致により引き続き保留。ゲートウェイ経由/本番DB適用・デプロイは未実施です。

## v24：外部パスワード再生成・userName契約（2026-12-29）
開発者の「承認」を根拠にv24を本体へ実装。register-bot-userをuserId（Discord ID文字列、非保存）/userName（ログインID）へ変更し、reset-bot-user-passwordを追加。管理者の既存登録/再発行と本番画面は維持。新migrationは再生成の独立回数制限だけで、既存適用済みmigrationは改変していません。

| 検査 | 今回の結果 |
| --- | --- |
| Vitest全体 | 25ファイル290件成功。登録55件、再生成30件と既存画面/認証/主要遷移を含む |
| lint・本番build | 成功。既存の大きなchunk警告あり。承認済みmockをdist/mockへ同梱 |
| 新規DBの全migration | 専用project_idで全適用成功。元のローカルDBは過去の履歴不整合のため変更せず、reset/repairなし |
| DBテスト10本 | 新規44項目+既存344項目=388項目成功。各テストrollback |
| DB lint | 全対象スキーマで警告/エラーなし |
| Function型検査 | Deno2.4.5のfrozen lockで全6本成功 |
| CI接続設定テスト | 22件成功 |
| 実HTTP/Auth/PostgREST/DB | Deno2.4.5で306項目成功。登録/再生成/実ログイン/旧password失効/管理者拒否/既存回答不変/並列排他/独立回数制限/登録失敗回収を確認 |
| セッション実測 | Auth v2.192.0では更新前accessでuser取得403、更新前refresh400。アプリ側の追加signOutはなし。ログイン継続は保証しない |
| PC/スマホ・全画面の実ブラウザー手動回帰 | 未確認。ブラウザー接続ホスト利用不能、前段のChrome選択も許可拒否。自動テストやソース照合で代替完了扱いにしない |
| Edge Runtime/ゲートウェイ | 未確認。v1.74.2のローカル起動では本体ハンドラーと依存なし最小応答の両方で応答を取得できず、接続断/タイムアウト。Deno成功をEdge成功として流用しない |

今回のNodeツール実行はv24.22.3（engines >=22.12.0を満たす）、Deno型検査/HTTPはコンテナ2.4.5。現行CIはNode22で実行します。承認済みモックの検査287/DOM20はモックのみの前段結果で、本体の検査件数へ加算しません。

全画面対応はRoutes.tsx、pagesの6画面、所属モーダル、AuthContext/Headerと各docs/screensを再照合。/login、/entry、/history、/admin/users、/admin/responses、/admin/settings、旧/admin/rules転送、未定義URLの対応を維持。本番のAPI確認パネルなし。画像/回答/開催回のRLSも変更していません。

本番適用・push・デプロイは未実施。実装と自動検証は成功していますが、実ブラウザーとEdge/ゲートウェイの確認は保留です。確認可能な環境で全画面手動回帰・PC/スマホ表示、公開時のFunction呼出しを再開してください。
