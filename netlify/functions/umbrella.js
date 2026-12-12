// 우산꽂이 날씨 연동 서버 (Netlify Function, 주소: /api/umbrella)
//
// 하는 일
//  - 기상청 단기예보(공공데이터포털)로 현장 위치의 강수확률을 확인
//  - 비/눈 예보면 "설치 필요", 날이 개면 "회수 필요"를 판단
//  - 층별 설치/회수 체크 상태를 저장 (Netlify Blobs, 스토어 "daechinam-chat" 의 umb:<현장id>)
//  - 정해진 시각에 담당 근무자에게 푸시 알림 (umbrella-cron.js 가 10분마다 runCron 호출)
//
// 필요한 환경변수: KMA_SERVICE_KEY (공공데이터포털 "기상청 단기예보 조회서비스" 일반 인증키)
//   VAPID_* 는 채팅 알림과 같은 것을 그대로 사용
import { getStore } from "@netlify/blobs";
import { getChatStore, mutate, pushTo } from "./chat.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const JSON_H = { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS };
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: JSON_H });

/* ───────────── 시간 (한국 시간 기준) ───────────── */
export function kst(ms) {
  const d = new Date(ms + 9 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, "0");
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, day = d.getUTCDate();
  return {
    date: `${y}-${p(m)}-${p(day)}`,
    ymd: `${y}${p(m)}${p(day)}`,
    dow: d.getUTCDay(),
    h: d.getUTCHours(),
    mins: d.getUTCHours() * 60 + d.getUTCMinutes(),
  };
}
const addDays = (ms, n) => ms + n * 86400000;

/* ───────────── 위경도 → 기상청 격자 (공식 Lambert 변환) ───────────── */
export function toGrid(lat, lon) {
  const RE = 6371.00877, GRID = 5.0, SLAT1 = 30.0, SLAT2 = 60.0, OLON = 126.0, OLAT = 38.0, XO = 43, YO = 136;
  const D = Math.PI / 180;
  const re = RE / GRID, slat1 = SLAT1 * D, slat2 = SLAT2 * D, olon = OLON * D, olat = OLAT * D;
  let sn = Math.tan(Math.PI * 0.25 + slat2 * 0.5) / Math.tan(Math.PI * 0.25 + slat1 * 0.5);
  sn = Math.log(Math.cos(slat1) / Math.cos(slat2)) / Math.log(sn);
  let sf = Math.tan(Math.PI * 0.25 + slat1 * 0.5);
  sf = (Math.pow(sf, sn) * Math.cos(slat1)) / sn;
  let ro = Math.tan(Math.PI * 0.25 + olat * 0.5);
  ro = (re * sf) / Math.pow(ro, sn);
  let ra = Math.tan(Math.PI * 0.25 + lat * D * 0.5);
  ra = (re * sf) / Math.pow(ra, sn);
  let theta = lon * D - olon;
  if (theta > Math.PI) theta -= 2 * Math.PI;
  if (theta < -Math.PI) theta += 2 * Math.PI;
  theta *= sn;
  return { nx: Math.floor(ra * Math.sin(theta) + XO + 0.5), ny: Math.floor(ro - ra * Math.cos(theta) + YO + 0.5) };
}

/* ───────────── 기상청 예보 ───────────── */
// 발표 시각: 02 05 08 11 14 17 20 23시 (발표 후 약 10분 뒤부터 조회 가능)
export function baseTime(nowMs) {
  const t = kst(nowMs - 15 * 60 * 1000);
  const bases = [2, 5, 8, 11, 14, 17, 20, 23];
  let h = null;
  for (const b of bases) if (t.h >= b) h = b;
  if (h === null) { const y = kst(nowMs - 15 * 60 * 1000 - 86400000); return { date: y.ymd, time: "2300" }; }
  return { date: t.ymd, time: String(h).padStart(2, "0") + "00" };
}

