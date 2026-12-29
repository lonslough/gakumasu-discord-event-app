# アプリケーション設計書（正本）

本書群は `gakumasu-server-event-app` の現行ソースとSQLマイグレーションを基準にした設計書です。旧要件より実装を優先し、未実装の改善案を現在の動作として扱いません。作成日：2026-10-04。稼働中のDB・本番設定は調査対象外です。

## 読み方とディレクトリ

```text
docs/
  design-index.md           索引・正本の管理ルール
  architecture.md           構成・認証・画面遷移・共通UI
  data-model.md             テーブル・制約・RLS・DBトリガー
  api.md                    RPC・Edge Functions・認証境界
  images.md                 提出画像・ページ画像・キャッシュ
  operations.md             開発環境・環境変数・CI/CD・既存テスト
  screens/
    login.md
    entry.md
    history.md
    admin-users.md
    admin-responses.md
    admin-settings.md
  verification.md           3回の実装照合記録と確認範囲
```

| 調べる内容 | 設計書 |
| --- | --- |
| 全体構成・認証・共通UI | [architecture.md](architecture.md) |
| DB・制約・権限 | [data-model.md](data-model.md) |
| API契約 | [api.md](api.md) |
| 圧縮・Storage・公開画像 | [images.md](images.md) |
| 起動・配信・品質チェック | [operations.md](operations.md) |
| 照合結果と検証の限界 | [verification.md](verification.md) |

## 全ルートと画面設計

| ルート | 対象 | 設計書 |
| --- | --- | --- |
| `/login` | 未ログイン。ログイン済みは回答入力へ | [ログイン](screens/login.md) |
| `/entry` | ログインユーザー（管理者も可） | [回答入力](screens/entry.md) |
| `/history` | ログインユーザー（管理者も本人分のみ） | [参加履歴](screens/history.md) |
| `/admin/users` | 管理者 | [ユーザー登録](screens/admin-users.md) |
| `/admin/responses` | ログインユーザー。一般は公開回のランキングのみ、管理者は全回と既存管理機能 | [ランキング（旧回答結果）](screens/admin-responses.md) |
| `/admin/settings` | 管理者 | [設定](screens/admin-settings.md) |
| `/admin/rules` | 管理者。設定画面へ転送 | [設定](screens/admin-settings.md) |
| `*` | `/entry` へ転送後、認証ガードを適用 | [共通ルーティング](architecture.md) |

モーダルは所属画面の設計書に記載します。画面を追加・削除した場合はこの表も更新します。

2026-10-20: 回答入力に本人の1つ上の順位のポイント表示と限定RPCを追加。全6画面・旧URL・未定義URLの対応は既存Routes.tsxと照合し、ルート追加・変更はありません。自動検査・ローカルDB/APIは確認済み、実ブラウザーによる描画・手動操作は保留です。[検証記録](verification.md)を参照してください。

## 開発スキルからの参照

2026-11-23: モックv7承認後に公開ランキングを実装。全6画面・所属モーダル・旧admin/rulesと未定義URLを再照合し、ランキングだけをAdminOnlyの外へ移しました。公開設定は設定画面内、別ルート・モーダルは追加していません。UIテスト130件、DB87件、実HTTP28項目、lint/build成功。ブラウザー操作の利用拒否により全画面の手動回帰・PC/スマートフォン描画は保留です。[検証記録](verification.md)を参照してください。

[gakumasu-dev](../.agents/skills/gakumasu-dev/SKILL.md) はこの索引から共通設計と対象画面を読み、データ変更時はdata-model.mdとapi.md、画像変更時はimages.mdを参照します。現在の配置はスキル内の正本設計書規約に一致します。

変更時は実装→該当画面→共通設計→索引の整合を確認し、同じ仕様を別の正本に複製しません。各文書の「実装根拠」から実ファイルへたどれます。一時仕様書・一時設計書はdocsへ混在させません。文書だけを整備する依頼では、アプリの新機能実装・デプロイを開始する必要はありません。

画面別の「照合シナリオ」はソース上の分岐確認です。ブラウザー手動テストの実施記録とは区別します。起動方法の利用者向け説明は[リポジトリREADME](../README.md)を参照してください。

## 永続化しないフロントエンドmock

main由来の独立した画面確認用mockは [mock/README.md](../mock/README.md) を参照してください。全6画面との対応・mock固有の差分・検証保留事項は [mock/DESIGN.md](../mock/DESIGN.md) にまとめています。

2026-11-23: モックv8承認後に、設定・ログイン・回答入力の画像ローディングと旧画像の一瞬の表示防止を実装。全6画面・所属モーダル・旧URL・未定義URLの対応を再照合し、ルート追加・変更はありません。Node22で全142テスト・lint・build成功。実ブラウザー接続不能のためPC/スマホ・テーマ別描画と手動回帰は保留。[画像設計](images.md)と[検証記録](verification.md)を参照してください。

2026-11-23: モックv10承認後に[参加履歴](screens/history.md)へ本人順位を追加し確認状態列を削除。非公開回でも本人順位を表示。全6画面・所属モーダル・旧/admin/rules転送・未定義URLの対応を再照合し、ルート変更なし。UI152件、DB109項目、HTTP37項目、lint/build/DB lint成功。実ブラウザー手動操作・PC/スマートフォン描画は利用拒否により保留。[検証記録](verification.md)。


