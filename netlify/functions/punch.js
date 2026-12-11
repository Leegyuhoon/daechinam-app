// 출근·퇴근 빠른 저장 (주소: /api/punch)
//
// 예전에는 출퇴근 한 번에 "2.4MB짜리 전체 데이터를 내려받고 → 올리고 → 확인하려고 2번 더 내려받기"를 했어요.
// (여러 명이 한꺼번에 누르면 서로 충돌해서 재시도까지 겹쳐 더 오래 걸림)
// 이제는 휴대폰이 "이 사람이 출근했어요 / 퇴근했어요"만 작게 보내고, 서버가 안에서 전체 데이터에 안전하게 합쳐 저장해요.
// - 같은 요청을 두 번 받아도 한 번만 반영돼요(중복 방지)
// - 여러 명이 동시에 눌러도 서버 안에서 순서대로 합쳐져서 서로 덮어쓰지 않아요
import { getStore } from "@netlify/blobs";
import { getChatStore, mutate } from "./chat.js";

// 출퇴근 "보증 기록" — 메인 데이터와 별도 보관함에 한 건씩 따로 남겨서, 메인 데이터에서 기록이 사라져도 대조·복구할 수 있게 함
const logStore = () => { try { return getStore({ name: "daechinam-punchlog", consistency: "strong" }); } catch (e) { return getStore("daechinam-punchlog"); } };
const kstDay = (ms) => new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);
async function writeLog(kind, id, payload, atMs) {
  try { await logStore().setJSON(`${kstDay(atMs)}/${kind}-${id}`, { kind, id, at: atMs, ...payload }); } catch (e) { /* 로그 실패가 출퇴근을 막으면 안 됨 */ }
}
async function adminOk(req) {
  const pin = String(req.headers.get("x-admin-pin") || "");
  const chat = getChatStore();
  const hour = new Date().toISOString().slice(0, 13);
  const failKey = `punch-fail:${hour}`;
  let fails = 0; try { fails = Number(await chat.get(failKey)) || 0; } catch (e) {}
  if (fails >= 15) return { ok: false, status: 429 };
  let real = null;
  try { const d = await dataStore().get("shared", { type: "json" }); real = d && d.settings && d.settings.adminPin; } catch (e) {}
  if (!real || pin !== String(real)) { try { await chat.set(failKey, String(fails + 1)); } catch (e) {} return { ok: false, status: 401 }; }
  return { ok: true };
}

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, x-admin-pin" };
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS } });
const dataStore = () => { try { return getStore({ name: "daechinam-data", consistency: "strong" }); } catch (e) { return getStore("daechinam-data"); } };
const isoOk = (s) => typeof s === "string" && !Number.isNaN(Date.parse(s));
const str = (v, n) => String(v == null ? "" : v).slice(0, n);
const numOrNull = (v) => (v == null || Number.isNaN(Number(v)) ? null : Number(v));
const loc = (l) => (l && typeof l === "object" && Number.isFinite(l.lat) && Number.isFinite(l.lng) ? { lat: l.lat, lng: l.lng, acc: numOrNull(l.acc) } : null);

