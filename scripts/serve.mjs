import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";

const root = resolve("dist");
const types = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
};
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || "127.0.0.1";
createServer(async (request, response) => {
  try {
    const path = decodeURIComponent(
      new URL(request.url, "http://localhost").pathname,
    );
    const file = resolve(root, "." + (path === "/" ? "/index.html" : path));
    if (!file.startsWith(root + sep)) throw Error();
    const contents = await readFile(file);
    response.writeHead(200, {
      "content-type": types[extname(file)] || "application/octet-stream",
      "cache-control": "no-cache",
    });
    response.end(contents);
  } catch {
    response.writeHead(404);
    response.end("Not found");
  }
}).listen(port, host, () =>
  console.log(`Tataru running at http://${host}:${port}`),
);
