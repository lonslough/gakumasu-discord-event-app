# RPC・Edge Functions設計

[索引](design-index.md) / [DB](data-model.md)

## クライアントからのアクセス

Supabase JS SDKを使用し、DB操作は認証セッションとRLS、Storage操作はバケットポリシーで制御します。主要な直接操作はprofilesの本人取得、event_editionsの一覧・作成・更新、submissionsの本人/開催回取得とupsert、submission_reviewsのupsertです。HTTP層を包む独自のRESTサーバーはありません。

submissionsの`(event_id,user_id)` upsertは、受付期間中の本人であれば確認状態によらず提出画像を更新できます。結果画像変更時はレビューがpendingとなり、得点・確認日時・確認者を消去します。証明画像のみの変更では確認状態を維持します。確認状態を理由にP0001を返す画像変更拒否は廃止しました。期間外のP0001や応募部門固定の検証は維持します。[DB](data-model.md)。

## RPC

| RPC | 入力 | 戻り値・用途 |
| --- | --- | --- |
| get_event_settings | なし | active開催回のevent_id、event_name、rules_description、開始/終了、character_options、character_selection_mode、division_settings、award_rank_limit、server_now、accepting_submissions。該当行なしはnull |
| list_my_submission_history | なし | 本人の参加済み全開催回の回答・開催回名/is_active/character_options/character_selection_mode/division_settings・award_rank_limit・確認状態・確認済み得点・本人順位rank（number/null）のJSON配列。開催回作成日時/ID降順。0件は空配列 |
| get_event_division_usage | p_event_id UUID | 管理者限定。部門ID→回答件数のJSON。UIDなし/一般は42501、対象なしは22023 |
| get_my_rank_neighbor | p_event_id UUID（必須） | `{status, higher_score}`。互換用に維持する旧RPC。現在の回答入力はget_my_award_lineを使用。本人の保存済み回答の直前順位の確認済み得点だけを返す。statusはranked / first / unranked / closed |
| list_public_ranking_events | なし | 公開回のid/name/is_active/character_options/character_selection_mode/division_settings/award_rank_limit/created_atだけを作成日時降順で返すJSON配列。0件は空配列。認証必須 |
| get_public_rankings | p_event_id UUID（必須） | 公開回のcategory/entry_division/rank/discord_username/producer_name/confirmed_scoreだけを返すJSON配列。各キャラクター・部門の上位10名。認証必須 |
| is_submission_period_open | なし / p_event_id UUID | activeかつ開始以上・終了以下。null日時は制限なし、対象なしはfalse。引数なしはactiveへ委譲 |
| list_admin_submissions | p_event_id UUID（省略時active） | 回答・profile.user_id・reviewをJSON配列化、updated_at降順。非adminは空配列 |
| list_user_summaries | なし | プロフィールとhas_submission / last_submitted_at。登録日時降順、結合後100行。非adminは空配列 |
| count_registered_users | なし | role=userのプロフィール件数。非adminは0 |
| set_active_event | p_event_id UUID | void。adminと存在を確認し、現activeをfalse、対象をtrueに更新 |
| is_admin | check_user UUID（既定auth.uid()） | 指定プロフィールがadminか。RLS/関数から使用 |

管理一覧関数はエラーでなく空配列/0になる分岐があるため、UIガードとAPIの失敗条件は同一ではありません。set_active_eventはpage_images_pathを検査しません。画像の存在チェックは画面とactivate-event側です。

list_my_submission_historyはauthenticatedのみ実行可能なsecurity definer関数（search_path空）で、auth.uid()に一致する回答だけを取得します。user_idを受け取る引数はありません。管理者も本人分のみ。レビューなしはpending、confirmed_scoreはverifiedのときのみ返します。admin_note・verified_by・verified_atは含めません。回答の画像パスは本人分のみ返し、実体の取得には既存Storage RLSを適用します。[追加SQL](../supabase/migrations/20261006000000_add_submission_history.sql)

get_my_rank_neighborはauthenticatedのみ実行可能なsecurity definer関数（search_path空）。auth.uid()がnullなら42501で拒否します。p_event_idがnull・存在しない・非active・受付期間外ならclosedで得点はnull。期間判定は既存is_submission_period_openを使用し、開始・終了ちょうどを含みます。

