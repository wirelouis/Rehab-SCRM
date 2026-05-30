// 前端 AI 客户端：仅调用后端代理（同源），原始 apiKey 不再经过浏览器。
import { request } from "./client";
import type { Customer } from "@/stores/workspace";

export type AiMode = "insight" | "memberMessage" | "teamPlan";

// 兼容旧调用签名（cfg 参数被忽略，配置由后端读取）
export interface AiConfig {
  enabled: boolean;
  baseUrl: string;
  model: string;
  apiKey: string;
  temperature: number;
}

export async function testConnection(_cfg?: AiConfig): Promise<{ ok: boolean; message: string }> {
  try {
    const result = await request<{ ok: boolean; content: string }>("/ai/test", {
      method: "POST",
      body: JSON.stringify({}),
    });
    return { ok: true, message: "AI 连接成功：" + (result.content || "") };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "AI 连接失败，请检查接口地址和密钥" };
  }
}

export async function generateForCustomer(
  _cfg: AiConfig | null | undefined,
  customer: Customer,
  mode: AiMode
): Promise<string> {
  const result = await request<{ ok: boolean; content: string }>(
    `/customers/${encodeURIComponent(customer.id)}/ai/${encodeURIComponent(mode)}`,
    {
      method: "POST",
      body: JSON.stringify({}),
    }
  );
  return result.content || "";
}
