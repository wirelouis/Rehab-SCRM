// 后端 AI 代理：使用存储的 AI 配置（解密后）调用 OpenAI 兼容 /chat/completions。
// 前端不再直接持有/转发 apiKey。
const enc = require("./crypto");

function isConfigured(ai) {
  return Boolean(ai && ai.enabled && ai.baseUrl && ai.model && ai.apiKey);
}

async function chat(ai, messages, { signal } = {}) {
  if (!isConfigured(ai)) {
    const err = new Error("AI 未配置或未启用");
    err.code = "ai_not_configured";
    throw err;
  }
  const apiKey = enc.isEncrypted(ai.apiKey) ? enc.decrypt(ai.apiKey) : ai.apiKey;
  const url = String(ai.baseUrl).replace(/\/+$/, "") + "/chat/completions";
  const body = JSON.stringify({
    model: ai.model,
    temperature: Number(ai.temperature) || 0.4,
    messages,
  });
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + apiKey,
    },
    body,
    signal,
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    const err = new Error(`upstream_${response.status}`);
    err.code = "upstream_error";
    err.status = response.status;
    err.detail = text.slice(0, 500);
    throw err;
  }
  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  if (Array.isArray(content)) {
    return content
      .map((p) => (typeof p === "string" ? p : p.text || ""))
      .join("")
      .trim();
  }
  return String(content || "").trim();
}

const SYSTEM_PROMPTS = {
  insight: "你是康复门店的资深运营顾问，请输出今日运营洞察、风险判断和下一步动作。",
  memberMessage: "你是康复门店顾问，请生成一段可直接发给客户的中文消息，简洁自然，不要过度营销。",
  teamPlan: "你是门店执行助理，请生成内部执行脚本，分成开场、判断和收尾动作。",
};

function buildCustomerContext(customer) {
  return JSON.stringify(
    {
      客户: customer.name,
      阶段: customer.stage,
      状态: customer.status,
      风险: customer.riskLevel,
      问题: customer.issue,
      目标: customer.goal,
      最近总结: customer.summary,
      最新跟进: (customer.followups || [])[0] || null,
    },
    null,
    2
  );
}

async function generateForCustomer(ai, customer, mode) {
  const system = SYSTEM_PROMPTS[mode];
  if (!system) {
    const err = new Error("未知 AI 模式");
    err.code = "bad_mode";
    throw err;
  }
  return chat(ai, [
    { role: "system", content: system },
    { role: "user", content: buildCustomerContext(customer) },
  ]);
}

async function testConnection(ai) {
  return chat(ai, [{ role: "user", content: "请只回复：连接成功" }]);
}

module.exports = { chat, generateForCustomer, testConnection, SYSTEM_PROMPTS, isConfigured };