本人の保存済み回答と同じ開催回・応募部門（pairでは同じキャラクター）のverifiedかつ得点非nullを、得点降順・submissions.updated_at昇順に全件順位付けし、本人の直前の得点を返します。1位はfirst、未回答・ランキング対象外はunranked。ranked以外のhigher_scoreはnullです。任意のuser_id・キャラクター・部門は指定できず、管理者も本人基準です。名前・画像・順位一覧・管理者メモを含めず、既存RLSを緩和しません。[追加SQL](../supabase/migrations/20261020000000_add_entry_rank_neighbor.sql) / [DB検証](../supabase/tests/entry_rank_neighbor.sql)

## 公開ランキングの取得境界

上記2RPCはSECURITY DEFINER、search_path空。PUBLIC/anonの実行権限を取り消し、authenticatedにだけ付与します。auth.uid()がnullなら42501/authentication required。get_public_rankingsは非公開・不存在・引数nullも42501/ranking is not publishedで拒否します。管理者も公開APIの公開条件に従い、非公開回の確認・CSVには既存管理APIを使用します。

ランキングは公開条件を確認した回の現在の対象キャラクターだけを、verifiedかつconfirmed_score非nullで集計。category/entry_divisionごとに得点降順・submissions.updated_at昇順のrow_numberで順位を付け、10位までをサーバーで抽出します。0点も対象。同点は既存ランキングと同じ扱いで、同順位へのまとめはありません。返却順はcategory/entry_division/rank。公開された空回は空配列です。

公開は受付開始前・受付中・終了後・inactive回でも可能。公開取消は次回取得から拒否します。ログインID、回答ID、Auth ID、画像パス、管理者メモ、確認者、回答時刻を含めません。既存のテーブル・Storage RLS、本人限定の履歴/ポイントRPC、管理一覧RPCを緩めません。一般向け画面にはモックの確認用UIやメモリーアダプターは含まれません。[SQL](../supabase/migrations/20261123000000_add_public_rankings.sql) / [DB検証](../supabase/tests/public_rankings.sql) / [画面](screens/admin-responses.md)。

## Edge Functions共通

create-user、reset-user-password、activate-eventのハンドラーはOPTIONSへ200、POST以外へ405。AuthorizationのBearer JWTをauth.getUserで検証してprofiles.role=adminを確認し、設定不足・JWT不足・非管理者等は403を返します。config.tomlでもこの3つのverify_jwt=trueのため、ゲートウェイで先に拒否された場合の応答はこのハンドラーの定義とは別です。

共通jsonヘルパーのレスポンスはJSON、CORS originは `*`。OPTIONSへの応答本文は `ok` です。ユーザー向け画面はAPIのerrorコードをそのまま表示せず固定日本語文言に変換します。

| Function | 入力 | 成功 | 主な失敗 |
| --- | --- | --- | --- |
| create-user | `{userId:string}` | `{status:'created',userId,password}` または `{status:'already_exists',userId}` | 400 invalid_request / invalid_user_id、500 create_failed |
| reset-user-password | `{userId:string}` | `{status:'reset',userId,password}` | 400入力エラー、404 not_found、500 reset_failed |
| activate-event | `{eventId:string}` | `{status:'deploying'}` / `{status:'activated_locally'}` | 400 invalid_request、409 page_images_required、500 activate_failed、502 deploy_trigger_failed |
| page-images-archive | GET、X-Deploy-Secretヘッダー | `{signedUrl:string}`、900秒有効 | 405 method_not_allowed、403 forbidden、503 not_configured、404 archive_not_configured、500 archive_unavailable |

create-userはIDをtrim・小文字化し、3〜32文字の英数字/ピリオド/ハイフン/アンダースコアを検証。profilesで重複を検出したらパスワードは発行しません。新規はAuthをemail_confirm=trueで作成し、profiles作成失敗時はAuth削除を試みます。resetはprofilesからAuth UUIDを引き、Authのパスワードだけを変更します。

内部メールは通常 `normalizedUserId@app.invalid`。メールローカル部として不適切なピリオド配置等は `u+<base64url>@app.invalid` とします。パスワードはサーバーで12文字を生成し、大文字・小文字・数字を最低1文字ずつ含め、crypto乱数の棄却法とシャッフルを使用します。フロントのpassword.tsはテストされる補助実装で、発行画面はFunctionが返す値を使用します。

