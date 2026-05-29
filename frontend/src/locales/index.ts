import { createI18n } from "vue-i18n";
import zhCN from "./zh-CN.json";

export const SUPPORTED_LOCALES = ["zh-CN"] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: SupportedLocale = "zh-CN";

export const i18n = createI18n({
  legacy: false,
  locale: DEFAULT_LOCALE,
  fallbackLocale: DEFAULT_LOCALE,
  messages: {
    "zh-CN": zhCN,
  },
  // 让缺失的 key 在生产环境静默
  missingWarn: false,
  fallbackWarn: false,
});

export default i18n;
