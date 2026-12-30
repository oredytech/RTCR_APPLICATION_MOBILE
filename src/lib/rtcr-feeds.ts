// Flux publics RTCR (podcasts et annonces), alimentés par l'application « Podcasts et annonces ».
import { useQuery } from "@tanstack/react-query";

const BASE = "https://podcast.rtcr.net/";
const REFRESH = 5 * 60 * 1000;

export type Episode = { id: string; title: string; url: string; date: string };
export type Ad = { titre: string; texte: string; lien: string; image: string };

async function load(path: string) {
  const response = await fetch(`${BASE}flux/${path}`);
  if (!response.ok) throw new Error(`Flux indisponible (${response.status})`);
  return response;
}

async function fetchEpisodes(show: string): Promise<Episode[]> {
  const xml = new DOMParser().parseFromString(
    await (await load(`${show}.xml`)).text(),
    "application/xml",
  );
  if (xml.querySelector("parsererror")) throw new Error("Flux illisible");
  return Array.from(xml.querySelectorAll("item")).flatMap((item) => {
    const url = item.querySelector("enclosure")?.getAttribute("url") ?? "";
    if (!url.startsWith(BASE)) return [];
    return [
      {
        id: url,
        url,
        title: item.querySelector("title")?.textContent ?? "Épisode",
        date: item.querySelector("pubDate")?.textContent ?? "",
      },
    ];
  });
}

export function useEpisodes(show: string) {
  return useQuery({
    queryKey: ["podcast", show],
    queryFn: () => fetchEpisodes(show),
    staleTime: REFRESH,
    refetchInterval: REFRESH,
  });
}

export function useAds() {
  return useQuery({
    queryKey: ["annonces"],
    queryFn: async (): Promise<Ad[]> => {
      const data = (await (await load("annonceur.json")).json()) as { annonces?: Ad[] };
      return (data.annonces ?? []).filter((ad) => ad.image.startsWith(BASE));
    },
    staleTime: REFRESH,
    refetchInterval: REFRESH,
  });
}
