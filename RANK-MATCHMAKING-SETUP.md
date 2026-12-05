# ランクマッチサーバーの設定

ランクマッチは GitHub Pages だけでは動作しないため、Cloudflare Workers + Durable Objects を使用します。

## 1. Cloudflare の情報を GitHub に登録

Cloudflare アカウントで Workers を利用できるようにし、次の2つを用意します。

- Account ID
- Workers のデプロイ権限を持つ API Token

GitHub リポジトリの Settings → Secrets and variables → Actions → New repository secret から、次の名前で登録します。

- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN`

## 2. Worker をデプロイ

このリポジトリの `rank-worker.js` と `wrangler.toml` は設定済みです。上記2つの Secret を登録すると、main ブランチへの更新時に GitHub Actions が Worker をデプロイします。手動実行も Actions の「Deploy rank matchmaking Worker」からできます。

## 3. Worker URL を設定

デプロイ完了後、Cloudflare の Workers 画面に表示される `https://....workers.dev` の URL を確認します。

その URL を内容とする `worker-url.txt` をリポジトリのルートに追加してください（例: `https://hamano-rank.example.workers.dev`）。末尾に `/api/rank` は付けません。Pages のデプロイ処理が `index.html` の接続先に反映します。

## 4. 公開ページ

GitHub Pages の公開 URL は `https://kyushiki312.github.io/hamano-card-battle/` です。Actions の Pages デプロイが成功してからアクセスしてください。

注意: 現在 GitHub の `index.html` は、今回のチャットにアップロードされた最新版 HTML と内容が異なります。最新版を公開する場合は、GitHub の `index.html` をアップロード済み HTML で置き換えてからデプロイしてください。