## 開催回切替とPages連携

activate-eventはeventIdを36文字の16進文字/ハイフンの正規表現で検査し、対象開催回のpage_images_pathと直前activeを取得。set_active_event RPC成功後、SUPABASE_URLがlocalhost / 127.0.0.1 / host.docker.internal / kongに該当するとローカル成功を返します。

それ以外はGitHub AppのRS256 JWTを作り、Installation Tokenを取得して `actions/workflows/deploy.yml/dispatches` を呼びます。GITHUB_PAGES_BRANCHの既定はmain。鍵はPKCS#8、エスケープされた改行も復元します。起動要求の失敗時のみ、直前activeがあれば復元を試みて502を返します。Workflow完了の監視・後続失敗時の復元はありません。

page-images-archiveだけはverify_jwt=falseで、PAGE_DEPLOY_SECRETとX-Deploy-Secretの一致を要求します。service_roleクライアントでactive開催回を取得し、page-imagesのZIPへ署名URLを発行します。管理者JWTで認証するエンドポイントではありません。

`requireAdmin` はservice_roleクライアントで呼出元JWTとprofiles.roleを検証します。create-user / reset-user-passwordにはそのクライアントを返し、activate-eventは `user` を指定して検証済み呼出元JWTをAuthorizationへ設定した別クライアントを取得します。開催回の読取・切替・直前activeへの復元は本人の認証情報で実行し、set_active_event内のis_admin()も本人を判定します。RPCの切替・復元失敗は詳細をサーバーログへ記録し、API応答は固定エラーコードを返します。

## 実装根拠

[DB関数](../supabase/migrations/20260816010000_add_event_editions.sql)、[初期RPC](../supabase/migrations/20260724000000_initial_schema.sql)、[共通認証](../supabase/functions/_shared/admin.ts)、[GitHub連携](../supabase/functions/_shared/github.ts)、[create-user](../supabase/functions/create-user/index.ts)、[reset-user-password](../supabase/functions/reset-user-password/index.ts)、[activate-event](../supabase/functions/activate-event/index.ts)、[page-images-archive](../supabase/functions/page-images-archive/index.ts)、[config.toml](../supabase/config.toml)。

## 参加履歴の本人順位（2026-11-23）

[list_my_submission_historyの更新](../supabase/migrations/20261123010000_add_submission_history_ranks.sql)はrankを追加します。同じ開催回・応募部門（pairでは同じキャラクター）で、設定内キャラクターかつverified/得点非nullを得点降順・回答更新日時昇順のrow_numberで集計。順位は全件を対象とし、11位以下も返します。未確認・無効・得点なし・レビューなし・設定外キャラクターはnull。0点は対象です。

ranking_published・active・受付期間に依存せず本人だけへ返します。本人が参加した分類に集計を限定し、集計後にauth.uid()で本人の回答だけへ結合。既存の取得項目と本人限定・authenticated限定・search_path空・SECURITY DEFINERを維持し、他人の情報・管理メモを追加しません。認証UIDなしは従来どおり空配列、anonは実行権限なし。呼び出しごとの最新データを返し、順位固定保存は行いません。画面は開催回のaward_rank_limit以内を順位、それ以下をランク外に変換します。未設定なら実順位、順位なしは—です。


## 可変部門の契約（2026-11-24）

get_event_settings・list_my_submission_history・list_public_ranking_eventsへdivision_settingsを追加。[追加SQL](../supabase/migrations/20261124000000_add_configurable_divisions.sql)。値は部門IDごとの{name,description,eligibility,requiresProof,order}で、orderに従い表示します。本人履歴は当該開催回の最新設定、一般公開候補は公開回の設定のみです。ランキングの6項目・本人限定・管理情報非公開の境界は維持。

get_event_division_usage(p_event_id)は内部でauth.uidとis_adminを検証し、回答自体を返さず部門別件数だけを返します。フロントは読込中/失敗中に既存部門の削除と証明要件変更を許可しません。最終的な保護はDB側の保存時検査で行います。設定保存は既存のevent_editions INSERT/UPDATEとRLSを使用し、新たな公開更新APIは追加しません。