// 결과: { "20261208": { "0600": { POP: 60, PTY: 1 }, ... }, ... }
export async function fetchForecast(lat, lng, nowMs, fetchImpl = fetch) {
  const key = process.env.KMA_SERVICE_KEY;
  if (!key) throw new Error("KMA_SERVICE_KEY 가 설정되지 않았어요");
  const { nx, ny } = toGrid(lat, lng);
  const b = baseTime(nowMs);
  // 인증키는 "Encoding"/"Decoding" 어느 쪽을 넣어도 동작하게 한 번 풀었다가 다시 인코딩
  let k = key.trim();
  try { if (/%[0-9A-Fa-f]{2}/.test(k)) k = decodeURIComponent(k); } catch (e) {}
  const url = `https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getVilageFcst?serviceKey=${encodeURIComponent(k)}&pageNo=1&numOfRows=1200&dataType=JSON&base_date=${b.date}&base_time=${b.time}&nx=${nx}&ny=${ny}`;
  const res = await fetchImpl(url);
  const text = await res.text();
  let j;
  try { j = JSON.parse(text); } catch (e) {
    const m = /<returnAuthMsg>([^<]+)</.exec(text) || /<errMsg>([^<]+)</.exec(text);
    throw new Error("기상청 응답 오류: " + (m ? m[1] : text.slice(0, 80)));
  }
  const head = j && j.response && j.response.header;
  if (!head || head.resultCode !== "00") throw new Error("기상청 응답 오류: " + ((head && head.resultMsg) || "알 수 없음"));
  const items = (((j.response.body || {}).items || {}).item) || [];
  const out = {};
  for (const it of items) {
    if (it.category !== "POP" && it.category !== "PTY") continue;
    const d = (out[it.fcstDate] = out[it.fcstDate] || {});
    const h = (d[it.fcstTime] = d[it.fcstTime] || {});
    h[it.category] = Number(it.fcstValue);
  }
  return { grid: { nx, ny }, base: b, hours: out };
}

// 한 구간(날짜, 시작시~끝시)에서 비/눈 예보가 기준 이상인지 판단
export function windowNeed(fc, ymd, fromH, toH, cfg) {
  const day = fc && fc.hours && fc.hours[ymd];
  if (!day) return { known: false, need: false, pop: 0, kind: "rain" };
  const rainPop = Number(cfg.pop) || 60, snowPop = Number(cfg.snowPop) || rainPop;
  let best = { known: false, need: false, pop: 0, kind: "rain", hour: null };
  for (const t of Object.keys(day).sort()) {
    const h = Number(t.slice(0, 2));
    if (h < fromH || h > toH) continue;
    const e = day[t];
    if (e.POP == null) continue;
    best.known = true;
    const snowy = e.PTY === 2 || e.PTY === 3;
    const thr = snowy ? snowPop : rainPop;
    if (e.POP > best.pop) { best.pop = e.POP; best.kind = snowy ? "snow" : "rain"; best.hour = h; }
    if (e.POP >= thr) { best.need = true; if (!best.need_pop || e.POP > best.need_pop) { best.need_pop = e.POP; best.need_kind = snowy ? "snow" : "rain"; } }
  }
  if (best.need) { best.pop = best.need_pop; best.kind = best.need_kind; }
  return best;
}

const kindText = (k) => (k === "snow" ? "눈" : "비");

/* ───────────── 저장소 ───────────── */
const stateKey = (siteId) => `umb:${siteId}`;
const emptyState = () => ({ floors: {}, manual: null, last: {}, err: null });

async function readData() {
  try { return await getStore("daechinam-data").get("shared", { type: "json" }); } catch (e) { return null; }
}

