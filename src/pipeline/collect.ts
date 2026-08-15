import {
  ChannelType,
  PermissionsBitField,
  type Collection,
  type Guild,
  type GuildBasedChannel,
  type Message,
  type TextBasedChannel,
} from "discord.js";
import { config } from "../config.js";
import type { CollectedMessage, CollectionResult } from "../types.js";

/** Discord の 1 リクエストあたりの取得上限。 */
const FETCH_PAGE_SIZE = 100;

export interface CollectOptions {
  guild: Guild;
  /** 収集の下限時刻 (ms)。これより古いメッセージは取らない。 */
  since: number;
  /** 対象チャンネル ID。空なら読める全テキストチャンネル。 */
  channelIds?: string[];
  /** アーカイブ済みスレッドも辿るか。 */
  includeArchivedThreads?: boolean;
  onProgress?: (collected: number, channelName: string) => void;
}

type ReadableChannel = Extract<GuildBasedChannel, TextBasedChannel>;

function isReadableTextChannel(channel: GuildBasedChannel): channel is ReadableChannel {
  return (
    channel.type === ChannelType.GuildText ||
    channel.type === ChannelType.GuildAnnouncement ||
    channel.type === ChannelType.PublicThread ||
    channel.type === ChannelType.AnnouncementThread ||
    channel.type === ChannelType.PrivateThread ||
    channel.type === ChannelType.GuildForum ||
    channel.type === ChannelType.GuildMedia
  );
}

/** Bot が実際に履歴を読めるチャンネルだけを返す。 */
function filterByPermissions(
  guild: Guild,
  channels: GuildBasedChannel[],
): { readable: ReadableChannel[]; skipped: { name: string; reason: string }[] } {
  const me = guild.members.me;
  const readable: ReadableChannel[] = [];
  const skipped: { name: string; reason: string }[] = [];

  for (const channel of channels) {
    if (!isReadableTextChannel(channel)) continue;
    if (!me) {
      skipped.push({ name: channel.name, reason: "bot member not resolved" });
      continue;
    }
    const perms = channel.permissionsFor(me);
    if (!perms?.has(PermissionsBitField.Flags.ViewChannel)) {
      skipped.push({ name: channel.name, reason: "no ViewChannel" });
      continue;
    }
    if (!perms.has(PermissionsBitField.Flags.ReadMessageHistory)) {
      skipped.push({ name: channel.name, reason: "no ReadMessageHistory" });
      continue;
    }
    readable.push(channel);
  }

  return { readable, skipped };
}

function normalize(message: Message, channelName: string, parentChannelName: string | null): CollectedMessage {
  const reactionCount = message.reactions.cache.reduce((sum, reaction) => sum + reaction.count, 0);
  return {
    id: message.id,
    channelId: message.channelId,
    channelName,
    parentChannelName,
    authorId: message.author.id,
    authorName: message.member?.displayName ?? message.author.displayName ?? message.author.username,
    createdAt: message.createdTimestamp,
    content: message.content,
    attachments: [...message.attachments.values()].map((a) => a.name),
    replyToId: message.reference?.messageId ?? null,
    reactionCount,
    jumpUrl: message.url,
  };
}

/**
 * 1 チャンネルの履歴を `since` まで遡って取得する。
 * Discord API は新しい順に返すので、`before` カーソルでページングする。
 */
async function fetchChannelHistory(
  channel: ReadableChannel,
  since: number,
  budget: number,
): Promise<CollectedMessage[]> {
  const collected: CollectedMessage[] = [];
  const parentName =
    "parent" in channel && channel.parent && "name" in channel.parent ? channel.parent.name : null;
  const channelName = "name" in channel && channel.name ? channel.name : channel.id;
  let before: string | undefined;

  while (collected.length < budget) {
    const batch: Collection<string, Message> = await channel.messages.fetch({
      limit: FETCH_PAGE_SIZE,
      ...(before ? { before } : {}),
    });
    if (batch.size === 0) break;

    let reachedCutoff = false;
    for (const message of batch.values()) {
      if (message.createdTimestamp < since) {
        reachedCutoff = true;
        continue;
      }
      // Bot 自身の出力を分析対象に含めるとループするので除外する。
      if (message.author.bot) continue;
      if (message.content.trim() === "" && message.attachments.size === 0) continue;
      collected.push(normalize(message, channelName, parentName));
      if (collected.length >= budget) break;
    }

    if (reachedCutoff) break;
    before = batch.lastKey();
    if (!before) break;
  }

  return collected;
}

/** アクティブ/アーカイブ済みスレッドを列挙する。 */
async function collectThreads(
  guild: Guild,
  includeArchived: boolean,
): Promise<GuildBasedChannel[]> {
  const threads: GuildBasedChannel[] = [];
  try {
    const active = await guild.channels.fetchActiveThreads();
    threads.push(...active.threads.values());
  } catch {
    // スレッド一覧の取得に失敗しても、通常チャンネルの収集は続ける。
  }

  if (!includeArchived) return threads;

  const parents = guild.channels.cache.filter(
    (c) => c.type === ChannelType.GuildText || c.type === ChannelType.GuildForum,
  );
  for (const parent of parents.values()) {
    if (!("threads" in parent)) continue;
    try {
      const archived = await parent.threads.fetchArchived({ limit: 50 });
      threads.push(...archived.threads.values());
    } catch {
      // 権限不足のフォーラム等は黙って飛ばす。
    }
  }
  return threads;
}

export async function collectMessages(options: CollectOptions): Promise<CollectionResult> {
  const { guild, since } = options;
  const until = Date.now();

  await guild.channels.fetch();
  const threads = await collectThreads(guild, options.includeArchivedThreads ?? true);

  const all = new Map<string, GuildBasedChannel>();
  for (const channel of guild.channels.cache.values()) all.set(channel.id, channel);
  for (const thread of threads) all.set(thread.id, thread);

  let candidates = [...all.values()];
  if (options.channelIds && options.channelIds.length > 0) {
    const wanted = new Set(options.channelIds);
    candidates = candidates.filter((channel) => {
      if (wanted.has(channel.id)) return true;
      // 親チャンネルが指定されていればそのスレッドも対象にする。
      const parentId = "parentId" in channel ? channel.parentId : null;
      return parentId !== null && wanted.has(parentId);
    });
  }

  const { readable, skipped } = filterByPermissions(guild, candidates);

  const messages: CollectedMessage[] = [];
  const scannedChannels: CollectionResult["scannedChannels"] = [];
  let truncated = false;

  for (const channel of readable) {
    if (messages.length >= config.maxMessagesScanned) {
      truncated = true;
      break;
    }
    const budget = Math.min(
      config.maxMessagesPerChannel,
      config.maxMessagesScanned - messages.length,
    );
    const channelName = "name" in channel && channel.name ? channel.name : channel.id;

    try {
      const fetched = await fetchChannelHistory(channel, since, budget);
      if (fetched.length > 0) {
        messages.push(...fetched);
        scannedChannels.push({ id: channel.id, name: channelName, messageCount: fetched.length });
      }
      if (fetched.length >= budget) truncated = true;
      options.onProgress?.(messages.length, channelName);
    } catch (error) {
      skipped.push({
        name: channelName,
        reason: error instanceof Error ? error.message : "fetch failed",
      });
    }
  }

  messages.sort((a, b) => a.createdAt - b.createdAt);

  return {
    guildId: guild.id,
    guildName: guild.name,
    messages,
    scannedChannels,
    skippedChannels: skipped,
    since,
    until,
    truncated,
  };
}
