# daisyUI を使う UI の構成

## 採用した構成

daisyUI は CSS のコンポーネントライブラリで、ディレクトリ構成を指定しません。
`components`・`layouts`・`styles` は React などでも使われる、フレームワークに依存しない責務名です。
ここでは画面を `screens`、Chrome 拡張の起動点を `entrypoints` に分けています。
この組み合わせが唯一の標準という意味ではありません。

```text
src/ui/
├── entrypoints/
│   ├── popup.tsx                 CSS 読み込み・DI・render
│   ├── options.tsx               設定画面の起動と表示方式ごとの文言
│   └── welcome.tsx               インストール時の案内ページ（サンプル。全方式で共通）
├── screens/popup/
│   ├── popup.tsx                 画面の枠。テーマの反映と、配置された機能の部品の表示
│   ├── note.tsx / page.tsx       サンプルの部品（メモと REST、ページ取得）
│   ├── arrivals.tsx              サンプルの部品（コーヒーの新着）
│   └── popup.css                 この画面だけの調整。サンプルの部品の分は印で囲む
├── screens/options/              設定フォーム・確認ダイアログ・CSS
├── screens/welcome/              案内ページ（サンプル）。割り当て済みのショートカットの一覧
├── settings.ts                   テーマ適用と設定通知への接続（フレームワーク非依存）
├── latest.ts                     最新の値だけを書く処理（サンプルのメモの下書き保存。サンプルと一緒に削除）
├── live.ts                       購読してから読み出す共通処理（設定・メモの追従）
├── i18n.tsx                      翻訳の Context・useI18n・lang と title の設定
├── layouts/
│   ├── extension-shell.tsx       ヘッダー・コンテンツ領域・フッター
│   └── extension-shell.css       共通レイアウトの見た目
├── components/
│   ├── action-button.tsx         disabled・ローディング・aria-busy
│   ├── feedback.tsx              状態に応じたメッセージ表示
│   ├── empty-state.tsx           機能の部品がないときの表示
│   └── feedback.css              状態表示の見た目
└── styles/
    └── app.css                   CSS エントリーと Tailwind / daisyUI 登録（テーマは #palette/theme.css）

src/palettes/                     配色。package.json の palette で選んだ一つだけをビルドする
├── palette.ts                    CSS 以外で使う色の型（ページ上の通知・バッジ）
├── purple/                       既定の配色
│   ├── theme.css                 ライト／ダークのデザイントークン（notebook / notebook-dark）
│   ├── colors.ts                 ページ上の通知・バッジの色
│   └── icons/                    この配色のアイコン
└── coffee/                       コーヒー系の配色（同じ構成）
```

`index.html` は拡張のエントリー HTML としてリポジトリ直下に残し、
`src/ui/entrypoints/popup.tsx` を読み込みます。ビルド結果は `dist/popup/index.html` です。
`options.html` は設定画面のエントリーで、ポップアップと一緒にビルドします。
ポップアップは高さ 600 px を上限とし、取得結果や開いた REST サンプルはスクロールできます。
幅は `html.popup-document` に 384 CSS px を指定します。Chrome が内容からポップアップの幅を
決めるため、`body` を `max-width: 100vw` で初期の狭い viewport に制限しないでください。
ポップアップのヘッダーは小さくまとめ、操作部は折り返し可能にし、ボタンは文字に応じて高さが伸びます。
設定画面は通常のタブとして幅を可変にします。
新しい画面を作るときは `screens/<画面名>/` を追加し、必要なら entrypoint と Vite の入力を追加します。
既存の画面に機能を足すときは、`screens/<画面名>/<機能>.tsx` に部品を作り、起動点で画面の枠の子として配置します。
画面の枠は部品の中身を知らず、部品が一つもなければ空の表示を出します。
画面内でしか使わない UI を、無理に共有 components へ移す必要はありません。

## 依存方向

entrypoint は composition から検証付き controller を受け取り、レイアウトと画面を組み立てます。
画面は `features/notes/ports.ts` の `NoteActions` に依存し、
注入された検証付き操作を通して保存・読み出し・API 取得を実行します。
controller の具体型や UseCase・gateway は参照しません。
共有部品は表示だけを担当し、UseCase・fetch・Chrome Storage を呼びません。
ボタンやキーボードの入力は画面で受け、取り出した値を操作別の controller に渡します。
`controllers/load.ts`・`save.ts`・`import.ts` がそれぞれ入力を検証してから対応する UseCase を呼びます。

