# Discord Topic Digest

Discord サーバーの会話履歴を、**文章で書いた調査依頼**に沿って調べて要約する自分専用の Bot です。

```
/summarize query:〇〇というゲームの mod 解析の進捗が知りたい。シェーダーとキャラモデルに絞って現在判明している部分を調査して since:30d
```

- 調査対象のサーバーを指定して実行（Bot が参加しているサーバーから選択）
- キーワードではなく**文章で話題を指定**。同義語・略語・4 言語の訳語は自動で展開されます
- 「確定していること / 進行中 / 未解決」を分けて要約
- **議論の中心人物**を、発言数ではなく「所見にどれだけ寄与したか」で抽出
- 出力言語は **英語・中国語・日本語・韓国語**（`auto` なら依頼文の言語に合わせます）
- 各記述に元メッセージへのジャンプリンク付き

---

## ⚠️ 先に読んでください: Discord の規約について

**自分のユーザーアカウントのトークンでサーバーを読む「セルフ Bot」は Discord の利用規約違反で、アカウント BAN の対象です。** このプロジェクトはそれをしません。

代わりに **Bot アプリケーションを自分で作成し、調べたいサーバーに招待する** 構成を取ります。したがって:

- **調査対象のサーバーに Bot を招待できること**が前提です（通常はサーバー管理者の権限が必要）
- 自分が入っているだけで Bot を入れられないサーバーは、この方法では調べられません
- Bot が閲覧権限を持つチャンネルのみが対象になります（非公開チャンネルは権限を与えない限り読めません）

コミュニティのメンバーの発言を機械的に収集・要約することになるため、**サーバーの規約と管理者の意向を必ず確認してください。**

---

## セットアップ

### 1. Discord Bot を作る

