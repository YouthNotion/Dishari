import content from "../../content.json" with { type: "json" };

const page = content.pages.training;
const url = `${content.site.siteUrl}/training`;

export default {
  title: `${page.title} · ${content.site.name}`,
  description: page.description,
  canonicalUrl: url,
  ogUrl: url,
};
