import content from "../../content.json" with { type: "json" };

const page = content.pages.contact;
const url = `${content.site.siteUrl}/contact`;

export default {
  title: `${page.title} · ${content.site.name}`,
  description: content.site.contactIntro,
  canonicalUrl: url,
  ogUrl: url,
};
