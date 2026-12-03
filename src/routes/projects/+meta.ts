import content from "../../content.json" with { type: "json" };

const page = content.pages.projects;
const url = `${content.site.siteUrl}/projects`;

export default {
  title: `${page.title} · ${content.site.name}`,
  description: page.description,
  canonicalUrl: url,
  ogUrl: url,
};
