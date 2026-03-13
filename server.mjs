import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { extname, join, normalize, resolve } from "node:path";

const rootDir = resolve(".");
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || "0.0.0.0";
const pendingEventClaims = [];
let nextClaimId = 1;

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8"
};

function resolvePath(urlPath) {
  const cleanPath = normalize(decodeURIComponent(urlPath).replace(/^\/+/, ""));
  const candidate = resolve(join(rootDir, cleanPath || "index.html"));

  if (!candidate.startsWith(rootDir)) {
    return null;
  }

  if (existsSync(candidate) && statSync(candidate).isFile()) {
    return candidate;
  }

  if (existsSync(candidate) && statSync(candidate).isDirectory()) {
    const nestedIndex = join(candidate, "index.html");
    if (existsSync(nestedIndex)) {
      return nestedIndex;
    }
  }

  return null;
}

function getNetworkUrls() {
  const interfaces = networkInterfaces();
  const urls = [];

  for (const definitions of Object.values(interfaces)) {
    for (const definition of definitions || []) {
      if (definition.family !== "IPv4" || definition.internal) {
        continue;
      }

      urls.push(`http://${definition.address}:${port}`);
    }
  }

  return urls;
}

function readJsonBody(request) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];

    request.on("data", (chunk) => {
      chunks.push(chunk);
    });

    request.on("end", () => {
      try {
        const body = Buffer.concat(chunks).toString("utf8");
        resolveBody(body ? JSON.parse(body) : {});
      } catch (error) {
        rejectBody(error);
      }
    });

    request.on("error", rejectBody);
  });
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}

createServer((request, response) => {
  const method = (request.method || "GET").toUpperCase();
  const pathname = new URL(request.url || "/", "http://localhost").pathname.replace(/\/+$/, "") || "/";

  if (method === "GET" && pathname === "/api/event-claims/latest") {
    const nextClaim = pendingEventClaims.find((claim) => !claim.consumed) || null;
    sendJson(response, 200, { claim: nextClaim });
    return;
  }

  if (method === "POST" && pathname === "/api/event-claims") {
    readJsonBody(request)
      .then((body) => {
        if (!body?.consentId || !body?.personId) {
          sendJson(response, 400, { ok: false, message: "consentId and personId are required." });
          return;
        }

        const claim = {
          claimId: `claim_${nextClaimId++}`,
          consentId: body.consentId,
          personId: body.personId,
          entryCode: body.entryCode || null,
          displayName: body.displayName || null,
          placeLabel: body.placeLabel || null,
          source: body.source || "phone_enrollment",
          createdAt: new Date().toISOString(),
          consumed: false
        };

        pendingEventClaims.push(claim);
        while (pendingEventClaims.length > 32) {
          pendingEventClaims.shift();
        }

        sendJson(response, 200, { ok: true, claim });
      })
      .catch(() => {
        sendJson(response, 400, { ok: false, message: "Invalid JSON body." });
      });
    return;
  }

  if (method === "POST" && pathname === "/api/event-claims/consume") {
    readJsonBody(request)
      .then((body) => {
        const claim = pendingEventClaims.find((entry) => entry.claimId === body?.claimId);

        if (!claim) {
          sendJson(response, 404, { ok: false, message: "Claim not found." });
          return;
        }

        claim.consumed = true;
        claim.consumedAt = new Date().toISOString();
        sendJson(response, 200, { ok: true });
      })
      .catch(() => {
        sendJson(response, 400, { ok: false, message: "Invalid JSON body." });
      });
    return;
  }

  const requestPath = pathname === "/" ? "/index.html" : pathname || "/index.html";
  const filePath = resolvePath(requestPath);

  if (!filePath) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }

  const extension = extname(filePath).toLowerCase();
  const contentType = mimeTypes[extension] || "application/octet-stream";

  response.writeHead(200, { "Content-Type": contentType });
  createReadStream(filePath).pipe(response);
}).listen(port, host, () => {
  const localUrl = `http://127.0.0.1:${port}`;
  console.log(`Stripes of Origin display: ${localUrl}`);
  console.log(`Phone enrollment page: ${localUrl}/enroll.html`);

  for (const networkUrl of getNetworkUrls()) {
    console.log(`LAN display: ${networkUrl}`);
    console.log(`LAN phone enrollment: ${networkUrl}/enroll.html`);
  }
});