1. [Discord Developer Portal](https://discord.com/developers/applications) で **New Application**
2. **Bot** タブ → **Reset Token** でトークンを取得（`DISCORD_TOKEN`）
3. 同じ **Bot** タブの Privileged Gateway Intents で **MESSAGE CONTENT INTENT を ON**
   （これが無いとメッセージ本文が空で届き、何も解析できません）
4. **General Information** タブの Application ID を控える（`DISCORD_CLIENT_ID`）
5. **OAuth2 → URL Generator** で招待リンクを生成
   - Scopes: `bot`, `applications.commands`
   - Bot Permissions: `View Channels`, `Read Message History`, `Send Messages`, `Attach Files`
6. 生成された URL で、**操作用サーバー**と**調査したいサーバー**の両方に招待

> 「操作用サーバー」は自分だけの空サーバーで構いません。そこから `/summarize server:...` で他サーバーを指定できます。

### 2. 環境変数

```bash
cp .env.example .env
```

`.env` を編集します。最低限これだけ必要です:

| 変数 | 説明 |
| --- | --- |
| `DISCORD_TOKEN` | Bot トークン |
| `DISCORD_CLIENT_ID` | Application ID |
| `ANTHROPIC_API_KEY` | [Anthropic Console](https://console.anthropic.com/) の API キー |
| `ALLOWED_USER_IDS` | コマンドを使える自分の Discord ユーザー ID |
| `COMMAND_GUILD_IDS` | 操作用サーバーの ID（即時にコマンドが反映されます） |

> `ALLOWED_USER_IDS` が空の場合、**全員が拒否されます**（事故防止のため fail-closed）。
> ユーザー ID は Discord の設定 → 詳細設定 → 開発者モードを ON にすると、右クリックメニューからコピーできます。

### 3. 起動

```bash
npm install
npm run deploy-commands   # スラッシュコマンドを登録（初回と、コマンド定義を変えたときだけ）
npm run dev               # 開発用（tsx で直接実行）
```

本番運用する場合:

```bash
npm run build
npm start
```

---

## 使い方

### `/summarize` — 話題を調査して要約する

| オプション | 必須 | 説明 | 既定値 |
| --- | --- | --- | --- |
| `query` | ✅ | 知りたいことを文章で。絞り込み条件もここに書けます | — |
| `server` | | 調査対象サーバー（入力候補から選択） | 実行中のサーバー |
| `since` | | 遡る期間 `7d` `48h` `2w` `3m` | `14d` |
| `channels` | | 対象チャンネルを限定（名前か ID をカンマ区切り） | 読める全チャンネル |
| `lang` | | 出力言語 `auto` `ja` `en` `zh` `ko` | `auto` |
| `public` | | チャンネルに公開するか | `false`（自分にだけ表示） |

実行例:

```
/summarize
  query: 〇〇のゲームの mod 解析の進捗が知りたい。シェーダーとキャラモデルに絞って現在判明している部分を調査してください
  server: Modding Community
  since: 30d
```

```
/summarize
  query: What did people conclude about the new anti-cheat update?
  channels: general, tech-talk
  since: 7d
  lang: en
```

### `/servers` — Bot が読めるサーバーを確認する

参加中のサーバーと、そこで実際に履歴を読めるチャンネル数を一覧表示します。権限設定の確認に使ってください。

---

## 動作の仕組み

```
① 収集    対象サーバーの読めるチャンネル + スレッドを since まで遡って取得
              ↓
② 展開    依頼文を 4 言語のキーワード群に展開（同義語・略語・ツール名を含む）
              ↓
③ 絞り込み  キーワードでスコアリング → 上位を選び、その前後の会話と
              返信元メッセージを「文脈」として引き込む
              ↓
④ 抽出    120 件ずつのチャンクに分けて所見を抽出（並列 4）
              claim / status / topic / 根拠メッセージ ID / 貢献者 ID
              ↓
⑤ 統合    重複と矛盾を解消し、指定言語でレポート化
              中心人物は「所見への寄与」を主指標に順位付け
```

**なぜ 2 段階に分けているか**: 全メッセージを一度に LLM に渡すのは費用も精度も割に合いません。③ で機械的に候補を絞り、④ で軽量モデル（既定 Haiku 4.5）が所見を抽出し、⑤ の統合だけを高性能モデル（既定 Opus 5）が担当します。

**文脈補完が効いている理由**: チャットは 1 発言だけ抜き出しても意味が取れません（「それで動いた」だけでは何が動いたか分からない）。キーワードが当たった発言の前後 3 件・15 分以内と、返信元メッセージを一緒に渡すことで、この問題を回避しています。

---

## チューニング

`.env` で調整できます。

| 変数 | 意味 | 既定値 |
| --- | --- | --- |
| `MAX_MESSAGES_SCANNED` | 1 回の調査で走査する最大メッセージ数 | `20000` |
| `MAX_MESSAGES_PER_CHANNEL` | 1 チャンネルあたりの上限 | `3000` |
| `MAX_CANDIDATE_MESSAGES` | LLM に渡す候補数（**費用に直結**） | `1200` |
| `DEFAULT_LOOKBACK_DAYS` | `since` 省略時の遡り日数 | `14` |
| `ANTHROPIC_MODEL` | 統合・要約用モデル | `claude-opus-5` |
| `ANTHROPIC_TRIAGE_MODEL` | 下読み・所見抽出用モデル | `claude-haiku-4-5` |

費用を抑えたい場合は `MAX_CANDIDATE_MESSAGES` を下げるのが最も効きます。逆に取りこぼしが多いと感じたら、`since` を延ばすより先にこの値を上げてみてください。

抽出の精度を上げたい場合は `ANTHROPIC_TRIAGE_MODEL=claude-sonnet-5` にすると所見の質が上がります（そのぶん費用は増えます）。
なお Haiku 4.5 のような一部モデルは adaptive thinking / effort に非対応なため、その場合はこれらのパラメータを自動的に省いて呼び出します（モデルを変えるだけで動きます）。

---

## 制約と既知の限界

- **Discord の履歴 API は新しい順にしか辿れません。** 期間を長くすると収集に時間がかかります（1 チャンネル 3000 件で数十秒程度）
- **スラッシュコマンドの応答トークンは 15 分で失効します。** 大規模サーバー × 長期間の調査はこれを超える可能性があります。その場合は `channels` で対象を絞るか `since` を短くしてください
- **音声チャンネル・添付ファイルの中身は解析しません。** 添付はファイル名のみ手がかりとして渡します
- **Bot 自身の発言は収集対象から除外しています**（要約結果が次の要約に混ざるのを防ぐため）
- 収集上限に達した場合、レポート末尾にその旨が明記されます

---

## 開発

```bash
npm run typecheck   # 型チェック
npm test            # ユニットテスト（フィルタ・集計・期間パースなど、API 不要）
```

テストは LLM や Discord に接続しない純粋なロジックのみを対象にしています。

---

## ライセンス

MIT
