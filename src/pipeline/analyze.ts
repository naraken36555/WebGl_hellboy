import { config } from "../config.js";
import { callJson } from "../anthropic/client.js";
import { chunkAnalysisSchema, digestReportSchema } from "../anthropic/schemas.js";
import {
  CHUNK_ANALYSIS_SYSTEM,
  REPORT_SYSTEM,
  chunkAnalysisUser,
  reportUser,
} from "../anthropic/prompts.js";
import type { UiLanguage } from "../i18n.js";
import type {
  ChunkAnalysis,
  CollectedMessage,
  DigestReport,
  ExpandedQuery,
  Finding,
  KeyPerson,
} from "../types.js";

/** 1 チャンクあたりのメッセージ数。 */
const CHUNK_SIZE = 120;
/** map フェーズの同時実行数。レート制限とのバランスで決めている。 */
const CONCURRENCY = 4;
/** 1 メッセージあたりの本文の最大文字数。長文の貼り付けで枠を食い潰さないための上限。 */
const MAX_CONTENT_CHARS = 1_200;

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}…[truncated]`;
}

function formatTimestamp(ms: number): string {
  return new Date(ms).toISOString().replace("T", " ").slice(0, 16);
}

/** LLM に渡すメッセージ表現。ID をそのまま引用させるため行頭に置く。 */
export function renderMessages(messages: CollectedMessage[]): string {
  return messages
    .map((message) => {
      const channel = message.parentChannelName
        ? `${message.parentChannelName}/${message.channelName}`
        : message.channelName;
      const header = `[${message.id}] #${channel} ${formatTimestamp(message.createdAt)} ${message.authorName} (user:${message.authorId})`;
      const reply = message.replyToId ? `\n  ↳ reply to [${message.replyToId}]` : "";
      const files =
        message.attachments.length > 0 ? `\n  attachments: ${message.attachments.join(", ")}` : "";
      return `${header}${reply}${files}\n${truncate(message.content, MAX_CONTENT_CHARS)}`;
    })
    .join("\n\n");
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/** 同時実行数を制限しつつ全件処理する。 */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function run(): Promise<void> {
    while (true) {
      const index = cursor;
      cursor += 1;
      const item = items[index];
      if (item === undefined) return;
      results[index] = await worker(item, index);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
  return results;
}

export interface AnalysisOutcome {
  findings: Finding[];
  /** userId -> その人物の役割メモ (チャンクごとの記述をまとめたもの)。 */
  contributorRoles: Map<string, string[]>;
  chunksAnalyzed: number;
  chunksRelevant: number;
}

/** map フェーズ: チャンクごとに所見を抽出する。 */
export async function analyzeChunks(
  candidates: CollectedMessage[],
  query: string,
  expanded: ExpandedQuery,
  onProgress?: (done: number, total: number) => void,
): Promise<AnalysisOutcome> {
  const chunks = chunk(candidates, CHUNK_SIZE);
  let done = 0;

  const analyses = await mapWithConcurrency(chunks, CONCURRENCY, async (batch) => {
    try {
      const analysis = await callJson<ChunkAnalysis>({
        model: config.triageModel,
        system: CHUNK_ANALYSIS_SYSTEM,
        user: chunkAnalysisUser({
          query,
          restated: expanded.restated,
          messagesBlock: renderMessages(batch),
        }),
        schema: chunkAnalysisSchema,
        maxTokens: 8_000,
        effort: "medium",
      });
      return analysis;
    } catch (error) {
      // 1 チャンクの失敗で全体を落とさない。抽出できた分で先に進む。
      console.error("[analyze] chunk failed:", error instanceof Error ? error.message : error);
      return { findings: [], contributors: [], irrelevant: true } satisfies ChunkAnalysis;
    } finally {
      done += 1;
      onProgress?.(done, chunks.length);
    }
  });

  const findings: Finding[] = [];
  const contributorRoles = new Map<string, string[]>();
  let chunksRelevant = 0;

  for (const analysis of analyses) {
    if (!analysis.irrelevant) chunksRelevant += 1;
    findings.push(...analysis.findings);
    for (const contributor of analysis.contributors) {
      const existing = contributorRoles.get(contributor.userId);
      if (existing) existing.push(contributor.role);
      else contributorRoles.set(contributor.userId, [contributor.role]);
    }
  }

  return { findings, contributorRoles, chunksAnalyzed: chunks.length, chunksRelevant };
}

export interface ReportInput {
  query: string;
  language: UiLanguage;
  scope: string;
  findings: Finding[];
  candidates: CollectedMessage[];
  participants: KeyPerson[];
  contributorRoles: Map<string, string[]>;
}

export interface ReportOutcome {
  report: DigestReport;
  /** [#N] 引用番号 -> ジャンプ URL。 */
  citations: { label: string; url: string }[];
}

/** 所見に含まれる証拠メッセージへ連番を振る。 */
function buildCitationIndex(
  findings: Finding[],
  candidates: CollectedMessage[],
): { numbers: Map<string, number>; citations: { label: string; url: string }[] } {
  const byId = new Map(candidates.map((m) => [m.id, m]));
  const numbers = new Map<string, number>();
  const citations: { label: string; url: string }[] = [];

  for (const finding of findings) {
    for (const messageId of finding.evidenceMessageIds) {
      if (numbers.has(messageId)) continue;
      const message = byId.get(messageId);
      if (!message) continue; // 幻の ID は採番しない。
      const number = citations.length + 1;
      numbers.set(messageId, number);
      const channel = message.parentChannelName
        ? `${message.parentChannelName}/${message.channelName}`
        : message.channelName;
      citations.push({
        label: `#${channel} · ${message.authorName} · ${formatTimestamp(message.createdAt)}`,
        url: message.jumpUrl,
      });
    }
  }

  return { numbers, citations };
}

function renderFindings(findings: Finding[], numbers: Map<string, number>): string {
  return findings
    .map((finding, index) => {
      const evidence = finding.evidenceMessageIds
        .map((id) => numbers.get(id))
        .filter((n): n is number => n !== undefined)
        .map((n) => `[#${n}]`)
        .join(" ");
      const contributors =
        finding.contributorIds.length > 0 ? ` contributors: ${finding.contributorIds.join(", ")}` : "";
      return `${index + 1}. (${finding.status} · ${finding.topic}) ${finding.claim} ${evidence}${contributors}`;
    })
    .join("\n");
}

function renderParticipants(participants: KeyPerson[], roles: Map<string, string[]>): string {
  return participants
    .slice(0, 25)
    .map((person) => {
      const notes = roles.get(person.userId) ?? [];
      const noteText = notes.length > 0 ? ` | observed: ${notes.slice(0, 4).join(" / ")}` : "";
      return `user:${person.userId} name:${person.displayName} messages:${person.messageCount} cited_findings:${person.citedFindings}${noteText}`;
    })
    .join("\n");
}

/** reduce フェーズ: 所見を統合してレポートにする。 */
export async function buildReport(input: ReportInput): Promise<ReportOutcome> {
  const { numbers, citations } = buildCitationIndex(input.findings, input.candidates);

  const report = await callJson<DigestReport>({
    model: config.model,
    system: REPORT_SYSTEM,
    user: reportUser({
      query: input.query,
      language: input.language,
      scope: input.scope,
      findingsBlock: renderFindings(input.findings, numbers),
      participantsBlock: renderParticipants(input.participants, input.contributorRoles),
    }),
    schema: digestReportSchema,
    maxTokens: 24_000,
    effort: "high",
  });

  return { report, citations };
}
