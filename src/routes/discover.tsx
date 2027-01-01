import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { AppImage } from "@/components/AppImage";
import { AppShell } from "@/components/AppShell";
import { Icon } from "@/components/Icon";
import { fetchActualites } from "@/lib/actualites.functions";
import { useAds } from "@/lib/rtcr-feeds";

// Publicités en cours, une à la fois : on glisse au doigt, et elles défilent aussi seules.
// Sans publicité, la carte « Espace annonceur ».
function AdBanner() {
  const { data: ads = [] } = useAds();
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [held, setHeld] = useState(false);
  const count = ads.length;

  const show = (i: number) => {
    const el = track.current;
    el?.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
  };

  // Chaque changement (automatique ou au doigt) relance le délai de quinze secondes.
  useEffect(() => {
    if (count < 2 || held) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => show((index + 1) % count), 15000);
    return () => window.clearTimeout(timer);
  }, [index, held, count]);

  if (count === 0) return <AdvertiserCard />;
  return (
    <div aria-roledescription="carrousel" aria-label="Publicités">
      <div
        ref={track}
        onScroll={(e) => {
          const el = e.currentTarget;
          setIndex(Math.round(el.scrollLeft / el.clientWidth));
        }}
        onTouchStart={() => setHeld(true)}
        onTouchEnd={() => setHeld(false)}
        onTouchCancel={() => setHeld(false)}
        className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {ads.map((ad) => {
          const Card = ad.lien ? "a" : "div";
          return (
            <Card
              key={ad.image}
              {...(ad.lien ? { href: ad.lien, target: "_blank", rel: "noopener sponsored" } : {})}
              className="relative block w-full shrink-0 snap-center snap-always overflow-hidden rounded-2xl glass-card"
            >
              <span className="absolute right-3 top-3 rounded-full bg-black/60 px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest text-white">
                Publicité
              </span>
              <img src={ad.image} alt={ad.titre} className="h-48 w-full object-contain" />
              {(ad.titre || ad.texte) && (
                <div className="p-4">
                  <h3 className="font-bold leading-tight">{ad.titre}</h3>
                  {ad.texte && <p className="mt-1 text-sm text-on-surface-variant">{ad.texte}</p>}
                </div>
              )}
            </Card>
          );
        })}
      </div>
      {count > 1 && (
        <div className="mt-1 flex justify-center">
          {ads.map((ad, i) => (
            <button
              key={ad.image}
              type="button"
              onClick={() => show(i)}
              aria-label={`Publicité ${i + 1} sur ${count}`}
              aria-current={i === index}
              className="p-2"
            >
              <span
                className={`block h-2 rounded-full transition-all ${i === index ? "w-5 bg-primary" : "w-2 bg-primary/30"}`}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function AdvertiserCard() {
  return (
    <a
      href="/connect"
      className="relative block overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-primary via-primary/80 to-secondary p-5 text-white shadow-lg transition-transform active:scale-[0.99]"
    >
      <span className="absolute right-3 top-3 rounded-full bg-white/15 px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest">
        Publicité
      </span>
      <div className="flex items-center gap-4">
        <div className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-xl bg-white/15 backdrop-blur-md">
          <Icon name="campaign" filled className="text-[28px]" />
        </div>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-white/80">
            Espace annonceur
          </p>
          <h3 className="text-lg font-bold leading-tight">
            Faites rayonner votre marque sur RTCR
          </h3>
          <p className="mt-1 text-xs text-white/85">
            Contactez la régie pour réserver cet espace.
          </p>
        </div>
      </div>
    </a>
  );
}


export const Route = createFileRoute("/discover")({
  head: () => ({
    meta: [
      { title: "Actualités — RTCR" },
      {
        name: "description",
        content:
          "Toutes les actualités de RTCR — Radio Télévision Communautaire la Référence, mises à jour toutes les 5 minutes depuis rtcr.net.",
      },
    ],
  }),
  component: DiscoverPage,
});

function DiscoverPage() {
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");

  // La recherche part une demi-seconde après la dernière frappe.
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(q.trim()), 500);
    return () => window.clearTimeout(timer);
  }, [q]);

  const {
    data,
    isLoading,
    isError,
    refetch,
    isFetching,
    dataUpdatedAt,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ["actualites", "liste", category, search],
    queryFn: ({ pageParam }) => fetchActualites({ data: { page: pageParam, category, q: search } }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
    refetchInterval: 5 * 60 * 1000,
    staleTime: 60 * 1000,
  });

  const articles = data?.pages.flatMap((p) => p.items) ?? [];
  const categories = data?.pages[0]?.categories ?? [];

  const updated = dataUpdatedAt
    ? new Date(dataUpdatedAt).toLocaleTimeString("fr-FR", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

  return (
    <AppShell>
      <div className="space-y-6">
        <section className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Actualités</h1>
          <p className="text-on-surface-variant">
            Flux en direct depuis rtcr.net · mise à jour toutes les 5 min ·
            dernière synchro {updated}
          </p>
        </section>

        <div className="relative">
          <Icon
            name="search"
            className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-on-surface-variant"
          />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            type="text"
            placeholder="Rechercher une actualité"
            className="h-14 w-full rounded-2xl border-none bg-surface-container-high pl-12 pr-16 text-on-surface outline-none transition-all placeholder:text-outline focus:ring-2 focus:ring-primary"
          />
          <button
            onClick={() => refetch()}
            aria-label="Actualiser les actualités"
            className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-xl bg-primary/15 text-primary transition-opacity hover:bg-primary/20 active:opacity-70"
          >
            <Icon
              name="refresh"
              className={`text-[18px] ${isFetching ? "animate-spin" : ""}`}
            />
          </button>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Rubriques">
          {["", ...categories].map((c) => (
            <button
              key={c || "toutes"}
              type="button"
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
              className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold ${category === c ? "bg-primary text-on-primary" : "bg-surface-container-high text-on-surface-variant"}`}
            >
              {c || "Toutes"}
            </button>
          ))}
        </div>

        <AdBanner />

        <Link
          to="/podcasts"
          className="flex items-center gap-3 rounded-2xl p-4 glass-card transition-transform active:scale-[0.99]"
        >
          <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-secondary/15 text-secondary">
            <Icon name="podcasts" filled />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-secondary">Nouveau</p>
            <h3 className="font-bold">Écouter les podcasts RTCR</h3>
          </div>
          <Icon name="chevron_right" className="text-on-surface-variant" />
        </Link>

        <section className="space-y-3">

          {isLoading && (
            <p className="rounded-2xl p-4 glass-card text-sm text-on-surface-variant">
              Récupération des articles en cours…
            </p>
          )}
          {isError && articles.length === 0 && (
            <p className="rounded-2xl p-4 glass-card text-sm text-on-surface-variant">
              Actualités indisponibles. Vérifiez votre connexion. Les articles sauvegardés restent
              dans l'historique.
            </p>
          )}
          {!isLoading && !isError && articles.length === 0 && (
            <p className="rounded-2xl p-4 glass-card text-sm text-on-surface-variant">
              Aucune actualité ne correspond à votre recherche.
            </p>
          )}
          {articles.map((a) => (
            <Link
              key={a.slug}
              to="/article/$slug"
              params={{ slug: a.slug }}
              className="group flex gap-4 overflow-hidden rounded-2xl p-3 glass-card transition-transform active:scale-[0.99]"
            >
              <div className="h-24 w-24 flex-shrink-0 overflow-hidden rounded-lg bg-surface-container-high">
                {a.image ? (
                  <AppImage
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform group-hover:scale-105"
                    src={a.image}
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-on-surface-variant">
                    <Icon name="newspaper" />
                  </div>
                )}
              </div>
              <div className="flex flex-grow flex-col justify-center gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-widest text-secondary">
                  {a.categories[0] ?? "rtcr.net"} ·{" "}
                  {new Date(a.pubDate).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}
                </span>
                <h3 className="line-clamp-3 font-bold leading-tight group-hover:text-primary">
                  {a.title}
                </h3>
                <div className="flex items-center gap-1 text-xs text-on-surface-variant">
                  <Icon name="menu_book" className="text-[14px]" />
                  <span>Lire dans l'application</span>
                </div>
              </div>
            </Link>
          ))}
          {hasNextPage && (
            <button
              type="button"
              onClick={() => void fetchNextPage()}
              disabled={isFetchingNextPage}
              className="w-full rounded-2xl bg-surface-container-high py-3 text-sm font-semibold text-on-surface disabled:opacity-60"
            >
              {isFetchingNextPage ? "Chargement…" : "Voir plus d'articles"}
            </button>
          )}
        </section>

        <p className="pt-2 text-center text-[11px] text-on-surface-variant">
          Flux RSS disponible :{" "}
          <a href="/api/rss" className="text-primary underline">
            /api/rss
          </a>
        </p>
      </div>
    </AppShell>
  );
}
