import type { OutputLanguage } from "./types.js";

export type UiLanguage = Exclude<OutputLanguage, "auto">;

/** UI 文字列。レポート本文は LLM が生成するので、ここはラベルのみ。 */
export interface Strings {
  languageName: string;
  notAllowed: string;
  guildNotFound: string;
  noReadableChannels: string;
  collecting: string;
  collected: (messages: number, channels: number) => string;
  filtering: string;
  noMatches: string;
  analyzing: (candidates: number) => string;
  summarizing: string;
  failed: string;
  headers: {
    overview: string;
    keyPeople: string;
    openQuestions: string;
    sources: string;
    scope: string;
  };
  scopeLine: (guild: string, channels: number, days: string, messages: number) => string;
  messages: string;
  citedIn: string;
  truncatedNotice: string;
  skippedNotice: (channels: number) => string;
}

const strings: Record<UiLanguage, Strings> = {
  ja: {
    languageName: "日本語",
    notAllowed: "このコマンドを実行する権限がありません。ALLOWED_USER_IDS を確認してください。",
    guildNotFound: "指定されたサーバーが見つかりません。Bot がそのサーバーに参加しているか確認してください。",
    noReadableChannels: "読み取り可能なテキストチャンネルがありません。Bot の権限 (チャンネルを見る / メッセージ履歴を読む) を確認してください。",
    collecting: "メッセージを収集中…",
    collected: (n: number, c: number) => `${c} チャンネルから ${n} 件のメッセージを収集しました。`,
    filtering: "関連するメッセージを絞り込み中…",
    noMatches: "指定された話題に関連するメッセージが見つかりませんでした。期間を延ばすか、キーワードを変えてみてください。",
    analyzing: (n: number) => `${n} 件の候補を分析中…`,
    summarizing: "要約を作成中…",
    failed: "処理中にエラーが発生しました",
    headers: {
      overview: "概要",
      keyPeople: "議論の中心人物",
      openQuestions: "未解決の論点",
      sources: "出典",
      scope: "調査範囲",
    },
    scopeLine: (guild: string, channels: number, days: string, msgs: number) =>
      `サーバー: ${guild} / チャンネル: ${channels} / 期間: ${days} / 走査: ${msgs} 件`,
    messages: "発言",
    citedIn: "引用",
    truncatedNotice: "※ 収集上限に達したため、期間内の一部のみを対象にしています。",
    skippedNotice: (n: number) => `※ 権限不足のため ${n} チャンネルをスキップしました。`,
  },
  en: {
    languageName: "English",
    notAllowed: "You are not allowed to run this command. Check ALLOWED_USER_IDS.",
    guildNotFound: "Server not found. Make sure the bot is a member of that server.",
    noReadableChannels: "No readable text channels. Check the bot's View Channel / Read Message History permissions.",
    collecting: "Collecting messages…",
    collected: (n: number, c: number) => `Collected ${n} messages from ${c} channels.`,
    filtering: "Narrowing down relevant messages…",
    noMatches: "No messages matched that topic. Try a longer time range or different wording.",
    analyzing: (n: number) => `Analyzing ${n} candidate messages…`,
    summarizing: "Writing the summary…",
    failed: "Something went wrong",
    headers: {
      overview: "Overview",
      keyPeople: "Key people in the discussion",
      openQuestions: "Open questions",
      sources: "Sources",
      scope: "Scope",
    },
    scopeLine: (guild: string, channels: number, days: string, msgs: number) =>
      `Server: ${guild} / Channels: ${channels} / Range: ${days} / Scanned: ${msgs} messages`,
    messages: "messages",
    citedIn: "cited",
    truncatedNotice: "Note: the collection limit was reached, so only part of the range was analyzed.",
    skippedNotice: (n: number) => `Note: skipped ${n} channels due to missing permissions.`,
  },
  zh: {
    languageName: "中文",
    notAllowed: "你没有执行此命令的权限，请检查 ALLOWED_USER_IDS。",
    guildNotFound: "找不到该服务器。请确认机器人已加入该服务器。",
    noReadableChannels: "没有可读取的文字频道。请检查机器人的「查看频道 / 读取消息历史」权限。",
    collecting: "正在收集消息…",
    collected: (n: number, c: number) => `已从 ${c} 个频道收集 ${n} 条消息。`,
    filtering: "正在筛选相关消息…",
    noMatches: "没有找到与该主题相关的消息。请尝试延长时间范围或更换关键词。",
    analyzing: (n: number) => `正在分析 ${n} 条候选消息…`,
    summarizing: "正在生成摘要…",
    failed: "处理过程中发生错误",
    headers: {
      overview: "概述",
      keyPeople: "讨论的核心人物",
      openQuestions: "未解决的问题",
      sources: "来源",
      scope: "调查范围",
    },
    scopeLine: (guild: string, channels: number, days: string, msgs: number) =>
      `服务器：${guild} / 频道：${channels} / 时间范围：${days} / 已扫描：${msgs} 条`,
    messages: "条发言",
    citedIn: "被引用",
    truncatedNotice: "※ 已达到收集上限，仅分析了该时间范围的一部分。",
    skippedNotice: (n: number) => `※ 因权限不足跳过了 ${n} 个频道。`,
  },
  ko: {
    languageName: "한국어",
    notAllowed: "이 명령을 실행할 권한이 없습니다. ALLOWED_USER_IDS를 확인하세요.",
    guildNotFound: "서버를 찾을 수 없습니다. 봇이 해당 서버에 참여 중인지 확인하세요.",
    noReadableChannels: "읽을 수 있는 텍스트 채널이 없습니다. 봇의 채널 보기 / 메시지 기록 읽기 권한을 확인하세요.",
    collecting: "메시지를 수집하는 중…",
    collected: (n: number, c: number) => `${c}개 채널에서 ${n}개의 메시지를 수집했습니다.`,
    filtering: "관련 메시지를 추리는 중…",
    noMatches: "해당 주제와 관련된 메시지를 찾지 못했습니다. 기간을 늘리거나 키워드를 바꿔보세요.",
    analyzing: (n: number) => `${n}개의 후보 메시지를 분석하는 중…`,
    summarizing: "요약을 작성하는 중…",
    failed: "처리 중 오류가 발생했습니다",
    headers: {
      overview: "개요",
      keyPeople: "논의의 중심 인물",
      openQuestions: "미해결 쟁점",
      sources: "출처",
      scope: "조사 범위",
    },
    scopeLine: (guild: string, channels: number, days: string, msgs: number) =>
      `서버: ${guild} / 채널: ${channels} / 기간: ${days} / 스캔: ${msgs}건`,
    messages: "발언",
    citedIn: "인용",
    truncatedNotice: "※ 수집 상한에 도달하여 기간의 일부만 분석했습니다.",
    skippedNotice: (n: number) => `※ 권한 부족으로 ${n}개 채널을 건너뛰었습니다.`,
  },
};

