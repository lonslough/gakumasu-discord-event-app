# 実行・配信・品質設計

[索引](design-index.md) / [利用手順](../README.md)

## ローカル構成

package.jsonのNode要件は22.12.0以上。Dockerfileはnode:22.14.0-alpineでnpm ci。Dockerfile.supabaseは同Nodeイメージへdocker-cliとSupabase CLI 2.109.1を配置します。

Compose webは5173公開、backendのhealthcheck成功後に共有supabase_runtimeの環境ファイルを読み、API_URLをVITE_SUPABASE_URLへ、ANON_KEYをVITE_SUPABASE_ANON_KEYへ設定してViteを起動。src・public・設定をbind mountし、node_modules・distを名前付きVolumeに保存します。

backendはhost network、Dockerソケットとリポジトリ全体をmountし、supabase start、statusのenv出力、待機を行います。終了時はsupabase stop。healthcheckは環境ファイルの存在/非空を検査します。

config.tomlはPostgreSQL 15、API 54321、DB 54322、shadow 54320、Studio 54323、Inbucket 54324。Authの自己登録は無効、JWT期限3600秒。seedはローカル検証用のadmin/userを作成し、本番Workflowはinclude-seedを指定しません。

起動は `docker compose up --build`、品質チェックは `docker compose run --rm --no-deps web npm run <lint|test|build>`。ホスト起動時はnpm ciと `.env.example` 相当の接続設定を使用します。既存node_modules Volumeはイメージ再構築だけでは更新されないため、依存変更時はVolume内でnpm ciを実行します。DB resetはローカルデータを消去して全migrationとseedを再適用します。

## ローカル環境の操作

Docker DesktopではHost networkingを有効にします。MacでDockerソケットの場所が異なる場合は `DOCKER_HOST_SOCKET` に実際のソケットパスを指定します。通常のCompose起動では接続情報の `.env` への転記は不要です。ホストでViteを起動する場合のみ [.env.example](../.env.example) を参考に設定します。

```bash
docker compose exec backend supabase status
docker compose stop backend
```

ローカルDBを初期化する場合は次を実行します。既存のローカル回答・ユーザーも消去されます。

```bash
docker compose exec backend supabase db reset
```

`docker compose down --volumes` はCompose管理の依存パッケージ・ビルド成果物・接続情報のVolumeも削除します。Supabase CLIが別途管理するDBの初期化とは区別してください。ローカルseedの検証アカウントはadminが `test` / `test`、userが `user` / `user`（ID / パスワード）です。

ローカルSeederは上記2アカウントに加え、一般ユーザーの6開催回分の回答と5件のレビューを作成します。確認済みの通常得点・0点・得点未登録、確認待ち、対象外、レビュー未作成を含み、最後のサンプル開催回を受付中にします。管理者本人の履歴は空です。画像ファイル・初心者部門の証明画像は生成しません。`supabase/seed.sql` は初回作成・ローカルDBリセット専用で、単独再実行には対応しません。

## 本番の初期セットアップ

SupabaseプロジェクトとGitHubリポジトリを用意し、認証のEmailプロバイダーを使用します。接続URLと公開用キーは [.env.production.example](../.env.production.example) を参考に設定します。Service Role KeyはFunctionのサーバー側でのみ使用します。

Supabase CLIで対象プロジェクトを指定し、全マイグレーションを順番に適用します。

```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
npx supabase functions deploy
```

StorageバケットとRLSもmigrationで作成します。バケットの公開設定を手作業で変更しません。デプロイする5Functionと認証設定は [API設計](api.md) を参照してください。継続運用開始後は適用済みSQLを変更せず、新しいmigrationを追加します。

### 初期管理者

通常画面は一般ユーザーだけを作成します。初期管理者はSupabaseのAuthentication管理画面で `admin@app.invalid` と強いパスワードを指定し、確認済みのAuthユーザーとして作成します。そのUUIDでプロフィールを登録します。

```sql
insert into public.profiles (id, user_id, role)
values ('AUTH_USER_UUID', 'admin', 'admin');
```

