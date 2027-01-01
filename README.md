# ParadoX Hub

ParadoX を中心とした生態系の溜まり場です。派生ブラウザ、拡張機能、ウィジェット、言語ファイル、テーマ・ユーザーCSS、同期サーバーが集まる場所です。

## 本体から入れる（拡張機能）

ParadoX の「…」→「拡張機能」を開くと、下に ParadoX Hub の一覧が出ます。
「入れる」を押すと zip をダウンロードして SHA-256 を照合し、
権限・対象サイトの確認画面が出ます。確認して「追加する」を押すまで有効になりません。
新しいバージョンが掲載されると同じ場所に「更新」と出ます。

本体が取得するのはこのリポジトリから生成される `registry.json` です
（既定: `https://paradox-browser.github.io/ParadoX-Hub/registry.json`。
高度な設定で差し替え可能）。

## 掲載カテゴリ

- **派生ブラウザ**（`registry/derivatives/`）— 作者の配布先へのリンク掲載。バイナリは預かりません。`parent` に親ブラウザの id を書くと、サイトでは血統ツリーとして系譜表示されます（本家 ParadoX は `parent: null`）
- **拡張機能**（`registry/extensions/` + `files/`）— zip 投稿 → 審査 → 掲載。本体から直接入れられます
- **ウィジェット**（`registry/widgets/` + `files/`）— ホーム画面のタイルとして置けるウィジェットの置き場です。定義は宣言的なJSONのみで、任意コードは実行されません（下記）
- **言語ファイル**（`registry/languages/`）— JSON 形式（Pararel 共通）。実体はコミュニティ言語パック庫で配布し、ここには一覧を置きます
- **テーマ・ユーザーCSS**（`registry/themes/`）— CSS とプレビュー画像
- **同期サーバー**（`registry/sync-servers/`）— 使える同期サーバーのリストです。第三者もサーバーを作ることができます。同期データは端末側で暗号化してから送るため、運営者が中身を読むことはできません

掲載は「審査済み（verified）」と「リンクのみ・自己責任（community）」の2段階です。

## カード表示と概要・写真（summary / icon / screenshots）

トップページと本体の一覧では、掲載物はカードで表示されます。
カードの表面には写真・名前（大きな文字）・概要（小さな文字）だけが出て、
カードを押すと詳細（説明全文・作者・バージョン・対応OS・監査状態・
審査区分・権限・通信申告・ライセンス・ダウンロード／ソースへのリンク・
スクリーンショット）が開きます。ページ上部の検索欄では、
名前・概要・説明・作者で全分類を絞り込めます。

レジストリのエントリには、次の任意フィールドを書けます。

- `summary`: カードに出す短い概要です（200文字以内、1文が目安です）。
  省略した場合は `description` が概要として使われます。
  `description` は詳細の説明全文としてそのまま残してください
- `icon`: カードの写真／アイコン画像の https URL です。
  Hub リポジトリ内に置く場合は `files/icons/<id>.png` に置き、
  `https://raw.githubusercontent.com/ParadoX-Browser/ParadoX-Hub/main/files/icons/<id>.png`
  と書いてください（実ファイルの存在が検証で照合されます）。
  省略した場合は名前の頭文字がプレースホルダとして表示されます
- `screenshots`: 詳細に表示するスクリーンショットの https URL の配列です。
  Hub リポジトリ内に置く場合は `icon` と同じく `files/` 以下に置き、
  raw URL で書いてください

Issue テンプレートから投稿する場合は、「概要（summary）」欄に概要を書き、
写真／アイコン画像とスクリーンショットを Issue に添付してください。
審査の際に運営が `files/icons/` 等へ配置してレジストリへ反映します。

## 対応OSと監査状態

拡張機能とウィジェットは、投稿者が対応OS（`platforms`:
`windows` / `linux` / `macos` / `android` / `ios`）を決めて書いてください。
本体は、自分のOSが含まれていないものを「この端末では未対応」と表示し、
インストール／追加しません。対応OSにAndroidを含むものが優先表示されます。

各掲載物には運営の監査状態（`audit`）が付きます。

- `audit: "verified"`（監査済み）: 運営が中身を確認し、安全だと判断したもの。
  本体からはそのままダウンロードできます
