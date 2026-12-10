// 근무자 정보 입력 링크 서버 (주소: /api/onboard)
//
//  관리자가 근무자별로 "정보 입력 링크"를 만들면(1회용·7일), 근무자가 그 링크 화면(/join/…)에서 연락처·주소·계좌·주민등록번호를 직접 입력해요.
//  - 연락처·주소·은행·계좌번호는 해당 근무자 정보에 바로 채워짐
//  - 주민등록번호는 모두가 내려받는 공용 데이터에 넣지 않고, 서버 보관함에만 따로 저장 → 근로계약서를 만들 때만 관리자가 불러오고, 계약서 요청을 저장하면 서버에서 지움
//  - 링크는 한 번 쓰면 못 쓰고, 입력 내용은 그 링크에 연결된 근무자에게만 반영됨
import { getStore } from "@netlify/blobs";
import { getChatStore, mutate, pushTo } from "./chat.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, x-admin-pin",
};
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS } });

const DAY = 86400000;
const dataStore = () => { try { return getStore({ name: "daechinam-data", consistency: "strong" }); } catch (e) { return getStore("daechinam-data"); } };
const readData = async () => { try { return await dataStore().get("shared", { type: "json" }); } catch (e) { return null; } };
const tokOk = (t) => /^[a-f0-9]{32}$/.test(String(t || ""));

export function cleanPhone(v) {
  const d = String(v || "").replace(/\D/g, "");
  if (!/^01\d{8,9}$/.test(d)) return null;
  return d.length === 11 ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}` : `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
}
export function cleanSsn(v) {
  const d = String(v || "").replace(/\D/g, "");
  if (d.length !== 13) return null;
  const mm = Number(d.slice(2, 4)), dd = Number(d.slice(4, 6)), g = Number(d[6]);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || g < 1 || g > 8) return null;
  return `${d.slice(0, 6)}-${d.slice(6)}`;
}
export function cleanAccount(v) {
  const d = String(v || "").replace(/[\s-]/g, "");
  return /^\d{8,20}$/.test(d) ? d : null;
}

// 관리자 확인: 앱 관리자 PIN. 틀린 시도가 많으면 잠시 막음
async function adminOk(req, chat) {
  const pin = String(req.headers.get("x-admin-pin") || "");
  const hour = new Date().toISOString().slice(0, 13);
  const failKey = `onboard-fail:${hour}`;
  let fails = 0;
  try { fails = Number(await chat.get(failKey)) || 0; } catch (e) {}
  if (fails >= 15) return { ok: false, status: 429 };
  const data = await readData();
  const real = data && data.settings && data.settings.adminPin;
  if (!real || pin !== String(real)) {
    try { await chat.set(failKey, String(fails + 1)); } catch (e) {}
    return { ok: false, status: 401 };
  }
  return { ok: true, data };
}

