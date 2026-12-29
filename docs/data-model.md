# データモデル・DB制御

[索引](design-index.md) / [API](api.md) / [画像](images.md)

以下は全マイグレーション適用後の定義です。DB接続による本番スキーマ照合は実施していません。UUID主キーとtimestamptzを使用し、主要テーブルのupdated_atは更新前トリガーでnow()へ更新します。

## テーブル

### profiles

| カラム | 型・制約・意味 |
| --- | --- |
| id | UUID PK。auth.users.idを参照、Auth削除時cascade |
| user_id | text、必須・一意、3〜32文字、小文字英数字と `. _ -` |
| role | text、user / admin、既定user |
| created_at / updated_at | timestamptz、必須、既定now() |

入力時はtrim・小文字化。ピリオドは先頭・末尾・連続も可。パスワードはこのテーブルに保存しません。

### event_editions

| カラム | 型・制約・意味 |
| --- | --- |
| id | UUID PK、gen_random_uuid() |
| name | text、trim後1〜100文字 |
| rules_description | text、既定空、最大10,000文字 |
| submission_start_at / submission_end_at | nullable timestamptz、両方あるときstart < end |
| character_selection_mode | 必須text、pair/free。既定pairで旧回の動作を維持 |
| character_options | 必須jsonb配列、異なる名簿ID。pairは2名、freeは1〜13名 |
| is_active | boolean、既定false、true行は部分一意indexで最大1行 |
| division_settings | 必須jsonb。部門ID→name/description/eligibility/requiresProof/order。1〜10部門。詳細は後述 |
| ranking_published | 必須boolean、既定false。一般向けランキング公開。既存回も追加migrationで非公開となり、管理者が明示保存した回だけ公開 |
| award_rank_limit | nullable integer、既定3、nullまたは1〜100。開催回共通の表彰対象上位N位 |
| page_images_path | nullable text、値があるなら `id/page-images.zip` に一致 |
| created_at / updated_at | 必須timestamptz、既定now() |
| updated_by | nullable UUID、profiles参照 |

キャラクター項目のアプリ型は `{id,name,shortName,enabled}`。DBトリガーは配列の長さ・IDの重複・許可IDを検査し、name/shortName/enabledの完全なJSONスキーマ検証ではありません。13名のIDはsaki、temari、kotone、mao、lilja、china、sumika、hiro、rinami、ume、misuzu、sena、tsubame。

初期移行は旧event_settingsから「第1回」を作成し、既存回答をその開催回へ関連付けます。管理画面に開催回削除操作はありません。

### submissions

| カラム | 型・制約・意味 |
| --- | --- |
| id | UUID PK、gen_random_uuid() |
| event_id | 必須UUID、event_editions参照 |
| user_id | 必須UUID、profiles参照、プロフィール削除時cascade |
| discord_username / producer_name | 必須text、それぞれ1〜100文字。アプリ保存時trim |
| category | 必須text、開催回キャラIDまたは全員対象時の__unspecified__（指定なし） |
| entry_division | text、開催回のdivision_settingsに存在するID。既定openは旧互換用、登録後変更禁止 |
| score_image_path | nullable text、本人UUIDの `/score/` 配下 |
| deck_image_path | nullable text、本人UUIDの `/deck/` 配下、旧形式専用 |
| beginner_proof_image_path | nullable text、本人UUIDの `/beginner-proof/` 配下 |
| login_days_proof_image_path | nullable text、本人UUIDの `/login-days-proof/` 配下 |
| created_at / updated_at | 必須timestamptz、既定now() |

一意キーは `(event_id,user_id)`。選択部門のrequiresProof=trueの場合は2種類の証明画像パスが必須。旧固定3ID CHECKとbeginner_evidence_requiredは2026-11-24の追加migrationで動的所属・証明検証トリガーへ置き換えました。既存行は書き換えず、新規・更新時に検証します。画像パスはStorageオブジェクトへの外部キーではなく文字列制約です。

### submission_reviews

| カラム | 型・制約・意味 |
| --- | --- |
| submission_id | UUID PK、submissions参照、回答削除時cascade |
| confirmed_score | nullable bigint、0以上 |
| verification_status | pending / verified / invalid、既定pending |
| admin_note | 必須text、既定空、最大1,000文字 |
| verified_at / verified_by | nullable timestamptz / profiles参照UUID |
| updated_at | 必須timestamptz、既定now() |

