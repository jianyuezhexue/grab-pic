// Local OIDC fixture for the isolated test stack. Bind to loopback only.
const http = require("node:http");
const crypto = require("node:crypto");
const fs = require("node:fs");
const port = Number(process.env.ISSUER_PORT || 19555);
const issuer = "http://127.0.0.1:" + port;
const web = new URL(process.env.WEB || "http://127.0.0.1:13002").origin;
if (new URL(web).hostname !== "127.0.0.1")
  throw Error("Use a loopback web origin");
const redirect = web + "/auth/callback";
const client = process.env.CLIENT_ID || "upper-local";
const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const kid = crypto.randomUUID();
const jwk = {
  ...publicKey.export({ format: "jwk" }),
  kid,
  alg: "RS256",
  use: "sig",
};
const codes = new Map();
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
function sign(extra = {}) {
  const now = Math.floor(Date.now() / 1000);
  const value =
    b64({ kid, alg: "RS256" }) +
    "." +
    b64({
      sub: "upper-local-owner",
      name: "本地测试相册主",
      iss: issuer,
      aud: client,
      iat: now,
      exp: now + 86400,
      ...extra,
    });
  return (
    value +
    "." +
    crypto.sign("sha256", Buffer.from(value), privateKey).toString("base64url")
  );
}
if (process.env.OWNER_TOKEN)
  fs.writeFileSync(process.env.OWNER_TOKEN, sign(), { mode: 0o600 });
http
  .createServer(async (req, res) => {
    const url = new URL(req.url, issuer),
      p = url.searchParams;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Access-Control-Allow-Origin", web);
    function json(obj) {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(obj));
    }
    if (url.pathname === "/.well-known/openid-configuration")
      return json({
        issuer,
        authorization_endpoint: issuer + "/authorize",
        token_endpoint: issuer + "/token",
        jwks_uri: issuer + "/keys",
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
        code_challenge_methods_supported: ["S256"],
      });
    if (url.pathname === "/keys") return json({ keys: [jwk] });
    if (
      url.pathname === "/authorize" &&
      p.get("client_id") === client &&
      p.get("redirect_uri") === redirect &&
      p.get("code_challenge_method") === "S256"
    ) {
      if (req.method === "GET") {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        return res.end(
          '<html lang="zh"><form method="post"><button>使用本地测试相册主登录</button></form></html>',
        );
      }
      if (req.method === "POST") {
        const code = crypto.randomUUID();
        codes.set(code, {
          challenge: p.get("code_challenge"),
          nonce: p.get("nonce"),
        });
        setTimeout(() => codes.delete(code), 60000).unref();
        const callback = new URL(redirect);
        callback.searchParams.set("code", code);
        callback.searchParams.set("state", p.get("state"));
        res.writeHead(303, { Location: callback.href });
        return res.end();
      }
    }
    if (url.pathname === "/token" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 8192) {
          res.writeHead(413);
          return res.end();
        }
      }
      const fields = new URLSearchParams(body),
        code = fields.get("code"),
        grant = codes.get(code);
      codes.delete(code);
      if (
        grant &&
        fields.get("client_id") === client &&
        fields.get("redirect_uri") === redirect &&
        crypto
          .createHash("sha256")
          .update(fields.get("code_verifier") || "")
          .digest("base64url") === grant.challenge
      ) {
        return json({
          access_token: sign(),
          id_token: sign(grant.nonce ? { nonce: grant.nonce } : {}),
          token_type: "Bearer",
          expires_in: 86400,
        });
      }
    }
    res.writeHead(400);
    res.end();
  })
  .listen(port, "127.0.0.1");
