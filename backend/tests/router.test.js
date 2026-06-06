const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { cookieToken, createRouter } = require("../lib/router");

function get(server, pathname) {
  const { port } = server.address();
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: pathname, method: "GET" }, (res) => {
      let raw = "";
      res.on("data", (chunk) => (raw += chunk));
      res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(raw) }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("router hides internal error details in production 500 responses", async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  const router = createRouter();
  router.add("GET", "/boom", () => {
    throw new Error("leaked path C:/secret apiKey=sk-router-secret123456");
  });
  const server = http.createServer(router.handle);

  try {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const response = await get(server, "/boom");
    const text = JSON.stringify(response.body);
    assert.equal(response.status, 500);
    assert.equal(response.body.error, "server_error");
    assert.equal(response.body.message, "服务器内部错误，请查看后端日志。");
    assert.equal(text.includes("C:/secret"), false);
    assert.equal(text.includes("sk-router-secret123456"), false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});

test("cookie parser ignores malformed percent-encoding instead of throwing", () => {
  const token = cookieToken({ headers: { cookie: "theme=light; token=%E0%A4%A; other=1" } });
  assert.equal(token, "");
});
