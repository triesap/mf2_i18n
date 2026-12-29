import { createServer, type IncomingMessage, type RequestListener, type Server, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";

export function fixtureHttp() {
  const requests: { pathname: string; contentType: string }[] = [];
  const media: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".wasm": "application/wasm",
    ".mf2pack": "application/octet-stream",
  };

  function serve(directory: string, base = "/") {
    const root = resolve(directory);
    return async (request: IncomingMessage, response: ServerResponse) => {
      const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
      if (!pathname.startsWith(base)) return response.writeHead(404).end();
      let path = resolve(root, pathname.slice(base.length));
      if (pathname.endsWith("/")) path = resolve(path, "index.html");
      if (!path.startsWith(root + sep)) return response.writeHead(404).end();
      try {
        let contents;
        try {
          contents = await readFile(path);
        } catch (error) {
          if (!["ENOENT", "EISDIR"].includes((error as NodeJS.ErrnoException).code) || extname(path)) throw error;
          path = resolve(path, "index.html");
          contents = await readFile(path);
        }
        const contentType = media[extname(path)] ?? "application/octet-stream";
        requests.push({ pathname, contentType });
        response.writeHead(200, { "content-type": contentType }).end(contents);
      } catch (error) {
        if (!["ENOENT", "EISDIR"].includes(error.code)) console.error(error);
        response.writeHead(404).end();
      }
    };
  }

  const servers: Server[] = [];
  async function listen(handler: RequestListener) {
    const server = createServer(handler);
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    servers.push(server);
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected a loopback address");
    return `http://127.0.0.1:${address.port}`;
  }

  async function close() {
    for (const server of servers) {
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    }
  }
  return { requests, serve, listen, close };
}
