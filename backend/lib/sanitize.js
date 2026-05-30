// 出站清理：保证 password / 原始 apiKey 永远不会随响应返回。
const enc = require("./crypto");

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    account: user.account,
    name: user.name,
    title: user.title,
    role: user.role,
  };
}

function sanitizeWorkspace(ws) {
  if (!ws) return ws;
  const copy = JSON.parse(JSON.stringify(ws));
  copy.users = (copy.users || []).map(sanitizeUser);
  if (copy.ai && copy.ai.apiKey) {
    copy.ai.apiKey = enc.mask(copy.ai.apiKey);
  }
  return copy;
}

module.exports = { sanitizeUser, sanitizeWorkspace };
