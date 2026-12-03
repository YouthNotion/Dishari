import content from "../../content.json" with { type: "json" };

const page = content.pages.services;
const url = `${content.site.siteUrl}/services`;

export default {
  title: `${page.title} · ${content.site.name}`,
  description: page.description,
  canonicalUrl: url,
  ogUrl: url,
};
