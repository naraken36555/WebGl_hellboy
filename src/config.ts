import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === "") {
    throw new Error(`環境変数 ${name} が設定されていません。.env.example を参考に .env を作成してください。`);
  }
  return value.trim();
}

function optional(name: string, fallback: string): string {
  const value = process.env[name];
  return value && value.trim() !== "" ? value.trim() : fallback;
}

function idList(name: string): string[] {
  const raw = process.env[name];
  if (!raw) return [];
  return raw
    .split(",")
    .map((v) => v.trim())
    .filter((v) => v.length > 0);
}

function positiveInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
}

export const config = {
  discordToken: required("DISCORD_TOKEN"),
  discordClientId: required("DISCORD_CLIENT_ID"),
  anthropicApiKey: required("ANTHROPIC_API_KEY"),

  /** 統合・要約に使うメインモデル。 */
  model: optional("ANTHROPIC_MODEL", "claude-opus-5"),
  /** 大量メッセージの関連度判定に使う下読みモデル。 */
  triageModel: optional("ANTHROPIC_TRIAGE_MODEL", "claude-haiku-4-5"),

  allowedUserIds: idList("ALLOWED_USER_IDS"),
  commandGuildIds: idList("COMMAND_GUILD_IDS"),

  maxMessagesScanned: positiveInt("MAX_MESSAGES_SCANNED", 20_000),
  maxMessagesPerChannel: positiveInt("MAX_MESSAGES_PER_CHANNEL", 3_000),
  maxCandidateMessages: positiveInt("MAX_CANDIDATE_MESSAGES", 1_200),
  defaultLookbackDays: positiveInt("DEFAULT_LOOKBACK_DAYS", 14),
} as const;

export type Config = typeof config;
