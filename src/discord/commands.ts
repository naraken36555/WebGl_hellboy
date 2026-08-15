import { SlashCommandBuilder } from "discord.js";

export const SUMMARIZE_COMMAND = "summarize";
export const SERVERS_COMMAND = "servers";

export const summarizeCommand = new SlashCommandBuilder()
  .setName(SUMMARIZE_COMMAND)
  .setDescription("Investigate a topic across a server's history and summarize it")
  .setDescriptionLocalizations({
    ja: "サーバーの会話履歴から指定した話題を調査して要約します",
    "zh-CN": "调查服务器历史记录中的指定话题并生成摘要",
    ko: "서버 대화 기록에서 지정한 주제를 조사해 요약합니다",
  })
  .addStringOption((option) =>
    option
      .setName("query")
      .setDescription("What do you want to know? Write it as a sentence.")
      .setDescriptionLocalizations({
        ja: "知りたいことを文章で書いてください",
        "zh-CN": "用一句话描述你想了解的内容",
        ko: "알고 싶은 내용을 문장으로 적어주세요",
      })
      .setRequired(true)
      .setMaxLength(1_000),
  )
  .addStringOption((option) =>
    option
      .setName("server")
      .setDescription("Target server (defaults to the current one)")
      .setDescriptionLocalizations({
        ja: "調査対象のサーバー (省略時は現在のサーバー)",
        "zh-CN": "调查对象服务器（默认为当前服务器）",
        ko: "조사 대상 서버 (생략 시 현재 서버)",
      })
      .setAutocomplete(true),
  )
  .addStringOption((option) =>
    option
      .setName("since")
      .setDescription("How far back to look, e.g. 7d / 48h / 2w / 3m")
      .setDescriptionLocalizations({
        ja: "遡る期間 (例: 7d / 48h / 2w / 3m)",
        "zh-CN": "回溯时间范围（例：7d / 48h / 2w / 3m）",
        ko: "조회 기간 (예: 7d / 48h / 2w / 3m)",
      }),
  )
  .addStringOption((option) =>
    option
      .setName("channels")
      .setDescription("Limit to these channels (names or IDs, comma separated)")
      .setDescriptionLocalizations({
        ja: "対象チャンネルを限定 (名前または ID をカンマ区切り)",
        "zh-CN": "限定频道（名称或 ID，用逗号分隔）",
        ko: "대상 채널 한정 (이름 또는 ID, 쉼표로 구분)",
      }),
  )
  .addStringOption((option) =>
    option
      .setName("lang")
      .setDescription("Output language")
      .setDescriptionLocalizations({
        ja: "出力言語",
        "zh-CN": "输出语言",
        ko: "출력 언어",
      })
      .addChoices(
        { name: "auto (match the query)", value: "auto" },
        { name: "日本語", value: "ja" },
        { name: "English", value: "en" },
        { name: "中文", value: "zh" },
        { name: "한국어", value: "ko" },
      ),
  )
  .addBooleanOption((option) =>
    option
      .setName("public")
      .setDescription("Post the result visibly in the channel (default: only you)")
      .setDescriptionLocalizations({
        ja: "結果をチャンネルに公開する (既定: 自分にだけ表示)",
        "zh-CN": "在频道中公开结果（默认：仅自己可见）",
        ko: "결과를 채널에 공개 (기본: 나만 보기)",
      }),
  );

export const serversCommand = new SlashCommandBuilder()
  .setName(SERVERS_COMMAND)
  .setDescription("List the servers this bot can read")
  .setDescriptionLocalizations({
    ja: "この Bot が読み取れるサーバーの一覧を表示します",
    "zh-CN": "列出此机器人可读取的服务器",
    ko: "이 봇이 읽을 수 있는 서버 목록을 표시합니다",
  });

export const commands = [summarizeCommand, serversCommand];
