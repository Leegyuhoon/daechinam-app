// 관리자 사이트(정기 현장 관리)와 앱을 이어주는 서버 (주소: /api/ops-link)
//
//  1) 앱 → 관리자 사이트: 현장 목록, 청소 범위(일일/주간/월간 체크리스트의 재료) 읽어오기
//  2) 관리자 사이트 → 앱: 점검 완료 시 "부족한 점 · 조치"만 해당 현장 공지로 자동 등록 + 근무자 푸시
//
// 환경변수: BRIDGE_KEY (관리자 사이트와 같은 값 — 둘 다 넣어야 동작), ADMIN_URL (선택, 기본값 아래)
import { getStore } from "@netlify/blobs";
import { getChatStore, mutate, pushTo } from "./chat.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, x-bridge-key",
};
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS } });
const ADMIN_URL = () => (process.env.ADMIN_URL || "https://daechinam-admin.netlify.app").replace(/\/$/, "");

/* 청소 범위의 "빈도" → 체크리스트 주기. 분기·연·수시·필요 시는 정기 체크 대상이 아니라 제외 */
export function periodOfFreq(freq) {
  const f = String(freq || "").replace(/\s+/g, "");
  if (f === "매일" || f === "주5회" || f === "주3회") return "daily";
  if (f === "주2회" || f === "주1회") return "weekly";
  if (f === "월2회" || f === "월1회") return "monthly";
  return null;
}
// 같은 구역·같은 작업이면 언제나 같은 번호가 나오게(범위를 다시 불러와도 예전 기록과 이어지게)
function stableId(zone, task) {
  let h = 5381;
  const s = `${zone}|${task}`;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return "sc" + h.toString(36);
}
export function scopeToItems(scope) {
  const out = { daily: [], weekly: [], monthly: [] };
  const seen = new Set();
  for (const z of scope || []) {
    for (const it of z.items || []) {
      const p = periodOfFreq(it.freq);
      const task = String(it.task || "").trim();
      if (!p || !task) continue;
      const zone = String(z.zone || "").trim();
      const id = stableId(zone, task);
      if (seen.has(p + id)) continue;
      seen.add(p + id);
      out[p].push({ id, zone, task, freq: it.freq });
    }
  }
  return out;
}

async function bridgeGet(qs) {
  const key = process.env.BRIDGE_KEY;
  if (!key) return { status: 503, body: { error: "BRIDGE_KEY 환경변수가 앱 사이트에 설정되지 않았어요" } };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 9000);
  try {
    const r = await fetch(`${ADMIN_URL()}/api/app-bridge?${qs}`, { headers: { "x-bridge-key": key }, signal: ctrl.signal });
    const body = await r.json().catch(() => ({}));
    if (r.status !== 200 && body && body.error && body.reason) body.error = `${body.error} — ${body.reason}`;
    if (r.status !== 200 && (!body || !body.error)) body.error = `관리자 사이트 응답 오류(${r.status}) — app-bridge.js가 아직 배포되지 않았을 수 있어요`;
    return { status: r.status, body };
  } catch (e) {
    return { status: 502, body: { error: "관리자 사이트에 연결하지 못했어요" } };
  } finally { clearTimeout(t); }
}

const kstDate = (ms) => new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);
const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const clipT = (t, n) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };

export default async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    const url = new URL(req.url);

    if (req.method === "GET") {
      const action = url.searchParams.get("action");
      if (action === "sites") {
        const r = await bridgeGet("action=sites");
        return json(r.body, r.status);
      }
      if (action === "scope") {
        const id = url.searchParams.get("site") || "";
        if (!/^[0-9a-zA-Z-]{8,64}$/.test(id)) return json({ error: "bad site" }, 400);
        const r = await bridgeGet(`action=scope&site=${encodeURIComponent(id)}`);
        if (r.status !== 200) return json(r.body, r.status);
        return json({ id: r.body.id, name: r.body.name, items: scopeToItems(r.body.scope) });
      }
      return json({ error: "unknown action" }, 400);
    }

    if (req.method === "POST") {
      const key = process.env.BRIDGE_KEY;
      if (!key || req.headers.get("x-bridge-key") !== key) return json({ error: "unauthorized" }, 401);
      let body = {};
      try { body = await req.json(); } catch (e) { return json({ error: "bad json" }, 400); }
      if (body.action !== "inspection") return json({ error: "unknown action" }, 400);

      const lacking = (Array.isArray(body.lacking) ? body.lacking : []).map((x) => clipT(x, 300)).filter(Boolean).slice(0, 30);
      const actions = (Array.isArray(body.actions) ? body.actions : []).map((x) => clipT(x, 300)).filter(Boolean).slice(0, 30);
      if (!lacking.length && !actions.length) return json({ ok: true, skipped: "empty" });
      const visitId = String(body.visitId || "").slice(0, 64);
      const date = /^\d{4}-\d{2}-\d{2}$/.test(body.date || "") ? body.date : kstDate(Date.now());
      const adminSiteId = String(body.adminSiteId || "");

      const dataStore = (() => { try { return getStore({ name: "daechinam-data", consistency: "strong" }); } catch (e) { return getStore("daechinam-data"); } })();
      const nowMs = Date.now();
      const today = kstDate(nowMs);
      const end = kstDate(nowMs + 6 * 86400000);
      let targets = [], noticeId = null, siteNames = "", isNew = false;

      const message =
        (lacking.length ? "■ 부족한 점\n" + lacking.map((x) => `- ${x}`).join("\n") : "") +
        (lacking.length && actions.length ? "\n\n" : "") +
        (actions.length ? "■ 조치\n" + actions.map((x) => `- ${x}`).join("\n") : "");

      const res = await mutate(dataStore, "shared", (cur) => {
        if (!cur || !Array.isArray(cur.sites)) return undefined; // 데이터를 못 읽으면 건드리지 않음
        const linked = cur.sites.filter((s) => s.checklist && s.checklist.linkId === adminSiteId);
        if (!linked.length) return undefined;
        const siteIds = linked.map((s) => s.id);
        siteNames = linked.map((s) => s.name).join("·");
        const notices = Array.isArray(cur.notices) ? cur.notices.slice() : [];
        const idx = visitId ? notices.findIndex((n) => n.opsVisitId === visitId) : -1;
        const title = `정기 점검 결과 (${md(date)})`;
        if (idx >= 0) {
          noticeId = notices[idx].id; isNew = false;
          notices[idx] = { ...notices[idx], title, message, siteIds, siteName: siteNames, active: true, updatedAt: new Date(nowMs).toISOString() };
        } else {
          noticeId = "ops" + nowMs.toString(36) + Math.random().toString(36).slice(2, 6); isNew = true;
          notices.push({
            id: noticeId, title, message, audience: "site", workerIds: [], siteIds, siteName: siteNames,
            startDate: today, endDate: end, active: true, photoIds: [], kind: null, readBy: [],
            createdAt: new Date(nowMs).toISOString(), createdBy: "admin", createdByName: "정기 점검(자동)", opsVisitId: visitId,
          });
        }
        targets = (cur.workers || []).filter((w) => (w.siteIds || (w.siteId ? [w.siteId] : [])).some((id) => siteIds.includes(id))).map((w) => w.id);
        return { next: { ...cur, notices } };
      });
      if (!res.changed) return json({ ok: true, skipped: "no-linked-site" });

      if (isNew) {
        const chat = getChatStore();
        const payload = { title: `📋 [${clipT(siteNames, 20)}] 점검 결과`, body: clipT(lacking[0] || actions[0], 90) || "새 점검 결과가 있어요", tag: `notice-${noticeId}`, url: "/" };
        await Promise.allSettled(targets.map((id) => pushTo(chat, id, payload)));
      }
      return json({ ok: true, sent: targets.length, noticeId, updated: !isNew });
    }
    return json({ error: "method not allowed" }, 405);
  } catch (e) {
    return json({ error: String((e && e.message) || e) }, 500);
  }
};

export const config = { path: "/api/ops-link" };