export default async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  // 관리자: 최근 N일 서버 보증 기록 조회
  if (req.method === "GET") {
    const a = await adminOk(req);
    if (!a.ok) return json({ error: "unauthorized" }, a.status);
    const days = Math.min(Math.max(Number(new URL(req.url).searchParams.get("days")) || 3, 1), 14);
    const out = [];
    try {
      for (let i = 0; i < days; i++) {
        const day = kstDay(Date.now() - i * 86400000);
        const { blobs } = await logStore().list({ prefix: `${day}/` });
        for (const bl of blobs) { const v = await logStore().get(bl.key, { type: "json" }).catch(() => null); if (v) out.push(v); }
      }
    } catch (e) { return json({ error: String(e && e.message || e) }, 500); }
    return json({ ok: true, entries: out });
  }
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  let b = {};
  try { b = await req.json(); } catch (e) { return json({ error: "bad json" }, 400); }
  const nowMs = Date.now();
  try {
    /* ── 출근 ── */
    if (b.op === "in") {
      const r = b.record || {};
      if (!r.id || !r.workerId || !isoOk(r.clockIn)) return json({ error: "bad record" }, 400);
      let outcome = null;
      const res = await mutate(dataStore(), "shared", (cur) => {
        if (!cur || !Array.isArray(cur.records) || !(cur.workers || []).some((w) => w.id === r.workerId)) { outcome = { error: "worker not found" }; return undefined; }
        const same = cur.records.find((x) => x.id === r.id);
        if (same) { outcome = { ok: true, record: same, duplicate: true }; return undefined; } // 이미 반영됨
        const inMs = Date.parse(r.clockIn);
        const open = cur.records.find((x) => x.workerId === r.workerId && !x.clockOut && Date.parse(x.clockIn) > inMs - 20 * 3600 * 1000);
        if (open) { outcome = { ok: true, record: open, duplicate: true }; return undefined; } // 퇴근 안 한 출근이 이미 있음
        const rec = {
          id: str(r.id, 40), workerId: str(r.workerId, 40), date: str(r.date, 10),
          site: str(r.site, 60), siteId: r.siteId ? str(r.siteId, 40) : null,
          clockIn: r.clockIn, clockOut: null, breakMinutes: null,
          inLoc: loc(r.inLoc), inDist: numOrNull(r.inDist), outLoc: null, outDist: null, outFlag: false,
          deviceId: str(r.deviceId, 80), note: "",
          coverForId: r.coverForId || null, coverForName: r.coverForName || null, transferId: r.transferId || null,
          coverStart: r.coverStart || null, coverEnd: r.coverEnd || null, capBase: !!r.capBase,
          ...(Math.abs(nowMs - inMs) > 5 * 60 * 1000 ? { clockSkewMs: nowMs - inMs } : {}), // 폰 시계가 서버와 5분 넘게 다르면 표시(관리자 확인용)
        };
        const transfers = r.transferId ? (cur.transfers || []).map((t) => (t.id === r.transferId ? { ...t, fulfilledRecordId: rec.id } : t)) : cur.transfers;
        outcome = { ok: true, record: rec };
        return { next: { ...cur, records: [...cur.records, rec], ...(transfers ? { transfers } : {}) } };
      });
      if (outcome && outcome.error) return json(outcome, 404);
      if (outcome && outcome.ok && !outcome.duplicate) await writeLog("in", outcome.record.id, { record: outcome.record }, nowMs);
      return json(outcome || { ok: true });
    }

    /* ── 퇴근 ── */
    if (b.op === "out") {
      const p = b.patch || {};
      if (!b.recordId || !isoOk(p.clockOut)) return json({ error: "bad request" }, 400);
      let outcome = null;
      const res = await mutate(dataStore(), "shared", (cur) => {
        const rec = cur && Array.isArray(cur.records) ? cur.records.find((x) => x.id === b.recordId) : null;
        if (!rec) { outcome = { error: "record not found" }; return undefined; }
        if (rec.clockOut) { outcome = { ok: true, record: rec, duplicate: true }; return undefined; } // 이미 퇴근 처리됨(관리자 수정 포함)
        const reason = str(p.outReason, 120);
        const updated = {
          ...rec, clockOut: p.clockOut, outLoc: loc(p.outLoc), outDist: numOrNull(p.outDist), outFlag: !!p.outFlag,
          ...(reason ? { outReason: reason, note: `${rec.note ? rec.note + " / " : ""}[현장 밖 퇴근 사유] ${reason}` } : {}),
        };
        outcome = { ok: true, record: updated };
        return { next: { ...cur, records: cur.records.map((x) => (x.id === rec.id ? updated : x)) } };
      });
      if (outcome && outcome.error) return json(outcome, 404);
      if (outcome && outcome.ok && !outcome.duplicate) await writeLog("out", b.recordId, { workerId: outcome.record.workerId, patch: { clockOut: outcome.record.clockOut, outLoc: outcome.record.outLoc, outDist: outcome.record.outDist, outFlag: outcome.record.outFlag, outReason: outcome.record.outReason || "" } }, nowMs);
      return json(outcome || { ok: true });
    }
    /* ── 관리자: 보증 기록으로 사라진 출퇴근 복구 ── */
    if (b.op === "restore") {
      const a = await adminOk(req);
      if (!a.ok) return json({ error: "unauthorized" }, a.status);
      const key = `${kstDay(Number(b.at) || Date.now())}/${b.kind === "out" ? "out" : "in"}-${String(b.id || "")}`;
      const entry = await logStore().get(key, { type: "json" }).catch(() => null);
      if (!entry) return json({ error: "log not found" }, 404);
      let restored = false;
      await mutate(dataStore(), "shared", (cur) => {
        if (!cur || !Array.isArray(cur.records)) return undefined;
        if (entry.kind === "in") {
          if (cur.records.some((x) => x.id === entry.id)) return undefined;
          restored = true;
          return { next: { ...cur, records: [...cur.records, { ...entry.record, note: `${entry.record.note ? entry.record.note + " / " : ""}[서버 기록으로 복구]` }] } };
        }
        const rec = cur.records.find((x) => x.id === entry.id);
        if (!rec || rec.clockOut) return undefined;
        restored = true;
        return { next: { ...cur, records: cur.records.map((x) => (x.id === rec.id ? { ...x, ...entry.patch, note: `${x.note ? x.note + " / " : ""}[서버 기록으로 복구]` } : x)) } };
      });
      return json({ ok: true, restored });
    }
    return json({ error: "unknown op" }, 400);
  } catch (e) {
    return json({ error: String((e && e.message) || e) }, 500);
  }
};

export const config = { path: "/api/punch" };
