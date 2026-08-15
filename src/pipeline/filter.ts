import { config } from "../config.js";
import { callJson } from "../anthropic/client.js";
import { expandedQuerySchema } from "../anthropic/schemas.js";
import { QUERY_EXPANSION_SYSTEM, queryExpansionUser } from "../anthropic/prompts.js";
import type { CollectedMessage, ExpandedQuery } from "../types.js";

/** クエリを多言語キーワードに展開する。 */
export async function expandQuery(query: string): Promise<ExpandedQuery> {
  const expanded = await callJson<ExpandedQuery>({
    model: config.triageModel,
    system: QUERY_EXPANSION_SYSTEM,
    user: queryExpansionUser(query),
    schema: expandedQuerySchema,
    maxTokens: 4_000,
    effort: "low",
  });

  // クエリ本文の語も素朴に足しておく (展開が外した場合の保険)。
  const fromQuery = query
    .split(/[\s、,。.!?！？「」『』()（）\[\]]+/u)
    .map((token) => token.trim().toLowerCase())
    .filter((token) => token.length >= 2);

  const keywords = dedupe([...expanded.keywords, ...fromQuery].map((k) => k.toLowerCase()));
  return {
    restated: expanded.restated,
    keywords,
    exclusions: dedupe(expanded.exclusions.map((k) => k.toLowerCase())),
  };
}

function dedupe(values: string[]): string[] {
  return [...new Set(values.filter((v) => v.length > 0))];
}

const CJK = /[぀-ヿ㐀-䶿一-鿿가-힯]/u;

/**
 * キーワードの出現回数を数える。
 * CJK は分かち書きされないので単純な部分一致、ラテン文字は語境界付きで数える。
 */
function countOccurrences(haystack: string, needle: string): number {
  if (needle.length === 0) return 0;

  if (CJK.test(needle)) {
    let count = 0;
    let index = haystack.indexOf(needle);
    while (index !== -1) {
      count += 1;
      index = haystack.indexOf(needle, index + needle.length);
    }
    return count;
  }

  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // 前後が英数字でない箇所のみ一致させる (部分語での誤爆を避ける)。
  const pattern = new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, "gu");
  return haystack.match(pattern)?.length ?? 0;
}

function scoreMessage(message: CollectedMessage, query: ExpandedQuery): number {
  const haystack = `${message.content} ${message.attachments.join(" ")}`.toLowerCase();
  if (haystack.trim().length === 0) return 0;

  let score = 0;
  let distinctHits = 0;
  for (const keyword of query.keywords) {
    const hits = countOccurrences(haystack, keyword);
    if (hits > 0) {
      distinctHits += 1;
      // 同じ語の連呼より、異なる語が当たることを重く見る。
      score += 1 + Math.min(hits - 1, 2) * 0.25;
    }
  }
  if (score === 0) return 0;

  // 複数キーワードが同時に当たるメッセージを優先する。
  score *= 1 + Math.min(distinctHits, 5) * 0.15;

  for (const exclusion of query.exclusions) {
    if (countOccurrences(haystack, exclusion) > 0) score -= 1.5;
  }

  // 反応が付いた発言と、ある程度の長さがある発言を軽く優遇する。
  score += Math.min(message.reactionCount, 5) * 0.1;
  if (message.content.length > 200) score += 0.3;

  return score;
}

export interface FilterResult {
  candidates: CollectedMessage[];
  /** キーワードが直接当たったメッセージ数 (文脈補完分を除く)。 */
  directHits: number;
}

/** 前後の文脈を何件まで引き込むか。 */
const CONTEXT_RADIUS = 3;
/** 文脈として引き込む時間幅 (ms)。 */
const CONTEXT_WINDOW_MS = 15 * 60 * 1000;

/**
 * キーワードで候補を絞り、その前後の会話を文脈として引き込む。
 * チャットは 1 発言だけでは意味が取れないため、この文脈補完が精度を左右する。
 */
export function selectCandidates(
  messages: CollectedMessage[],
  query: ExpandedQuery,
  limit: number = config.maxCandidateMessages,
): FilterResult {
  const byChannel = new Map<string, CollectedMessage[]>();
  for (const message of messages) {
    const bucket = byChannel.get(message.channelId);
    if (bucket) bucket.push(message);
    else byChannel.set(message.channelId, [message]);
  }

  const scored: { message: CollectedMessage; score: number; channelIndex: number }[] = [];
  const indexOf = new Map<string, { channelId: string; index: number }>();

  for (const [channelId, bucket] of byChannel) {
    bucket.sort((a, b) => a.createdAt - b.createdAt);
    bucket.forEach((message, index) => {
      indexOf.set(message.id, { channelId, index });
      const score = scoreMessage(message, query);
      if (score > 0) scored.push({ message, score, channelIndex: index });
    });
  }

  scored.sort((a, b) => b.score - a.score);

  const selected = new Map<string, CollectedMessage>();
  const directHitIds = new Set<string>();

  // 1) スコア上位を選ぶ。文脈補完の余地を残して枠の 6 割まで。
  const directBudget = Math.max(1, Math.floor(limit * 0.6));
  for (const entry of scored) {
    if (directHitIds.size >= directBudget) break;
    selected.set(entry.message.id, entry.message);
    directHitIds.add(entry.message.id);
  }

  // 2) 各ヒットの前後を文脈として引き込む。
  for (const id of directHitIds) {
    if (selected.size >= limit) break;
    const position = indexOf.get(id);
    if (!position) continue;
    const bucket = byChannel.get(position.channelId);
    if (!bucket) continue;
    const anchor = bucket[position.index];
    if (!anchor) continue;

    const from = Math.max(0, position.index - CONTEXT_RADIUS);
    const to = Math.min(bucket.length - 1, position.index + CONTEXT_RADIUS);
    for (let i = from; i <= to; i += 1) {
      if (selected.size >= limit) break;
      const neighbor = bucket[i];
      if (!neighbor || selected.has(neighbor.id)) continue;
      if (Math.abs(neighbor.createdAt - anchor.createdAt) > CONTEXT_WINDOW_MS) continue;
      selected.set(neighbor.id, neighbor);
    }
  }

  // 3) 返信チェーンの元発言を引き込む。近傍補完では届かない文脈なので、
  //    次点ヒットの追加より優先する。
  const byId = new Map(messages.map((m) => [m.id, m]));
  for (const message of [...selected.values()]) {
    if (selected.size >= limit) break;
    if (!message.replyToId) continue;
    const parent = byId.get(message.replyToId);
    if (parent && !selected.has(parent.id)) selected.set(parent.id, parent);
  }

  // 4) それでも枠が余る場合は、次点のヒットを追加で拾う。
  //    ヒットが 1 箇所に固まっていると 2) だけでは枠を使い切れないため。
  for (const entry of scored) {
    if (selected.size >= limit) break;
    if (selected.has(entry.message.id)) continue;
    selected.set(entry.message.id, entry.message);
    directHitIds.add(entry.message.id);
  }

  const candidates = [...selected.values()].sort((a, b) => {
    if (a.channelId !== b.channelId) return a.channelId.localeCompare(b.channelId);
    return a.createdAt - b.createdAt;
  });

  return { candidates, directHits: directHitIds.size };
}
