// 품의서(구매 승인 요청) 서버 — 주소: /api/approval
// 관리자가 작성 → 링크를 카톡 등으로 대표에게 전달 → 대표가 링크를 열어 승인 비밀번호(숫자)를 입력하고 승인/반려 + 지시사항 입력.
// 저장 위치(Netlify Blobs, 스토어 "daechinam-approvals"):  d:<id>  품의서 1건
// 대표용 링크의 토큰과 승인 비밀번호는 해시로만 저장함(서버에도 원문이 남지 않음).
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";
import { getChatStore, pushTo, mutate } from "./chat.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS } });

function store() {
  try { return getStore({ name: "daechinam-approvals", consistency: "strong" }); } catch (e) { return getStore("daechinam-approvals"); }
}
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const pinHash = (pin, salt) => crypto.scryptSync(String(pin), salt, 32).toString("hex");
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const newToken = () => crypto.randomBytes(24).toString("base64url");
const okPin = (p) => /^\d{4,8}$/.test(String(p || ""));
const clip = (v, n) => String(v == null ? "" : v).slice(0, n);

// 입력 양식 정리(길이 제한·타입 보정) — 화면에서 온 값을 그대로 믿지 않음
function cleanForm(f) {
  f = f || {};
  const items = (Array.isArray(f.items) ? f.items : []).slice(0, 40).map((it) => ({
    name: clip(it.name, 100), qty: Number(it.qty) || 0, unit: clip(it.unit, 20), price: Number(it.price) || 0, est: !!it.est,
  }));
  const o = {};
  for (const k of ["docNo", "dept", "authorRank", "authorName", "writeDate", "execDate", "to", "coop", "title", "supplier", "deliverDate", "payDate", "payMethod", "attachments", "remark"])
    o[k] = clip(f[k], 300);
  o.intro = clip(f.intro, 2000);
  o.payNote = clip(f.payNote, 500);
  o.vatIncluded = !!f.vatIncluded;
  o.items = items;
  const supply = items.reduce((s, it) => s + Math.round(it.qty * it.price), 0);
  const vat = f.vatIncluded ? 0 : Math.round(supply * 0.1);
  o.supply = supply; o.vat = vat; o.total = supply + vat;
  return o;
}
// 결재란(서명) — 담당(기안자)은 작성할 때 직접 서명, 이사·대표는 각자 자기 링크를 열어 직접 서명.
// signers: [{ key:'author'|'director'|'ceo', role, name, sig(PNG data URL)|null, at, rejected?, note?, tokenHash }]
const okSig = (s) => typeof s === "string" && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s) && s.length <= 300000;
const ROLE = { author: "담당", director: "이사", ceo: "대표" };
function pub(d) {
  const { tokenHash, pinHash: ph, salt, fails, lockedUntil, signers, ...rest } = d;
  if (Array.isArray(signers)) rest.signers = signers.map(({ tokenHash: _t, ...x }) => x);
  return rest;
}
// 링크 토큰으로 어느 결재자인지 찾기(서명 방식 문서). 못 찾으면 null
function signerByToken(d, token) {
  if (!Array.isArray(d.signers)) return null;
  const h = sha(token || "");
  for (const sg of d.signers) if (sg.tokenHash && safeEq(h, sg.tokenHash)) return sg;
  return null;
}
// 이 결재자 앞 순서(담당→이사→대표)에서 아직 서명 안 한 사람이 있는지
const waitingFor = (d, sg) => {
  const i = d.signers.findIndex((x) => x.key === sg.key);
  return d.signers.slice(0, i).find((x) => !x.sig) || null;
};

