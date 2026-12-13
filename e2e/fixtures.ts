import { deflateSync } from "node:zlib";

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** Encode a solid-color RGB PNG; real, decodable bytes for thumbnailing. */
export function solidPng(
  width: number,
  height: number,
  [r, g, b]: [number, number, number],
): Uint8Array<ArrayBuffer> {
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8-bit, truecolor, deflate, no filter, no interlace
  const row = 1 + width * 3;
  const raw = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) raw.set([r, g, b], y * row + 1 + x * 3);
  }
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", new Uint8Array()),
  ];
  return new Uint8Array(Buffer.concat(parts));
}

export const IMAGES = {
  red: solidPng(600, 400, [220, 38, 38]),
  green: solidPng(320, 240, [22, 163, 74]),
  blue: solidPng(500, 500, [37, 99, 235]),
  purple: solidPng(200, 100, [147, 51, 234]),
  orange: solidPng(300, 200, [234, 88, 12]),
};

const png = (bytes: Uint8Array<ArrayBuffer>) =>
  new Response(bytes, { headers: { "content-type": "image/png" } });

/**
 * Test site. `localhost` serves the page; the hotlink-protected image lives on
 * `127.0.0.1` (another origin) and returns 403 unless `Referer` is the page.
 */
export function startServer() {
  const protectedHits: Array<{ referer: string | null; status: number }> = [];
  const server: Bun.Server<undefined> = Bun.serve({
    port: 0,
    fetch(req): Response {
      const url = new URL(req.url);
      switch (url.pathname) {
        case "/sample.pdf":
          return new Response(samplePdf(), { headers: { "content-type": "application/pdf" } });
        case "/page":
          return new Response(pageHtml(server.port!), {
            headers: { "content-type": "text/html" },
          });
        case "/img/red.png":
        case "/img/red-copy.png":
          return png(IMAGES.red);
        case "/img/green.png":
          return png(IMAGES.green);
        case "/img/orange.png":
          return png(IMAGES.orange);
        case "/protected/blue.png": {
          const referer = req.headers.get("referer");
          const ok = referer?.startsWith(`http://localhost:${server.port}/`) ?? false;
          protectedHits.push({ referer, status: ok ? 200 : 403 });
          return ok ? png(IMAGES.blue) : new Response("hotlinking forbidden", { status: 403 });
        }
        default:
          return new Response("not found", { status: 404 });
      }
    },
  });
  return { server, protectedHits, pageUrl: `http://localhost:${server.port}/page` };
}

function pageHtml(port: number) {
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>E2E Gallery</title>
<style>
  body { font: 16px system-ui; margin: 24px; width: 700px; }
  img { width: 160px; height: 110px; display: block; margin: 8px 0; object-fit: cover; }
  a { display: inline-block; margin: 6px 0; }
  #kanban { width: 160px; padding: 12px; background: #eee; border-radius: 8px; }
  #droptarget { width: 200px; height: 60px; border: 2px dashed #999; }
</style></head>
<body>
  <p id="quote">The quick brown fox jumps over the lazy dog.</p>
  <img id="plain" src="/img/red.png" alt="Red square">
  <a id="linked" href="https://www.reddit.com/r/pics/comments/abc/sunset/?utm_source=share"><img src="/img/green.png" alt=""></a>
  <div><a id="post" href="https://x.com/jack/status/20">jack's first tweet</a></div>
  <div><a id="link" href="https://github.com/oven-sh/bun?utm_source=e2e">Bun on GitHub</a></div>
  <img id="dup" src="/img/red-copy.png" alt="Same red, other URL">
  <img id="hotlink" src="http://127.0.0.1:${port}/protected/blue.png" alt="Protected blue">
  <a id="video" href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"><img src="/img/orange.png" alt="Video thumb"></a>
  <!-- Like a YouTube hover preview: a playing <video> in a video link that cannot be dragged natively. -->
  <a id="preview" href="https://www.youtube.com/watch?v=nYxC9j1Bnrw" draggable="false"><video id="previewvideo" draggable="false" muted style="display:block;width:240px;height:135px;background:#123"></video></a>
  <div id="kanban" draggable="true">Kanban card</div>
  <div id="droptarget">page drop zone</div>
  <script>
    window.previewClicks = 0;
    document.getElementById("preview").addEventListener("click", (e) => { e.preventDefault(); window.previewClicks++; });
    const zone = document.getElementById("droptarget");
    zone.addEventListener("dragover", (e) => e.preventDefault());
    zone.addEventListener("drop", (e) => e.preventDefault());
  </script>
</body></html>`;
}

// ASCII only, so string offsets are also byte offsets in the cross-reference table.
function samplePdf() {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [4 0 R 6 0 R] /Count 2 >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (const line of ["First page introduction", "Second page passage"]) {
    const stream = `BT /F1 24 Tf 72 620 Td (${line}) Tj ET\n`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length + 2} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
    );
  }
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((obj, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
    return `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  const size = objects.length + 1;
  return (
    pdf +
    `xref\n0 ${size}\n0000000000 65535 f \n${offsets.join("")}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`
  );
}
