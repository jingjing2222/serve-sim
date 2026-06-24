import { afterEach, describe, expect, test } from "bun:test";
import { createServer as createNetServer } from "net";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { simMiddleware } from "../middleware";
import { servePreview, type PreviewServer } from "../runtime";

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createNetServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close();
        reject(new Error("failed to allocate port"));
        return;
      }
      const port = addr.port;
      server.close(() => resolve(port));
    });
  });
}

describe("React Native DevTools proxy", () => {
  let metro: ReturnType<typeof Bun.serve> | null = null;
  let preview: PreviewServer | null = null;

  afterEach(() => {
    metro?.stop(true);
    metro = null;
    preview?.stop(true);
    preview = null;
  });

  test("lists Metro targets and prioritizes the foreground React Native app", async () => {
    const metroPort = await freePort();
    metro = Bun.serve({
      hostname: "127.0.0.1",
      port: metroPort,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/json/list") {
          return Response.json([
            {
              id: "device-a-1",
              title: "Hermes",
              description: "Other",
              appId: "com.example.other",
              type: "node",
              deviceName: "iPhone 15",
              webSocketDebuggerUrl: `ws://127.0.0.1:${metroPort}/inspector/debug?device=device-a&page=1`,
              devtoolsFrontendUrl: "/debugger-frontend/rn_fusebox.html?ws=/inspector/debug?device=device-a&page=1",
              reactNative: { logicalDeviceId: "device-a", capabilities: { nativePageReloads: true } },
            },
            {
              id: "device-b-1",
              title: "Hermes",
              description: "App",
              appId: "com.example.app",
              type: "node",
              deviceName: "iPhone 15",
              webSocketDebuggerUrl: `ws://127.0.0.1:${metroPort}/inspector/debug?device=device-b&page=1`,
              devtoolsFrontendUrl: "/debugger-frontend/rn_fusebox.html?ws=/inspector/debug?device=device-b&page=1",
              reactNative: { logicalDeviceId: "device-b", capabilities: { nativePageReloads: true } },
            },
            {
              id: "device-b-2",
              title: "Hermes",
              description: "App",
              appId: "com.example.app",
              type: "node",
              deviceName: "iPhone 15",
              webSocketDebuggerUrl: `ws://127.0.0.1:${metroPort}/inspector/debug?device=device-b&page=2`,
              devtoolsFrontendUrl: "/debugger-frontend/rn_fusebox.html?ws=/inspector/debug?device=device-b&page=2",
              reactNative: { logicalDeviceId: "device-b", capabilities: { nativePageReloads: true } },
            },
          ]);
        }
        return new Response("not found", { status: 404 });
      },
    });

    const previewPort = await freePort();
    preview = await servePreview({
      host: "127.0.0.1",
      port: previewPort,
      middleware: simMiddleware({
        basePath: "/",
        reactNativeDevtools: { metroUrl: `http://127.0.0.1:${metroPort}` },
      }),
    });

    const response = await fetch(
      `http://127.0.0.1:${previewPort}/rn-devtools?device=SIM-UDID&bundleId=com.example.app&deviceName=iPhone%2015`,
    );
    expect(response.ok).toBe(true);
    const json = await response.json();
    expect(json.targets.map((target: { appId: string }) => target.appId)).toEqual([
      "com.example.app",
      "com.example.app",
      "com.example.other",
    ]);
    expect(json.targets[0].id).toBe("device-b-2");
    expect(json.targets[0].webSocketDebuggerUrl).toBe(
      `ws://127.0.0.1:${previewPort}/rn-devtools/inspector/debug?device=device-b&page=2`,
    );
    const frontendUrl = new URL(json.targets[0].devtoolsFrontendUrl, `http://127.0.0.1:${previewPort}`);
    expect(frontendUrl.pathname).toBe("/rn-devtools/debugger-frontend/rn_fusebox.html");
    expect(frontendUrl.searchParams.get("ws")).toBe(
      `127.0.0.1:${previewPort}/rn-devtools/inspector/debug?device=device-b&page=2`,
    );
  });

  test("bridges RN DevTools WebSocket frames with Metro origin", async () => {
    const metroPort = await freePort();
    let upstreamOrigin: string | null = null;
    let upstreamSawText = false;
    metro = Bun.serve({
      hostname: "127.0.0.1",
      port: metroPort,
      fetch(req, server) {
        const url = new URL(req.url);
        if (url.pathname === "/inspector/debug") {
          upstreamOrigin = req.headers.get("origin");
          if (server.upgrade(req, { data: undefined })) return undefined;
        }
        return new Response("not found", { status: 404 });
      },
      websocket: {
        message(ws, message) {
          upstreamSawText = typeof message === "string";
          ws.send(`rn:${message}`);
        },
      },
    });

    const previewPort = await freePort();
    preview = await servePreview({
      host: "127.0.0.1",
      port: previewPort,
      middleware: simMiddleware({
        basePath: "/",
        reactNativeDevtools: { metroUrl: `http://127.0.0.1:${metroPort}` },
      }),
    });

    const echoed = await new Promise<string>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${previewPort}/rn-devtools/inspector/debug?device=device-b&page=1`);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error("timed out waiting for RN DevTools echo"));
      }, 2_000);
      ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: "Runtime.enable" }));
      ws.onmessage = (event) => {
        clearTimeout(timer);
        ws.close();
        resolve(String(event.data));
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error("RN DevTools websocket failed"));
      };
    });

    expect(upstreamOrigin ?? "").toBe(`http://127.0.0.1:${metroPort}`);
    expect(upstreamSawText).toBe(true);
    expect(echoed).toBe('rn:{"id":1,"method":"Runtime.enable"}');
  });

  test("opens stack frames locally and can be disabled", async () => {
    const dir = mkdtempSync(join(tmpdir(), "serve-sim-rn-editor-"));
    const file = join(dir, "App.tsx");
    writeFileSync(file, "export default function App() { return null; }\n");
    const opened: unknown[] = [];

    const previewPort = await freePort();
    preview = await servePreview({
      host: "127.0.0.1",
      port: previewPort,
      middleware: simMiddleware({
        basePath: "/",
        reactNativeDevtools: {
          openEditor(location) {
            opened.push(location);
          },
        },
      }),
    });

    try {
      const response = await fetch(`http://127.0.0.1:${previewPort}/rn-devtools/open-stack-frame`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: `file://${file}:7:3` }),
      });
      expect(response.ok).toBe(true);
      expect(opened).toEqual([{ file, lineNumber: 7, column: 3 }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    const disabledPort = await freePort();
    const disabled = await servePreview({
      host: "127.0.0.1",
      port: disabledPort,
      middleware: simMiddleware({ basePath: "/", reactNativeDevtools: false }),
    });
    try {
      const disabledResponse = await fetch(`http://127.0.0.1:${disabledPort}/rn-devtools`);
      expect(disabledResponse.status).toBe(404);
    } finally {
      disabled.stop(true);
    }
  });

  test("symbolicates Metro bundle stack frames before opening the editor", async () => {
    const dir = mkdtempSync(join(tmpdir(), "serve-sim-rn-symbolicate-"));
    const file = join(dir, "App.tsx");
    writeFileSync(file, "export default function App() { return null; }\n");
    const opened: unknown[] = [];
    const metroPort = await freePort();
    let symbolicateBody: unknown = null;
    metro = Bun.serve({
      hostname: "127.0.0.1",
      port: metroPort,
      async fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/symbolicate") {
          symbolicateBody = await req.json();
          return Response.json({
            stack: [{
              file,
              methodName: "App",
              lineNumber: 9,
              column: 4,
            }],
          });
        }
        return new Response("not found", { status: 404 });
      },
    });

    const previewPort = await freePort();
    preview = await servePreview({
      host: "127.0.0.1",
      port: previewPort,
      middleware: simMiddleware({
        basePath: "/",
        reactNativeDevtools: {
          metroUrl: `http://127.0.0.1:${metroPort}`,
          openEditor(location) {
            opened.push(location);
          },
        },
      }),
    });

    try {
      const bundleUrl = `http://127.0.0.1:${metroPort}/index.ts.bundle?platform=ios:1234:56`;
      const response = await fetch(`http://127.0.0.1:${previewPort}/rn-devtools/open-stack-frame`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: bundleUrl }),
      });
      expect(response.ok).toBe(true);
      expect(symbolicateBody).toEqual({
        stack: [{
          file: `http://127.0.0.1:${metroPort}/index.ts.bundle?platform=ios`,
          methodName: "unknown",
          lineNumber: 1234,
          column: 56,
        }],
      });
      expect(opened).toEqual([{ file, lineNumber: 9, column: 4 }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("injects an editor bridge into React Native DevTools HTML", async () => {
    const metroPort = await freePort();
    metro = Bun.serve({
      hostname: "127.0.0.1",
      port: metroPort,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/debugger-frontend/rn_fusebox.html") {
          return new Response("<html><head></head><body>RN DevTools</body></html>", {
            headers: { "Content-Type": "text/html; charset=utf-8" },
          });
        }
        return new Response("not found", { status: 404 });
      },
    });

    const previewPort = await freePort();
    preview = await servePreview({
      host: "127.0.0.1",
      port: previewPort,
      middleware: simMiddleware({
        basePath: "/",
        reactNativeDevtools: { metroUrl: `http://127.0.0.1:${metroPort}` },
      }),
    });

    const response = await fetch(`http://127.0.0.1:${previewPort}/rn-devtools/debugger-frontend/rn_fusebox.html`);
    expect(response.ok).toBe(true);
    const html = await response.text();
    expect(html).toContain("serve-sim:rn-devtools");
    expect(html).toContain("openInNewTab");
  });
});
