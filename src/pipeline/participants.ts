import type { CollectedMessage, Finding, KeyPerson } from "../types.js";

/**
 * 候補メッセージと所見から参加者の統計を作る。
 *
 * 発言数だけでは「よく喋る人」が上位に来てしまうため、所見に引用された回数を
 * 主の指標にし、発言数は副次的な指標として渡す。最終的な順位付けは LLM が
 * 内容を見て決める。
 */
export function computeParticipants(
  candidates: CollectedMessage[],
  findings: Finding[],
  contributorRoles: Map<string, string[]>,
): KeyPerson[] {
  const messageCount = new Map<string, number>();
  const displayName = new Map<string, string>();

  for (const message of candidates) {
    messageCount.set(message.authorId, (messageCount.get(message.authorId) ?? 0) + 1);
    if (!displayName.has(message.authorId)) displayName.set(message.authorId, message.authorName);
  }

  const byId = new Map(candidates.map((m) => [m.id, m]));
  const citedFindings = new Map<string, number>();

  for (const finding of findings) {
    const credited = new Set<string>(finding.contributorIds);
    // 証拠メッセージの投稿者も貢献者として数える。
    for (const messageId of finding.evidenceMessageIds) {
      const message = byId.get(messageId);
      if (message) credited.add(message.authorId);
    }
    for (const userId of credited) {
      citedFindings.set(userId, (citedFindings.get(userId) ?? 0) + 1);
    }
  }

  const userIds = new Set<string>([
    ...messageCount.keys(),
    ...citedFindings.keys(),
    ...contributorRoles.keys(),
  ]);

  const people: KeyPerson[] = [...userIds].map((userId) => ({
    userId,
    displayName: displayName.get(userId) ?? userId,
    messageCount: messageCount.get(userId) ?? 0,
    citedFindings: citedFindings.get(userId) ?? 0,
    role: "",
  }));

  people.sort((a, b) => {
    if (b.citedFindings !== a.citedFindings) return b.citedFindings - a.citedFindings;
    return b.messageCount - a.messageCount;
  });

  return people;
}

/** LLM が返した役割説明を統計にマージする。 */
export function mergeRoles(
  stats: KeyPerson[],
  ranked: { userId: string; role: string }[],
): KeyPerson[] {
  const byId = new Map(stats.map((person) => [person.userId, person]));
  const merged: KeyPerson[] = [];

  for (const entry of ranked) {
    const stat = byId.get(entry.userId);
    if (!stat) continue; // 存在しない ID は捨てる。
    merged.push({ ...stat, role: entry.role });
  }

  return merged;
}
