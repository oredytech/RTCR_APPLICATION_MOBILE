import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { Icon } from "@/components/Icon";
import { useRadio } from "@/lib/radio-context";
import { useEpisodes } from "@/lib/rtcr-feeds";

export const Route = createFileRoute("/podcasts")({
  head: () => ({
    meta: [
      { title: "Podcasts — RTCR" },
      {
        name: "description",
        content:
          "Podcasts de RTCR — émissions et rediffusions à la demande de Radio Télévision Communautaire la Référence.",
      },
    ],
  }),
  component: PodcastsPage,
});

const PODCASTS = [
  {
    slug: "journal-parle",
    title: "Journal parlé",
    desc: "Retour sur les faits marquants de la journée à Komanda et dans la région.",
    icon: "mic",
  },
  {
    slug: "voix-communautaires",
    title: "Voix communautaires",
    desc: "Portraits et témoignages d'acteurs de la communauté.",
    icon: "groups",
  },
  {
    slug: "grand-debat",
    title: "Grand débat",
    desc: "Émission d'analyse et de discussion autour des enjeux du moment.",
    icon: "forum",
  },
  {
    slug: "culture-et-musique",
    title: "Culture & Musique",
    desc: "Sélections musicales et actualités culturelles locales.",
    icon: "library_music",
  },
];

type Show = (typeof PODCASTS)[number];

function ShowBlock({ show, open, onToggle }: { show: Show; open: boolean; onToggle: () => void }) {
  const { data: episodes, isLoading, isError, refetch } = useEpisodes(show.slug);
  const { pause } = useRadio();
  const count = episodes?.length ?? 0;

  return (
    <div className="rounded-2xl p-4 glass-card">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-4 text-left"
      >
        <span className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
          <Icon name={show.icon} filled className="text-[28px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-bold">{show.title}</span>
          <span className="line-clamp-2 text-sm text-on-surface-variant">{show.desc}</span>
          <span className="mt-1 block text-[10px] font-semibold uppercase tracking-widest text-secondary">
            {isLoading
              ? "Chargement…"
              : isError && !episodes
                ? "Indisponible"
                : count === 0
                  ? "Bientôt disponible"
                  : `${count} épisode${count > 1 ? "s" : ""}`}
          </span>
        </span>
        <Icon name={open ? "expand_less" : "expand_more"} className="text-on-surface-variant" />
      </button>

      {/* Reste monté une fois replié : la lecture continue. */}
      <div hidden={!open} className="mt-4 space-y-3">
        {isError && !episodes && (
          <button type="button" onClick={() => refetch()} className="text-sm text-primary underline">
            Connexion impossible. Réessayer
          </button>
        )}
        {episodes && count === 0 && (
          <p className="text-sm text-on-surface-variant">Aucun épisode pour le moment.</p>
        )}
        {episodes?.map((episode) => (
          <div key={episode.id} className="rounded-xl bg-surface-container-high p-3">
            <p className="text-sm font-bold [overflow-wrap:anywhere]">{episode.title}</p>
            {episode.date && (
              <p className="text-xs text-on-surface-variant">
                {new Date(episode.date).toLocaleDateString("fr-FR", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              </p>
            )}
            <audio
              controls
              preload="none"
              src={episode.url}
              className="mt-2 w-full"
              onPlay={(event) => {
                // Un seul son à la fois : la radio et les autres épisodes s'arrêtent.
                pause();
                // L'écran verrouillé montre l'épisode et ne relance plus la radio.
                if ("mediaSession" in navigator) {
                  navigator.mediaSession.metadata = new MediaMetadata({
                    title: episode.title,
                    artist: show.title,
                    artwork: [{ src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" }],
                  });
                  navigator.mediaSession.setActionHandler("play", null);
                  navigator.mediaSession.setActionHandler("pause", null);
                  navigator.mediaSession.playbackState = "playing";
                }
                for (const other of document.querySelectorAll("audio")) {
                  if (other !== event.currentTarget) other.pause();
                }
              }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

function PodcastsPage() {
  const [openShow, setOpenShow] = useState<string | null>(null);
  const { playing } = useRadio();

  // La radio relancée coupe l'épisode en cours.
  useEffect(() => {
    if (playing) document.querySelectorAll("audio").forEach((audio) => audio.pause());
  }, [playing]);

  return (
    <AppShell>
      <div className="space-y-6">
        <section className="space-y-2">
          <span className="text-xs font-semibold uppercase tracking-widest text-primary">
            À la demande
          </span>
          <h1 className="text-3xl font-bold tracking-tight">Podcasts RTCR</h1>
          <p className="text-on-surface-variant">
            Choisissez une émission pour écouter ses épisodes.
          </p>
        </section>

        <section className="space-y-3">
          {PODCASTS.map((show) => (
            <ShowBlock
              key={show.slug}
              show={show}
              open={openShow === show.slug}
              onToggle={() => setOpenShow(openShow === show.slug ? null : show.slug)}
            />
          ))}
        </section>
      </div>
    </AppShell>
  );
}
