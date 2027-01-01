export type Actualite = {
  slug: string;
  key: string;
  title: string;
  url: string; // page de l'article sur www.rtcr.net
  image: string | null;
  pubDate: string;
  categories: string[];
  author: string;
};

export type ActualitesPage = {
  items: Actualite[];
  page: number;
  totalPages: number;
  categories: string[];
};

export type ArticleDetail = Actualite & { html: string };
