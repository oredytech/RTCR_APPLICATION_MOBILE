import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSettings } from "@/lib/settings-context";
import { showLocalNotification } from "@/lib/notification-manager";
import { Icon } from "./Icon";
import { useRadio } from "@/lib/radio-context";
import { AppImage } from "./AppImage";
import { rtcrLogoSrc } from "@/lib/assets";

const CHAT_BELL_AUDIO = "/audio/chat-alert.mp3";

type Msg = { id: string; name: string; text: string; ts: number; authorId?: string; senderIp?: string };

const NAME_KEY = "rtcr.livechat.name.v1";
// `/api/public/*` n'est jamais protégé par l'authentification du site publié.
const API_URL = "/api/public/chat";
const LEGACY_API_URL = "/api/chat";
const POLL_INTERVAL = 4000;
const MAX = 100;

async function chatFetch(init?: RequestInit): Promise<Response> {
  const options: RequestInit = { cache: "no-store", ...init };
  try {
    const res = await fetch(API_URL, options);
    if (res.ok) return res;
    return await fetch(LEGACY_API_URL, options);
  } catch {
    return fetch(LEGACY_API_URL, options);
  }
}


function getBubbleStyle(isMine: boolean) {
  if (isMine) {
    return {
      bubbleClass: "bg-[#25D366] text-white",
      metaClass: "text-white/90",
      nameClass: "text-white/90",
      timeClass: "text-white/80",
      alignClass: "justify-end",
      textClass: "text-white",
      actionClass: "text-white/90",
    };
  }

  return {
    bubbleClass: "bg-white text-[#111827]",
    metaClass: "text-[#6b7280]",
    nameClass: "text-[#6b7280]",
    timeClass: "text-[#6b7280]/70",
    alignClass: "justify-start",
    textClass: "text-[#111827]",
    actionClass: "text-[#6b7280]",
  };
}

type PendingMsg = Msg & { failed?: boolean; sending?: boolean };

type MsgStatus = "pending" | "failed" | "sent" | "delivered" | "read";

function StatusTicks({ status }: { status: MsgStatus }) {
  if (status === "pending") {
    return <Icon name="schedule" className="text-[13px] text-slate-400" aria-label="Envoi en cours" />;
  }
  if (status === "failed") {
    return <Icon name="error_outline" className="text-[13px] text-red-600" aria-label="Échec de l'envoi" />;
  }
  if (status === "sent") {
    return <Icon name="check" className="text-[13px] text-slate-400" aria-label="Envoyé" />;
  }
  return (
    <Icon
      name="done_all"
      className={`text-[13px] ${status === "read" ? "text-sky-500" : "text-slate-400"}`}
      aria-label={status === "read" ? "Lu" : "Livré"}
    />
  );
}