export function t(lang: UiLanguage): Strings {
  return strings[lang];
}

/** LLM への出力言語指示。 */
export const languageInstruction: Record<UiLanguage, string> = {
  ja: "Write the entire report in Japanese (日本語).",
  en: "Write the entire report in English.",
  zh: "Write the entire report in Simplified Chinese (简体中文).",
  ko: "Write the entire report in Korean (한국어).",
};

const scriptPatterns: { lang: UiLanguage; pattern: RegExp }[] = [
  // ハングル
  { lang: "ko", pattern: /[가-힯ᄀ-ᇿ]/ },
  // かな (漢字だけだと中国語と区別できないため、かなの有無で判定する)
  { lang: "ja", pattern: /[぀-ゟ゠-ヿ]/ },
  // 漢字
  { lang: "zh", pattern: /[一-鿿]/ },
];

/**
 * クエリ本文から出力言語を推定する。
 * かな > ハングル > 漢字 の順で判定し、どれも無ければ英語。
 */
export function detectLanguage(text: string): UiLanguage {
  for (const { lang, pattern } of scriptPatterns) {
    if (pattern.test(text)) return lang;
  }
  return "en";
}

export function resolveLanguage(requested: OutputLanguage, queryText: string): UiLanguage {
  return requested === "auto" ? detectLanguage(queryText) : requested;
}
