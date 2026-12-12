import { readFile, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import content from "../src/content.json" with { type: "json" };

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const logoPath = resolve(root, "public/img/logo.png");
const outputPath = resolve(root, process.argv[2] ?? "public/img/social-preview.png");

const width = 1200;
const height = 630;
const brand = "#078a35";
const brandDark = "#066c2d";
const ink = "#17231b";
const muted = "#4c5a50";
const title = content.site.name;
const tagline = content.site.tagline;
const body = content.site.socialImageBody;
const footer = `Since ${content.site.establishedYear}  ·  ${content.site.siteUrl.replace(/^https?:\/\//, "")}`;

const escapeXml = (text) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

function wrapWords(text, maxCharacters) {
  const lines = [];
  let line = "";

  for (const word of text.split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length > maxCharacters && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }

  if (line) lines.push(line);
  return lines;
}

const logo = await readFile(logoPath);
const { width: logoOriginalWidth, height: logoOriginalHeight } = await sharp(logo).metadata();
if (!logoOriginalWidth || !logoOriginalHeight) {
  throw new Error(`Could not read logo dimensions from ${logoPath}`);
}

const logoHeight = 450;
const logoWidth = Math.round((logoOriginalWidth * logoHeight) / logoOriginalHeight);
const logoX = 90;
const logoY = Math.floor((height - 14 - logoHeight) / 2);
const textX = logoX + logoWidth + 70;
const textWidth = width - textX - 80;
const bodyLines = wrapWords(body, Math.floor(textWidth / (33 * 0.44)));
const bodyMarkup = bodyLines
  .map(
    (line, index) => `<tspan x="${textX}" dy="${index === 0 ? 0 : 47}">${escapeXml(line)}</tspan>`,
  )
  .join("");
const logoData = logo.toString("base64");

const svg = Buffer.from(`
  <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>
      <linearGradient id="background" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#f2faf4" />
        <stop offset="1" stop-color="#ffffff" />
      </linearGradient>
      <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="90" />
      </filter>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#background)" />
    <ellipse cx="1120" cy="-30" rx="440" ry="330" fill="${brand}" opacity="0.157" filter="url(#glow)" />
    <image href="data:image/png;base64,${logoData}" x="${logoX}" y="${logoY}" width="${logoWidth}" height="${logoHeight}" />
    <g font-family="Open Sans, Arial, sans-serif" dominant-baseline="hanging">
      <text x="${textX}" y="153" fill="${brand}" font-size="118" font-weight="700">${title}</text>
      <text x="${textX}" y="279" fill="${muted}" font-size="40" font-weight="600">${tagline}</text>
      <rect x="${textX}" y="334" width="72" height="5" fill="${brand}" />
      <text x="${textX}" y="374" fill="${ink}" font-size="33" font-weight="400" line-height="47">${bodyMarkup}</text>
      <text x="${textX}" y="546" fill="${brandDark}" font-size="29" font-weight="600">${footer}</text>
    </g>
    <rect y="616" width="${width}" height="14" fill="${brand}" />
  </svg>
`);

await sharp(svg).png({ palette: true, quality: 100, effort: 10, dither: 0 }).toFile(outputPath);

const { size } = await stat(outputPath);
console.log(
  `Wrote ${outputPath.replace(`${root}/`, "")} (${width}×${height}, ${Math.floor(size / 1024)} KB)`,
);