## SolidJS の使い方

画面・レイアウト・部品は SolidJS 2.0 のコンポーネントです。entrypoint が composition の結果を
props で画面へ渡し、`@solidjs/web` の `render()` が返す破棄関数を `pagehide` で呼びます。
表示状態は `createSignal` で持ち、ボタンの disabled や表示の切り替えは signal から導きます。
購読や初回の読み込みは `onSettled` の中で始め、解除する関数を返します。
非同期処理の結果は破棄後や古い要求なら反映しません。

Solid 2.0 の書き方の決まりです。

- import は `solid-js`（signal・制御フロー・context）と `@solidjs/web`（`render`・`JSX` 型）に分かれます。
  tsconfig の `jsxImportSource` も `@solidjs/web` です。
- setter で書いた値は次の flush まで読み返せません。同じ処理の中で書いた直後の値が必要なら、書いた値そのものを使います。
- コンポーネント本体や memo の中で signal に書き込まず、イベントハンドラー・`onSettled`・非同期処理の続きで書きます。
- 非同期に読む値は `createMemo` に Promise を返させ、`<Loading>` で待ち、失敗は `<Errored>` で表示します（`welcome.tsx`）。
- context は `<Context value={...}>` がそのまま provider です。provider がないと `useContext` が例外を投げます。
- HTML の属性名は小文字で書きます（`maxlength`、`tabindex`）。真偽値は属性の有無になるため、
  `aria-busy` などの `"true"`/`"false"` を取る属性は文字列で渡します。
- 状態で変わるクラスは `class` の配列・オブジェクト形式で書きます。

Solid は `src/ui` の中だけで使います。features・composition・infrastructure は Solid を import しません。
`settings.ts` のテーマ適用と設定通知の接続も、フレームワークに依存しない関数のままです。
メモや API・ページ由来の内容は JSX のテキストや `value` で表示し、`innerHTML` は使いません。

画面の文言は直接書かず、`useI18n()` の `t("キー")` で `public/_locales` から参照します。
起動点が翻訳を読み込んでから描画します。数値は `language` を使う `Intl.NumberFormat` で書式を揃えます。
文言の追加方法は [多言語化ガイド](i18n.md) を参照してください。
外部入力を HTML 文字列に連結しないでください。

## daisyUI と Tailwind の使い分け

- `card`、`btn`、`badge`、`textarea`、`alert`、`loading`、`kbd` は daisyUI の基本部品。
- `size-4`、`hidden`、`text-primary` などの小さな調整は Tailwind のユーティリティ。
- 画面の寸法や独自の見た目は、各画面・レイアウト・部品に併置した CSS。

Tailwind 4 の `@tailwindcss/vite` を Vite プラグインとして登録しています。
`styles/app.css` で `tailwindcss` を import し、`daisyui` とカスタムテーマを登録します。
この構成では JS の `tailwind.config.js` や PostCSS 設定は不要です。

独自スタイルは `@layer utilities` に置き、同じ utilities 層内でネストされた
daisyUI のスタイルより優先されるようにします。`!important` による上書きは行いません。
CSS の検出範囲は `@source "../"` で `src/ui` に限定しています。
状態ごとのクラス名は `feedback.tsx` のように完全な文字列で記載し、
`"alert-" + state` のような実行時の連結で CSS の生成漏れを起こさないようにします。

## 配色を選ぶ

配色はアプリの作成者が決めるもので、利用者は選びません。`package.json` の `palette` に、`src/palettes/` のフォルダー名を書きます。

```json
"palette": "coffee"
```

- 省略したときは `purple`（既定）です。存在しない名前はビルドを止めます。
- ビルドに含まれるのは選んだ配色の `theme.css`・`colors.ts`・`icons/` だけで、他の配色は配布物に入りません。
  `vite.config.ts` が `#palette` をそのフォルダーに向けます。画面の CSS・worker・content script は `#palette/...` から読み込みます。