## モードと指定なしの契約（2026-12-14）
get_event_settings/list_public_ranking_events/list_my_submission_historyにcharacter_selection_modeを追加。公開候補は7フィールド、公開ランキングは既存の6フィールドを維持。categoryは実キャラIDまたは__unspecified__で、表示上は指定なし。freeは部門別合同（指定なし含む）、pairはキャラ/部門別で未指定を除外。公開ランキングは上位10、本人履歴順位は全件、直前得点は受付中のactive回だけです。得点降順/同点更新日時昇順と公開・本人限定条件は維持。
get_event_character_usage(p_event_id uuid)はauthenticatedのみ実行可、内部でauth.uid/is_adminを検証。名簿13ID→件数のJSONだけを返す。不存在は22023、権限なしは42501。設定保存は既存event_editionsの管理者RLSを使用し、新規の公開更新APIは追加していません。
本体/DB/API検査済み、ブラウザー実描画・手動回帰は保留。[SQL](../supabase/migrations/20261214000000_add_character_selection_modes.sql) / [検証記録](verification.md)。

## 入賞ラインの限定取得（2026-12-15）

2026-12-19 v21承認後に[人数不足時の得点取得](../supabase/migrations/20261219000000_award_line_fallback_score.sql)を追加。以下は更新後の仕様です。
`get_my_award_line(p_event_id uuid)` → `{status, score}`。status=score/empty/hidden/closed、score時だけ確認済み得点（0含む）、それ以外null。authenticatedのみ実行可能、SECURITY DEFINER、search_path空、auth.uidなしは42501。対象不存在/null/非active/期間外はclosed。既存の開始以上・終了以下の判定を使用。

本人の保存済み回答なし、N未設定、設定外分類はhidden。本人レビューが未確認/無効/得点なしでも拒否しません。同じ開催回・応募部門（pairなら同じキャラ、freeなら合同）で、設定内のverified/得点ありを得点降順・更新日時昇順に並べ、N番目の得点を返します。上位10名制限はなく100位まで可能。人数がN未満なら最下位の確認済み得点をscoreで返します。確認済み得点が0件のみempty/null。本人の入賞内外では分岐しません。公開フラグには依存しません。

入力に他人のuser_idや任意の分類は指定できません。返却はstatus/scoreのみで名前・ID・画像・管理者メモを含めず、既存の全件取得RLSや公開ランキング認可は緩和しません。旧get_my_rank_neighborは互換用に維持。

get_event_settings、list_my_submission_history、list_public_ranking_eventsへaward_rank_limitを追加。公開候補は8フィールド、公開ランキング行は従来の6フィールドを維持。nullを0等へ変換しません。[追加SQL](../supabase/migrations/20261215010000_add_award_rank_limits.sql) / [DBテスト](../supabase/tests/award_rank_limits.sql)。32項目と既存187項目、実HTTP28項目成功。本番未適用、実ブラウザー保留。[検証記録](verification.md)。

## Discord Bot専用の登録・パスワード再生成API（v24）

管理者JWTを使うcreate-user/reset-user-passwordとは別のサーバー間APIです。本番の画面・ルートは追加しません。両APIは同じ`X-Registration-Key`を`BOT_REGISTRATION_API_KEY`と照合します。キー設定は32〜256文字の空白なし半角印字可能文字、設定不正は503、キーなし/不一致は401。service_roleや管理者のログイン情報をBotへ渡しません。両Functionはverify_jwt=falseですがハンドラーの専用キー検証が必須で、ユーザーJWT/管理者JWTは代替認証になりません。

```http
POST https://<PROJECT_REF>.supabase.co/functions/v1/register-bot-user
Content-Type: application/json
X-Registration-Key: <BOT_REGISTRATION_API_KEY>

{"userId":"123456789012345678","userName":"event-user"}
```

再生成は同じヘッダー・入力で`POST /functions/v1/reset-bot-user-password`を呼びます。

| フィールド | 入力・用途 |
| --- | --- |
| userId | Discord IDを表す空でないASCII数字の文字列。数値型不可。数値変換・小文字化等はせず成功応答へそのまま返すだけで、DB/Authメタデータ/ログへ保存しない。本人照合・紐付け・重複判定に使用しない |
| userName | アプリのログインID。trim・小文字化後、3〜32文字の半角英数字と`._-`。登録ではAuth内部メールとprofiles.user_idに使い、再生成ではprofiles.user_idで照合する |

