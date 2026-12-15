# ベースリポジトリのテスト方針

このリポジトリでは、派生機能を実装するときにも使い続ける基盤の契約を保証します。
必須テストでは、メモの文字数、設定項目・初期値、Coffee の変換結果、画面の文言などは固定しません。
サンプルを変更・削除するだけで、多数のテスト修正が発生することを避けます。

## 自動テストの範囲

| 配置 | 保証する契約 |
| --- | --- |
| `tests/lib/validation.test.ts` | 検証済みの値を処理に渡す。不正入力は副作用を起こさず拒否し、失敗を返す。検証の指定は型として必須。Standard Schema のスキーマを変換し、失敗を問題の一覧付きで返す。非同期のスキーマは拒否する |
| `tests/infrastructure/storage.test.ts` | 保存 Input と復元 Output の同時指定、異なる型での保存・復元、不正な保存形式の拒否、I/O エラーの伝達、`update` による現在の値からの更新、同時に走る `update` と `save` の直列化、同じ実行環境のロックと Web Locks の順序 |
| `tests/infrastructure/http.test.ts` | JSON の送受信、状態コード付きの HTTP エラー、通信失敗・時間切れ・中断の区別、方針に従う再試行（GET のみ・回数と時間の上限・Retry-After）、待機中の中断 |
| `tests/infrastructure/changes.test.ts` | 指定した local storage のキーの通知と購読解除。データは機能に依存しない任意の値 |
| `tests/infrastructure/messaging.test.ts` | 要求・応答の両方の検証、不正な要求で処理を実行しないこと、入力のない要求が JSON で送られても届くこと、エラーの伝達、自分宛てでないメッセージの無視、同じ拡張からの要求だけへの返信 |
| `tests/infrastructure/context-menus.test.ts` | インストール時の項目の作り直し、クリックの振り分け、失敗の通知、ID 重複の拒否 |
| `tests/infrastructure/commands.test.ts` | ショートカットの名前による振り分け、タブ情報の検証、失敗の通知、名前の重複の拒否 |
| `tests/infrastructure/alarms.test.ts` | 繰り返すアラームのインストール時・起動時の作成（同じ間隔なら作り直さない）、名前による振り分け、失敗の通知、重複と短すぎる間隔の拒否、一度だけのアラームの予約と取り消し |
| `tests/infrastructure/lifecycle.test.ts` | インストール・更新の理由の検証と全処理への受け渡し、一つの失敗で他を止めないこと、名前の重複の拒否 |
| `tests/infrastructure/badge.test.ts` | 共有のバッジの優先度による表示と切り替え、別の実行環境からの消去と再起動後の描き直し、壊れた保存値の無視、タブごとのバッジの表示と解除 |
| `tests/infrastructure/i18n.test.ts` | ロケールの選択と既定への切り替え、プレースホルダーと置換、カタログの言語タグ、未定義の文言 |
| `tests/architecture/dependencies.test.ts` | ドキュメントに書いた依存の規則を `src` の全ファイルが守っていること（features の層ごとの参照先、integrations・infrastructure・lib が機能を知らないこと、UI が UseCase・controller・gateway・storage driver・Chrome API を直接使わないこと、Solid を `src/ui` の外で使わないこと）。失敗時は規則と直し方を表示する |
| `tests/palettes/palettes.test.ts` | ビルドせずに全配色を確認する。テーマ名と色の項目、アイコンのファイル、CSS の外で使う色の形が既定の配色と揃っていること、`package.json` の配色が存在すること |
| `tests/extension/build.test.ts` | 出力された Manifest V3 の基本項目、登録画面・worker・worker が読み込むファイル・content script・アイコンの存在、全 HTML ページが参照する JS/CSS の存在、注入用の content script が import・export のない単独のファイルであること、manifest が参照する文言と全ロケールのキー・プレースホルダーの一致、manifest と `package.json` のバージョンの一致 |

拡張の構成テストは `dist/<方式>/manifest.json`（`popup`・`sidepanel`・`tab`）から対象を読み取ります。ポップアップのファイル名、
個別のサイトの権限、設定画面の有無、サンプルの名称を期待値にしません。
選んだ表示方式の起動先が登録され、ほかの方式の起動先が混ざらないことも確認します（タブ版は worker が画面を開くため、ポップアップもサイドパネルも登録しないこと）。
これは Chrome の manifest 検証全体を再実装するものではなく、主要な参照漏れを検出する確認です。

worker が `src/ui`・Solid を読み込んでいないこと、動的 import を使っていないことは、テストではなくビルドで確認します。
`vite.config.ts` の `worker-boundary` が worker から静的に読み込まれるファイルをたどり、違反があればビルドを失敗させます。
`src/content/` の content script も、`content-scripts` が同じ確認をします。
ページに注入する関数（`executeScript` の `func`）は DOM を使うため worker の出力にも含まれますが、ページ内でだけ実行されます。

API と Chrome のイベントはテスト内の代替実装を注入します。
必須テストはサンプルの `features`・`integrations`・`ui`・`content` を import しません。
内部の呼び出し回数、細かな順序、画面のスナップショットは固定しません。

