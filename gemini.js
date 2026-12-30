// Sends one request to Gemini. Docs: https://aistudio.google.com/docs/function-calling
const URL = "https://generativelanguage.googleapis.com/v1beta/interactions";

export async function askGemini(body, waits = [5000, 15000, 30000]) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("Gemini isn't connected. Follow \"Connect Gemini\" in README.md, then restart the app.");
  for (let i = 0; ; i++) {
    let res;
    try {
      res = await fetch(URL, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key }, body: JSON.stringify(body), signal: AbortSignal.timeout(120000) });
    } catch (e) { throw new Error("Couldn't reach Gemini. Check your internet connection and try again.", { cause: e }); }
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    // Google sends some errors, such as a wrong key, inside a list.
    const { code, message } = [data].flat()[0]?.error ?? {};
    const busy = [429, 500, 503].includes(res.status) && code !== "quota_exceeded";
    // The free plan has a per-minute limit, so wait and try again.
    if (busy && i < waits.length) { await new Promise((r) => setTimeout(r, waits[i])); continue; }
    if (code === "quota_exceeded") throw new Error("Today's free Gemini limit is used up. Try again tomorrow.");
    if (busy) throw new Error("Gemini is busy right now. Wait a minute and try again.");
    if (res.status === 401 || res.status === 403 || /API key/i.test(message)) throw new Error(`Gemini refused the API key. Check it in .env, then restart the app. (${message ?? res.status})`);
    throw new Error(`Gemini couldn't do this: ${message ?? res.status}`);
  }
}
