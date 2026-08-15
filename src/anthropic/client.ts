import Anthropic from "@anthropic-ai/sdk";
import { config } from "../config.js";

export const anthropic = new Anthropic({ apiKey: config.anthropicApiKey });

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/**
 * アダプティブ思考と effort に対応しているモデル。
 * 対応していないモデル (Haiku 4.5 など) にこれらを渡すと 400 になるため、
 * モデル ID を見て送るパラメータを変える。
 */
const ADAPTIVE_THINKING_MODELS = [
  /^claude-fable-5/,
  /^claude-mythos-5/,
  /^claude-opus-5/,
  /^claude-opus-4-[678]/,
  /^claude-sonnet-5/,
  /^claude-sonnet-4-6/,
];

export function supportsAdaptiveThinking(model: string): boolean {
  return ADAPTIVE_THINKING_MODELS.some((pattern) => pattern.test(model));
}

/** モデルに応じた thinking / effort の指定を組み立てる。 */
function reasoningParams(
  model: string,
  effort: Effort,
): { thinking?: { type: "adaptive" }; effort?: Effort } {
  if (!supportsAdaptiveThinking(model)) return {};
  return { thinking: { type: "adaptive" }, effort };
}

function extractText(content: Anthropic.ContentBlock[]): string {
  return content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("");
}

function checkStopReason(message: Anthropic.Message): void {
  if (message.stop_reason === "refusal") {
    throw new Error("モデルがこのリクエストへの応答を拒否しました。クエリの内容を見直してください。");
  }
  if (message.stop_reason === "max_tokens") {
    throw new Error("モデルの出力が上限に達しました。対象範囲を狭めて再実行してください。");
  }
}

interface JsonCallOptions {
  model: string;
  system: string;
  user: string;
  schema: Record<string, unknown>;
  maxTokens?: number;
  effort?: Effort;
}

/**
 * JSON スキーマに沿った構造化出力を 1 回取得する。
 * 大きな出力でも HTTP タイムアウトしないようストリーミングで受ける。
 */
export async function callJson<T>(options: JsonCallOptions): Promise<T> {
  const { thinking, effort } = reasoningParams(options.model, options.effort ?? "medium");

  const stream = anthropic.messages.stream({
    model: options.model,
    max_tokens: options.maxTokens ?? 16_000,
    system: [{ type: "text", text: options.system, cache_control: { type: "ephemeral" } }],
    ...(thinking ? { thinking } : {}),
    output_config: {
      ...(effort ? { effort } : {}),
      format: { type: "json_schema", schema: options.schema },
    },
    messages: [{ role: "user", content: options.user }],
  });

  const message = await stream.finalMessage();
  checkStopReason(message);

  const text = extractText(message.content).trim();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`モデルの応答を JSON として解釈できませんでした: ${text.slice(0, 200)}`);
  }
}
