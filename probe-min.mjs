import { readFileSync } from "node:fs";
import { GoogleGenAI } from "@google/genai";

const env = readFileSync(new URL("./.env", import.meta.url), "utf8");
for (const line of env.split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/);
  if (!m) continue;
  let v = m[2].trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  process.env[m[1]] = v;
}
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const t = Date.now();
try {
  const res = await ai.models.generateContent({
    model: "gemini-3.8-flash",
    contents: [{ role: "user", parts: [{ text: 'Return only {"ok":true}.' }] }],
    config: { temperature: 0.1, responseMimeType: "application/json" }
  });
  console.log("OK", JSON.stringify(res.text), Date.now() - t + "ms");
} catch (e) {
  console.log("FAIL", e?.error?.message || e?.message || e, Date.now() - t + "ms");
}