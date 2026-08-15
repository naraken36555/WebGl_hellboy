import assert from "node:assert/strict";
import { test } from "node:test";

// config.ts は必須の環境変数が無いと throw するため、import 前にダミーを入れる。
process.env.DISCORD_TOKEN ??= "test-token";
process.env.DISCORD_CLIENT_ID ??= "test-client";
process.env.ANTHROPIC_API_KEY ??= "test-key";

const { parseDuration, formatDuration } = await import("../src/util/duration.js");
const { detectLanguage } = await import("../src/i18n.js");
const { selectCandidates } = await import("../src/pipeline/filter.js");
const { computeParticipants, mergeRoles } = await import("../src/pipeline/participants.js");
type CollectedMessage = import("../src/types.js").CollectedMessage;
type ExpandedQuery = import("../src/types.js").ExpandedQuery;
type Finding = import("../src/types.js").Finding;

const HOUR = 60 * 60 * 1000;

function message(overrides: Partial<CollectedMessage> & { id: string }): CollectedMessage {
  return {
    channelId: "c1",
    channelName: "modding",
    parentChannelName: null,
    authorId: "u1",
    authorName: "alice",
    createdAt: 1_700_000_000_000,
    content: "",
    attachments: [],
    replyToId: null,
    reactionCount: 0,
    jumpUrl: `https://discord.com/channels/g/c1/${overrides.id}`,
    ...overrides,
  };
}

test("parseDuration understands the supported unit suffixes", () => {
  assert.equal(parseDuration("48h"), 48 * HOUR);
  assert.equal(parseDuration("7d"), 7 * 24 * HOUR);
  assert.equal(parseDuration("2w"), 14 * 24 * HOUR);
  assert.equal(parseDuration("3m"), 90 * 24 * HOUR);
  // 単位なしは日として扱う。
  assert.equal(parseDuration("5"), 5 * 24 * HOUR);
  assert.equal(parseDuration(" 10d "), 10 * 24 * HOUR);
});

test("parseDuration rejects malformed input", () => {
  assert.equal(parseDuration("0d"), null);
  assert.equal(parseDuration("-3d"), null);
  assert.equal(parseDuration("soon"), null);
  assert.equal(parseDuration("7 days"), null);
});

test("formatDuration round-trips the common cases", () => {
  assert.equal(formatDuration(parseDuration("7d")!), "1w");
  assert.equal(formatDuration(parseDuration("3d")!), "3d");
  assert.equal(formatDuration(parseDuration("12h")!), "12h");
});

test("detectLanguage distinguishes the four supported scripts", () => {
  assert.equal(detectLanguage("シェーダーの解析状況を教えて"), "ja");
  assert.equal(detectLanguage("请告诉我着色器的分析进度"), "zh");
  assert.equal(detectLanguage("셰이더 분석 진행 상황을 알려줘"), "ko");
  assert.equal(detectLanguage("What is the shader analysis status?"), "en");
  // かなを含む混在文は日本語として扱う。
  assert.equal(detectLanguage("shader の解析状況"), "ja");
});

test("selectCandidates matches CJK keywords by substring and Latin by word boundary", () => {
  const query: ExpandedQuery = { restated: "shader work", keywords: ["shader", "シェーダー"], exclusions: [] };
  const messages = [
    message({ id: "1", content: "shader compilation finally works" }),
    message({ id: "2", content: "シェーダーのダンプに成功した" }),
    // "shaders" は語境界の外側が s なので誤爆させない…が、複合語の一部は拾わない方針。
    message({ id: "3", content: "unrelated chatter about lunch", createdAt: 1_700_000_000_000 + 10 * HOUR }),
  ];

  const { candidates, directHits } = selectCandidates(messages, query, 50);
  const ids = candidates.map((m) => m.id);

  assert.equal(directHits, 2);
  assert.ok(ids.includes("1"));
  assert.ok(ids.includes("2"));
  // 10 時間離れた無関係な発言は文脈としても引き込まない。
  assert.ok(!ids.includes("3"));
});

