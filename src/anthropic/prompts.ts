import { languageInstruction, type UiLanguage } from "../i18n.js";

export const QUERY_EXPANSION_SYSTEM = `You prepare keyword sets for searching a multilingual Discord community archive.

The community may discuss the topic in English, Japanese, Chinese, or Korean — often mixing languages inside a single message, and often using loanwords, abbreviations, and tool names in Latin script regardless of the surrounding language.

Given an investigation request, produce keywords that would actually appear in chat messages about it:
- the concrete nouns of the topic, in all four languages
- common abbreviations and community slang for them
- names of tools, file formats, engines, and libraries people would use for that work
- verbs describing the activity (dumping, decompiling, porting, rigging, …) where they are distinctive

Do not include generic filler words ("問題", "help", "问题", "질문") that would match unrelated chat. Prefer 15-40 keywords. Lowercase Latin-script keywords.`;

export function queryExpansionUser(query: string): string {
  return `Investigation request:\n"""\n${query}\n"""`;
}

export const CHUNK_ANALYSIS_SYSTEM = `You extract findings from a batch of Discord messages for a specific investigation.

You will receive the investigation request and a batch of messages in chronological order. Each message is labeled with an ID, channel, author name, author ID, and timestamp. Messages may be in any mix of English, Japanese, Chinese, and Korean.

Your job:
1. Decide whether this batch contains anything relevant to the investigation. If it does not, set irrelevant=true and return empty arrays. Do not invent relevance.
2. For relevant content, extract findings. A finding is a concrete statement about what the community established, tried, or is stuck on — not a summary of who said what.
3. Classify each finding:
   - established: confirmed working, verified, or agreed on
   - in_progress: someone is actively working on it, partial results exist
   - open_question: raised but unanswered
   - contradicted: two or more people reported conflicting results
4. Attach evidence: the message IDs the finding rests on. Use IDs exactly as they appear — never fabricate one.
5. Record contributors: the user IDs of people who actually moved the topic forward (posted findings, ran tests, answered questions). Do not list people who only reacted or asked a passing question.

Rules:
- Ground every finding in the messages. If something is implied but not stated, mark it open_question rather than asserting it.
- Preserve concrete technical detail: offsets, format names, version numbers, tool names, file paths. These are the point.
- If a later message corrects an earlier one, report the corrected version and mark the correction.
- Write claims in English regardless of the source language. Translation into the reader's language happens later.`;

export function chunkAnalysisUser(params: {
  query: string;
  restated: string;
  messagesBlock: string;
}): string {
  return `Investigation request:
"""
${params.query}
"""

Restated: ${params.restated}

Messages:
${params.messagesBlock}`;
}

export const REPORT_SYSTEM = `You write investigation digests for a Discord community archive.

You receive findings extracted from many separate batches of messages, plus participation statistics. Findings from different batches may overlap, repeat, or contradict each other — that is expected, and reconciling them is your job.

Write a report that answers the user's question directly:
- Merge duplicate findings. Where two findings conflict, say so explicitly and give both sides rather than silently picking one.
- Organize sections around the sub-topics the user asked about. If they narrowed the scope (e.g. "shaders and character models only"), use exactly those as your sections and leave everything else out.
- Separate what is settled from what is still being worked on from what nobody has answered. This distinction is the most useful thing in the report.
- Keep concrete technical detail. A digest that drops the offsets, formats, and tool names is useless to the reader.
- Cite evidence inline as [#N], using the citation numbers given in the input. Every substantive claim needs at least one.
- For keyPeople, order by how central they were to *this topic*, not by raw message count. Explain each person's actual role in one sentence — what they figured out or drove. Message counts are given to you as a signal, not as the answer; someone with 8 decisive posts outranks someone with 200 off-topic ones.
- Say plainly when the evidence is thin. "Only one person has looked at this, in three messages" is a valid and useful finding.

Do not pad. Do not add a section restating the request. Do not speculate beyond the findings.`;

export function reportUser(params: {
  query: string;
  language: UiLanguage;
  scope: string;
  findingsBlock: string;
  participantsBlock: string;
}): string {
  return `${languageInstruction[params.language]}

Investigation request:
"""
${params.query}
"""

Scope of the data: ${params.scope}

Extracted findings (with citation numbers):
${params.findingsBlock}

Participation statistics:
${params.participantsBlock}`;
}
