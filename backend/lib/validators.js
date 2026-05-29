function validateLogin(body) {
  if (!body || typeof body !== "object") return "请求体格式错误";
  const { account, password } = body;
  if (typeof account !== "string" || !account.trim()) return "账号不能为空";
  if (typeof password !== "string" || !password.trim()) return "密码不能为空";
  if (account.length > 128) return "账号长度超限";
  if (password.length > 128) return "密码长度超限";
  return null;
}

function validateSync(body) {
  if (!body || typeof body !== "object") return "请求体格式错误";
  if (!body.workspace || typeof body.workspace !== "object") return "缺少 workspace 字段";
  return null;
}

function validatePatch(body) {
  if (!body || typeof body !== "object") return "请求体格式错误";
  if (Object.keys(body).length === 0) return "没有要更新的字段";
  return null;
}

module.exports = { validateLogin, validateSync, validatePatch };
