import content from "./content.json" with { type: "json" };

const homepageTitle = `${content.site.name} · ${content.site.tagline}`;

export interface PageMetadata {
  errorStatus?: number;
  title?: string;
  description?: string;
  canonicalUrl?: string;
  ogUrl?: string;
}

export function getPageMetadata(route: string | undefined, meta: PageMetadata) {
  if (meta.errorStatus === 500) {
    return { title: "Server error · Dishari" };
  }

  if (!route) {
    return {
      title: "Page not found · Dishari",
      description: content.site.summary,
    };
  }

  return {
    title: meta.title ?? homepageTitle,
    description: meta.description ?? content.site.summary,
    canonicalUrl: meta.canonicalUrl,
    ogUrl: meta.ogUrl,
  };
}