export default async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const url = new URL(req.url);
  const st = store();
  try {
    if (req.method === "GET") {
      const action = url.searchParams.get("action") || "list";
      if (action === "list") {
        const { blobs } = await st.list({ prefix: "d:" });
        const docs = (await Promise.all(blobs.slice(0, 300).map((b) => st.get(b.key, { type: "json" }).catch(() => null)))).filter(Boolean);
        docs.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
        return json({ docs: docs.map(pub) });
      }
      if (action === "doc") { // 대표가 링크로 열 때
        const id = url.searchParams.get("id") || "", token = url.searchParams.get("token") || "";
        const d = await st.get(`d:${id}`, { type: "json" }).catch(() => null);
        if (!d) return json({ error: "not found" }, 404);
        const sg = signerByToken(d, token);
        if (!sg && !safeEq(sha(token), d.tokenHash)) return json({ error: "not found" }, 404);
        const out = pub(d);
        if (sg) { const w = waitingFor(d, sg); out.viewer = { key: sg.key, role: sg.role, signed: !!sg.sig, waiting: w ? w.role : "" }; }
        return json({ doc: out });
      }
      return json({ error: "unknown action" }, 400);
    }
    if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
    const b = await req.json().catch(() => ({}));

    if (b.action === "create") {
      const noPin = b.noPin === true; // 비밀번호 없이 링크만으로 승인하도록 선택한 문서
      if (!noPin && !okPin(b.pin)) return json({ error: "pin" }, 400);
      const id = crypto.randomUUID().slice(0, 12);
      const token = newToken(), salt = crypto.randomBytes(12).toString("hex");
      const now = new Date().toISOString();
      const form = cleanForm(b.form);
      const d = { id, tokenHash: sha(token), salt, pinHash: noPin ? "" : pinHash(b.pin, salt), noPin, createdAt: now, updatedAt: now, status: "pending", form, directive: "", decidedAt: null, fails: 0, lockedUntil: 0 };
      const tokens = { ceo: token };
      if (b.authorSig !== undefined) { // 서명 방식(새 문서)
        if (!okSig(b.authorSig)) return json({ error: "sig" }, 400);
        const sgs = [{ key: "author", role: ROLE.author, name: form.authorName, sig: b.authorSig, at: now }];
        if (b.directorOn) { tokens.director = newToken(); sgs.push({ key: "director", role: ROLE.director, name: clip(b.directorName, 40), sig: null, at: null, tokenHash: sha(tokens.director) }); }
        sgs.push({ key: "ceo", role: ROLE.ceo, name: clip(b.ceoName, 40), sig: null, at: null, tokenHash: d.tokenHash });
        d.signers = sgs;
      }
      await st.setJSON(`d:${id}`, d);
      return json({ ok: true, id, token, tokens, doc: pub(d) });
    }

    if (b.action === "update") { // 대기·반려 상태에서만 수정(승인된 문서는 못 고침). 수정하면 다시 '승인 대기'
      let newDirTok = "";
      const r = await mutate(st, `d:${clip(b.id, 40)}`, (cur) => {
        if (!cur || cur.status === "approved") return undefined;
        const nowIso = new Date().toISOString();
        const form = cleanForm(b.form);
        let signers = cur.signers;
        if (b.authorSig !== undefined || Array.isArray(cur.signers)) {
          // 수정하면 결재는 처음부터 다시: 담당 서명은 (새로 그렸으면 새 서명, 아니면 기존 서명) 유지, 이사·대표 서명은 지움
          const prevBy = Object.fromEntries((cur.signers || []).map((x) => [x.key, x]));
          const aSig = okSig(b.authorSig) ? b.authorSig : (prevBy.author && prevBy.author.sig) || null;
          if (!aSig) return undefined;
          const dirOn = b.directorOn !== undefined ? !!b.directorOn : !!prevBy.director;
          const sgs = [{ key: "author", role: ROLE.author, name: form.authorName, sig: aSig, at: nowIso }];
          if (dirOn) {
            if (!prevBy.director) newDirTok = newToken();
            sgs.push({ key: "director", role: ROLE.director, name: b.directorName !== undefined ? clip(b.directorName, 40) : (prevBy.director && prevBy.director.name) || "", sig: null, at: null,
              tokenHash: prevBy.director ? prevBy.director.tokenHash : sha(newDirTok) });
          }
          sgs.push({ key: "ceo", role: ROLE.ceo, name: b.ceoName !== undefined ? clip(b.ceoName, 40) : (prevBy.ceo && prevBy.ceo.name) || "", sig: null, at: null, tokenHash: cur.tokenHash });
          signers = sgs;
        }
        return { next: { ...cur, form, ...(signers ? { signers } : {}), status: "pending", directive: cur.status === "rejected" ? "" : cur.directive, decidedAt: null, prevDirective: cur.status === "rejected" ? cur.directive : cur.prevDirective, updatedAt: nowIso } };
      });
      if (!r.changed) return json({ error: "cannot update" }, 409);
      return json({ ok: true, doc: pub(r.value), ...(newDirTok ? { tokens: { director: newDirTok } } : {}) });
    }

    if (b.action === "relink") { // 새 링크 발급(기존 링크는 못 쓰게 됨) — 승인 비밀번호 필요
      const cur = await st.get(`d:${clip(b.id, 40)}`, { type: "json" }).catch(() => null);
      if (!cur || (!cur.noPin && (!okPin(b.pin) || !safeEq(pinHash(b.pin, cur.salt), cur.pinHash)))) return json({ error: "pin" }, 403);
      const token = newToken();
      const key = b.key === "director" ? "director" : "ceo";
      await mutate(st, `d:${cur.id}`, (c) => {
        if (!c) return undefined;
        const nx = { ...c };
        if (key === "ceo") nx.tokenHash = sha(token);
        if (Array.isArray(c.signers)) nx.signers = c.signers.map((x) => (x.key === key ? { ...x, tokenHash: sha(token) } : x));
        return { next: nx };
      });
      return json({ ok: true, token });
    }

    if (b.action === "delete") {
      await st.delete(`d:${clip(b.id, 40)}`);
      return json({ ok: true });
    }

    if (b.action === "decide") { // 이사·대표(또는 예전 방식 문서의 대표)가 승인/반려
      const decision = b.decision === "approved" ? "approved" : b.decision === "rejected" ? "rejected" : null;
      if (!decision) return json({ error: "bad decision" }, 400);
      const id = clip(b.id, 40);
      let result = { code: "notfound" };
      let who = null;
      const r = await mutate(st, `d:${id}`, (cur) => {
        if (!cur) { result = { code: "notfound" }; return undefined; }
        const sg = signerByToken(cur, b.token);
        if (!sg && !safeEq(sha(b.token || ""), cur.tokenHash)) { result = { code: "notfound" }; return undefined; }
        if (cur.status !== "pending") { result = { code: "done" }; return undefined; }
        if (sg && sg.sig) { result = { code: "done" }; return undefined; }
        if (sg) { const w = waitingFor(cur, sg); if (w) { result = { code: "wait", role: w.role }; return undefined; } }
        if (cur.lockedUntil && cur.lockedUntil > Date.now()) { result = { code: "locked" }; return undefined; }
        if (!cur.noPin && (!okPin(b.pin) || !safeEq(pinHash(b.pin, cur.salt), cur.pinHash))) {
          const fails = (cur.fails || 0) + 1;
          result = { code: "pin", left: Math.max(0, 5 - fails) };
          return { next: { ...cur, fails: fails >= 5 ? 0 : fails, lockedUntil: fails >= 5 ? Date.now() + 10 * 60 * 1000 : 0 } };
        }
        const nowIso = new Date().toISOString();
        const directive = clip(b.directive, 1000);
        if (!sg) { // 예전 방식(서명 없는) 문서
          result = { code: "ok" };
          return { next: { ...cur, status: decision, directive, decidedAt: nowIso, fails: 0, lockedUntil: 0 } };
        }
        if (decision === "approved" && !okSig(b.sig)) { result = { code: "sig" }; return undefined; }
        who = sg;
        const signers = cur.signers.map((x) => (x.key === sg.key ? { ...x, sig: decision === "approved" ? b.sig : null, at: nowIso, rejected: decision === "rejected", note: directive } : x));
        const allSigned = signers.every((x) => x.sig);
        const status = decision === "rejected" ? "rejected" : allSigned ? "approved" : "pending";
        result = { code: "ok" };
        return { next: { ...cur, signers, status, directive: sg.key === "ceo" || decision === "rejected" ? directive : cur.directive, decidedAt: status === "pending" ? null : nowIso, fails: 0, lockedUntil: 0 } };
      });
      if (result.code === "ok") {
        const d = r.value;
        try {
          const rejected = d.status === "rejected";
          const mid = d.status === "pending" && who;
          await pushTo(getChatStore(), "admin", {
            title: rejected ? "품의서가 반려됐어요" : mid ? `${who.role}님이 서명했어요` : "품의서가 승인됐어요",
            body: `${d.form.title || "품의서"}${mid ? " — 다음 결재자에게 링크를 보내 주세요" : d.directive ? " — " + d.directive.slice(0, 60) : ""}`,
            tag: `approval-${d.id}`, url: "/?approvals=1",
          });
        } catch (e) { /* 알림 실패는 승인 결과에 영향 없음 */ }
        const out = pub(d);
        if (who) out.viewer = { key: who.key, role: who.role, signed: true, waiting: "" };
        return json({ ok: true, doc: out });
      }
      return json({ error: result.code, left: result.left, role: result.role }, result.code === "notfound" ? 404 : result.code === "pin" ? 403 : result.code === "sig" ? 400 : 409);
    }
    return json({ error: "unknown action" }, 400);
  } catch (e) {
    return json({ error: String((e && e.message) || e) }, 500);
  }
};

export const config = { path: "/api/approval" };
