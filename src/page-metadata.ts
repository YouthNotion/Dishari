import content from "./content.json" with { type: "json" };

const homepageTitle = `${content.site.name} · ${content.site.tagline}`;

export interface PageMetadata {
  errorStatus?: number;
  title?: string;
  description?: string;
  canonicalUrl?: string;
  ogUrl?: string;
  noindex?: boolean;
}

export function getPageMetadata(route: string | undefined, meta: PageMetadata) {
  if (meta.errorStatus === 500) {
    return { title: `${content.errors.serverError.documentTitle} · ${content.site.name}` };
  }

  if (!route) {
    return {
      title: `${content.errors.notFound.documentTitle} · ${content.site.name}`,
      description: content.site.summary,
    };
  }

  return {
    title: meta.title ?? homepageTitle,
    description: meta.description ?? content.site.summary,
    canonicalUrl: meta.canonicalUrl,
    ogUrl: meta.ogUrl,
    noindex: meta.noindex ?? false,
  };
}