両フィールド必須。単一JSONオブジェクトのみ、余分なpassword/role等は400。旧userIdだけの登録形式も400です。既存アカウントのログインIDを一括変更しません。同じuserIdで別のuserNameを登録でき、再生成も異なるuserIdで同じuserNameを指定できます。Bot自身がコマンド権限・本人確認・送信先を管理する必要があります。

| API/状態 | HTTP・JSON | 挙動 |
| --- | --- | --- |
| 登録成功 | 201 `{status:"created",userId,userName,password}` | role=userのAuth/profilesを作成。userNameがログインID |
| 登録済み/登録予約競合 | 409 already_exists | 既存パスワードを変更・再取得しない |
| 再生成成功 | 200 `{status:"reset",userId,userName,password}` | 指定した一般ユーザーのAuthパスワードだけ更新 |
| 再生成対象なし | 404 not_found | 新規登録しない |
| 再生成対象が管理者 | 403 forbidden | 管理者のパスワードは変更しない |
| 再生成対象の処理中/同名の別Authへの入替検出 | 409 operation_in_progress | 競合する更新をしない |
| 入力不正 | 400 invalid_request / invalid_user_id / invalid_user_name | 更新しない |
| キーなし/不一致 | 401 unauthorized | DB操作と枠消費をしない |
| 上限超過 | 429 rate_limited、Retry-After整数秒 | 更新しない |
| 設定不足/回数基盤失敗 | 503 not_configured / temporarily_unavailable | fail closed |
| 処理失敗 | 500 create_failed / reset_failed | 生成値・内部詳細を返さない |
| POST以外（OPTIONS含む） | 405 method_not_allowed、Allow: POST | 処理しない |
| 4KiB超/JSON以外 | 413 payload_too_large / 415 unsupported_media_type | Content-Lengthなしもストリームで制限 |

全応答はCache-Control:no-store、ブラウザーCORSなし。失敗応答はerrorコードだけでuserId/userName/passwordを含めません。成功のpasswordは既存generatePasswordによるランダム12文字で、英大文字・英小文字・数字を各1文字以上含みます。Authへ設定した同じ値を成功時だけ返し、再取得用には保存しません。

回数枠はキーごとに各API独立の直近60秒10回。認証後の入力不正・対象なし・権限拒否・競合・処理失敗も計上し、429自体は追加計上しません。DBの行ロックで複数インスタンスを直列化し、60秒経過分を除去して回復。片方が上限でも他方は独立です。

登録は既存の対象別5分予約とAuth一意制約・プロフィール失敗時の今回作成Authだけの削除を維持。再生成もuserNameで同じ所有者付き予約を取得し、取得後に対象UUIDとrole=userを再確認します。処理中の新API同士の競合は409、処理終了後の再送は新しい値に更新し直前の値を失効させます。再生成のバックエンド呼出しは合計60秒、解放は別の最大10秒呼出し。予約は所有者のみ解放し、異常終了は5分期限で回復します。ネットワーク失敗時は更新済みなのに応答できない可能性があります。

追加のsignOutは実装していません。ただし検証用Auth v2.192.0ではパスワード更新後、旧アクセストークンでのuser取得403・旧refresh400となりました。ログイン継続は保証せず、Auth自身の動作と区別します。回答・画像・プロフィールのログインID/ロールは再生成では変更しません。既存管理者用reset-user-passwordとの競合制御は今回変更していません。

ログは固定コードとサーバー生成requestIdのみ。キー・Discord ID・入力名・生成パスワードを出しません。[共通検証](../supabase/functions/_shared/bot.ts) / [登録](../supabase/functions/register-bot-user/handler.ts) / [再生成](../supabase/functions/reset-bot-user-password/handler.ts) / [再生成ストア](../supabase/functions/reset-bot-user-password/index.ts) / [DB](data-model.md) / [運用](operations.md#discord-bot登録apiの運用)。

v24はローカル実装済み・本番未適用。実Auth/DBのHTTP検証は[検証記録](verification.md)、実ブラウザー・ゲートウェイ・Supabase Edge Runtimeの未確認事項も同記録を参照してください。