- 配布物のテストが、選んだ配色の色とアイコンだけが出力されていることを確認します。
- 型チェックは既定の配色（`tsconfig.json` の `paths`）で行います。各配色の `colors.ts` は `satisfies PaletteColors` で同じ形を保証します。
- ライト／ダーク／端末に合わせるの切り替えは、どの配色でも設定画面に残ります。

### 配色を追加する

1. `src/palettes/purple/` を複製し、フォルダー名を配色の名前にします。
2. `theme.css` の色を変えます。テーマ名（`notebook`・`notebook-dark`）とトークンの名前は変えません。設定の切り替えが名前で指定するためです。
3. `colors.ts` を `theme.css` に合わせます（ページ上の通知は拡張の CSS を読めないため、色を別に持ちます）。
4. `icons/` をその配色のアイコンにします（[アイコンの差し替え](icons.md)）。
5. `package.json` の `palette` を変えて `pnpm run check`・`pnpm run check:sidepanel`・`pnpm run check:tab` を実行し、両テーマで見た目を確認します。

## テーマを変更する

選んだ配色の `theme.css` に `notebook` と `notebook-dark` の 2 テーマを定義しています。
設定の初期値は「端末に合わせる」で `prefers-color-scheme` に追従します。
保存した設定が light / dark の場合は `data-theme` で指定テーマを適用します。
ブランド色は `--color-primary` と `--color-primary-content`、
カードや背景は `--color-base-*`、角丸は `--radius-*` を変更します。
独自の紙・コーヒーカードの色は `--ui-paper` と `--ui-coffee*`、影の色は `--ui-shadow`（ロゴの影は `--ui-mark-shadow`）です。
影の色はダークでも暗い色にします。ライトの `--ui-mark-shadow` は `--color-primary` と同じ色にしているので、ブランド色を変えたら合わせて変えます。`--color-neutral` はダークで明るい色になるため、影に混ぜると暗い背景の上で明るい靄になります。

特定のテーマを固定して確認する場合は HTML に `data-theme="notebook"` または
`data-theme="notebook-dark"` を設定できます。属性がないときに OS の設定へ追従します。
色を変更したら両テーマで文字・フォーカス・エラー表示のコントラストを確認してください。

## 状態とアクセシビリティ

保存・取得中は両方の操作ボタンを無効化し、操作中のボタンにスピナーと `aria-busy` を付けます。
メモ欄は無効にしません。保存中に入力した文字は失われず、保存後も未保存の変更として残ります。保存中は進行の表示を保ち、終わると「保存したが、その後の入力は未保存」と知らせます。
画面を開くと、メモの読み込み後にメモ欄の末尾へカーソルを置きます（読み込み中に利用者がクリックやキー操作をしていたら動かしません）。
文字数の上限（`MAX_NOTE_LENGTH`）に達した入力は、入らない理由を状態メッセージで示し、文字数の表示を注意の色にします。
状態メッセージは `role="status"` / `aria-live="polite"` で通知し、色だけで成否を表しません。
文字数は読み上げが連続しないよう `aria-live="off"` にしています。
装飾 SVG は `aria-hidden`、入力には label と説明、キーボードにはフォーカス表示を用意しています。
`Ctrl + Enter` / `⌘ + Enter` は通常の submit と同じ経路を通します。IME 変換中には実行しません。

## 確認と参考資料

`pnpm run check` で既存の I/O 契約テスト・型チェック・CSS を含むビルドを確認できます。
見た目はライト／ダーク、未保存・保存中・成功・失敗、狭い幅で確認します。
初期幅が 202 CSS px のプレビューでも文書幅が 384 px になることを確認します。
さらに文書幅を検証用に 202 / 320 / 384 px に変更し、DPR 1 / 2 と基準文字サイズ 16 / 24 / 32 px で
横にはみ出さず操作できることを確認します。これは Chrome 本体のズーム設定や拡張 popup の実測とは区別します。
拡張の権限や API の実通信は Chrome にビルド済み `dist/popup/`・`dist/sidepanel/`・`dist/tab/` のいずれかを読み込んで確認してください。