既存プロフィールの昇格は対象UUIDを確認して `update public.profiles set role = 'admin' where id = 'AUTH_USER_UUID';` を実行します。別のIDを使用する場合の内部メール変換規則はAPI設計に従います。

### GitHubの設定

| 設定先 | 名前 |
| --- | --- |
| Actions Variables | VITE_SUPABASE_URL、SUPABASE_PROJECT_ID、SUPABASE_DB_POOLER_HOST（任意） |
| Actions Secrets | VITE_SUPABASE_ANON_KEY、SUPABASE_ACCESS_TOKEN、SUPABASE_DB_PASSWORD |
| Environments | Supabase用production、Pages用github-pages |

Pagesの配信元をGitHub Actionsに設定します。SupabaseのSite URL / Redirect URLsも公開URLに合わせます。production環境の承認者・対象ブランチは運用に合わせて設定してください。

### ページ画像の公開連携

GitHub Appを対象リポジトリへインストールし、Actionsの読み書き権限を付与します。Function側へGITHUB_APP_ID、GITHUB_APP_INSTALLATION_ID、GITHUB_APP_PRIVATE_KEY、GITHUB_REPOSITORY、必要に応じてGITHUB_PAGES_BRANCHを設定します。秘密鍵は実装が読み込むPKCS#8形式（BEGIN PRIVATE KEY）を使用します。

FunctionとActions Secretに同一のPAGE_DEPLOY_SECRETを設定し、Actions VariableのPAGE_IMAGES_ENDPOINTを `https://PROJECT_REF.supabase.co/functions/v1/page-images-archive` にします。Functionの追加設定は `npx supabase secrets set NAME=VALUE` で登録します。実値・秘密鍵をコミットしません。

連携を有効にする前に、設定画面で受付対象の開催回のページ画像を保存します。公開処理と保存・切替の違いは [画像設計](images.md) と [設定画面](screens/admin-settings.md) を参照してください。

## 環境変数の境界

| 設定 | 用途 |
| --- | --- |
| VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY | 公開フロント接続情報 |
| SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY | Functionランタイムの管理クライアント |
| GITHUB_APP_ID / GITHUB_APP_INSTALLATION_ID / GITHUB_APP_PRIVATE_KEY | FunctionからWorkflow起動する認証 |
| GITHUB_REPOSITORY / GITHUB_PAGES_BRANCH | 起動先owner/repoとbranch（既定main） |
| PAGE_DEPLOY_SECRET | FunctionとActionsが共有するZIP取得認証 |
| PAGE_IMAGES_ENDPOINT | Actions Variable、ZIP署名URL取得FunctionのURL |
| SUPABASE_ACCESS_TOKEN / SUPABASE_DB_PASSWORD / SUPABASE_PROJECT_ID | ActionsからSupabaseデプロイ |
| SUPABASE_DB_POOLER_HOST | 本番DBのSession poolerホスト。任意のActions Variableで標準値を上書き |

秘密値は文書・フロント成果物へ記載しません。ViteのbaseはGITHUB_ACTIONS有効時にGITHUB_REPOSITORYから計算します。

## GitHub Actions

| Workflow | 起動条件 | 処理 |
| --- | --- | --- |
| deploy.yml | main push、develop向けPR、手動 | 非PRかつPAGE_IMAGES_ENDPOINT設定ありならactive画像ZIPを取得してpublicへ展開。Node22、本番とmock/sourceのnpm ci、mock再ビルド、lint/test/build（dist/mockへ実行ファイルを同梱）。非PRだけPages配信 |
| supabase-deploy.yml | develop向け全PR、main pushの対象ファイル変更、手動 | Node22で接続設定テスト、DB起動、migration適用、DB lint・権限テスト、Deno2.4.5で5Function型検査。非PRだけproductionへIPv4 Session poolerでDB push後Function一括deploy |
| auto-merge.yml | 両検証Workflowの完了、develop向けPRのready_for_review | develop向け非ドラフトPRについて、最新コミット・現在のbaseに対応する両Workflowの最新実行が成功した場合だけマージ |

