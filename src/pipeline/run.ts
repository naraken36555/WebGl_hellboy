import type { Guild } from "discord.js";
import { config } from "../config.js";
import { t, type UiLanguage } from "../i18n.js";
import type { DigestReport, KeyPerson } from "../types.js";
import { formatDuration } from "../util/duration.js";
import { analyzeChunks, buildReport } from "./analyze.js";
import { collectMessages } from "./collect.js";
import { expandQuery, selectCandidates } from "./filter.js";
import { computeParticipants, mergeRoles } from "./participants.js";

export interface DigestRequest {
  guild: Guild;
  query: string;
  language: UiLanguage;
  lookbackMs: number;
  channelIds?: string[];
  includeArchivedThreads?: boolean;
  onStatus?: (message: string) => void;
}

export interface DigestResult {
  kind: "report";
  report: DigestReport;
  citations: { label: string; url: string }[];
  keyPeople: KeyPerson[];
  meta: {
    guildName: string;
    channelsScanned: number;
    channelsSkipped: number;
    messagesScanned: number;
    candidates: number;
    lookbackLabel: string;
    truncated: boolean;
  };
}

export interface DigestEmpty {
  kind: "empty";
  reason: "no_channels" | "no_messages" | "no_matches";
  meta: { guildName: string; messagesScanned: number; lookbackLabel: string };
}

export async function runDigest(request: DigestRequest): Promise<DigestResult | DigestEmpty> {
  const strings = t(request.language);
  const since = Date.now() - request.lookbackMs;
  const lookbackLabel = formatDuration(request.lookbackMs);

  request.onStatus?.(strings.collecting);
  const collection = await collectMessages({
    guild: request.guild,
    since,
    channelIds: request.channelIds,
    includeArchivedThreads: request.includeArchivedThreads,
  });

  if (collection.scannedChannels.length === 0 && collection.skippedChannels.length > 0) {
    return {
      kind: "empty",
      reason: "no_channels",
      meta: { guildName: collection.guildName, messagesScanned: 0, lookbackLabel },
    };
  }
  if (collection.messages.length === 0) {
    return {
      kind: "empty",
      reason: "no_messages",
      meta: { guildName: collection.guildName, messagesScanned: 0, lookbackLabel },
    };
  }

  request.onStatus?.(
    `${strings.collected(collection.messages.length, collection.scannedChannels.length)}\n${strings.filtering}`,
  );

  const expanded = await expandQuery(request.query);
  const { candidates } = selectCandidates(collection.messages, expanded, config.maxCandidateMessages);

  if (candidates.length === 0) {
    return {
      kind: "empty",
      reason: "no_matches",
      meta: {
        guildName: collection.guildName,
        messagesScanned: collection.messages.length,
        lookbackLabel,
      },
    };
  }

  request.onStatus?.(strings.analyzing(candidates.length));
  const analysis = await analyzeChunks(candidates, request.query, expanded, (done, total) => {
    if (done % 5 === 0 || done === total) {
      request.onStatus?.(`${strings.analyzing(candidates.length)} (${done}/${total})`);
    }
  });

  if (analysis.findings.length === 0) {
    return {
      kind: "empty",
      reason: "no_matches",
      meta: {
        guildName: collection.guildName,
        messagesScanned: collection.messages.length,
        lookbackLabel,
      },
    };
  }

  request.onStatus?.(strings.summarizing);
  const participants = computeParticipants(candidates, analysis.findings, analysis.contributorRoles);

  const scope = [
    `server "${collection.guildName}"`,
    `${collection.scannedChannels.length} channels`,
    `last ${lookbackLabel}`,
    `${collection.messages.length} messages scanned, ${candidates.length} analyzed`,
    collection.truncated ? "collection limit reached (partial coverage)" : "full coverage of the range",
  ].join(", ");

  const { report, citations } = await buildReport({
    query: request.query,
    language: request.language,
    scope,
    findings: analysis.findings,
    candidates,
    participants,
    contributorRoles: analysis.contributorRoles,
  });

  return {
    kind: "report",
    report,
    citations,
    keyPeople: mergeRoles(participants, report.keyPeople),
    meta: {
      guildName: collection.guildName,
      channelsScanned: collection.scannedChannels.length,
      channelsSkipped: collection.skippedChannels.length,
      messagesScanned: collection.messages.length,
      candidates: candidates.length,
      lookbackLabel,
      truncated: collection.truncated,
    },
  };
}

/** レポートを Markdown に整形する。 */
export function renderReport(result: DigestResult, language: UiLanguage): string {
  const strings = t(language);
  const lines: string[] = [];

  lines.push(`## ${result.report.headline}`, "", result.report.overview, "");

  for (const section of result.report.sections) {
    lines.push(`### ${section.title}`, "", section.body, "");
  }

  if (result.keyPeople.length > 0) {
    lines.push(`### ${strings.headers.keyPeople}`, "");
    for (const person of result.keyPeople.slice(0, 8)) {
      lines.push(
        `- **<@${person.userId}>** — ${person.role} _(${person.messageCount} ${strings.messages} · ${person.citedFindings} ${strings.citedIn})_`,
      );
    }
    lines.push("");
  }

  if (result.report.openQuestions.length > 0) {
    lines.push(`### ${strings.headers.openQuestions}`, "");
    for (const question of result.report.openQuestions) lines.push(`- ${question}`);
    lines.push("");
  }

  if (result.citations.length > 0) {
    lines.push(`### ${strings.headers.sources}`, "");
    result.citations.forEach((citation, index) => {
      lines.push(`${index + 1}. [${citation.label}](${citation.url})`);
    });
    lines.push("");
  }

  lines.push(
    `---`,
    `_${strings.scopeLine(
      result.meta.guildName,
      result.meta.channelsScanned,
      result.meta.lookbackLabel,
      result.meta.messagesScanned,
    )}_`,
  );
  if (result.meta.truncated) lines.push(`_${strings.truncatedNotice}_`);
  if (result.meta.channelsSkipped > 0) {
    lines.push(`_${strings.skippedNotice(result.meta.channelsSkipped)}_`);
  }

  return lines.join("\n");
}
