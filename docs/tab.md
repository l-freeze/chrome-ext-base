# タブ版

ツールバーのボタンを押すと、メモの画面をブラウザのタブとして開く方式です。
画面が広いので、長めのメモや下書きを書く用途に向きます。
メモ・REST 取得・設定・ページ取得の UseCase はポップアップ版・サイドパネル版と共有し、HTML・CSS・画面は独立しています。

## ビルドを選ぶ

| 方式 | ビルド | 確認 | Chrome に読み込むフォルダー |
| --- | --- | --- | --- |
| ポップアップ（既定） | `pnpm run build` または `pnpm run build:popup` | `pnpm run check` | `dist/popup/` |
| サイドパネル | `pnpm run build:sidepanel` | `pnpm run check:sidepanel` | `dist/sidepanel/` |
| タブ | `pnpm run build:tab` | `pnpm run check:tab` | `dist/tab/` |

配布する拡張は 3 つのうち 1 つだけを選びます。出力先が分かれているので、ほかの方式のビルドを消しません。
`public/manifest.json` を共通の元にし、Vite がタブ用の差分を出力時に適用します。
タブ版の manifest にはポップアップもサイドパネルも登録しません。ツールバーのボタンを押したときの処理は worker が受け持ちます。

画面だけなら `pnpm run dev:tab` で `/tab.html` をプレビューできます。
拡張としての監視ビルドは `pnpm run dev:extension:tab` です。変更後に拡張を再読み込みしてください。
公開用のビルドは `pnpm run release:tab` で、`release/tab/` と ZIP を作ります。

## Actions で ZIP を作る

**Actions → Extension CI → Run workflow** で、ブランチと `variant: tab` を選択します。
成功すると `chrome-extension-tab-<コミット先頭12桁>.zip` が Artifacts に保存されます。
通常の push・PR・タグと、手動実行の既定値は `popup` です。
タブ版を変更したときは、ローカルの `check:tab` または手動 Actions でも確認してください。

## 実際の Chrome で使う

1. ZIP を展開するか、`pnpm run build:tab` を実行する。
2. `chrome://extensions` のデベロッパーモードを有効にし、`manifest.json` のあるフォルダーを読み込む。
3. 拡張をツールバーに固定する。
4. 通常の HTTP(S) ページで文章を選び、ツールバーのアイコンを押す（ショートカットでも同じ）。
5. 押したタブのすぐ右に、メモの画面のタブが開く。
6. 「ページ情報を取得」を押すと、ボタンを押したときに見ていたページのタイトル・URL・選択テキストを取得する。
7. メモを書いて保存する。保存・REST サンプル・設定の操作はほかの方式と同じ役割。

メモの画面のタブでもう一度アイコンを押しても、新しいタブは開きません。
ほかのタブで押すたびに、そのタブのとなりに新しい画面が開きます。メモは画面どうしで自動的に揃います。

## 取得元のタブと権限

- `activeTab`: アイコンを押したタブだけに、一時的なアクセスを Chrome が与える。ポップアップ版と同じ仕組み。
- `scripting`: そのタブで、タイトル・URL・選択テキストを取得する関数を実行する。
- `storage`: メモ・設定を保存する。
- `contextMenus`: 選択した文章をメモに追加する右クリックメニュー。ほかの方式と共通。

worker はアイコンを押したタブの ID を、画面の URL（`tab.html?source=<タブ ID>`）に入れて開きます。
画面はそのタブを取得元にし、追加の権限（`tabs` や host permission）は要求しません。
`activeTab` のアクセスは、取得元のタブが別のページに移動するか閉じると終わります。
その後に取得すると「そのページは取得できません」と表示するので、取得したいページでアイコンを押し直します。
設定画面のリンクなど、アイコン以外から開いた画面には取得元がないため、取得ボタンは押せず、押し方を案内します。

選択テキストは取得ボタンを押した時点で読みます。選択の自動監視・自動取得はしません。
入力フォームや編集領域の選択、PDF・iframe・Chrome Web Store 等の保護ページは取得対象外です。
取得結果は表示だけで、保存・外部送信はしません。

出力フォルダーをそれぞれ読み込むと、通常は別の拡張 ID になります。その場合、メモ・設定も方式ごとに別管理です。

## ソースの配置

| 配置 | 責務 |
| --- | --- |
| `tab.html` / `ui/entrypoints/tab.tsx` | タブ版の画面の起動 |
| `ui/screens/tab/` | 専用の画面の枠（`tab.tsx`）、サンプルの部品（`note.tsx` のメモと REST サンプル、`page.tsx`・`arrivals.tsx`）、CSS |
| `ui/styles/tab.css` | ほかの方式の CSS を読まない独立した CSS 入口 |
| `tab-options.html` / `ui/entrypoints/tab-options.tsx` | 共有の設定画面にタブ版用の文言・リンクを渡す入口 |
| `ui/styles/tab-options.css` | 設定画面の CSS。ほかの方式の画面の CSS は含めない |
| `composition/tab.ts` | 設定と各機能の組み立て（`composition/notes.ts`・`page.ts`）を集める明示的 DI |
| `composition/page.ts` の `createTabPage` | 画面の URL から取得元のタブ ID を読み、そのタブを読む gateway を選ぶ（サンプル） |
| `background/tab.ts` | 共通の worker 処理の登録と、ツールバー操作で画面のタブを開く処理 |

画面の枠は、主役の部品（メモ）を `main` で、補助の部品（ページ取得・新着・REST サンプル）を子要素で受け取り、広い列と狭い列に並べます。
メモと REST サンプルは同じメモを操作するので、`createNoteSections()` で一緒に作って状態を共有します。保存や取り込みの結果は、押したボタンのそばに表示します。
幅 900px 以下では 1 列にし、メモを先に置きます。
ページ取得は画面から直接行い、worker を経由しません。worker の詳細は [service worker ガイド](worker.md) を参照してください。

## 確認済みの範囲

型チェック・ビルド・配布物の確認と、拡張として Chromium に読み込んだ e2e テストを実行しています。
e2e では、ツールバーのボタンの処理で取得元のタブのとなりに画面が開くこと、取得元からの実ページ取得
（host permission を加えた検証用コピー）、取得元がないときの案内、メモ・設定・worker の動作を確認しています。
テストからはツールバーを押せないため、ボタンの処理はクリックのイベントを直接発火して確かめています。
実際のツールバー操作で与えられる `activeTab` での取得は未検証です。

公式リファレンス: [chrome.action](https://developer.chrome.com/docs/extensions/reference/api/action)、
[activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)。