Supabaseのmain push対象パスはsupabase/**、deno.lock、同Workflow自身、接続設定スクリプトとそのテスト。develop向けPRでは両検証を必ず実行し、未開始・実行中・失敗・キャンセル・スキップは自動マージの成功条件を満たしません。マージAPIには検証済みのhead SHAを指定し、確認後に新しいコミットが追加された場合はマージを拒否します。権限のある自動マージWorkflowではPRコードをcheckout・実行しません。workflow_runの起動にはauto-merge.ymlがデフォルトブランチに存在する必要があります。

Pages concurrencyはPR番号ごと（本番はpages-production）で進行中をキャンセル、SupabaseもPR番号ごと（本番はsupabase-production）で直列化しキャンセルしません。別PRや本番配信との競合を避けます。Pages配信environmentはgithub-pages、Supabaseはproduction。main向けPRは検証・自動マージの対象外です。

本番DBの接続先は [接続設定スクリプト](../scripts/supabase-db-connection.mjs) にSUPABASE_DB_POOLER_HOSTで指定します。Workflowの標準値は、対象プロジェクトのDashboard → Connect → Session poolerで確認済みの `aws-0-ap-northeast-1.pooler.supabase.com` です。別プロジェクト・ホストへ変更する場合は同名Actions VariableでHostだけを上書きします。指定時はManagement APIを呼ばず、postgres.SUPABASE_PROJECT_ID・Session modeの5432番・TLS必須のURLを作成して `supabase db push --db-url` へ渡します。IPv6の直接接続やlink時のpoolerキャッシュには依存しません。SUPABASE_DB_PASSWORDはURLエンコードし、URL全体をActionsログでマスクしてからGITHUB_ENVへ保存します。追加Secretsは不要です。

スクリプトをホスト未指定で実行した場合のみ、SUPABASE_ACCESS_TOKENでManagement APIからPRIMARYのpoolerを取得します。この自動取得には `database_pooling_config_read` 権限が必要で、403の場合はホスト指定かトークンの権限確認が必要です。API取得・接続先検証失敗時はDB更新前に停止します。Functionデプロイには引き続き対象プロジェクトへデプロイできるSUPABASE_ACCESS_TOKENが必要です。

Pagesの画像取得は共有secret→900秒署名URL→ZIPダウンロード→展開。エンドポイント未設定なら組み込みpublicを使用し、設定済みで取得が失敗すればbuildへ進みません。Supabase DB適用が失敗すればFunction配信を開始せず、自動rollbackはしません。

## テストの実装範囲

Vitest、jsdom、Testing Library。npm run testはvitest run、buildはtsc -b後vite build、lintはeslint。

参加履歴はHistoryPage/HistoryImageのコンポーネントテストとRoutesの認証・遷移テストで検証します。DB権限テストは `supabase test db supabase/tests/submission_history.sql`。Supabase WorkflowでもDB lint後に実行します。ローカルDBでテスト専用データをトランザクション内に作成し、最後にrollbackするため既存の回答や開催回は残ります。

回答入力のポイントは[EntryPage.test.tsx](../src/pages/EntryPage.test.tsx)で表示・保存後更新・期間終了・入力保持・古い応答破棄を検証し、`supabase test db supabase/tests/entry_rank_neighbor.sql`で順位計算・本人限定・期間境界を検証します。Supabase WorkflowにもこのDBテストを追加しています。既存ローカルDBへの追加migrationは `supabase migration up --local`で適用でき、db resetは不要です。

Compose内のSupabase CLIからテスト用コンテナを起動すると、Dockerホストに `/workspace` が存在せずテストSQLをマウントできない場合があります。その場合は同SQLをローカルDBコンテナのpsqlへ標準入力で渡し、ON_ERROR_STOPを有効化して実行し、TAP結果が全件okであることを確認します。

またはpg_proveコンテナーへホストのプロジェクトを直接読み取り専用マウントし、`--network container:<ローカルDBコンテナー>`で同SQLを実行できます。2026-10-20のローカル検証ではこの方法でポイント・参加履歴・受付対象切替の計49件を確認しました。接続先はローカルDBに限定します。

既存テストはID/内部メール・画像/応募フォーム検証、パスワード生成、ランキング、検索/絞込/集計/CSV、回答保存順序/失敗時回収/期間タイマー、ページ画像プレビュー、canvas調整を対象とします。Supabaseモックやcanvasモックを用いるテストを含み、実DB RLSやブラウザーE2Eの成功を保証するものではありません。今回の設計書作成ではソース照合を実施し、テスト実行済みとは扱いません。

## 実装根拠

[package.json](../package.json)、[compose.yaml](../compose.yaml)、[Dockerfile](../Dockerfile)、[Dockerfile.supabase](../Dockerfile.supabase)、[config.toml](../supabase/config.toml)、[seed.sql](../supabase/seed.sql)、[vite.config.ts](../vite.config.ts)、[Pages Workflow](../.github/workflows/deploy.yml)、[Supabase Workflow](../.github/workflows/supabase-deploy.yml)、[自動マージ](../.github/workflows/auto-merge.yml)、[テスト初期化](../src/test/setup.ts)。

## MockのPages配信

2026-11-23: 公開ランキングは[追加migration](../supabase/migrations/20261123000000_add_public_rankings.sql)をDBへ適用する必要があります。既定は全回非公開で、設定画面で管理者が明示保存します。既存の本人用ポイント・履歴・Storage権限は変わりません。Supabase Workflowは `supabase test db supabase/tests/public_rankings.sql` も実行します。ローカルでは追加migrationのみ適用しresetを行わず、DB lint、公開ランキング38件＋既存49件、画面等130テスト、実HTTP28項目、lint/buildを確認しました。PC/スマホと全画面のブラウザー手動検証は利用拒否により保留。[検証記録](verification.md)。

`npm run build` は本番アプリのビルド後に [package-mock.mjs](../scripts/package-mock.mjs) を実行し、mock/index.html・app.js・app.css・images/・sample/だけをdist/mock/へコピーします。mock/source、node_modules、READMEや設計書はコピーしません。Workflowではmock/sourceの依存をロックファイルで導入して `npm run build:mock` を先に実行します。

公開後は既存Pagesルートの末尾へ `/mock` を直接入力します。本番UIへリンク・メニュー・ボタンは追加しません。ディレクトリーのindex.htmlが入口、mock内はハッシュルーティングです。mockの認証・データ処理はメモリー内のままで、本番Supabaseへ接続しません。


## 部門設定migrationと検査（2026-11-24）

20261124000000_add_configurable_divisions.sqlを追加。既存migrationは改変せず、ローカルにはmigration up --localで追加分のみ適用、db resetは実施していません。新しいフロントの保存機能にはこのmigrationが必要です。本番への適用/デプロイは未実施。

Supabase Workflowに[部門DBテスト](../supabase/tests/divisions.sql)を追加。既存4本を合わせ155項目、Node22の全173テスト、lint/build、DB lintが成功。ローカルAPIと競合も別途確認。実ブラウザー操作は接続制限により保留。[検証記録](verification.md)。


## キャラクターモードmigration（2026-12-14）
本体v16には[20261214000000_add_character_selection_modes.sql](../supabase/migrations/20261214000000_add_character_selection_modes.sql)が必要です。ローカルでは既存データを保持して追加分だけ適用済み。本番への適用・push・デプロイは未実施。
Supabase Workflowに[character_selection.sql](../supabase/tests/character_selection.sql)を追加。DB全187項目、UI188件、HTTP24項目、競合8項目、Node22 lint/buildとDB lint成功。ビルドには従来の大きなchunkの警告があります。全画面の実ブラウザー手動回帰とPC/スマホ描画はChrome操作不許可のため保留です。[検証記録](verification.md)。


## 表彰対象順位の検査（2026-12-15）
Supabase Workflowへ[award_rank_limits.sql](../supabase/tests/award_rank_limits.sql)を追加。新規32＋既存187のDB219項目、UI205件、実HTTP28項目、lint/build/DB lint成功。既存ローカルデータをリセットせず20261215010000を適用。本番は未適用。ブラウザー操作は許可拒否で保留。[検証記録](verification.md)。

2026-12-15: Supabase validateジョブへ[提出画像差し替えDBテスト](../supabase/tests/submission_image_changes.sql)を追加。全migrationを新規適用した専用ローカルDBでも実行し、確認状態ごとのupsertと既存制限の回帰を検証します。変更を本番へ反映するには新規migration `20261215020000_allow_reviewed_submission_image_changes.sql` の適用が必要です。fixブランチのpushでは本番DBへ適用しません。

## Discord Bot登録APIの運用

`BOT_REGISTRATION_API_KEY`を新FunctionとDiscord Botのサーバー側環境変数へ同じ値で設定します。32バイト以上の暗号学的乱数をbase64等の空白なし文字列にした専用キーを使用し、Discord Botトークン、管理者パスワード、Supabase service_roleキーは流用しません。キーは32〜256文字の空白なし半角印字可能文字で検証します。

キーを含む環境ファイルはGit/公開ディレクトリに置かず、運用環境の秘密情報管理を使用してください。Supabase CLIでは`supabase secrets set --env-file <非公開の環境ファイル>`で設定できます。Botにも同じキーと`BOT_REGISTRATION_URL=https://<PROJECT_REF>.supabase.co/functions/v1/register-bot-user`を設定します。キー交換は両方の環境変数を交換しBotを再起動。交換後の旧キーは即時に無効です。Function側キーの削除で新APIを停止できます（503）。既存の管理登録・再発行は引き続き利用できます。

新migrationとregister-bot-userを通常のDB/Function配信順で適用します。CIの型検査は5Function、専用DBテストはbot_registration_limit.sqlです。Functionの一括deploy対象に含まれます。キー未設定の状態で配信しても登録を許可しません。この変更で本番へのキー設定・デプロイを実施したわけではありません。

Botからの最小呼出し例（Python標準ライブラリ。IDだけを送り、成功応答のpasswordを安全に取り扱う）：

```python
import json
import os
import urllib.error
import urllib.request

def register_user(user_id: str):
    url = os.environ["BOT_REGISTRATION_URL"]
    if not url.startswith("https://"):
        raise ValueError("HTTPS endpoint required")
    request = urllib.request.Request(
        url,
        data=json.dumps({"userId": user_id}).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "X-Registration-Key": os.environ["BOT_REGISTRATION_API_KEY"],
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            return response.status, json.load(response), None
    except urllib.error.HTTPError as response:
        return response.code, json.load(response), response.headers.get("Retry-After")
```

201で登録完了し、応答のuserId/passwordがログイン情報です。パスワードは既存と同じ方式で12文字をサーバー生成します。passwordをリクエストに含める旧形式は400です。409は登録済み/処理中なので既存情報を上書きせずBotで案内します。429はRetry-After以上待機し、400は入力を修正、401/503は運用設定を確認します。タイムアウトでは登録が完了している可能性があり、同じIDの再送は409になり得ます。パスワードを返すのは新規登録に成功した応答だけで、既存値の再取得・自動再発行はしません。

Botはキーや登録用パスワードをメッセージ履歴・公開チャンネル・通常ログに記録しないよう実装してください。Bot自身のコマンド権限・入力経路・秘密情報の取扱いはBot側の責務です。このリポジトリにBotの実装や本番設定変更は含めません。

回数テーブルはキー識別用のSHA-256値と最大10個の試行時刻のみ保存。期限切れ時刻を削除し、使用時に1日以上古い交換済みキーの行を掃除します。同一IDの処理中予約はuser_id/所有者UUID/5分期限だけを保持し、パスワードや実キーを格納しません。処理終了時に所有者確認で削除、異常終了時の期限切れ予約は次の登録時に回収します。registration_cleanup_failedはAuthの削除失敗、registration_reservation_release_failedは予約解放失敗。ログのrequestIdとAuth/DB運用状況を照合し、アカウントを無条件に削除しないでください。

Supabase validateジョブはNode22セットアップ後にnpm ciを実行します。register-bot-userのnode:cryptoの型検査で、package.jsonに宣言済みの@types/nodeをDeno2.4.5が解決するために必要です。ローカルのnode_modulesが存在するだけでは、クリーンなCIでの成功確認になりません。

ローカル自動テストでは.tmp配下の隔離コピーをVitestの対象から除外します。CI再現用の古いFunctionテストを現行テストへ混入させないためです。
