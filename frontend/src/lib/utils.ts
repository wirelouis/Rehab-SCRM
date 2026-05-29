import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

export function makeId(prefix: string) {
  return prefix + "-" + Math.random().toString(36).slice(2, 10);
}

export function sanitizePhone(phone: string, mask = true): string {
  if (!mask || !phone) return phone;
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 11) {
    return digits.slice(0, 3) + "****" + digits.slice(7);
  }
  if (digits.length >= 7) {
    return digits.slice(0, 3) + "****" + digits.slice(-4);
  }
  return phone;
}
