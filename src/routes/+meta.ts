import content from "../content.json" with { type: "json" };

export default {
  title: `${content.site.name} · ${content.site.tagline}`,
  canonicalUrl: `${content.site.siteUrl}/`,
  ogUrl: `${content.site.siteUrl}/`,
};
