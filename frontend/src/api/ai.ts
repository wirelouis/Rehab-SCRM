import type { Customer } from "@/stores/workspace";

export interface AiConfig {
  enabled: boolean;
  baseUrl: string;
  model: string;
  apiKey: string;
  temperature: number;
}

export type AiMode = "insight" | "memberMessage" | "teamPlan";

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** 直连 OpenAI 兼容 /chat/completions（沿用 legacy app.js L1872 实现） */
export async function chatCompletion(cfg: AiConfig, messages: ChatMessage[]): Promise<string> {
  const url = String(cfg.baseUrl || "").replace(/\/+$/, "") + "/chat/completions";
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + cfg.apiKey,
    },
    body: JSON.stringify({
      model: cfg.model,
      temperature: Number(cfg.temperature) || 0.4,
      messages,
    }),
  });

  if (!response.ok) {
    throw new Error(await response.text());
  }

  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  return Array.isArray(content)
    ? content
        .map((part: any) => (typeof part === "string" ? part : part.text || ""))
        .join("")
        .trim()
    : String(content || "").trim();
}

function isConfigured(cfg: AiConfig): boolean {
  return Boolean(cfg.enabled && cfg.baseUrl && cfg.model && cfg.apiKey);
}

export async function testConnection(cfg: AiConfig): Promise<{ ok: boolean; message: string }> {
  if (!isConfigured(cfg)) {
    return { ok: false, message: "请先补全并启用 AI 配置" };
  }
  try {
    const result = await chatCompletion(cfg, [{ role: "user", content: "请只回复：连接成功" }]);
    return { ok: true, message: "AI 连接成功：" + result };
  } catch {
    return { ok: false, message: "AI 连接失败，请检查接口地址和密钥" };
  }
}

const SYSTEM_PROMPTS: Record<AiMode, string> = {
  insight: "你是康复门店的资深运营顾问，请输出今日运营洞察、风险判断和下一步动作。",
  memberMessage: "你是康复门店顾问，请生成一段可直接发给客户的中文消息，简洁自然，不要过度营销。",
  teamPlan: "你是门店执行助理，请生成内部执行脚本，分成开场、判断和收尾动作。",
};

export async function generateForCustomer(cfg: AiConfig, customer: Customer, mode: AiMode): Promise<string> {
  if (!isConfigured(cfg)) {
    throw new Error("AI 未配置");
  }
  const context = JSON.stringify(
    {
      客户: customer.name,
      阶段: customer.stage,
      状态: customer.status,
      风险: customer.riskLevel,
      问题: customer.issue,
      目标: customer.goal,
      最近总结: customer.summary,
      最新跟进: customer.followups[0] || null,
    },
    null,
    2
  );
  return chatCompletion(cfg, [
    { role: "system", content: SYSTEM_PROMPTS[mode] },
    { role: "user", content: context },
  ]);
}
