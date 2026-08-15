/** クエリ展開の出力スキーマ。 */
export const expandedQuerySchema = {
  type: "object",
  properties: {
    restated: { type: "string", description: "One sentence restating what the user wants to know." },
    keywords: {
      type: "array",
      description:
        "Search keywords covering the topic, including synonyms, abbreviations, tool/file-format names, and translations into English, Japanese, Chinese and Korean.",
      items: { type: "string" },
    },
    exclusions: {
      type: "array",
      description: "Terms that look similar but should NOT be treated as relevant. May be empty.",
      items: { type: "string" },
    },
  },
  required: ["restated", "keywords", "exclusions"],
  additionalProperties: false,
} as const;

/** チャンク分析の出力スキーマ。 */
export const chunkAnalysisSchema = {
  type: "object",
  properties: {
    irrelevant: {
      type: "boolean",
      description: "True if this batch contains nothing related to the investigation topic.",
    },
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          claim: { type: "string", description: "What was found, stated concretely." },
          status: {
            type: "string",
            enum: ["established", "in_progress", "open_question", "contradicted"],
          },
          topic: { type: "string", description: "Sub-topic label, e.g. 'shader' or 'character model'." },
          evidenceMessageIds: {
            type: "array",
            description: "IDs of the messages this claim comes from. Use IDs exactly as given.",
            items: { type: "string" },
          },
          contributorIds: {
            type: "array",
            description: "User IDs of the people who established or drove this finding.",
            items: { type: "string" },
          },
        },
        required: ["claim", "status", "topic", "evidenceMessageIds", "contributorIds"],
        additionalProperties: false,
      },
    },
    contributors: {
      type: "array",
      items: {
        type: "object",
        properties: {
          userId: { type: "string" },
          role: { type: "string", description: "One sentence on what this person contributed." },
        },
        required: ["userId", "role"],
        additionalProperties: false,
      },
    },
  },
  required: ["irrelevant", "findings", "contributors"],
  additionalProperties: false,
} as const;

/** 最終レポートの出力スキーマ。 */
export const digestReportSchema = {
  type: "object",
  properties: {
    headline: { type: "string", description: "A single line naming the state of the investigation." },
    overview: { type: "string", description: "2-5 sentences summarizing where things stand." },
    sections: {
      type: "array",
      description: "One section per sub-topic the user asked about.",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          body: {
            type: "string",
            description:
              "Markdown body. Cite evidence inline as [#N] using the citation numbers given in the input.",
          },
        },
        required: ["title", "body"],
        additionalProperties: false,
      },
    },
    keyPeople: {
      type: "array",
      description: "People who drove the discussion, most central first.",
      items: {
        type: "object",
        properties: {
          userId: { type: "string", description: "Discord user ID, exactly as given in the input." },
          role: { type: "string", description: "One sentence on their role in this topic." },
        },
        required: ["userId", "role"],
        additionalProperties: false,
      },
    },
    openQuestions: {
      type: "array",
      description: "Unresolved points, as short sentences.",
      items: { type: "string" },
    },
  },
  required: ["headline", "overview", "sections", "keyPeople", "openQuestions"],
  additionalProperties: false,
} as const;
