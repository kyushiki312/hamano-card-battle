# ランダムマッチング サーバー設定

このリポジトリのゲームにはランクマッチ画面がありましたが、GitHub Pagesだけでは共有キューを持てません。このWorkerが対戦相手のペアリングとゲーム通信の中継を担当します。

## 1. Cloudflare側の準備

1. https://dash.cloudflare.com/ でCloudflareアカウントを作成またはログインします。
2. Account IDを確認します（Workers & Pagesの画面、または右側のAccount ID）。
3. Account API Tokenを作成します。権限は **Account / Workers Scripts / Edit** に限定してください。
4. GitHubリポジトリ https://github.com/kyushiki312/hamano-card-battle/settings/secrets/actions に次のRepository secretsを追加します。
   - `CLOUDFLARE_ACCOUNT_ID` = CloudflareのAccount ID
   - `CLOUDFLARE_API_TOKEN` = 作成したAPI Token

API Tokenはチャットやソースコードに貼らず、GitHub Secretsにだけ保存してください。

## 2. Workerをデプロイ

`worker/` 以下をmainへpushすると、GitHub Actionsが `hamano-card-matchmaker` Workerをデプロイします。

実行結果: https://github.com/kyushiki312/hamano-card-battle/actions/workflows/deploy-matchmaker.yml

成功後、CloudflareのWorkers & Pagesで `hamano-card-matchmaker` を開き、`https://hamano-card-matchmaker.<あなたのworkers.devサブドメイン>.workers.dev` のURLを確認します。

## 3. 公開ゲームへ接続先を設定

GitHubリポジトリの Settings → Secrets and variables → Actions → Variables に次を追加します。

- `RANK_API_URL` = WorkerのURL（例: `https://hamano-card-matchmaker.example.workers.dev`。末尾のスラッシュは不要）

その後、Actions → **Deploy to GitHub Pages** → **Run workflow** を実行します。ゲームの公開HTMLに接続先が埋め込まれます。

## 4. 対戦

公開ゲームを2人以上で開き、デッキを設定して「ランクマッチ」→「対戦相手を探す」を押してください。検索した人同士が自動でペアになり、Worker経由でゲーム操作が中継されます。

## 料金・制限

Cloudflare Durable ObjectsはFreeプランでSQLiteストレージを使えます。無料枠を超えると制限または課金が発生する可能性があります。Cloudflareの最新の利用上限を確認してください。