function umbSites(data) {
  return ((data && data.sites) || []).filter((s) => s.umbrella && s.umbrella.enabled);
}
const cfgOf = (site) => {
  const u = site.umbrella || {};
  return {
    pop: Number(u.pop) || 60,
    snowPop: Number(u.snowPop) || Number(u.pop) || 60,
    days: Array.isArray(u.days) && u.days.length ? u.days : [1, 2, 3, 4, 5],
    floors: (u.floors || []).filter((f) => f && f.id).map((f, i) => (f.name ? f : { ...f, name: `${i + 1}번째 층` })),
    setupIds: u.setupIds || [],
    retrieveIds: u.retrieveIds || [],
    count: Number(u.count) || 4,
    // 근무 시간 (기본 07:00~16:00) 과 설치 방식: prev = 전날(다음 근무일 전) 퇴근 전에 설치, morning = 당일 새벽에 설치
    workStart: hmToMin(u.workStart, 7 * 60),
    workEnd: hmToMin(u.workEnd, 16 * 60),
    setupWhen: u.setupWhen === "morning" ? "morning" : "prev",
    al: alertCfg(u),
  };
};
// 알림 시각: 기본은 근무시간·설치방식에서 자동 계산, 관리자가 「직접 정하기」를 켜면 입력값 사용
export function alertCfg(u) {
  const ws = hmToMin(u.workStart, 7 * 60), we = hmToMin(u.workEnd, 16 * 60);
  const prev = u.setupWhen !== "morning";
  const d = prev
    ? { setupFrom: we - 100, setupTo: we - 10, setupEvery: 20, retrFrom: we - 90, retrTo: we, retrEvery: 30, retrMorn: ws + 30, adminWarn: true, pre: false }
    : { setupFrom: 5 * 60, setupTo: 6 * 60 + 10, setupEvery: 20, retrFrom: we - 90, retrTo: we, retrEvery: 30, retrMorn: ws + 30, adminWarn: true, pre: true };
  if (u.alertMode !== "custom") return d;
  const every = (v, dv) => { const n = Math.round(Number(v)); return n >= 10 && n <= 180 ? n : dv; };
  const a = {
    setupFrom: hmToMin(u.setupFrom, d.setupFrom), setupTo: hmToMin(u.setupTo, d.setupTo), setupEvery: every(u.setupEvery, d.setupEvery),
    retrFrom: hmToMin(u.retrFrom, d.retrFrom), retrTo: hmToMin(u.retrTo, d.retrTo), retrEvery: every(u.retrEvery, d.retrEvery),
    retrMorn: u.retrMornOn === false ? null : hmToMin(u.retrMornAt, d.retrMorn),
    adminWarn: u.adminWarn !== false, pre: !prev && u.preEvening !== false,
  };
  if (a.setupTo < a.setupFrom) a.setupTo = a.setupFrom;
  if (a.retrTo < a.retrFrom) a.retrTo = a.retrFrom;
  return a;
}
function hmToMin(v, dflt) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || ""));
  if (!m) return dflt;
  const n = Number(m[1]) * 60 + Number(m[2]);
  return n >= 0 && n < 24 * 60 ? n : dflt;
}

async function cachedForecast(store, site, nowMs, fetchImpl) {
  const b = baseTime(nowMs);
  const ck = `umbfc:${site.id}`;
  try {
    const c = await store.get(ck, { type: "json" });
    if (c && c.base && c.base.date === b.date && c.base.time === b.time && c.lat === site.lat && c.lng === site.lng) return c.fc;
  } catch (e) {}
  const fc = await fetchForecast(site.lat, site.lng, nowMs, fetchImpl);
  try { await store.setJSON(ck, { base: fc.base, lat: site.lat, lng: site.lng, fc }); } catch (e) {}
  return fc;
}

// 그 날짜(근무일)에 우산꽂이가 필요한지 — 관리자 수동 설정이 있으면 그것을 우선
function needForDate(fc, ymd, dateStr, cfg, state, fromH = 6) {
  if (state.manual && state.manual.date === dateStr) {
    if (state.manual.mode === "on") return { known: true, need: true, pop: 100, kind: state.manual.kind || "rain", manual: true };
    if (state.manual.mode === "off") return { known: true, need: false, pop: 0, kind: "rain", manual: true };
  }
  return windowNeed(fc, ymd, fromH, 18, cfg);
}

const ymdOf = (dateStr) => dateStr.replace(/-/g, "");

/* ───────────── 상태 요약 (화면용) ───────────── */
export async function buildStatus(store, site, nowMs, fetchImpl, { withForecast = true } = {}) {
  const cfg = cfgOf(site);
  const state = (await store.get(stateKey(site.id), { type: "json" }).catch(() => null)) || emptyState();
  const t = kst(nowMs);
  const out = { siteId: site.id, state, today: null, tomorrow: null, error: null, now: nowMs };
  if (withForecast && site.lat != null && site.lng != null) {
    try {
      const fc = await cachedForecast(store, site, nowMs, fetchImpl);
      const tmr = kst(addDays(nowMs, 1));
      out.today = needForDate(fc, t.ymd, t.date, cfg, state);
      out.tomorrow = needForDate(fc, tmr.ymd, tmr.date, cfg, state);
      for (let i = 1; i <= 4; i++) { // 다음 근무일 (금요일이면 월요일) — "전날 설치" 방식에서 필요 여부 판단용
        const d = kst(addDays(nowMs, i));
        if (cfg.days.includes(d.dow)) { out.next = { ...needForDate(fc, d.ymd, d.date, cfg, state), date: d.date, gap: i, dow: d.dow }; break; }
      }
      out.base = fc.base;
    } catch (e) { out.error = String((e && e.message) || e); }
  }
  return out;
}