- [daisyUI の Vite 導入手順](https://daisyui.com/docs/install/vite/)
- [daisyUI のテーマ](https://daisyui.com/docs/themes/)
- [Tailwind CSS の Vite 導入手順](https://tailwindcss.com/docs/installation/using-vite)

これらは導入とテーマの仕様の参照先です。このプロジェクトのフォルダー構成を公式標準として示すものではありません。

## 設定の変更を反映する

`ui/settings.ts` が初期値と変更通知を扱い、各画面に検証済みの設定を渡します。
ポップアップの未保存メモと、設定画面の未保存フォームは通知で上書きしません。
メモ自体も `NoteChanges` で購読し、別の画面や右クリックメニューで保存された内容を表示に反映します。
編集中の下書きがあるときは保持し、別の画面で更新されたことを知らせます。購読と初期読み出しの順序は `ui/live.ts` が揃えます。
保存していない下書きは入力のたびに `keepDraft` で保存し（書き込み中に次の入力があれば最新の値だけを続けて書く `ui/latest.ts`）、画面を閉じても次に開いたときに戻します。
保存済みのメモが下書きの後に変わっていたら、戻したことと、保存すると上書きすることを知らせます。保存済みと同じ内容になると下書きは消えます。下書きを書くのはその画面での入力と保存だけで、ほかの場所で保存されたメモを受け取っても、別の画面の下書きは消しません。
未保存の変更がある間は保存ボタンの前に「保存済みに戻す」を出します。編集コマンドで置き換えるので、`Ctrl + Z` / `⌘ + Z` で下書きに戻せます。取り消しで下書きに戻ったときは、下書きを書き始めたときの保存済みのメモも戻すので、上書きの注意も戻ります。
取り込み中に入力した分は、取り込む前のメモに書いた下書きとして残すので、保存すると取り込んだ内容を上書きすることを、開き直しても知らせます。
保存・取り込み中もメモ欄は編集できるので、`aria-busy` はフォームではなく実行中のボタンに付けます。
ポップアップは幅が狭いので、ボタンの表示を「戻す」と短くし、読み上げ名とツールチップは「保存済みに戻す」のままにしています。
メモ全体を置き換える REST サンプルの取り込みは、未保存の下書きがある間は止め、理由をボタンのそばに示します。
リセット確認は native `dialog` と daisyUI の modal を使い、キャンセル・Escape では保存しません。
確認ボタンからのみ `{ confirmed: true }` を検証付き reset 操作へ渡します。
プレビューで別ページへの反映を確かめる手順は [拡張サンプルのガイド](extension.md) を参照してください。

## サイドパネルの独立した画面

`sidepanel.html` → `ui/entrypoints/sidepanel.tsx` → `ui/screens/sidepanel/` の専用経路です。
CSS は `ui/styles/sidepanel.css` を入口とし、ポップアップの HTML・CSS・画面処理を import しません。
幅は可変、縦はドキュメント全体をスクロールし、ポップアップの固定幅・高さ上限を適用しません。
共有するのはテーマ、設定通知ヘルパー、各機能の型と port です。

設定画面のコンポーネントは共有しますが、サイドパネル版は `sidepanel-options.html` と専用起動点・CSS を持ちます。
表示確認リンクと説明は `OptionsVariant` の props として起動点から渡し、ポップアップ版の設定画面には影響させません。
権限処理とビルド方法は [サイドパネルガイド](sidepanel.md) を参照してください。

## タブ版の独立した画面

`tab.html` → `ui/entrypoints/tab.tsx` → `ui/screens/tab/` の専用経路です。
CSS は `ui/styles/tab.css` を入口とし、ほかの方式の HTML・CSS・画面処理を import しません。
画面の枠（`tab.tsx`）は、主役の部品を `main` で、補助の部品を子要素で受け取り、広い列と幅 340px の列に並べます。
画面の最大幅は 1040px で、メモの 1 行が英字で約 75 文字に収まります。
幅 900px 以下では 1 列にし、主役の部品を先に置きます。1 列のときも幅は約 620px までに抑えます。どちらかしかないときは 1 列で表示します。

設定画面のコンポーネントは共有しますが、タブ版は `tab-options.html` と専用起動点・CSS を持ちます。
開き方と取得元のタブの扱いは [タブ版ガイド](tab.md) を参照してください。
