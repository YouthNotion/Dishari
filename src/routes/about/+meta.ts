import content from "../../content.json" with { type: "json" };

const page = content.pages.about;
const url = `${content.site.siteUrl}/about`;

export default {
  title: `${page.title} · ${content.site.name}`,
  description: page.description,
  canonicalUrl: url,
  ogUrl: url,
};