/* ───────────── 알림 문구 ───────────── */
const clipT = (t, n) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const floorNames = (floors, ids) => floors.filter((f) => ids.includes(f.id)).map((f) => f.name || f.id).join("·");

// 층별 담당자: 그 층에 따로 지정한 사람이 있으면 그 사람들, 없으면 현장 전체 담당자
const fSetup = (cfg, f) => (Array.isArray(f.setupIds) && f.setupIds.length ? f.setupIds : cfg.setupIds);
const fRetr = (cfg, f) => (Array.isArray(f.retrieveIds) && f.retrieveIds.length ? f.retrieveIds : cfg.retrieveIds);
const allWorkers = (cfg) => [...new Set(cfg.floors.flatMap((f) => [...fSetup(cfg, f), ...fRetr(cfg, f)]))];
// 담당자별로 "내가 맡은 층"만 모아서 알림 (makePayload(층이름들))
async function pushPerWorker(store, cfg, floorList, idsOf, makePayload, extraOwners = []) {
  const by = {};
  for (const f of floorList) for (const w of idsOf(cfg, f)) (by[w] = by[w] || []).push(f);
  const tasks = Object.entries(by).map(([w, fl]) => pushTo(store, w, makePayload(fl.map((f) => f.name || f.id).join("·"))));
  return Promise.allSettled(tasks);
}

async function pushMany(store, owners, payload) {
  const uniq = [...new Set(owners.filter(Boolean))];
  await Promise.allSettled(uniq.map((o) => pushTo(store, o, payload)));
  return uniq.length;
}