レビュー行がない回答はUIで未確認扱いです。DBはverifiedに評価値必須という制約を設けていません。UIのランキングもverifiedかつscore非nullを別条件として判定します。

### event_settings（旧設定）

booleanのid=trueを主キーとする単一行。rules_description、updated_at、updated_by、開始・終了日時、character_optionsを保持します。テーブルと読取・管理者更新ポリシーは残っていますが、現行画面とget_event_settingsはevent_editionsを使用します。

## 回答に関するDBトリガー

| 処理 | タイミングと挙動 |
| --- | --- |
| a_validate_submission_division | INSERT/UPDATE前、開催回をロックし、部門の存在とrequiresProofに応じた証明2点を検証 |
| prevent_entry_division_change | entry_division更新前、値が変われば例外 |
| reject_submission_outside_period | INSERT/UPDATE前、対象event_idが非activeまたは期間外なら例外 |
| validate_submission_character | 全INSERT/UPDATE前に開催回をロック。全員freeなら指定なしへ正規化、他は対象検証。指定なし以外の旧値を同じ回で維持する更新は互換保持 |
| reset_submission_review_on_submission_change | category/score/deckに実差分のあるUPDATE後、score・確認日時・確認者をnull、状態をpending。メモは保持 |

初心者証明だけの差分や名前だけの差分はレビューリセット対象外です。提出画像はpending/verified/invalidおよびレビュー未作成のすべてで変更できます。確認済み・無効の回答でもcategory/score/deckに実差分があれば、上記トリガーが得点・確認日時・確認者を消去してpendingへ戻し、管理者メモを保持します。画像変更を拒否していたトリガーと専用関数は[画像差し替え許可SQL](../supabase/migrations/20261215020000_allow_reviewed_submission_image_changes.sql)で削除しました。本人制限・期間判定・応募部門固定・必須証明・画像パスの所有者制約は維持します。

## RLSとSQL権限

| 対象 | SELECT | INSERT / UPDATE | DELETE |
| --- | --- | --- | --- |
| profiles | 本人またはadmin | 一般クライアント向けポリシーなし。作成はFunction | UIなし |
| submissions | 本人またはadmin | 本人分のみ、DB制約・トリガーも適用 | UI・許可ポリシーなし |
| submission_reviews | admin | admin | UI・許可ポリシーなし |
| event_editions | authenticated全員 | admin | UI・許可ポリシーなし |
| event_settings | authenticated全員 | UPDATEはadmin | UIなし |

anonから主要テーブルへの権限を取り消します。is_adminはprofiles.roleを確認するsecurity definer関数。管理RPCはadmin判定を内部で行います。service_roleへのprofiles SELECT/INSERT付与はユーザー作成用の追加migrationにあります。Storageの最終ポリシーは[画像設計](images.md)を参照。

参加履歴の[追加RPC](../supabase/migrations/20261006000000_add_submission_history.sql)は本人の回答に限定して確認状態・確認済み得点を公開します。submission_reviewsのSELECTポリシーはadmin限定のまま維持し、一般ユーザーへ管理メモを公開しません。未確認・無効の得点はRPCでnullへ変換します。追加テーブルや過去データの書き換えはありません。

回答入力の[ポイントRPC](../supabase/migrations/20261020000000_add_entry_rank_neighbor.sql)は新規テーブルを作らず、認証済み本人の保存済み回答を基準に同じ開催回・キャラクター・応募部門の確認済み得点から直前の1人の得点だけを返します。受付中のactive回に限定し、本人に順位がない場合や期間外の得点は返しません。SECURITY DEFINERで内部集計しますが、既存のsubmissions・submission_reviewsのRLSは変更せず、他人の回答や管理メモへの直接SELECTは引き続き拒否します。実行権限はauthenticatedのみ、auth.uid()が空の場合も拒否します。データ移行・既存回答の書き換えはありません。

## 現行挙動の注意点

公開ランキングの[追加migration](../supabase/migrations/20261123000000_add_public_rankings.sql)はevent_editionsにranking_publishedを追加し、認証必須・公開条件付きの2RPCを提供します。受付期間・is_activeは公開条件に含めません。管理者の既存UPDATEポリシーを使い、一般ユーザーは公開フラグを更新できません。submissions、submission_reviews、profiles、Storageの既存権限は維持し、回答ID・Auth ID・管理者メモ・画像パス等を一般用レスポンスに含めません。[公開ランキングDBテスト](../supabase/tests/public_rankings.sql)で38項目と既存DBテスト49項目をローカル検証済み。本番への適用は未実施です。