test("selectCandidates pulls in nearby messages as conversation context", () => {
  const base = 1_700_000_000_000;
  const query: ExpandedQuery = { restated: "shader work", keywords: ["shader"], exclusions: [] };
  const messages = [
    message({ id: "10", content: "anyone looked at the vertex format?", createdAt: base }),
    message({ id: "11", content: "the shader constant buffer is at 0x40", createdAt: base + 60_000 }),
    message({ id: "12", content: "confirmed, matches my dump", createdAt: base + 120_000 }),
  ];

  const ids = selectCandidates(messages, query, 50).candidates.map((m) => m.id);

  // ヒットは 11 だけだが、前後の 10 と 12 が無いと意味が取れない。
  assert.deepEqual(ids, ["10", "11", "12"]);
});

test("selectCandidates honours exclusions and the candidate limit", () => {
  const query: ExpandedQuery = { restated: "shader", keywords: ["shader"], exclusions: ["shadertoy"] };
  const messages = [
    message({ id: "1", content: "shader dump progress" }),
    message({ id: "2", content: "just a shader on shadertoy, not related", channelId: "c2" }),
  ];

  const ids = selectCandidates(messages, query, 50).candidates.map((m) => m.id);
  assert.ok(ids.includes("1"));
  assert.ok(!ids.includes("2"));

  const many = Array.from({ length: 100 }, (_, i) =>
    message({ id: `m${i}`, content: "shader", createdAt: 1_700_000_000_000 + i * 60_000 }),
  );
  assert.equal(selectCandidates(many, query, 20).candidates.length, 20);
});

test("selectCandidates pulls in the parent of a reply", () => {
  const base = 1_700_000_000_000;
  const query: ExpandedQuery = { restated: "shader", keywords: ["shader"], exclusions: [] };
  const messages = [
    // 別チャンネルかつ遠い時刻なので、近傍補完では拾われない。
    message({ id: "100", content: "here is the format table", channelId: "c9", createdAt: base }),
    message({ id: "101", content: "that shader table was right", replyToId: "100", createdAt: base + 50 * HOUR }),
  ];

  const ids = selectCandidates(messages, query, 50).candidates.map((m) => m.id);
  assert.ok(ids.includes("100"));
  assert.ok(ids.includes("101"));
});

test("computeParticipants ranks by cited findings before raw message count", () => {
  const chatty = Array.from({ length: 30 }, (_, i) =>
    message({ id: `c${i}`, authorId: "chatty", authorName: "chatty" }),
  );
  const decisive = [
    message({ id: "d1", authorId: "decisive", authorName: "decisive" }),
    message({ id: "d2", authorId: "decisive", authorName: "decisive" }),
  ];

  const findings: Finding[] = [
    {
      claim: "constant buffer layout identified",
      status: "established",
      topic: "shader",
      evidenceMessageIds: ["d1"],
      contributorIds: ["decisive"],
    },
    {
      claim: "bone weights confirmed",
      status: "established",
      topic: "character model",
      evidenceMessageIds: ["d2"],
      contributorIds: ["decisive"],
    },
  ];

  const people = computeParticipants([...chatty, ...decisive], findings, new Map());

  assert.equal(people[0]?.userId, "decisive");
  assert.equal(people[0]?.citedFindings, 2);
  assert.equal(people[0]?.messageCount, 2);
  assert.equal(people[1]?.userId, "chatty");
  assert.equal(people[1]?.citedFindings, 0);
});

test("mergeRoles keeps statistics and drops user IDs the model invented", () => {
  const stats = computeParticipants(
    [message({ id: "1", authorId: "real", authorName: "real" })],
    [],
    new Map(),
  );

  const merged = mergeRoles(stats, [
    { userId: "real", role: "drove the shader work" },
    { userId: "hallucinated", role: "does not exist" },
  ]);

  assert.equal(merged.length, 1);
  assert.equal(merged[0]?.userId, "real");
  assert.equal(merged[0]?.role, "drove the shader work");
  assert.equal(merged[0]?.messageCount, 1);
});

test("supportsAdaptiveThinking gates the models that would 400 on thinking/effort", async () => {
  const { supportsAdaptiveThinking } = await import("../src/anthropic/client.js");

  for (const model of ["claude-opus-5", "claude-opus-4-8", "claude-sonnet-5", "claude-fable-5"]) {
    assert.equal(supportsAdaptiveThinking(model), true, model);
  }
  // これらは adaptive thinking / effort 非対応。渡すと 400 になる。
  for (const model of ["claude-haiku-4-5", "claude-sonnet-4-5", "claude-opus-4-5", "claude-3-haiku-20240307"]) {
    assert.equal(supportsAdaptiveThinking(model), false, model);
  }
});
