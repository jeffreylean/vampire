// Serves the folder `web` to this computer's own browsers.
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { createServer } from "node:http"
import { extname, join } from "node:path"
import { fileURLToPath } from "node:url"

const web = fileURLToPath(new URL("web", import.meta.url)), port = process.env.PORT ?? 1897
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".wasm": "application/wasm", ".ttf": "font/ttf", ".svg": "image/svg+xml" }

const stop = why => {
  console.error(why)
  process.exit(1)
}
if (!existsSync(join(web, "canvas.wasm"))) stop("web/canvas.wasm isn't built yet. Build it first: npm run build")

createServer((asked, answer) => {
  const name = asked.url.split("?")[0].slice(1) || "index.html"
  // Only the names of files that lie right in the folder: no path leads out of it.
  if (!readdirSync(web, { withFileTypes: true }).some(f => f.isFile() && f.name === name)) return answer.writeHead(404, { "Content-Type": TYPES[".txt"] }).end("There is no such file.")
  answer.writeHead(200, { "Content-Type": TYPES[extname(name)] ?? "application/octet-stream", "Cache-Control": "no-cache" }).end(readFileSync(join(web, name)))
})
  .on("error", e => stop(e.code === "EADDRINUSE" ? `Port ${port} is taken. Choose another: PORT=1898 npm start` : e.message))
  .listen(port, "127.0.0.1", function () { console.log(`Vampire is at http://localhost:${this.address().port}`) })
