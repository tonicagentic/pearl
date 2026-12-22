import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getEmailPreviews } from "../lib/email/templates.ts";

const output = resolve(import.meta.dirname, "../tmp/email-previews");
await mkdir(output, { recursive: true });

const previews = getEmailPreviews();
for (const [index, preview] of previews.entries()) {
  const filename = `${String(index + 1).padStart(2, "0")}-${preview.email.id.replaceAll(".", "-")}.html`;
  await writeFile(resolve(output, filename), preview.email.html, "utf8");
}

const links = previews
  .map((preview, index) => {
    const filename = `${String(index + 1).padStart(2, "0")}-${preview.email.id.replaceAll(".", "-")}.html`;
    return `<li><a href="${filename}">${preview.group} — ${preview.label}</a><small>${preview.email.subject}</small></li>`;
  })
  .join("");
await writeFile(
  resolve(output, "index.html"),
  `<!doctype html><html><head><meta charset="utf-8"><title>Pearl email previews</title><style>body{font:15px -apple-system,sans-serif;max-width:780px;margin:50px auto;padding:0 20px;color:#171614}h1{letter-spacing:-.03em}ul{list-style:none;padding:0}li{padding:14px 0;border-bottom:1px solid #e8e6e2}a{display:block;color:#171614;font-weight:650}small{display:block;margin-top:5px;color:#77736d}</style></head><body><h1>Pearl email previews</h1><p>${previews.length} rendered template states.</p><ul>${links}</ul></body></html>`,
  "utf8",
);
console.log(`Rendered ${previews.length} previews to ${output}/index.html`);