/* ───────────── 10분마다 실행되는 알림 판단 ───────────── */
export async function runCron(nowMs = Date.now(), fetchImpl = fetch) {
  const data = await readData();
  const sites = umbSites(data);
  const store = getChatStore();
  const t = kst(nowMs);
  const log = [];
  const inRange = (a, b) => t.mins >= a && t.mins <= b;

  for (const site of sites) {
    try {
      if (site.lat == null || site.lng == null) { log.push(`${site.name}: 위치 없음`); continue; }
      const cfg = cfgOf(site);
      if (!cfg.floors.length) continue;
      const prevMode = cfg.setupWhen === "prev";
      const ws = cfg.workStart, al = cfg.al;
      const setupGap = (al.setupEvery - 3) * 60 * 1000, retrGap = (al.retrEvery - 3) * 60 * 1000;
      const wantPre = !prevMode && al.pre && inRange(19 * 60 + 50, 20 * 60 + 35);
      const wantSetup = !prevMode && inRange(al.setupFrom, al.setupTo + 35);
      const wantSetupAM = prevMode && inRange(ws, ws + 60);                   // 출근 직후: 오늘 필요한데 아직 안 꺼냈을 때 보완
      const wantSetupPM = prevMode && inRange(al.setupFrom, al.setupTo + 20); // 퇴근 전: 다음 근무일에 필요하면 설치
      const wantRetrAM = al.retrMorn != null && inRange(al.retrMorn, al.retrMorn + 60); // 아침 회수 안내 (한 번)
      const wantRetr = inRange(al.retrFrom - 10, al.retrTo + 50);             // 오후 회수 안내
      if (!wantPre && !wantSetup && !wantSetupAM && !wantSetupPM && !wantRetr && !wantRetrAM) continue;

      const todayRun = cfg.days.includes(t.dow);
      const tmr = kst(addDays(nowMs, 1));
      const tomorrowRun = cfg.days.includes(tmr.dow);

      const stateNow = (await store.get(stateKey(site.id), { type: "json" }).catch(() => null)) || emptyState();
      let fc = null;
      try { fc = await cachedForecast(store, site, nowMs, fetchImpl); }
      catch (e) {
        const msg = String((e && e.message) || e);
        if (stateNow.last.errDay !== t.date) {
          await mutate(store, stateKey(site.id), (cur) => { const s = cur || emptyState(); s.err = { at: nowMs, msg }; s.last = { ...s.last, errDay: t.date }; return { next: s }; });
          await pushTo(store, "admin", { title: "⚠ 우산꽂이 날씨 확인 실패", body: clipT(`${site.name}: ${msg}`, 100), tag: `umb-err-${site.id}`, url: "/" }).catch(() => {});
        }
        log.push(`${site.name}: 예보 실패 ${msg}`);
        continue;
      }

      const floors = cfg.floors;
      const inIds = floors.filter((f) => !((stateNow.floors[f.id] || {}).out)).map((f) => f.id);
      const outIds = floors.filter((f) => (stateNow.floors[f.id] || {}).out).map((f) => f.id);
      const plan = {};
      const setLast = async (patch) => mutate(store, stateKey(site.id), (cur) => { const s = cur || emptyState(); s.err = null; s.last = { ...s.last, ...patch }; return { next: s }; });

      // 1) 전날 저녁 사전 공지 — 내일 비/눈 예보 & 아직 안 꺼낸 층이 있을 때
      if (wantPre && tomorrowRun && stateNow.last.pre !== tmr.date) {
        const n = needForDate(fc, tmr.ymd, tmr.date, cfg, stateNow);
        if (n.need && inIds.length) {
          const preFloors = floors.filter((f) => inIds.includes(f.id));
          await pushPerWorker(store, cfg, preFloors, fSetup, (names) => ({
            title: `☔ 내일 ${kindText(n.kind)} 예보 (${n.pop}%)`,
            body: clipT(`[${site.name}] 내일 아침 출근 전(7시 전)에 ${names} 우산꽂이 ${cfg.count}개씩 설치해 주세요`, 110),
            tag: `umb-pre-${site.id}-${tmr.date}`, url: "/",
          }));
          await pushTo(store, "admin", {
            title: `☔ 내일 ${kindText(n.kind)} 예보 (${n.pop}%)`,
            body: clipT(`[${site.name}] 내일 아침 ${floorNames(floors, inIds)} 우산꽂이 설치가 필요해요`, 110),
            tag: `umb-pre-${site.id}-${tmr.date}`, url: "/",
          }).catch(() => {});
          await setLast({ pre: tmr.date });
          log.push(`${site.name}: 사전공지`);
        } else {
          await setLast({ pre: tmr.date });
        }
      }

      // 2) 새벽 설치 알림 (5~6시, 약 20분 간격)
      if (wantSetup && todayRun) {
        const n = needForDate(fc, t.ymd, t.date, cfg, stateNow);
        plan.today = n;
        if (n.need && inIds.length) {
          const lastAt = stateNow.last.setupAt || 0;
          if (t.mins >= al.setupFrom && t.mins <= al.setupTo && nowMs - lastAt >= setupGap) {
            await pushPerWorker(store, cfg, floors.filter((f) => inIds.includes(f.id)), fSetup, (names) => ({
              title: `☔ 우산꽂이 설치 (${kindText(n.kind)} ${n.pop}%)`,
              body: clipT(`[${site.name}] ${names} 우산꽂이 ${cfg.count}개씩 꺼내 놓고 앱에서 체크해 주세요`, 110),
              tag: `umb-setup-${site.id}`, url: "/",
            }));
            await setLast({ setupAt: nowMs });
            log.push(`${site.name}: 설치알림`);
          }
          if (al.adminWarn && t.mins >= al.setupTo + 20 && stateNow.last.adminSetup !== t.date) {
            await pushTo(store, "admin", {
              title: "⚠ 우산꽂이 설치 미완료",
              body: clipT(`[${site.name}] ${floorNames(floors, inIds)} 아직 설치 체크가 없어요`, 100),
              tag: `umb-adm-setup-${site.id}`, url: "/",
            }).catch(() => {});
            await setLast({ adminSetup: t.date });
            log.push(`${site.name}: 관리자 경고(설치)`);
          }
        }
      }

      // 2-B) 전날 방식: 퇴근 전에 "다음 근무일" 설치 알림 + 출근 직후 오늘치 보완 알림
      if (prevMode && wantSetupPM && todayRun) {
        let nextDay = null, gap = 0;
        for (let i = 1; i <= 4; i++) { const d = kst(addDays(nowMs, i)); if (cfg.days.includes(d.dow)) { nextDay = d; gap = i; break; } }
        if (nextDay) {
          const n = needForDate(fc, nextDay.ymd, nextDay.date, cfg, stateNow);
          plan.next = n;
          const when = gap === 1 ? "내일" : `${Number(nextDay.date.slice(5, 7))}/${Number(nextDay.date.slice(8, 10))}(${"일월화수목금토"[nextDay.dow]})`;
          if (n.need && inIds.length) {
            const lastAt = stateNow.last.setupAt || 0;
            if (t.mins >= al.setupFrom && t.mins <= al.setupTo && nowMs - lastAt >= setupGap) {
              await pushPerWorker(store, cfg, floors.filter((f) => inIds.includes(f.id)), fSetup, (names) => ({
                title: `☔ ${when} ${kindText(n.kind)} 예보 (${n.pop}%) — 퇴근 전 설치`,
                body: clipT(`[${site.name}] 퇴근 전에 ${names} 우산꽂이 ${cfg.count}개씩 꺼내 놓고 앱에서 체크해 주세요`, 110),
                tag: `umb-setup-${site.id}`, url: "/",
              }));
              await setLast({ setupAt: nowMs });
              log.push(`${site.name}: 퇴근전 설치알림(${when})`);
            }
            if (al.adminWarn && t.mins >= al.setupTo + 5 && stateNow.last.adminSetup !== t.date) {
              await pushTo(store, "admin", {
                title: "⚠ 우산꽂이 설치 미완료",
                body: clipT(`[${site.name}] ${when} 비·눈 예보인데 ${floorNames(floors, inIds)} 아직 설치 체크가 없어요`, 100),
                tag: `umb-adm-setup-${site.id}`, url: "/",
              }).catch(() => {});
              await setLast({ adminSetup: t.date });
              log.push(`${site.name}: 관리자 경고(설치)`);
            }
          }
        }
      }
      if (prevMode && wantSetupAM && todayRun) {
        const n = needForDate(fc, t.ymd, t.date, cfg, stateNow);
        plan.today = n;
        if (n.need && inIds.length) {
          const lastAt = stateNow.last.setupAt || 0;
          if (nowMs - lastAt >= setupGap) {
            await pushPerWorker(store, cfg, floors.filter((f) => inIds.includes(f.id)), fSetup, (names) => ({
              title: `☔ 오늘 ${kindText(n.kind)} 예보 (${n.pop}%) — 아직 설치 전이에요`,
              body: clipT(`[${site.name}] ${names} 우산꽂이 ${cfg.count}개씩 꺼내 놓고 앱에서 체크해 주세요`, 110),
              tag: `umb-setup-${site.id}`, url: "/",
            }));
            await setLast({ setupAt: nowMs });
            log.push(`${site.name}: 아침 보완 설치알림`);
          }
        }
      }

      // 3) 오후 회수 알림 (퇴근 90분 전~퇴근, 약 30분 간격) + 아침 한 번 — 아직 밖에 나가 있는 층이 있고, 더 필요 없을 때
      if ((wantRetr || wantRetrAM) && todayRun && outIds.length) {
        const stillToday = needForDate(fc, t.ymd, t.date, cfg, stateNow, t.h);
        let keep = stillToday.need;
        let keepWhy = keep ? "오늘 퇴근 때까지 비/눈 예보" : "";
        if (!keep) {
          for (let i = 1; i <= 4; i++) {
            const d = kst(addDays(nowMs, i));
            if (!cfg.days.includes(d.dow)) continue;
            const nx = needForDate(fc, d.ymd, d.date, cfg, stateNow);
            if (nx.need) { keep = true; keepWhy = `${d.date} 비/눈 예보`; }
            break; // 다음 근무일만 확인
          }
        }
        plan.keep = { keep, keepWhy };
        if (!keep) {
          const lastAt = stateNow.last.retrAt || 0;
          if (wantRetrAM && stateNow.last.retrMorn !== t.date) {
            await pushPerWorker(store, cfg, floors.filter((f) => outIds.includes(f.id)), fRetr, (names) => ({
              title: "☂ 오늘 우산꽂이 회수해 주세요",
              body: clipT(`[${site.name}] 비·눈 예보가 없어요. ${names} 우산꽂이를 오늘 퇴근 전까지 창고에 넣고 앱에서 체크해 주세요`, 110),
              tag: `umb-retr-am-${site.id}`, url: "/",
            }));
            await setLast({ retrMorn: t.date });
            log.push(`${site.name}: 아침 회수안내`);
          }
          if (wantRetr && t.mins >= al.retrFrom && t.mins <= al.retrTo && nowMs - lastAt >= retrGap) {
            await pushPerWorker(store, cfg, floors.filter((f) => outIds.includes(f.id)), fRetr, (names) => ({
              title: "☂ 우산꽂이 회수 시간이에요",
              body: clipT(`[${site.name}] ${names} 우산꽂이를 창고에 넣고 앱에서 체크해 주세요 (퇴근 전까지)`, 110),
              tag: `umb-retr-${site.id}`, url: "/",
            }));
            await setLast({ retrAt: nowMs });
            log.push(`${site.name}: 회수알림`);
          }
          if (al.adminWarn && wantRetr && t.mins >= al.retrTo + 5 && stateNow.last.adminRetr !== t.date) {
            await pushTo(store, "admin", {
              title: "⚠ 우산꽂이 회수 미완료",
              body: clipT(`[${site.name}] ${floorNames(floors, outIds)} 아직 회수 체크가 없어요`, 100),
              tag: `umb-adm-retr-${site.id}`, url: "/",
            }).catch(() => {});
            await setLast({ adminRetr: t.date });
            log.push(`${site.name}: 관리자 경고(회수)`);
          }
        }
      }
    } catch (e) { log.push(`${site.name}: 오류 ${String((e && e.message) || e)}`); }
  }
  return log;
}

