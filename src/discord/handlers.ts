import {
  AttachmentBuilder,
  ChannelType,
  MessageFlags,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type Client,
  type Guild,
} from "discord.js";
import { config } from "../config.js";
import { resolveLanguage, t, type UiLanguage } from "../i18n.js";
import { renderReport, runDigest } from "../pipeline/run.js";
import type { OutputLanguage } from "../types.js";
import { parseDuration } from "../util/duration.js";
import { SERVERS_COMMAND, SUMMARIZE_COMMAND } from "./commands.js";

/** Discord のメッセージ本文の上限。これを超える分は添付ファイルにする。 */
const MESSAGE_LIMIT = 1_900;

function isAllowed(userId: string): boolean {
  // ALLOWED_USER_IDS が空の場合は誰も実行できない。事故防止のため fail-closed にしている。
  return config.allowedUserIds.includes(userId);
}

/** 名前または ID の一覧から、対象ギルド内のチャンネル ID を解決する。 */
function resolveChannelIds(guild: Guild, raw: string): string[] {
  const tokens = raw
    .split(",")
    .map((token) => token.trim().replace(/^#/, "").replace(/^<#(\d+)>$/, "$1"))
    .filter((token) => token.length > 0);

  const resolved = new Set<string>();
  for (const token of tokens) {
    if (/^\d{5,}$/.test(token) && guild.channels.cache.has(token)) {
      resolved.add(token);
      continue;
    }
    const match = guild.channels.cache.find(
      (channel) => "name" in channel && channel.name.toLowerCase() === token.toLowerCase(),
    );
    if (match) resolved.add(match.id);
  }
  return [...resolved];
}

/** 対象ギルドを解決する。`server` 未指定なら実行中のギルド。 */
function resolveGuild(client: Client, interaction: ChatInputCommandInteraction): Guild | null {
  const requested = interaction.options.getString("server");
  if (!requested) return interaction.guild;

  const byId = client.guilds.cache.get(requested);
  if (byId) return byId;

  const byName = client.guilds.cache.find(
    (guild) => guild.name.toLowerCase() === requested.toLowerCase(),
  );
  return byName ?? null;
}

export async function handleAutocomplete(interaction: AutocompleteInteraction): Promise<void> {
  if (interaction.commandName !== SUMMARIZE_COMMAND) return;
  const focused = interaction.options.getFocused(true);
  if (focused.name !== "server") return;

  const query = focused.value.toLowerCase();
  const choices = [...interaction.client.guilds.cache.values()]
    .filter((guild) => guild.name.toLowerCase().includes(query))
    .slice(0, 25)
    .map((guild) => ({ name: guild.name.slice(0, 100), value: guild.id }));

  await interaction.respond(choices);
}

export async function handleServers(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!isAllowed(interaction.user.id)) {
    await interaction.reply({ content: t("ja").notAllowed, flags: MessageFlags.Ephemeral });
    return;
  }

  const guilds = [...interaction.client.guilds.cache.values()];
  const lines = guilds.map((guild) => {
    const me = guild.members.me;
    const readable = guild.channels.cache.filter((channel) => {
      if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) {
        return false;
      }
      return me ? (channel.permissionsFor(me)?.has("ReadMessageHistory") ?? false) : false;
    }).size;
    return `- **${guild.name}** \`${guild.id}\` — 読めるチャンネル: ${readable}`;
  });

  const body =
    lines.length > 0
      ? lines.join("\n")
      : "この Bot はまだどのサーバーにも参加していません。招待リンクからサーバーに追加してください。";

  await interaction.reply({ content: body.slice(0, MESSAGE_LIMIT), flags: MessageFlags.Ephemeral });
}

export async function handleSummarize(interaction: ChatInputCommandInteraction): Promise<void> {
  const query = interaction.options.getString("query", true);
  const requestedLanguage = (interaction.options.getString("lang") ?? "auto") as OutputLanguage;
  const language: UiLanguage = resolveLanguage(requestedLanguage, query);
  const strings = t(language);
  const isPublic = interaction.options.getBoolean("public") ?? false;

  if (!isAllowed(interaction.user.id)) {
    await interaction.reply({ content: strings.notAllowed, flags: MessageFlags.Ephemeral });
    return;
  }

  await interaction.deferReply(isPublic ? {} : { flags: MessageFlags.Ephemeral });

  const guild = resolveGuild(interaction.client, interaction);
  if (!guild) {
    await interaction.editReply({ content: strings.guildNotFound });
    return;
  }

  const sinceOption = interaction.options.getString("since");
  const lookbackMs = sinceOption
    ? parseDuration(sinceOption)
    : config.defaultLookbackDays * 24 * 60 * 60 * 1000;
  if (lookbackMs === null) {
    await interaction.editReply({
      content: `期間の指定を解釈できませんでした: \`${sinceOption}\`\n例: \`7d\` \`48h\` \`2w\` \`3m\``,
    });
    return;
  }

  const channelsOption = interaction.options.getString("channels");
  const channelIds = channelsOption ? resolveChannelIds(guild, channelsOption) : undefined;
  if (channelsOption && (!channelIds || channelIds.length === 0)) {
    await interaction.editReply({
      content: `指定されたチャンネルが見つかりませんでした: \`${channelsOption}\``,
    });
    return;
  }

  // 進捗更新は Discord のレート制限に配慮して間引く。
  let lastStatusAt = 0;
  const onStatus = (message: string): void => {
    const now = Date.now();
    if (now - lastStatusAt < 3_000) return;
    lastStatusAt = now;
    void interaction.editReply({ content: `⏳ ${message}` }).catch(() => {
      // トークン失効やレート制限で失敗しても本処理は続ける。
    });
  };

  try {
    const result = await runDigest({
      guild,
      query,
      language,
      lookbackMs,
      channelIds,
      onStatus,
    });

    if (result.kind === "empty") {
      const message =
        result.reason === "no_channels"
          ? strings.noReadableChannels
          : result.reason === "no_messages"
            ? strings.noMatches
            : strings.noMatches;
      await interaction.editReply({ content: message });
      return;
    }

    const markdown = renderReport(result, language);

    if (markdown.length <= MESSAGE_LIMIT) {
      await interaction.editReply({ content: markdown });
      return;
    }

    // 長いレポートは本文に先頭部分、全文は Markdown 添付で渡す。
    const attachment = new AttachmentBuilder(Buffer.from(markdown, "utf8"), {
      name: `digest-${guild.id}-${Date.now()}.md`,
    });
    const head = `## ${result.report.headline}\n\n${result.report.overview}`;
    await interaction.editReply({
      content: head.slice(0, MESSAGE_LIMIT),
      files: [attachment],
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error("[summarize] failed:", error);
    await interaction
      .editReply({ content: `❌ ${strings.failed}: ${detail.slice(0, 1_500)}` })
      .catch(() => {
        // 応答トークンが切れている場合は DM で通知する。
        void interaction.user.send(`❌ ${strings.failed}: ${detail.slice(0, 1_500)}`).catch(() => {});
      });
  }
}

export function registerHandlers(client: Client): void {
  client.on("interactionCreate", async (interaction) => {
    try {
      if (interaction.isAutocomplete()) {
        await handleAutocomplete(interaction);
        return;
      }
      if (!interaction.isChatInputCommand()) return;

      if (interaction.commandName === SUMMARIZE_COMMAND) {
        await handleSummarize(interaction);
      } else if (interaction.commandName === SERVERS_COMMAND) {
        await handleServers(interaction);
      }
    } catch (error) {
      console.error("[interaction] unhandled error:", error);
    }
  });
}
