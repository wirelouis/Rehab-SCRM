const crypto = require("crypto");

const ALGO = "aes-256-gcm";
const KEY_ENV = "ENCRYPTION_KEY";

function getKey() {
  const hex = process.env[KEY_ENV];
  if (!hex || hex.length !== 64 || !/^[0-9a-f]+$/i.test(hex)) return null;
  return Buffer.from(hex, "hex");
}

function requireProductionKey() {
  if (process.env.NODE_ENV === "production") {
    const err = new Error("生产环境缺少有效 ENCRYPTION_KEY，不能保存 AI Key");
    err.code = "encryption_key_missing";
    throw err;
  }
}

function encrypt(plaintext) {
  const key = getKey();
  if (!key) {
    requireProductionKey();
    return plaintext;
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

function decrypt(ciphertext) {
  if (!ciphertext || !ciphertext.startsWith("enc:")) return ciphertext;
  const key = getKey();
  if (!key) return ciphertext;
  const parts = ciphertext.split(":");
  if (parts.length !== 4) return ciphertext;
  const iv = Buffer.from(parts[1], "hex");
  const tag = Buffer.from(parts[2], "hex");
  const data = Buffer.from(parts[3], "hex");
  const decipher = crypto.createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  return decipher.update(data) + decipher.final("utf8");
}

function isEncrypted(value) {
  return typeof value === "string" && value.startsWith("enc:");
}

function mask(value) {
  if (!value) return "";
  let plain = value;
  if (isEncrypted(value)) {
    try {
      plain = decrypt(value);
      if (plain === value) return "****";
    } catch {
      return "****";
    }
  }
  const text = String(plain);
  if (text.length <= 4) return "****";
  return "*".repeat(text.length - 4) + text.slice(-4);
}

module.exports = { encrypt, decrypt, isEncrypted, mask };