export default async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    const chat = getChatStore();
    const url = new URL(req.url);

    if (req.method === "GET") {
      const action = url.searchParams.get("action");
      // 근무자: 링크가 유효한지 + 이름 확인
      if (!action) {
        const t = url.searchParams.get("t");
        if (!tokOk(t)) return json({ ok: false, reason: "invalid" }, 404);
        const inv = await chat.get(`onboard:${t}`, { type: "json" }).catch(() => null);
        if (!inv) return json({ ok: false, reason: "invalid" }, 404);
        if (inv.used) return json({ ok: false, reason: "used" });
        if (Date.now() > inv.expiresAt) return json({ ok: false, reason: "expired" });
        return json({ ok: true, name: inv.workerName || "" });
      }
      // 관리자: 근로계약서용 주민번호 불러오기
      if (action === "ssn") {
        const a = await adminOk(req, chat);
        if (!a.ok) return json({ error: "unauthorized" }, a.status);
        const workerId = String(url.searchParams.get("workerId") || "");
        const rec = await chat.get(`onboard-ssn:${workerId}`, { type: "json" }).catch(() => null);
        return json({ ok: true, ssn: rec ? rec.ssn : null, at: rec ? rec.at : null });
      }
      return json({ error: "unknown action" }, 400);
    }

    if (req.method === "POST") {
      let body = {};
      try { body = await req.json(); } catch (e) { return json({ error: "bad json" }, 400); }

      // 관리자: 링크 만들기
      if (body.action === "create") {
        const a = await adminOk(req, chat);
        if (!a.ok) return json({ error: "unauthorized" }, a.status);
        const w = ((a.data && a.data.workers) || []).find((x) => x.id === body.workerId);
        if (!w) return json({ error: "worker not found" }, 404);
        const token = crypto.randomUUID().replace(/-/g, "");
        await chat.setJSON(`onboard:${token}`, { workerId: w.id, workerName: w.name, createdAt: Date.now(), expiresAt: Date.now() + 7 * DAY, used: false });
        return json({ ok: true, token });
      }

      // 관리자: 계약서 요청을 저장한 뒤 서버에 남은 주민번호 지우기
      if (body.action === "clear-ssn") {
        const a = await adminOk(req, chat);
        if (!a.ok) return json({ error: "unauthorized" }, a.status);
        await chat.delete(`onboard-ssn:${String(body.workerId || "")}`).catch(() => {});
        return json({ ok: true });
      }

      // 근무자: 정보 제출
      if (body.action === "submit") {
        const t = body.t;
        if (!tokOk(t)) return json({ ok: false, error: "링크가 올바르지 않아요" }, 400);
        const inv = await chat.get(`onboard:${t}`, { type: "json" }).catch(() => null);
        if (!inv) return json({ ok: false, error: "링크가 올바르지 않아요" }, 404);
        if (inv.used) return json({ ok: false, error: "이미 사용된 링크예요" }, 410);
        if (Date.now() > inv.expiresAt) return json({ ok: false, error: "링크 사용 기간이 지났어요. 관리자에게 새 링크를 요청해 주세요" }, 410);
        if (body.consent !== true) return json({ ok: false, error: "개인정보 수집·이용에 동의해 주세요" }, 400);
        const phone = cleanPhone(body.phone), ssn = cleanSsn(body.ssn), account = cleanAccount(body.accountNumber);
        const address = String(body.address || "").replace(/\s+/g, " ").trim().slice(0, 150);
        const bankName = String(body.bankName || "").trim().slice(0, 20);
        const holder = String(body.accountHolder || "").trim().slice(0, 20);
        if (!phone) return json({ ok: false, error: "휴대폰 번호를 다시 확인해 주세요" }, 400);
        if (address.length < 5) return json({ ok: false, error: "주소를 입력해 주세요" }, 400);
        if (!bankName || !account) return json({ ok: false, error: "은행과 계좌번호를 다시 확인해 주세요" }, 400);
        if (!ssn) return json({ ok: false, error: "주민등록번호를 다시 확인해 주세요" }, 400);

        // 먼저 1회용 처리(중복 제출 방지) → 근무자 정보 반영
        await chat.setJSON(`onboard:${t}`, { ...inv, used: true, usedAt: Date.now() });
        let applied = false;
        const nowIso = new Date().toISOString();
        const res = await mutate(dataStore(), "shared", (cur) => {
          if (!cur || !Array.isArray(cur.workers) || !cur.workers.some((w) => w.id === inv.workerId)) return undefined;
          return { next: { ...cur, workers: cur.workers.map((w) => (w.id === inv.workerId
            ? { ...w, phone, address, bankName, accountNumber: account, accountHolder: holder || w.accountHolder || "", onboardedAt: nowIso, infoConsentAt: nowIso }
            : w)) } };
        });
        applied = !!res.changed;
        if (!applied) {
          await chat.setJSON(`onboard:${t}`, { ...inv, used: false }); // 반영 못 했으면 다시 시도할 수 있게 되돌림
          return json({ ok: false, error: "저장하지 못했어요. 잠시 후 다시 시도해 주세요" }, 500);
        }
        await chat.setJSON(`onboard-ssn:${inv.workerId}`, { ssn, at: Date.now() });
        await pushTo(chat, "admin", { title: "📝 근무자 정보 입력 완료", body: `${inv.workerName || "근무자"}님이 정보를 입력했어요`, tag: `onboard-${inv.workerId}`, url: "/" }).catch(() => {});
        return json({ ok: true });
      }
      return json({ error: "unknown action" }, 400);
    }
    return json({ error: "method not allowed" }, 405);
  } catch (e) {
    return json({ error: String((e && e.message) || e) }, 500);
  }
};

export const config = { path: "/api/onboard" };
