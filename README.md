# ParadoX Hub

ParadoX を中心とした生態系の溜まり場です。派生ブラウザ、拡張機能、言語ファイル、テーマ・ユーザーCSS、同期サーバーが集まる場所です。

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
- **言語ファイル**（`registry/languages/`）— JSON 形式（Pararel 共通）。実体はコミュニティ言語パック庫で配布し、ここには一覧を置きます
- **テーマ・ユーザーCSS**（`registry/themes/`）— CSS とプレビュー画像
- **同期サーバー**（`registry/sync-servers/`）— 使える同期サーバーのリストです。第三者もサーバーを作ることができます。同期データは端末側で暗号化してから送るため、運営者が中身を読むことはできません

掲載は「審査済み（verified）」と「リンクのみ・自己責任（community）」の2段階です。

## 投稿方法

誰でも投稿できます。ただし即時公開はされず、すべて審査待ちから始まります。

1. Issue テンプレート（派生／拡張機能／言語ファイル／テーマ／同期サーバー）から投稿する。ファイルは Issue に添付してください
2. 開発者は Pull Request で直接追加しても構いません（下記）
3. 審査を通ると `status` が `published` になり、サイトと本体の一覧に反映されます

### Pull Request で拡張機能を出す場合

1. 拡張機能の zip（`manifest.json` が zip の直下にある形）を `files/<id>.zip` に置く。
   サイズの目安は 20MB 以下（本体のダウンロード上限）
2. `registry/extensions/<id>.json` を追加する。形式は既存エントリと
   `schema/entry.schema.json` を参照。`download` は
   `https://raw.githubusercontent.com/ParadoX-Browser/ParadoX-Hub/main/files/<id>.zip`、
   `permissions` には manifest の権限と対象サイトをそのまま書く
3. `sha256` に zip の SHA-256 を書く:
   `sha256sum files/<id>.zip`（Windows は `certutil -hashfile files\<id>.zip SHA256`）
4. `node scripts/build-site.js` が通ることを確認する
   （id 重複・必須フィールド・https と sha256・実ファイルとの照合を検証します。
   PR でも同じ検証が CI で走ります）
5. 最初は `status: "pending-approval"` で出す。審査後に `published` へ変える

更新のときは zip を差し替え、`version` と `sha256` と `updatedAt` を一緒に更新してください。

## ルール

- 派生ブラウザは自分の名前とロゴを使うこと。ParadoX のロゴ・キャラクター画像は MIT 対象外です
- 派生ブラウザは「ParadoX ベース」であることを明記すること
- 実行ファイル（exe / dll / so 等）の投稿は受け付けません
- 難読化コード、外部送信を行うコードは要申告。申告なしで見つかれば掲載を取り消します
- 問題のある掲載物を見つけたら「通報」テンプレートから知らせてください

審査条件の詳細（審査済みバッジの条件、サイズ上限の確定値など）は**案の段階**で、
まだ確定していません。決まり次第ここに書きます。

設計の詳細は `DESIGN.md` を参照してください。