2026-11-24: モックv12承認後に開催回別の可変応募部門（1〜10部門）を本体へ実装。全6画面と所属モーダル、旧/admin/rules転送、未定義URLを再照合しルート変更なし。設定に部門削除確認を追加、回答/履歴/ランキング/CSVへ名称と証明要件を反映。全173テスト・DB155項目・ローカルAPI21項目・競合6項目・lint/build/DB lint成功。実ブラウザー全画面回帰とPC/スマホ描画は接続制限により保留。[部門設定](screens/admin-settings.md) / [DB](data-model.md) / [検証記録](verification.md)。


2026-11-24 v13承認後: [回答入力](screens/entry.md)で1部門のみなら自動チェックする処理を追加。全6画面・所属モーダル・旧URL・未定義URLを再照合しルート変更なし。全178テスト・lint/build成功。DB/API変更なし、前版のDB155/API21/競合6は前版の結果として参照。PC/スマホ・両テーマの実描画と全画面手動回帰は引き続き保留。[検証記録](verification.md)。


2026-12-14: 承認済みモックv16を本体へ反映。自由選択（1〜13名）/全員対象の回答選択省略/指定なし/キャラ合同順位/全員対象時のキャラ別参加数非表示を実装。全6画面と所属モーダル、旧/admin/rules転送、未定義URLを再照合してルート変更なし。UI188件、DB187項目、HTTP24項目、競合8項目、lint/build/DB lint成功。実ブラウザー全画面手動回帰とPC/スマホ描画は保留。[設定](screens/admin-settings.md) / [回答入力](screens/entry.md) / [ランキング](screens/admin-responses.md) / [DB](data-model.md) / [検証記録](verification.md)。


2026-12-15 v17承認後: 表彰対象順位と入賞ラインを実装。全6画面・モーダル・旧URL・未定義URLをソースで再照合しルート変更なし。UI205件・DB219項目・実HTTP28項目、lint/build/DB lint成功。PC/スマホ実描画・全画面手動回帰はChrome操作拒否のため保留。 [設定](screens/admin-settings.md) / [回答入力](screens/entry.md) / [履歴](screens/history.md) / [ランキング](screens/admin-responses.md) / [検証記録](verification.md)。

2026-12-15 v18承認後: 確認状態によらない提出画像の差し替えを実装。全6画面と所属モーダル、旧/admin/rules転送・未定義URLを再照合し、ルート変更なし。回答入力・参加履歴・管理ランキングの画像/レビュー状態を更新。ログイン・ユーザー登録・設定の操作や認証境界は維持。UI188件・新規DB272項目・実HTTP61項目・lint/build/DB lint成功。実ブラウザーの手動操作・描画は保留。[画像](images.md) / [DB](data-model.md) / [検証記録](verification.md)。

2026-12-19 v21承認後: 回答入力の見出しに小さな（暫定）を追加し、本人の入賞内外によらずボーダー得点を表示。人数不足は最下位、0件は「-」。全6画面・所属モーダル・旧/admin/rules転送・未定義URLをルート/画面ソースと再照合し、変更は回答入力の表示と専用RPCのみ。認証・保存・他画面の操作に変更なし。UI205件・DB308項目・lint/build成功。実ブラウザー接続ホスト利用不能のため、PC/スマホ描画と全画面手動回帰は保留。[回答入力](screens/entry.md) / [検証記録](verification.md)。

2026-12-29 v22承認後: Discord Bot専用の登録APIを追加。新本番UI/ルートはなく全6画面と所属モーダル、旧/admin/rules/未定義URLの対応を再照合。既存ログイン/登録/再発行/設定/回答/履歴/ランキングは維持。全261テスト・DB344項目・新APIの実HTTP27項目（Deno/Edge Runtime各）・既存API9項目・lint/build/DB lint/全5Function型検査成功。PC/スマホ実描画・全画面手動回帰とゲートウェイ経由の呼出しは保留。本番未適用。[API](api.md) / [運用](operations.md#discord-bot登録apiの運用) / [ユーザー登録](screens/admin-users.md) / [検証記録](verification.md)。

2026-12-29 v23承認後: Bot登録APIをuserIdのみ入力・既存方式でパスワード生成・成功Responseに返却へ変更。全6画面/所属モーダル/旧URL/未定義URLを再照合、ルートと本番UIは変更なし。全251テスト、実Edge Runtime/Authの69項目、lint/build、隔離環境で全5Function型検査成功。実ブラウザー/ゲートウェイ確認は保留。[API](api.md) / [運用](operations.md#discord-bot登録apiの運用) / [検証](verification.md)。

2026-12-29 v24承認後: Bot登録APIをuserId/userNameへ変更し、一般ユーザー専用reset-bot-user-passwordを追加。Discord IDは保存せず、userNameをログインID/照合に使用。キー共通・各独立10回/60秒・同一対象競合409。全6画面と所属モーダル、旧/admin/rulesと未定義URLをソースから再照合し、本番UI/ルートは変更なし。全290テスト、隔離新規DB388項目、実Deno/Auth/DBのHTTP306項目、lint/build・DB lint・6Function型検査・接続設定22項目成功。実ブラウザー全画面回帰・PC/スマホ描画、Edge Runtime/ゲートウェイ経由は保留、本番未適用。[API](api.md) / [運用](operations.md#discord-bot登録apiの運用) / [検証](verification.md)。
