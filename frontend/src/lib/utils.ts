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