export function LiveChat() {
  const { playing, loading, toggle } = useRadio();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [pending, setPending] = useState<PendingMsg[]>([]);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [viewerIp, setViewerIp] = useState("");
  const [currentAuthorId, setCurrentAuthorId] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const deliveriesRef = useRef<Set<string>>(new Set());
  const { settings } = useSettings();
  const lastSeenRef = useRef<number>(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setName(window.localStorage.getItem(NAME_KEY) ?? "");
    setCurrentAuthorId(window.localStorage.getItem("rtcr.livechat.author.v1") ?? "");

    let ignore = false;
    const load = async () => {
      const res = await chatFetch();
      if (!res.ok) return;
      const payload = (await res.json()) as { messages?: Msg[]; viewerIp?: string };
      const serverMessages = payload.messages ?? [];
      setViewerIp(payload.viewerIp ?? "");
      if (!ignore) {
        const nextMessages = serverMessages.slice(-MAX);
        const latest = nextMessages[nextMessages.length - 1]?.ts ?? 0;
        if (nextMessages.length > 0 && latest > lastSeenRef.current && messages.length > 0) {
          const newest = nextMessages[nextMessages.length - 1];
          if (settings.notifications) {
            showLocalNotification("Nouveau message", `${newest.name} : ${newest.text}`.slice(0, 120), "/live");
          }
          if (settings.chatSoundEnabled) {
            try {
              if (!audioRef.current) {
                audioRef.current = new Audio(CHAT_BELL_AUDIO);
              }
              audioRef.current.play().catch(() => undefined);
            } catch {
              // ignore audio playback issues
            }
          }
        }
        lastSeenRef.current = latest;
        setMessages(nextMessages);
        setPending((prev) => prev.filter((p) => !nextMessages.some((m) => m.id === p.id)));
      }
    };

    load();
    const interval = window.setInterval(load, POLL_INTERVAL);
    return () => {
      ignore = true;
      window.clearInterval(interval);
    };
  }, [messages.length, settings.notifications]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const isNearBottom = el.scrollHeight - el.clientHeight - el.scrollTop < 120;
    if (isNearBottom) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [messages.length, pending.length]);

  // Reprise automatique des messages échoués dès que la connexion revient.
  useEffect(() => {
    const resume = () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      if (!pending.some((p) => p.failed)) return;
      void retryFailed();
    };

    window.addEventListener("online", resume);
    window.addEventListener("focus", resume);
    const interval = window.setInterval(resume, 15000);
    return () => {
      window.removeEventListener("online", resume);
      window.removeEventListener("focus", resume);
      window.clearInterval(interval);
    };
  }, [pending, currentAuthorId]);

  async function deliver(item: PendingMsg) {
    // Un même message peut être repris par le clic, le retour réseau et le minuteur.
    // Une seule requête est autorisée à la fois pour son identifiant stable.
    if (deliveriesRef.current.has(item.id)) return false;
    deliveriesRef.current.add(item.id);
    setPending((prev) => prev.map((p) => (p.id === item.id ? { ...p, failed: false, sending: true } : p)));
    setSending(true);
    setSendError("");

    const payload: Record<string, unknown> = { clientId: item.id, name: item.name, text: item.text };
    if (currentAuthorId) {
      payload.authorId = currentAuthorId;
    }

    try {
      const res = await chatFetch({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const info = (await res.json().catch(() => null)) as { error?: string; detail?: string } | null;
        setPending((prev) => prev.map((p) => (p.id === item.id ? { ...p, failed: true, sending: false } : p)));
        setSendError(
          info?.detail
            ? `Envoi impossible (${info.detail}). Nouvelle tentative automatique.`
            : "Envoi impossible. Le message sera renvoyé automatiquement.",
        );
        return false;
      }


      const msg = (await res.json()) as Msg;
      setPending((prev) => prev.filter((p) => p.id !== item.id));
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg].slice(-MAX)));
      window.localStorage.setItem(NAME_KEY, item.name);
      if (msg.authorId) {
        window.localStorage.setItem("rtcr.livechat.author.v1", msg.authorId);
        setCurrentAuthorId(msg.authorId);
      }
      return true;
    } catch {
      setPending((prev) => prev.map((p) => (p.id === item.id ? { ...p, failed: true, sending: false } : p)));
      setSendError("Connexion indisponible. Le message sera renvoyé automatiquement.");
      return false;
    } finally {
      deliveriesRef.current.delete(item.id);
      setSending(false);
    }
  }

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (sending) return;
    const t = text.trim();
    const n = (name.trim() || "Anonyme").slice(0, 24);
    if (!t) return;

    const optimistic: PendingMsg = {
      // Cet UUID est aussi la clé en base : tous les renvois restent idempotents.
      id: crypto.randomUUID(),
      name: n,
      text: t.slice(0, 500),
      ts: Date.now(),
      authorId: currentAuthorId || undefined,
    };
    setPending((prev) => [...prev, optimistic]);
    setText("");
    await deliver(optimistic);
  }

  async function retryFailed() {
    const failed = pending.filter((p) => p.failed);
    for (const item of failed) {
      const ok = await deliver(item);
      if (!ok) break;
    }
  }

  async function saveEdit() {
    const value = editValue.trim();
    if (!editingId || !value) return;
    const target = messages.find((m) => m.id === editingId);
    if (!target || !target.authorId || target.authorId !== currentAuthorId) return;

    const res = await chatFetch({
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: editingId, text: value.slice(0, 500), authorId: currentAuthorId }),
    });
    if (!res.ok) return;
    const updated = (await res.json()) as Msg;
    setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)).slice(-MAX));
    setEditingId(null);
    setEditValue("");
  }

  async function deleteMessage(id: string) {
    if (!id) return;
    const target = messages.find((m) => m.id === id);
    if (!target || !target.authorId || target.authorId !== currentAuthorId) return;

    const res = await chatFetch({
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, authorId: currentAuthorId }),
    });
    if (!res.ok) return;
    const removed = (await res.json()) as Msg;
    setMessages((prev) => prev.filter((m) => m.id !== removed.id).slice(-MAX));
  }

  const allMessages: Msg[] = [...messages, ...pending];
  const lastOtherTs = messages.reduce(
    (acc, m) => (m.authorId && m.authorId !== currentAuthorId && m.ts > acc ? m.ts : acc),
    0,
  );

  const failedCount = pending.filter((p) => p.failed).length;

  function statusOf(m: Msg): MsgStatus {
    const local = pending.find((p) => p.id === m.id);
    if (local) {
      return local.failed ? "failed" : "pending";
    }
    return lastOtherTs > m.ts ? "read" : "delivered";
  }


  return (
    <section className="flex h-full w-full items-center justify-center bg-gray-100 p-2 sm:p-4">
      <div className="w-full max-w-full sm:max-w-3xl h-[90vh] sm:h-[80vh] md:h-[80vh] flex flex-col bg-white rounded-2xl shadow-xl overflow-hidden">
        {/* Header */}
        <header className="flex items-center gap-3 px-3 sm:px-4 py-3 border-b">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full overflow-hidden bg-white flex items-center justify-center">
            <AppImage src={rtcrLogoSrc} alt="RTCR" className="w-9 h-9 object-contain" />
          </div>
          <div className="flex-1">
            <div className="text-sm sm:text-base font-semibold">Salon en direct</div>
            <div className="text-[11px] sm:text-xs text-slate-500">Conversation publique · {messages.length} messages</div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={toggle} aria-label={playing ? 'Pause radio' : 'Lecture radio'} className="p-2 rounded-lg bg-red-600 text-white hover:bg-red-700 active:scale-95">
              <Icon name={loading ? 'hourglass_empty' : playing ? 'pause' : 'play_arrow'} filled className="text-[20px] text-white" />
            </button>
            <button className="p-2 rounded-lg hover:bg-slate-100 hidden sm:inline-flex"><Icon name="search" /></button>
            <button className="p-2 rounded-lg hover:bg-slate-100 hidden sm:inline-flex"><Icon name="more_vert" /></button>
          </div>
        </header>

        {/* Messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 sm:p-4 bg-gradient-to-b from-white to-gray-50">
          {allMessages.length === 0 ? (
            <div className="h-full flex items-center justify-center text-slate-500">Aucun message pour le moment — participez à la conversation !</div>
          ) : (
            <div className="space-y-4">
              {allMessages.map((m, idx) => {
                const prev = allMessages[idx - 1];
                const isMine = pending.some((p) => p.id === m.id) || (!!m.authorId && m.authorId === currentAuthorId);
                const status = statusOf(m);
                const showAvatar = !isMine && (!prev || prev.authorId !== m.authorId);
                const initials = (m.name || "?").split(" ").map((s) => s[0]).join("").slice(0, 2).toUpperCase();


                return (
                  <div key={m.id} className={`w-full flex items-end ${isMine ? 'justify-start' : 'justify-end'}`}>
                    <div className="flex items-end gap-3 px-1 sm:px-2 w-full box-border">

                      <div className={`flex-1 ${isMine ? 'flex justify-start' : 'flex justify-end'}`}>
                        <div className={`max-w-[calc(100%-64px)] sm:max-w-[75%]`}>
                          <div className="text-[12px] sm:text-[13px] font-semibold text-slate-600 mb-1">{m.name}</div>

                          {editingId === m.id ? (
                            <div className="space-y-2">
                              <input
                                value={editValue}
                                onChange={(e) => setEditValue(e.target.value)}
                                maxLength={500}
                                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none"
                              />
                              <div className="flex gap-2">
                                <button type="button" onClick={saveEdit} className="rounded-lg bg-primary px-3 py-1 text-sm font-semibold text-on-primary">Enregistrer</button>
                                <button type="button" onClick={() => { setEditingId(null); setEditValue(""); }} className="rounded-lg bg-surface-container-high px-3 py-1 text-sm font-semibold">Annuler</button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className={`${isMine ? 'bg-primary text-on-primary rounded-bl-none' : 'bg-slate-100 text-slate-900 rounded-br-none'} px-3 sm:px-4 py-2 rounded-2xl shadow-sm break-words`}> 
                                <div className="text-sm sm:text-base">{m.text}</div>
                              </div>

                              <div className={`mt-1 flex items-center justify-between gap-2 text-[10px] sm:text-[11px] text-slate-400`}>
                                <span className="flex items-center gap-1">
                                  <span>{new Date(m.ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
                                  {isMine && <StatusTicks status={status} />}
                                </span>
                                {isMine && status === "failed" && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const queued = pending.find((p) => p.id === m.id);
                                      if (queued) void deliver(queued);
                                    }}
                                    className="text-[11px] font-semibold text-red-600"
                                  >
                                    Renvoyer
                                  </button>
                                )}
                                {isMine && status !== "pending" && status !== "failed" && (
                                  <div className="flex gap-2">
                                    <button type="button" onClick={() => { setEditingId(m.id); setEditValue(m.text); }} className="text-[11px] font-semibold text-on-surface-variant">Modifier</button>
                                    <button type="button" onClick={() => void deleteMessage(m.id)} className="text-[11px] font-semibold text-red-600">Supprimer</button>
                                  </div>
                                )}
                              </div>

                            </>
                          )}
                        </div>
                      </div>

                      {!isMine && (
                        <div className="flex-shrink-0 ml-0 sm:ml-3">
                          {showAvatar ? (
                            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-gray-300 flex items-center justify-center text-xs font-semibold text-gray-700">{initials}</div>
                          ) : (
                            <div className="w-8 h-8 sm:w-9 sm:h-9" />
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Composer */}
        <form onSubmit={send} className="px-3 sm:px-4 py-3 border-t bg-white">
          <div className="mb-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Votre nom (affiché aux autres)"
              maxLength={24}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary"
            />
          </div>
          <div className="relative z-10 flex items-center gap-2">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              placeholder="Écrire un message..."
              maxLength={500}
              enterKeyHint="send"
              className="flex-1 rounded-full border border-slate-200 px-3 sm:px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-primary"
            />
            <button
              type="button"
              onClick={() => void send()}
              disabled={sending || !text.trim()}
              aria-label="Envoyer le message"
              className="relative z-10 ml-1 touch-manipulation rounded-full bg-primary p-2 text-white shadow-md transition disabled:opacity-50 sm:p-3"
            >
              <Icon name={sending ? "hourglass_empty" : "send"} filled />
            </button>
          </div>
          {(sendError || failedCount > 0) && (
            <div className="mt-2 flex items-center justify-between gap-2 text-[11px] font-semibold text-red-600">
              <span>{sendError || `${failedCount} message(s) en attente d'envoi.`}</span>
              {failedCount > 0 && (
                <button
                  type="button"
                  onClick={() => void retryFailed()}
                  disabled={sending}
                  className="rounded-full bg-red-600 px-3 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
                >
                  Renvoyer
                </button>
              )}
            </div>
          )}

          <div className="mt-2 text-[11px] sm:text-xs text-slate-400">Ton nom sera utilisé pour t'identifier dans la conversation.</div>
        </form>
      </div>
    </section>
  );
}