- `audit: "unverified"`（未監査）: まだ監査を受けていないもの。
  本体でダウンロードする際に警告が表示され、利用者が明示的に同意した場合だけ進みます

投稿直後は原則として未監査です。監査では次の点を確認します。

- 掲載ファイルの SHA-256 がレジストリの記録と一致すること
  （本体もダウンロード時に必ず照合します。監査状態にかかわらず省略されません）
- 申告された権限・対象サイトと、実際のコードが使っている権限・通信先が一致すること
- 外部通信の送信先と内容が申告どおりで、利用者のデータが無断で送られていないこと
- 難読化や実行ファイルの同梱がなく、中身を確認できる形であること
- 説明文と実際の動作が食い違っていないこと

監査の結果は `audit` に反映し、必要に応じて `auditAt`（監査日）と
`auditNote`（メモ）を残します。問題が見つかった場合は掲載を取り消すか、
未監査へ戻します。

## 投稿方法

誰でも投稿できます。ただし即時公開はされず、すべて審査待ちから始まります。

1. Issue テンプレート（派生／拡張機能／ウィジェット／言語ファイル／テーマ／同期サーバー）から投稿する。ファイルは Issue に添付してください
2. 開発者は Pull Request で直接追加しても構いません（下記）
3. 審査を通ると `status` が `published` になり、サイトと本体の一覧に反映されます

### Pull Request で拡張機能を出す場合

1. 拡張機能の zip（`manifest.json` が zip の直下にある形）を `files/<id>.zip` に置く。
   サイズの目安は 20MB 以下（本体のダウンロード上限）
2. `registry/extensions/<id>.json` を追加する。形式は既存エントリと
   `schema/entry.schema.json` を参照。`download` は
   `https://raw.githubusercontent.com/ParadoX-Browser/ParadoX-Hub/main/files/<id>.zip`、
   `permissions` には manifest の権限と対象サイトをそのまま書き、
   `platforms` に対応OSを決めて書く（必須）。`audit` は投稿時点では
   `"unverified"` とし、運営の監査後に `"verified"` へ変える
3. `sha256` に zip の SHA-256 を書く:
   `sha256sum files/<id>.zip`（Windows は `certutil -hashfile files\<id>.zip SHA256`）
4. `node scripts/build-site.js` が通ることを確認する
   （id 重複・必須フィールド・https と sha256・実ファイルとの照合を検証します。
   PR でも同じ検証が CI で走ります）
5. 最初は `status: "pending-approval"` で出す。審査後に `published` へ変える

更新のときは zip を差し替え、`version` と `sha256` と `updatedAt` を一緒に更新してください。

### ウィジェットの投稿

ウィジェットは、本体組み込みの種類と宣言的な設定だけで構成します。
任意のコードは実行されず、外部通信もできません。
コード実行や外部通信が要るものは、拡張機能として投稿してください。

定義ファイルは `paradox-widget` 形式のJSONです（例は
`files/widget-clock.json` 等の標準ウィジェット9種）。

```json
{
  "format": "paradox-widget",
  "formatVersion": 1,
  "id": "widget-clock",
  "name": "時計（標準）",
  "version": "1.0.0",
  "author": "ParadoX contributors",
  "description": "時刻と日付を表示します。",
  "widgetType": "clock",
  "platforms": ["windows", "linux", "android"],
  "sizes": ["1x1", "2x1", "1x2", "2x2"],
  "defaultSize": "1x1",
  "settings": [
    {"key": "tz", "label": "地域", "type": "select", "default": "local"}
  ],
  "config": {"tz": "local"},
  "permissions": [],
  "network": "none",
  "license": "MIT"
}
```

- `widgetType` は本体組み込みの9種
  （`clock` 時計／`calendar` カレンダー／`memo` メモ／`todo` 今日の予定／
  `stopwatch` ストップウォッチ／`timer` タイマー／`calculator` 計算機／
  `links` リンク集／`search` 検索ボックス）から選びます
- `platforms` は対応OSを決めて `windows` / `linux` / `macos` / `android` / `ios`
  から選びます（定義ファイルとレジストリの両方に書きます。
  書かれていないOSでは未対応として表示され、追加できません）、
  `sizes` と `defaultSize` は `1x1` / `2x1` / `1x2` / `2x2` から選びます
  （`defaultSize` は `sizes` の中から1つ）