- list_user_summariesは全開催回の回答をuser_idのみで結合するため複数行になり、結合後100行に制限されます。
- キャラクター変更後も既存回答のcategoryは自動移行しません。同じcategoryの再保存は検査が早期returnします。
- set_active_eventはauthenticatedに実行権限があり、内部adminチェックがあります。最終migrationにローカル環境だけへ限定する条件はありません。
- 管理者でも通常のsubmissions更新ポリシーは本人分のみです。他人の回答内容を直接編集する管理UIはなく、管理操作は別テーブルのレビューです。

## 実装根拠

[初期スキーマ](../supabase/migrations/20260724000000_initial_schema.sql)、[応募部門](../supabase/migrations/20260725000000_add_entry_divisions.sql)、[初心者証明](../supabase/migrations/20260726020000_add_login_days_evidence.sql)、[旧設定](../supabase/migrations/20260726040000_add_event_rules.sql)、[レビューリセット](../supabase/migrations/20260727000000_reset_review_on_submission_change.sql)、[service_role付与](../supabase/migrations/20260728000000_grant_profiles_to_service_role.sql)、[応募期間](../supabase/migrations/20260815000000_add_submission_period.sql)、[キャラクター制約](../supabase/migrations/20260815010000_add_character_options.sql)、[画像保護](../supabase/migrations/20260816000000_protect_reviewed_submission_images.sql)、[開催回](../supabase/migrations/20260816010000_add_event_editions.sql)、[期間判定の委譲](../supabase/migrations/20260816020000_route_period_check_to_active_event.sql)、[開催回トリガー](../supabase/migrations/20260816030000_validate_event_edition_characters.sql)、[ページ画像](../supabase/migrations/20260816040000_add_event_page_images.sql)、[最終実行権限](../supabase/migrations/20260816050000_allow_admin_local_event_activation.sql)。

## 参加履歴順位の追加（2026-11-23）

[新規migration](../supabase/migrations/20261123010000_add_submission_history_ranks.sql)で本人履歴RPCを更新。テーブル・RLS・既存データは変更せず、確認済み得点を開催回/キャラクター/応募部門で順位付けして本人のrankだけを追加します。非公開回の本人順位も返しますが、他人の回答・管理メモの権限は広げません。詳細は[API](api.md)・[参加履歴](screens/history.md)。履歴DB35項目と既存回帰74項目がローカルで成功。ローカルに追加migrationのみ適用済み、本番への適用は未実施です。


## 可変応募部門のDB制御（2026-11-24）

[新規migration](../supabase/migrations/20261124000000_add_configurable_divisions.sql)はevent_editions.division_settingsを追加。既存回は現行3部門と既存ID、初心者のみ証明必須を既定値として付与。既存回答は更新しません。

validate_event_divisionsは1〜10部門、ID長1〜64、名称必須50文字、補足200文字、条件500文字、booleanのrequiresProof、0〜件数−1で重複しないorderを検査。文字列をJavaScript trimと同じ空白集合で前後除去し、名称重複を拒否します。文字数はUnicodeコードポイント。保存値は既定の5項目へ正規化します。

UPDATEは開催回の行ロックを保持した状態で、回答がある部門の削除・requiresProof変更を拒否。応募のa_validate_submission_divisionも同じ開催回行をFOR NO KEY UPDATEでロックするため、同時の最初の応募と設定変更を直列化します。回答が先なら削除/証明変更を拒否、削除が先なら応募を拒否。氏名や文言は編集可能です。

内部検証関数・trim補助関数はauthenticated/anon/publicから実行権限を除外。管理者限定get_event_division_usageは部門ごとの件数だけを返します。既存RLSとStorageポリシーは維持。[DBテスト](../supabase/tests/divisions.sql)46項目と既存109項目、ローカル独立トランザクションによる競合6項目が成功。本番適用は未実施です。


