// Local HTTP endpoint that Claude Code "http" hooks POST to.
// Only PermissionRequest is held open (until the user decides on the pet, or we give up);
// every other event is acknowledged immediately so hooks never slow the agent down.
import http from "node:http";
import crypto from "node:crypto";

const MAX_BODY = 4 * 1024 * 1024;

function sameToken(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function permissionOutput(decision) {
  const body =
    decision === "allow"
      ? { behavior: "allow" }
      : { behavior: "deny", message: "用户在 Agent Board 桌宠上拒绝了这个操作。" };
  return { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: body } };
}

export function startHookServer({ port, token, onEvent, onPermission, identify, identifyWaitMs = 500 }) {
  const server = http.createServer((req, res) => {
    // Reject anything not addressed to loopback (blocks DNS-rebinding style requests from web pages).
    const host = String(req.headers.host || "").replace(/:\d+$/, "");
    if (host !== "127.0.0.1" && host !== "localhost") {
      res.writeHead(403).end();
      return;
    }
    const match = req.method === "POST" && /^\/hook\/(claude|codex)\/([0-9a-f]{32})$/.exec(req.url || "");
    if (!match || !sameToken(match[2], token)) {
      res.writeHead(404).end();
      return;
    }

    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        res.writeHead(413).end();
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      let event;
      try {
        event = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        res.writeHead(400).end();
        return;
      }
      if (!event || typeof event !== "object" || typeof event.session_id !== "string") {
        res.writeHead(400).end();
        return;
      }
      event._source = match[1];
      // Look up the calling app while this request is still open (Codex's curl exits right after).
      const lookup = identify ? identify(event, req.socket.remotePort) : null;
      if (lookup) Promise.race([lookup, new Promise((r) => setTimeout(r, identifyWaitMs))]).catch(() => {}).then(() => dispatch(event));
      else dispatch(event);
    });

    function dispatch(event) {
      if (event.hook_event_name === "PermissionRequest") {
        let settled = false;
        const ctl = {
          // decision: "allow" | "deny" | null (null = no opinion, let the normal dialog handle it)
          respond(decision) {
            if (settled) return;
            settled = true;
            if (decision !== "allow" && decision !== "deny") {
              res.writeHead(200).end();
              return;
            }
            res.writeHead(200, { "content-type": "application/json" });
            res.end(JSON.stringify(permissionOutput(decision)));
          },
          // Fires if Claude Code drops the request first (hook timeout, or it was answered elsewhere).
          onClose(cb) {
            res.on("close", () => {
              if (!settled) {
                settled = true;
                cb();
              }
            });
          },
        };
        try {
          onPermission(event, ctl);
        } catch (err) {
          console.error("[agent-board] permission handler failed:", err);
          ctl.respond(null);
        }
        return;
      }

      try {
        onEvent(event);
      } catch (err) {
        console.error("[agent-board] event handler failed:", err);
      }
      res.writeHead(200).end();
    }
  });
  server.listen(port, "127.0.0.1");
  return server;
}
