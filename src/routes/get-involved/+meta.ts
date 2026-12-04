import content from "../../content.json" with { type: "json" };

const page = content.pages.getInvolved;
const url = `${content.site.siteUrl}/get-involved`;

export default {
  title: `${page.title} · ${content.site.name}`,
  description: page.description,
  canonicalUrl: url,
  ogUrl: url,
};