- `settings` は利用者が編集できる項目の宣言
  （`key` / `label` / `type` / `default`）、`config` はその初期値です
- `permissions` は空、`network` は `none` のみです
  （検証でも弾かれます）
- 投稿は Issue テンプレート「ウィジェットの投稿」から定義JSONを
  添付するか、Pull Request で定義ファイルを `files/<id>.json` に置き、
  `registry/widgets/<id>.json` を追加してください。`download` は
  `https://raw.githubusercontent.com/ParadoX-Browser/ParadoX-Hub/main/files/<id>.json`、
  `sha256` は定義ファイルの SHA-256 です。拡張機能と同じく
  `node scripts/build-site.js` の検証を通し、最初は
  `status: "pending-approval"` で出してください。審査後に
  `published` へ変えます
- Android版では、ホームの＋タイル→ウィジェット→「Hubから追加」で
  一覧を取得して追加できます。対応OSにAndroidを含むものが優先表示され、
  定義はSHA-256検証後に使われます。未監査のものは警告ダイアログで
  同意した場合だけ追加できます。PC版の導線は今後の対応です

将来拡張として、十語帳・千問帳のようなWebアプリ由来の小さな部品
（単語カード表示や問題出題など）を置ける形も検討しています。
その場合も、任意コードをそのまま実行する形にはせず、
宣言的な定義と権限・通信先の明示、審査を通す形を前提にします。
現時点では未対応です。

## ルール

- 派生ブラウザは自分の名前とロゴを使うこと。ParadoX のロゴ・キャラクター画像は MIT 対象外です
- 派生ブラウザは「ParadoX ベース」であることを明記すること
- 実行ファイル（exe / dll / so 等）の投稿は受け付けません
- 難読化コード、外部送信を行うコードは要申告。申告なしで見つかれば掲載を取り消します
- 問題のある掲載物を見つけたら「通報」テンプレートから知らせてください

審査条件の詳細（審査済みバッジの条件、サイズ上限の確定値など）は**案の段階**で、
まだ確定していません。決まり次第ここに書きます。

設計の詳細は `DESIGN.md` を参照してください。

## アップデート履歴の書き方

ParadoX本体をリリースしたら、必ずこのHubのアップデート履歴にも
「何が変わったか」を書いてください。履歴ページは
https://paradox-browser.github.io/ParadoX-Hub/changelog.html です。

1. リポジトリ直下の `changelog.json` の `entries` の末尾に、
   新しい版を1件追記します（古い順に並べます。表示は新しい順になります）
2. 書く項目は次のとおりです
   - `version`: バージョン名（例 `W1.0.2／L1.0.2`、`A1.0.1β`。
     先頭の文字はプラットフォームです。A=Android、L=Linux、I=iOS、W=Windows）
   - `date`: 公開日（`YYYY-MM-DD`）
   - `platforms`: 対象プラットフォームの配列（例 `["Windows", "Linux"]`）
   - `title`: その版の一言（例「同期の不具合を修正しました」）
   - `releaseUrl`: GitHubリリースのURL（https）
   - `added` / `changed` / `fixed`: 追加・変更・修正した内容を、
     1件ずつ具体的に書きます。「不具合を修正しました」だけで済ませず、
     何がどう変わったかを利用者に分かる形で書いてください
   - `limitations`: 既知の制限と未検証項目（実機未確認、未実装など）
   - `notes`: ご注意（インストール方法、署名の有無など）
3. 文言は敬語（です・ます調）で書きます。個人情報（本名・年齢・学校など）は
   入れません。AIを使用して開発していることと、個人開発のため
   セキュリティ更新が遅れる可能性があることは、履歴ページと各版の
   `notes` で明記を維持します
4. 未公開の版は履歴に書かないでください。公開してから追記します。
   同じバージョン番号で配布物を上書きした場合は、その旨と変更内容も
   1件として書きます
5. `node scripts/build-site.js` を実行して検証を通し、
   生成された `site/index.html` と `site/changelog.html` を
   `changelog.json` と一緒にコミットしてpushします。
   公開後に履歴ページの表示を確認してください
