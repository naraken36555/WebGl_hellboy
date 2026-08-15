/** 対応言語。`auto` はクエリ本文の言語に合わせる。 */
export type OutputLanguage = "auto" | "ja" | "en" | "zh" | "ko";

/** 収集済みの 1 メッセージ。LLM に渡す最小限の形に正規化してある。 */
export interface CollectedMessage {
  id: string;
  channelId: string;
  channelName: string;
  /** スレッド内メッセージなら親チャンネル名。 */
  parentChannelName: string | null;
  authorId: string;
  authorName: string;
  /** Discord のタイムスタンプ (ms)。 */
  createdAt: number;
  content: string;
  /** 添付ファイル名 (画像/ログ等の手がかりになる)。 */
  attachments: string[];
  /** 返信元メッセージ ID。会話のつながりを復元するのに使う。 */
  replyToId: string | null;
  /** リアクション総数。注目度の粗い指標。 */
  reactionCount: number;
  jumpUrl: string;
}

/** 収集フェーズの結果。 */
export interface CollectionResult {
  guildId: string;
  guildName: string;
  messages: CollectedMessage[];
  /** 実際に読めたチャンネル。 */
  scannedChannels: { id: string; name: string; messageCount: number }[];
  /** 権限不足などで読めなかったチャンネル。 */
  skippedChannels: { name: string; reason: string }[];
  since: number;
  until: number;
  /** 上限に達して打ち切ったか。 */
  truncated: boolean;
}

/** クエリ展開の結果。多言語でキーワードを広げる。 */
export interface ExpandedQuery {
  /** 調査対象を 1 文で言い換えたもの。 */
  restated: string;
  /** 語形・言語違いを含むキーワード。小文字化済み。 */
  keywords: string[];
  /** 明示的に除外したい話題 (あれば)。 */
  exclusions: string[];
}

/** チャンク単位で抽出した所見。 */
export interface Finding {
  /** 所見の要旨。 */
  claim: string;
  /** どの程度確定しているか。 */
  status: "established" | "in_progress" | "open_question" | "contradicted";
  /** 関連するサブトピック (例: "shader", "character model")。 */
  topic: string;
  /** 根拠となるメッセージ ID。 */
  evidenceMessageIds: string[];
  /** 主要な発言者の Discord ユーザー ID。 */
  contributorIds: string[];
}

/** チャンク単位で見えた人物の動き。 */
export interface ContributorNote {
  userId: string;
  /** その人物が何をしたか (1 文)。 */
  role: string;
}

export interface ChunkAnalysis {
  findings: Finding[];
  contributors: ContributorNote[];
  /** このチャンクに調査対象と関係する内容が全く無かった場合 true。 */
  irrelevant: boolean;
}

/** 中心人物の集計結果。 */
export interface KeyPerson {
  userId: string;
  displayName: string;
  messageCount: number;
  /** 参照された所見の数。 */
  citedFindings: number;
  /** LLM が要約した役割。 */
  role: string;
}

/** 最終レポート。 */
export interface DigestReport {
  headline: string;
  overview: string;
  sections: { title: string; body: string }[];
  keyPeople: KeyPerson[];
  openQuestions: string[];
  /** 引用したメッセージへのジャンプ URL。 */
  citations: { label: string; url: string }[];
}