/* ───────────── 요청 처리 ───────────── */
export default async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    const store = getChatStore();
    const url = new URL(req.url);
    const nowMs = Date.now();

    if (req.method === "GET") {
      const siteId = url.searchParams.get("site");
      const data = await readData();
      const site = ((data && data.sites) || []).find((s) => s.id === siteId);
      if (!site) return json({ error: "site not found" }, 404);
      const st = await buildStatus(store, site, nowMs, fetch, { withForecast: url.searchParams.get("forecast") !== "0" });
      return json(st);
    }

    if (req.method === "POST") {
      let body = {};
      try { body = await req.json(); } catch (e) { return json({ error: "bad json" }, 400); }
      const { action, siteId } = body;
      const data = await readData();
      const site = ((data && data.sites) || []).find((s) => s.id === siteId);
      if (!site || !site.umbrella || !site.umbrella.enabled) return json({ error: "umbrella not enabled" }, 400);
      const cfg = cfgOf(site);

      // 층별 설치/회수 체크 (근무자)
      if (action === "check") {
        const { floorId, phase, workerId, undo } = body;
        const floor = cfg.floors.find((f) => f.id === floorId);
        if (!floor) return json({ error: "floor not found" }, 400);
        const isAdmin = workerId === "admin";
        const w = ((data && data.workers) || []).find((x) => x.id === workerId);
        if (!isAdmin && !w) return json({ error: "worker not found" }, 403);
        const allowed = phase === "setup" ? fSetup(cfg, floor) : fRetr(cfg, floor);
        if (!isAdmin && !allowed.includes(workerId)) return json({ error: "not assigned" }, 403);
        const who = isAdmin ? "관리자" : w.name;
        let completedAll = false;
        const res = await mutate(store, stateKey(site.id), (cur) => {
          const s = cur || emptyState();
          const f = s.floors[floorId] || {};
          if (phase === "setup") {
            if (undo) s.floors[floorId] = { out: false, at: nowMs, by: workerId, byName: who, undone: "setup" };
            else s.floors[floorId] = { out: true, at: nowMs, by: workerId, byName: who, phase: "setup", setupAt: nowMs };
          } else {
            if (undo) s.floors[floorId] = { ...f, out: true, at: nowMs, by: workerId, byName: who, undone: "retrieve" };
            else s.floors[floorId] = { out: false, at: nowMs, by: workerId, byName: who, phase: "retrieve" };
          }
          s.log = [...(s.log || []), { at: nowMs, floorId, phase, undo: !!undo, by: who }].slice(-60);
          if (!undo) {
            const all = cfg.floors.every((x) => (phase === "setup" ? (s.floors[x.id] || {}).out : !(s.floors[x.id] || {}).out));
            completedAll = all;
          }
          return { next: s };
        });
        if (completedAll) {
          await pushTo(store, "admin", {
            title: phase === "setup" ? "✅ 우산꽂이 설치 완료" : "✅ 우산꽂이 회수 완료",
            body: clipT(`[${site.name}] 전 층 ${phase === "setup" ? "설치" : "회수"} 체크가 끝났어요 (${who})`, 100),
            tag: `umb-done-${site.id}-${phase}`, url: "/",
          }).catch(() => {});
        }
        return json({ ok: true, state: res.value });
      }

      // 관리자 수동 설정: 오늘/내일 우산꽂이 필요 여부를 직접 지정 (auto = 날씨에 맡김)
      if (action === "manual") {
        const { mode, date } = body;
        const t = kst(nowMs);
        const d = /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? date : t.date;
        const res = await mutate(store, stateKey(site.id), (cur) => {
          const s = cur || emptyState();
          s.manual = mode === "on" || mode === "off" ? { date: d, mode } : null;
          return { next: s };
        });
        return json({ ok: true, state: res.value });
      }

      // 관리자: 전 층 상태를 직접 맞추기 ("지금 전부 창고에 있음" 등 — 처음 시작할 때나 꼬였을 때)
      if (action === "reset") {
        const { out } = body;
        const res = await mutate(store, stateKey(site.id), (cur) => {
          const s = cur || emptyState();
          s.floors = {};
          for (const f of cfg.floors) s.floors[f.id] = { out: !!out, at: nowMs, by: "admin", byName: "관리자" };
          return { next: s };
        });
        return json({ ok: true, state: res.value });
      }

      // 관리자: 지금 바로 설치/회수 알림 보내기 (자동 알림과 별개로, 원하는 때 수동으로)
      if (action === "notify") {
        const phase = body.phase === "retrieve" ? "retrieve" : "setup";
        const state = (await store.get(stateKey(site.id), { type: "json" }).catch(() => null)) || emptyState();
        let fl = cfg.floors;
        if (Array.isArray(body.floorIds) && body.floorIds.length) fl = fl.filter((f) => body.floorIds.includes(f.id));
        else fl = fl.filter((f) => (phase === "setup" ? !((state.floors[f.id] || {}).out) : !!((state.floors[f.id] || {}).out)));
        if (!fl.length) return json({ ok: true, sent: 0, reason: phase === "setup" ? "이미 모든 층이 설치돼 있어요" : "회수할 층이 없어요" });
        const extra = clipT(body.message || "", 60);
        const results = await pushPerWorker(store, cfg, fl, phase === "setup" ? fSetup : fRetr, (names) => ({
          title: phase === "setup" ? "☔ 우산꽂이 설치 요청 (관리자)" : "☂ 우산꽂이 회수 요청 (관리자)",
          body: clipT(`[${site.name}] ${names} 우산꽂이를 ${phase === "setup" ? `${cfg.count}개씩 꺼내 놓고` : "창고에 넣고"} 앱에서 체크해 주세요${extra ? " — " + extra : ""}`, 120),
          tag: `umb-manual-${phase}-${site.id}`, url: "/",
        }));
        const people = new Set(fl.flatMap((f) => (phase === "setup" ? fSetup : fRetr)(cfg, f)));
        return json({ ok: true, sent: people.size, floors: fl.map((f) => f.name || f.id) });
      }

      // 관리자: 알림 시험 (담당자에게 시험 알림 1건)
      if (action === "test") {
        const n = await pushMany(store, [...allWorkers(cfg), "admin"], {
          title: "☔ 우산꽂이 알림 시험",
          body: clipT(`[${site.name}] 이 알림이 보이면 알림이 정상으로 오는 거예요`, 80),
          tag: `umb-test-${site.id}`, url: "/",
        });
        return json({ ok: true, sent: n });
      }
      return json({ error: "unknown action" }, 400);
    }
    return json({ error: "method not allowed" }, 405);
  } catch (e) {
    return json({ error: String((e && e.message) || e) }, 500);
  }
};

export const config = { path: "/api/umbrella" };