## キャラクターモードと回答保護（2026-12-14）
[追加migration](../supabase/migrations/20261214000000_add_character_selection_modes.sql)でmodeを既定pairとして追加。既存回答/設定を書換えず、categoryのNOT NULLを維持し指定なしに専用IDを使用します。設定トリガーvalidate_edition_character_selectionは配列/ID型・許可ID・重複・人数を検査。旧event_settingsの2名制限はそのままです。
回答がある実キャラの対象除外は拒否（レビュー状態によらず）。指定なしは実キャラを固定しないため対象限定への変更可。回答保存と設定変更は同じevent_editions行ロックを使用し、先に回答が確定すれば除外拒否、設定が先なら新対象を検証します。全員対象の再送信で旧キャラが指定なしになる場合も、AFTER UPDATEのレビューリセットで未確認へ戻します。
get_event_character_usageはadminの認証を内部確認して名簿ID別件数だけを返す。内部ヘルパーcharacter_roster_ids/all_event_characters/character_rank_eligibleとトリガー関数の一般実行権限はありません。既存テーブル/Storage RLSを維持します。
[DB検査](../supabase/tests/character_selection.sql)32項目、既存155項目、独立接続での競合8項目を確認。ローカルDBに追加分適用済み、本番適用は未実施。[検証記録](verification.md)。

## 表彰対象順位（2026-12-15）
[追加SQL](../supabase/migrations/20261215010000_add_award_rank_limits.sql)でaward_rank_limitを追加。既存回は3、nullは未設定。CHECKで1〜100に制限し、既存の管理者INSERT/UPDATE RLSを維持。submissionsやレビューを変更・再集計保存しません。Nは取得時の現在設定を使用し、参加履歴も更新後のNへ追従します。一般のUPDATEは0行、未認証のRPCは拒否をDB/実HTTPで確認。[API](api.md)。ローカル適用済み、本番未適用。

## 入賞ラインの人数不足時の得点（2026-12-19、v21承認後）
[追加migration](../supabase/migrations/20261219000000_award_line_fallback_score.sql)でget_my_award_lineだけを置換。集計対象は確認済み・得点非nullの同じ分類、本人回答/期間/認証条件は従来どおりです。得点降順・更新日時昇順の順位がN以下の最後の行を返すことで、N件以上ならN位、1〜N-1件なら最下位、0件ならempty/nullになります。テーブル・RLS・Storage・他のランキングRPCは変更しません。本番への適用は未実施。

## Bot登録の内部制御（2026-12-29、v22）
[新migration](../supabase/migrations/20261229000000_bot_registration_limit.sql)でbot_registration_privateスキーマにbot_registration_limits（key_id PK、attempts timestamptz配列、updated_at）とreservations（user_id PK、owner UUID、expires_at）を追加。いずれもRLS有効、PUBLIC/anon/authenticated/service_roleに直接操作権限なし。専用SECURITY DEFINER関数（search_path空）consume_bot_registration_limit、reserve_bot_registration、release_bot_registrationだけをservice_roleへ許可。一般・管理者のユーザーJWTから実行不可。
同一キーの行ロックと直近60秒時刻の絞込みで最大10回。拒否は時刻を増やさず残り秒数を返し、古いキーはSKIP LOCKEDで掃除。同一user_idは5分の所有者付きリースを取得・解放し、Auth/プロフィールHTTP間の同一ID競合を抑止。実キー・パスワードは保存しません。profilesと既存Auth/StorageのRLSは変更せず、新規プロフィールは一般ユーザー固定です。[API](api.md) / [専用DBテスト](../supabase/tests/bot_registration_limit.sql)。

## Bot再生成の独立回数制限（v24）
[追加migration](../supabase/migrations/20261229010000_bot_password_reset_limit.sql)は同じprivateスキーマへbot_password_reset_limits（key_id PK、attempts、updated_at）とconsume_bot_password_reset_limit(text)を追加します。登録と同じキーでも行/テーブルが別で、各直近60秒10回を独立に判定。SECURITY DEFINER・search_path空、service_roleだけ実行可、テーブルはRLS有効・全クライアントに直接操作権限なし。既存migrationは改変しません。

登録/再生成の予約には既存reservationsを共用。ここでuser_idは正規化したログインID（APIのuserName）です。Discord IDは新カラム・Authメタデータ・予約・ログに保存しません。profiles.user_idの意味と既存データ/回答/画像/ロール/RLSは維持。再生成は対象検索と予約後の再検索でrole=userと同じAuth UUIDを確認し、Authパスワードだけを更新します。

[専用DBテスト](../supabase/tests/bot_password_reset_limit.sql)44項目と既存344項目が隔離した新規DBで成功、DB lint成功。本番未適用、元のローカルDBも変更していません。[API](api.md) / [検証](verification.md)。
