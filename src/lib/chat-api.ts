// Le salon est enregistré sur le serveur de rtcr.net ; les messages y restent 48 heures.
const CHAT_URL = "https://www.rtcr.net/api/chat";
const AUTHOR_KEY = "rtcr.livechat.author.v1";

export function chatFetch(init: RequestInit = {}): Promise<Response> {
  const author = window.localStorage.getItem(AUTHOR_KEY);
  const headers = new Headers(init.headers);
  if (author) headers.set("X-Chat-Author", author);
  return fetch(CHAT_URL, { cache: "no-store", ...init, headers });
}