## 実行

```sh
pnpm test                 # 共通基盤。dist は不要
pnpm run test:watch       # 同じテストを監視
pnpm run check            # 契約テスト → 型チェック・ビルド → 配布物確認
pnpm run check:sidepanel  # サイドパネル版のビルド・配布物を確認
pnpm run check:tab        # タブ版のビルド・配布物を確認
```

GitHub Actions でも同じ `pnpm run check` を実行し、成功した配布物を ZIP として保存します。
実行タイミングとダウンロード手順は [Actions ガイド](ci.md) を参照してください。

配布物の確認だけを実行する場合は `pnpm run build` の後に `pnpm run test:extension` を使います。
環境変数 `EXTENSION_DIR` で別の出力先を指定でき、公開用ビルドはこの仕組みで `release/<方式>/` を確認します。
サイドパネルは `pnpm run build:sidepanel` の後に `pnpm run test:extension:sidepanel`、タブ版は `pnpm run build:tab` の後に `pnpm run test:extension:tab` を使います。
既存の dist を検査するため、変更後はビルドし直してください。
`pnpm test` は `tests/extension/`・`tests/examples/`・`tests/e2e/` を除外し、派生プロジェクトで追加した通常のテストも検出します。
基本のテストは DOM を使わないため、`vite.config.ts` で Vitest の環境を `node` と明示しています。
UI コンポーネントのテストを追加する場合は、そのテストで DOM 環境を選び、必要な依存を追加してください。

<!-- @sample-begin -->
## 削除して使う参考テスト

`tests/examples/` に、メモの保存・入力拒否・モックからの取り込み、REST サービス用の取得元への差し替え、設定リセット、サイトアクセス許可の例を置いています。
内部の実装手順を固定せず、公開操作の返り値・エラー・保存結果をどう検証するかを示します。
各ファイルの冒頭にも、独自機能の開発時には参考にしたうえで削除するようコメントしています。

`pnpm run test:examples` で任意に実行できます。`pnpm test`・`test:watch`・`check` では実行しません。
ただし型チェックの対象には含め、参考コード自体の不整合は検出します。
サンプルを差し替える際は、対応する参考テストも削除してください。
全て不要なら `tests/examples/` を削除し、`package.json` の `test:examples` も削除できます。
独自機能のテストはこのディレクトリに置かず、通常のテストとして追加してください。
<!-- @sample-end -->

## 実際の拡張での E2E テスト（任意実行）

`pnpm run test:e2e` は全方式をビルドし、Playwright で Chromium に拡張として読み込んで操作します。
必須テストと CI には含めません。初回は `pnpm exec playwright install chromium` でブラウザを用意します。
インストール済みの Chromium を使う場合は `CHROMIUM_PATH` に実行ファイルを指定します。

| 配置 | 内容 |
| --- | --- |
| `tests/e2e/support/extension.ts` | 拡張の読み込み、manifest からの画面の特定、localhost のページ配信、拡張のウィンドウへのタブ追加、host permission を足した検証用コピー |
| `tests/e2e/settings.test.ts` | ベース。設定画面で保存したテーマが、開いている画面に再読み込みなしで反映されること |

<!-- @sample-begin -->
`tests/e2e/samples/` はサンプルの参考テストです。メモ・右クリックメニュー・worker での取り込み・ページ取得を確認します。
<!-- @sample-end -->

ヘッドレスの Chromium では、許可ダイアログへの応答・ネイティブの右クリックメニュー・ツールバーからの起動を操作できません。
参考テストでは、host permission を足したコピー（配布しない）や、worker 内でのクリックイベントの発火で代わりに確認しています。

<!-- @sample-begin -->
## サンプルを消しても壊れないことの確認

`pnpm run samples:verify` は、作業ツリーの複製からサンプルを削除して `check`・`check:sidepanel`・`check:tab` を実行します。
CI でも実行します。仕組みは [サンプルのガイド](samples.md) を参照してください。
<!-- @sample-end -->

## 派生プロジェクトで追加するもの

独自機能の仕様が決まったら、その機能の入力・出力・永続化結果について必要なテストを追加します。
例として `tests/features/<機能>/` に置けます。ベースのサンプルと同じ振る舞いに合わせる必要はありません。
共通基盤自体を変更した場合には、その契約テストも変更対象になります。

型チェックとビルドは実際のソース全体が対象です。サンプルを削除するときは composition、UI の起動点、
Vite の入力、manifest の参照も更新してください。参照が残っていれば失敗するのが期待する動作です。

## 実ブラウザで確認するもの

Chrome の権限付与、実ページへの注入、ポップアップの起動、拡張版 storage の通知は、
モックや配布物の存在確認だけでは保証できません。利用可能な Chrome で拡張を読み込み、主要操作を確認します。
ヘッドレスの Chromium では `activeTab` の付与や許可ダイアログへの応答を自動化できないため、実拡張の E2E テストは必須テストに含めていません。
通常ブラウザと、拡張として読み込んだ Chromium での確認内容は [拡張サンプルのガイド](extension.md#検証範囲) に記録しています。
