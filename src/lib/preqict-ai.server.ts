/**
 * PreQict AI Chat Engine
 * Handles conversation with Groq with strict token management
 */

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

/**
 * Estimate token count (rough approximation: 1 token ≈ 4 characters)
 */
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Truncate conversation history to fit within token budget
 */
function truncateHistory(
  history: ChatMessage[],
  maxTokens: number = 1500
): ChatMessage[] {
  const truncated: ChatMessage[] = [];
  let currentTokens = 0;

  // Work backwards from most recent
  for (let i = history.length - 1; i >= 0; i--) {
    const msgTokens = estimateTokens(history[i].content);
    if (currentTokens + msgTokens > maxTokens) {
      break;
    }
    truncated.unshift(history[i]);
    currentTokens += msgTokens;
  }

  return truncated;
}

export async function chatWithAI(
  systemPrompt: string,
  userMessage: string,
  groqApiKey: string,
  history: ChatMessage[] = []
): Promise<string> {
  console.log("[PREQICT_AI] Calling Groq...");

  // Token budget management
  const MAX_INPUT_TOKENS = 6000; // Leave room for Groq's TPM limit
  const MAX_OUTPUT_TOKENS = 500; // Keep responses concise

  const systemTokens = estimateTokens(systemPrompt);
  const userTokens = estimateTokens(userMessage);

  console.log(
    `[PREQICT_AI] Token estimate: system=${systemTokens}, user=${userTokens}`
  );

  // Truncate history to fit budget
  const availableForHistory = MAX_INPUT_TOKENS - systemTokens - userTokens - 200; // 200 buffer
  const truncatedHistory = truncateHistory(history, Math.max(0, availableForHistory));

  console.log(
    `[PREQICT_AI] Using ${truncatedHistory.length}/${history.length} history messages`
  );

  const messages = [
    {
      role: "system" as const,
      content: systemPrompt,
    },
    ...truncatedHistory.map((msg) => ({
      role: msg.role,
      content: msg.content,
    })),
    {
      role: "user" as const,
      content: userMessage,
    },
  ];

  try {
    const response = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${groqApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "openai/gpt-oss-120b",
          messages,
          temperature: 0.7,
          max_tokens: MAX_OUTPUT_TOKENS,
          top_p: 0.9,
        }),
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`[PREQICT_AI] ❌ Groq error ${response.status}:`, errorText);

      // Parse error for specific issues
      if (errorText.includes("rate_limit") || errorText.includes("TPM")) {
        throw new Error("rate_limit");
      }

      throw new Error(`Groq API error: ${response.status}`);
    }

    const data = (await response.json()) as any;
    const reply = String(
      data.choices?.[0]?.message?.content || "I couldn't generate a response."
    );

    // Log usage if available
    if (data.usage) {
      console.log(
        `[PREQICT_AI] ✅ Tokens used: ${data.usage.total_tokens} (prompt: ${data.usage.prompt_tokens}, completion: ${data.usage.completion_tokens})`
      );
    } else {
      console.log("[PREQICT_AI] ✅ Response generated");
    }

    return reply;
  } catch (error: any) {
    console.error("[PREQICT_AI] ❌ Fatal error:", error);
    throw error;
  }
}
