import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import {
  MapPin, ChevronLeft, ChevronRight, X, Plus, Trash2, Check, AlertTriangle,
  Pencil, Loader2, Building2, Clock3, FileText, ArrowLeft, ArrowRight, Copy, Lock,
  ShieldCheck, Delete, Settings as SettingsIcon, ClipboardList, Crosshair,
  Smartphone, ShieldAlert, Receipt, Printer, SlidersHorizontal, Repeat, Send, Bell,
  Camera, Package, Image as ImageIcon, Folder, Search, CalendarDays, RefreshCw, Download,
  Boxes, Minus, MessageCircle,
} from "lucide-react";

/* ─────────────────────────  토큰 (DAECHINAM 브랜드 컬러: 네이비 + 오렌지) ───────────────────────── */
const C = {
  bg: "#1D232A", bgSoft: "#262E37", grout: "#20262D",
  tile: "#FFFFFF", tileSoft: "#F5F2ED",
  text: "#1D232A", sub: "#71767D",
  onDark: "#F5F1EA", onDarkSub: "#9BA3AB",
  aqua: "#EB9E18", aquaDeep: "#B9720A",
  amber: "#FFB020", coral: "#FF6B5E", red: "#E5372B", blue: "#2F6FEB", blueDeep: "#1B4FC4",
  line: "#E6E2DB", lineDark: "#343C45",
};

/* 근무 상태 전용 색상 — 헷갈리지 않도록 서로 완전히 다른 색상만 사용 */
const ST = {
  complete: "#16A34A",    // 정상 완료 — 초록
  incomplete: "#F59E0B",  // 퇴근 안 함 — 주황
  absent: "#71767D",      // 결근/미출근 — 회색
  offRequested: "#2563EB",  // 휴무(양도 요청됨) — 파랑
  offNoRequest: "#7C3AED",  // 휴무(사후등록) — 보라
  pending: "#DB2777",       // 일회성 근무 승인 대기 — 핑크
  extra: "#0D9488",         // 순수 일회성 근무 — 청록
  cover: "#DC2626",         // 대신 근무(휴무자 대체) — 붉은 주황
  holiday: "#E5372B",       // 공휴일 — 빨강
  outside: "#CA8A04",       // 현장 밖에서 처리됨 — 카키(다른 주황류와 구분되게)
};

const SANS = "'Apple SD Gothic Neo','Noto Sans KR','Malgun Gothic',system-ui,-apple-system,sans-serif";
const MONO = SANS; // 숫자 전용 폰트 — 모노스페이스 대신 한글과 어울리는 세련된 산세리프로 통일 (숫자 정렬은 tabular-nums로 처리)

/* 입체감 토큰 */
const RADIUS = 12;
const RADIUS_SM = 8;
const RADIUS_LG = 22;
const SHADOW_SM = "0 2px 6px rgba(10,14,18,0.10), 0 1px 2px rgba(10,14,18,0.08)";
const SHADOW_MD = "0 8px 24px rgba(10,14,18,0.16), 0 2px 6px rgba(10,14,18,0.10)";
const SHADOW_LG = "0 -8px 30px rgba(0,0,0,0.35)";
const SHADOW_DARK = "0 10px 28px rgba(0,0,0,0.45), 0 3px 8px rgba(0,0,0,0.3)";

const KEY = "cleanwork:v1";        // 공유 — 근무자·현장·기록
const DKEY = "cleanwork:device";   // 개인 — 이 기기가 누구 것인지

/* 공유 데이터: 서버(Netlify Function + Blobs)에 저장 — 모든 기기가 같은 걸 봄 */
let lastKnownEtag = null; // 서버에 마지막으로 확인한 데이터 버전(etag) — 저장할 때 "그 사이 다른 기기가 먼저 안 바꿨는지" 확인하는 데 씀
class ConflictError extends Error {}
let cacheEtag = null, cacheText = null; // 마지막으로 "통째로" 받은 데이터와 그 버전 — 서버가 "안 바뀜(304)"이라고 하면 이걸 그대로 씀
async function loadShared() {
  const headers = {};
  if (cacheEtag && cacheText) headers["If-None-Match"] = cacheEtag;
  const res = await fetch("/api/data", { cache: "no-store", headers });
  if (res.status === 304 && cacheText) {
    lastKnownEtag = cacheEtag;
    return JSON.parse(cacheText);
  }
  if (!res.ok) throw new Error("shared load failed");
  const etag = res.headers.get("etag");
  if (etag) lastKnownEtag = etag;
  const text = await res.text();
  if (etag && text && text !== "null") { cacheEtag = etag; cacheText = text; }
  return text && text !== "null" ? JSON.parse(text) : null;
}
// 출퇴근 빠른 저장: 전체 데이터(수 MB)를 주고받는 대신 "출근/퇴근" 내용만 작게 서버로 보냄. 실패하면 null (→ 예전 방식으로 대신 저장)
async function punchPost(body) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    const r = await fetch("/api/punch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctrl.signal });
    clearTimeout(timer);
    if (!r.ok) return null;
    const j = await r.json();
    return j && j.ok && j.record ? j : null;
  } catch (e) { return null; }
}
async function saveShared(obj) {
  const headers = { "Content-Type": "application/json" };
  if (lastKnownEtag) headers["If-Match"] = lastKnownEtag;
  const res = await fetch("/api/data", {
    method: "PUT",
    headers,
    body: JSON.stringify(obj),
  });
  if (res.status === 409) {
    // 내가 마지막으로 봤던 버전 그대로가 아니었음 — 다른 기기(휴대폰/PC 등)가 그 사이 먼저 저장했다는 뜻.
    // 여기서 그냥 덮어쓰면 그 기기의 변경사항이 사라지므로, 대신 실패시켜서 호출한 쪽이 최신본을 다시
    // 받아와 내 변경사항을 그 위에 재적용해서 다시 시도하게 함.
    throw new ConflictError("conflict");
  }
  if (!res.ok) throw new Error("shared save failed");
  const etag = res.headers.get("etag");
  if (etag) lastKnownEtag = etag;
}
// 저장을 시도하다가 다른 기기와 충돌(버전 불일치)이 나면, 최신본을 다시 받아와서 mut를 그 위에
// 재적용해 다시 저장을 시도함 — 여러 기기(휴대폰+PC 등)에서 동시에 저장해도 한쪽이 사라지지 않게 하는 핵심 로직.
async function saveWithConflictRetry(base, mut, maxRetries = 5) {
  let current = base;
  for (let i = 0; i <= maxRetries; i++) {
    const next = typeof mut === "function" ? mut(current) : mut;
    try {
      await saveShared(next);
      return next;
    } catch (e) {
      if (!(e instanceof ConflictError) || i === maxRetries) throw e;
      const latest = await loadShared();
      current = latest ? migrate(latest) : current;
    }
  }
}

/* 개인(기기) 데이터: 이 브라우저에만 저장 — localStorage 사용 */
function loadDevice() {
  try {
    const raw = localStorage.getItem(DKEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}
function saveDevice(obj) {
  try { localStorage.setItem(DKEY, JSON.stringify(obj)); } catch (e) {}
}

/* 사진: 캔버스로 리사이즈·압축 후 서버(Netlify Blobs)에 업로드 */
function compressImage(file, maxSize = 1400, quality = 0.75) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxSize || height > maxSize) {
        const scale = maxSize / Math.max(width, height);
        width = Math.round(width * scale); height = Math.round(height * scale);
      }
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("compress failed"))), "image/jpeg", quality);
    };
    img.onerror = reject;
    img.src = url;
  });
}
async function uploadPhoto(file) {
  const blob = await compressImage(file);
  const res = await fetch("/api/photo", { method: "POST", body: blob });
  if (!res.ok) throw new Error("upload failed");
  const data = await res.json();
  return data.id;
}
const MAX_VIDEO_MB = 500; // 서버(netlify/functions/photo.js)의 MAX_VIDEO와 반드시 같은 값으로 유지 — 서버가 파일을 한번에 메모리로 읽어들이는 구조라, Edge Functions 메모리 한도(512MB)를 넘지 않는 선에서 안전하게 잡은 값
// 회사 도장처럼 "투명 배경"이 중요한 이미지는 uploadPhoto(JPEG로 압축, 투명도 사라짐)를 쓰면 안 되고,
// PNG 투명도를 그대로 보존한 채로 업로드해야 함. 다만 용량은 줄여서 올림(원본 그대로면 너무 클 수 있으므로).
function compressPngKeepAlpha(file, maxSize = 600) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxSize || height > maxSize) {
        const scale = maxSize / Math.max(width, height);
        width = Math.round(width * scale); height = Math.round(height * scale);
      }
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext("2d");
      // 배경을 흰색 등으로 채우지 않고 그대로 둬서, 투명한 부분은 계속 투명하게 유지됨
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("compress failed"))), "image/png");
    };
    img.onerror = reject;
    img.src = url;
  });
}
async function uploadPngKeepAlpha(file) {
  const blob = await compressPngKeepAlpha(file);
  const res = await fetch("/api/photo", { method: "POST", headers: { "Content-Type": "image/png" }, body: blob });
  if (!res.ok) throw new Error("upload failed");
  const data = await res.json();
  return data.id;
}
// 영상을 고르자마자(업로드 시도 전에) 용량부터 확인 — 너무 크면 업로드해보고 실패하는 게 아니라 바로 이유를 알려줌
function checkVideoSize(file) {
  const mb = file.size / 1024 / 1024;
  if (mb > MAX_VIDEO_MB) {
    return `이 영상은 ${mb.toFixed(1)}MB예요 (최대 ${MAX_VIDEO_MB}MB). 더 짧게 찍거나, 카메라 화질을 낮춰서 다시 시도해 주세요.`;
  }
  return null;
}
async function uploadVideo(file) {
  const ct = file.type || "video/mp4";
  // 1) 신형: 폰에서 Cloudflare R2로 바로 업로드(서버 용량 제한 없음)
  let prep = null;
  try {
    const r = await fetch("/api/video", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contentType: ct }) });
    if (r.ok) prep = await r.json();
  } catch (e) { /* 아래 구형 방식으로 */ }
  if (prep && prep.uploadUrl) {
    const put = await fetch(prep.uploadUrl, { method: "PUT", headers: { "Content-Type": ct }, body: file });
    if (!put.ok) throw new Error("upload failed");
    return prep.id;
  }
  // 2) 구형(R2 설정 전): 서버 경유 — Netlify 제한으로 약 25MB까지만 가능
  if (file.size > 24 * 1024 * 1024) throw new Error("영상 저장소(R2) 설정이 아직 안 돼 있어 24MB까지만 올릴 수 있어요. 관리자에게 문의해 주세요.");
  const res = await fetch("/api/photo", { method: "POST", headers: { "Content-Type": ct }, body: file });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    if (res.status === 413) throw new Error(`영상 용량이 너무 커요 (최대 ${err.limitMB || 25}MB). 더 짧게 촬영해 주세요.`);
    throw new Error("upload failed");
  }
  const data = await res.json();
  return data.id;
}
const photoUrl = (id) => `/api/photo?id=${id}`;
// 사진·영상은 그냥 "보기"가 자연스럽지만, 문서(PDF 등)는 눌렀을 때 실제로 기기에 저장돼야 하므로
// 서버에 download=1을 붙여서 강제로 다운로드되도록 함 (그냥 보여주기만 하는 문제 방지)
const downloadUrl = (id, filename) => `/api/photo?id=${id}&download=1&filename=${encodeURIComponent(filename || "file.pdf")}`;
// <a href> 네비게이션만으로는 특히 아이폰 사파리에서 Content-Disposition을 무시하고 그냥 미리보기만 여는 경우가 많음.
// 그래서 파일을 JS로 직접 받아와 blob으로 만든 뒤 강제로 다운로드를 트리거함(대부분의 환경에서 더 확실하게 동작).
async function triggerDownload(id, filename, setToast) {
  try {
    const res = await fetch(photoUrl(id));
    if (!res.ok) throw new Error("파일을 불러오지 못했습니다");
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename || "file.pdf";
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  } catch (e) {
    setToast && setToast("다운로드에 실패했어요 — 인터넷 연결을 확인해 주세요");
  }
}
// 기존 데이터(photoId 단수)와 신규 데이터(photoIds 배열)를 둘 다 지원
const photoIdsOf = (r) => (Array.isArray(r.photoIds) && r.photoIds.length > 0 ? r.photoIds : (r.photoId ? [r.photoId] : []));

/* 화면에 보이지 않는 HTML 조각을 즉시 PDF 파일로 캡처·다운로드 */
// html2canvas+jsPDF로 만든 PDF를 다운로드하지 않고 Blob으로만 반환 (서버 업로드용)
async function htmlToPdfBlob(html, widthPx = 800) {
  const holder = document.createElement("div");
  holder.style.cssText = `position:fixed; left:-9999px; top:0; width:${widthPx}px; background:#fff;`;
  holder.innerHTML = html;
  document.body.appendChild(holder);
  try {
    await new Promise((r) => setTimeout(r, 60));
    const canvas = await html2canvas(holder, { scale: 2, backgroundColor: "#ffffff", useCORS: true });
    const imgData = canvas.toDataURL("image/jpeg", 0.92);
    const pdf = new jsPDF({ unit: "pt", format: "a4" });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const imgW = pageW;
    const imgH = (canvas.height * imgW) / canvas.width;
    let heightLeft = imgH;
    let y = 0;
    pdf.addImage(imgData, "JPEG", 0, y, imgW, imgH);
    heightLeft -= pageH;
    while (heightLeft > 0) {
      y = heightLeft - imgH;
      pdf.addPage();
      pdf.addImage(imgData, "JPEG", 0, y, imgW, imgH);
      heightLeft -= pageH;
    }
    return pdf.output("blob");
  } finally {
    document.body.removeChild(holder);
  }
}
// 완성된 PDF Blob을 서버(사진·문서 저장용 API)에 업로드하고 파일 id를 돌려받음
async function uploadPdfBlob(blob, filename) {
  const file = new File([blob], filename, { type: "application/pdf" });
  const res = await fetch("/api/photo", { method: "POST", headers: { "Content-Type": "application/pdf" }, body: file });
  if (!res.ok) throw new Error("upload failed");
  const { id } = await res.json();
  return id;
}


async function downloadHtmlAsPdf(html, filename, widthPx = 800) {
  const holder = document.createElement("div");
  holder.style.cssText = `position:fixed; left:-9999px; top:0; width:${widthPx}px; background:#fff;`;
  holder.innerHTML = html;
  document.body.appendChild(holder);
  try {
    await new Promise((r) => setTimeout(r, 60)); // 레이아웃 안정화 대기
    const canvas = await html2canvas(holder, { scale: 2, backgroundColor: "#ffffff", useCORS: true });
    const imgData = canvas.toDataURL("image/jpeg", 0.92);
    const pdf = new jsPDF({ unit: "pt", format: "a4" });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const imgW = pageW;
    const imgH = (canvas.height * imgW) / canvas.width;
    let heightLeft = imgH;
    let y = 0;
    pdf.addImage(imgData, "JPEG", 0, y, imgW, imgH);
    heightLeft -= pageH;
    while (heightLeft > 0) {
      y = heightLeft - imgH;
      pdf.addPage();
      pdf.addImage(imgData, "JPEG", 0, y, imgW, imgH);
      heightLeft -= pageH;
    }
    pdf.save(filename);
  } finally {
    document.body.removeChild(holder);
  }
}

// 근로계약서 HTML 생성 — 업로드해주신 실제 양식 문구를 그대로 재현함.
// sig가 있으면 "서명 또는 인" 9곳 전부에 그 서명 이미지를 자동으로 반복 삽입,
// seal이 있으면 대표이사 도장 자리에 자동 삽입. 둘 다 없으면 빈 밑줄로 남겨둠(서명 전 미리보기용).
// 관리자가 입력란을 비워두면, 입력창에 보여주던 "예시 문구"가 그대로 실제 값으로 쓰이게 하기 위한 기본값
const CONTRACT_FIELD_DEFAULTS = {
  workDaysLabel: "주6일(월~토)", offDayLabel: "주휴일(일)",
  hoursLabel: "2.0시간(6:00~8:00)", breakLabel: "10분(자율적)", netHoursLabel: "1시간50분(주당 11시간)",
};
function fillContractDefaults(f) {
  const out = { ...f };
  Object.keys(CONTRACT_FIELD_DEFAULTS).forEach((k) => { if (!out[k] || !out[k].trim()) out[k] = CONTRACT_FIELD_DEFAULTS[k]; });
  return out;
}
function buildContractHtml(c) {
  // 날짜를 원본 양식과 동일한 "2026년 6월 18일" 형식으로 (YYYY-MM-DD 그대로 노출 안 되게)
  const koDate = (ymd) => {
    if (!ymd) return "";
    const [y, m, d] = ymd.split("-").map(Number);
    if (!y || !m || !d) return ymd;
    return `${y}년 ${m}월 ${d}일`;
  };
  const sigTag = (h = 26) => c.sig
    ? `<img src="${c.sig}" style="height:${h}px; max-width:90px; object-fit:contain;" />`
    : `<span style="display:inline-block; width:90px; border-bottom:1px solid #000;">&nbsp;</span>`;
  // 동의자 서명란은 문단 텍스트 속에 끼워넣지 않고, 그 문단 바로 아래 독립된 줄(오른쪽 정렬)로 완전히 분리함.
  // 문단 안에 섞으면 줄바꿈 타이밍에 따라 서명이 텍스트 사이로 엉뚱하게 끼어드는 문제가 있었음 — 이제 그럴 일이 없음.
  const agreeLine = (label = "동의자") => `
    <div style="display:flex; align-items:center; justify-content:flex-end; gap:6px; margin:2px 0 6px;">
      <span>${label} :</span>
      <span style="font-weight:700;">${c.workerName}(서명 또는 인)</span>
      ${sigTag()}
    </div>`;
  const td = "padding:6px 8px; border:1px solid #000; font-size:12px;";
  return `
  <div style="font-family:'Noto Sans CJK KR','Malgun Gothic',sans-serif; padding:34px 40px; color:#000; font-size:12.5px; line-height:1.55;">
    <div style="text-align:center; border:2px solid #000; padding:10px 0; font-size:22px; font-weight:900; letter-spacing:0.3em; margin-bottom:16px;">근 로 계 약 서</div>

    <table style="width:100%; border-collapse:collapse; margin-bottom:14px;">
      <tr>
        <td style="${td} width:70px; text-align:center; font-weight:700;" rowspan="2">사용자<br/>(甲)</td>
        <td style="${td} width:60px; text-align:center; font-weight:700;">상 호</td>
        <td style="${td}">${c.companyName}</td>
        <td style="${td} width:60px; text-align:center; font-weight:700;">대표자</td>
        <td style="${td} width:90px;">${c.companyRepName}</td>
      </tr>
      <tr>
        <td style="${td} text-align:center; font-weight:700;">주 소</td>
        <td style="${td}" colspan="3">${c.companyAddress}</td>
      </tr>
      <tr>
        <td style="${td} text-align:center; font-weight:700;" rowspan="3">근로자<br/>(乙)</td>
        <td style="${td} text-align:center; font-weight:700;">성 명</td>
        <td style="${td} font-weight:700;">${c.workerName}</td>
        <td style="${td} text-align:center; font-weight:700;">주민번호</td>
        <td style="${td} letter-spacing:0.8px; white-space:nowrap;">${c.ssn || ""}</td>
      </tr>
      <tr>
        <td style="${td} text-align:center; font-weight:700;">주 소</td>
        <td style="${td}" colspan="3">${c.workerAddress || ""}</td>
      </tr>
      <tr>
        <td style="${td} text-align:center; font-weight:700;">연락처</td>
        <td style="${td}">${c.workerPhone || ""}</td>
        <td style="${td} text-align:center; font-weight:700;">입사일</td>
        <td style="${td}">${koDate(c.hireDate)}</td>
      </tr>
    </table>

    <div style="font-weight:900; margin-top:10px;">1. 근로계약기간</div>
    <div>&nbsp;- ${koDate(c.contractStart)} ~ ${koDate(c.contractEnd)}</div>
    ${c.probationOn ? `<div>- 을의 업무 적합성, 능력, 자질을 평가하는 수습기간 ${c.probationMonths || 3}개월(${koDate(c.contractStart)}.~${koDate(c.probationEnd)}.)을 두고, 평가 결과 적합하지 않은 경우 본채용을 거절할 수 있다.</div>` : ""}

    <div style="font-weight:900; margin-top:8px;">2. 근무장소/업무내용: ${c.siteName}${c.jobDesc ? ` / ${c.jobDesc}` : ""}</div>
    <div>① 업무상 필요가 있는 경우 업무 내용을 변경 또는 일시적으로 다른 부서의 업무 지원을 요청할 수 있다. 을은 이에 동의한다.</div>
    ${agreeLine()}
    <div>② "을"은 항상 단정한 복장과 직원으로서의 자질을 갖추고 품위를 유지하여야 한다.</div>

    <div style="font-weight:900; margin-top:8px;">3. 소정근로시간</div>
    <div>① 소정근로시간 및 휴게시간은 업무상 필요시 변경될 수 있고 "을"은 이에 동의한다.</div>
    ${agreeLine()}
    <table style="width:100%; border-collapse:collapse; margin:6px 0;">
      <tr>
        <td style="${td} text-align:center; font-weight:700;">${c.workDaysLabel || "근무 요일"}</td>
        <td style="${td} text-align:center; font-weight:700;">${c.offDayLabel || "주휴일"}</td>
      </tr>
      <tr>
        <td style="${td}">
          - 시종업시간: ${c.hoursLabel || ""}<br/>
          - 휴게시간 : ${c.breakLabel || ""}<br/>
          - 실근로시간: ${c.netHoursLabel || ""}
        </td>
        <td style="${td} text-align:center;">${c.offDayLabel || "주휴일"}</td>
      </tr>
    </table>
    <div>② 휴게시간은 자유로이 이용하고, 휴게시간 미사용 시 책임은 "을"에게 있다.</div>
    <div>③ "을"은 연장, 야간, 휴일근로 등에 동의한다. 단 상기 시간 외에 을의 임의적인 근로는 인정되지 않는다.</div>
    ${agreeLine()}
    <div>④ '초과법정수당' 한도내에서 업무상 필요시 별도 수당없이 추가 연장, 휴일근로 등을 할 수 있다.</div>

    <div style="font-weight:900; margin-top:8px;">4. 유급휴일 : 1주간 개근시 주휴일, 근로자의 날, 근로기준법상 관공서공휴일</div>

    <div style="font-weight:900; margin-top:8px;">5. 임금</div>
    <div>① 월 임금은 월급제로 "을"은 아래와 같이 기본급, 법정수당, 제수당, 주유수당 등이 포함된 포괄임금방식으로 산정하여 지급하는 것에 동의한다.</div>
    ${agreeLine()}
    <table style="width:100%; border-collapse:collapse; margin:6px 0;">
      <tr><td style="${td} text-align:center; font-weight:700; width:80px;">구분</td><td style="${td} text-align:center; font-weight:700; width:90px;">금액(원)</td><td style="${td} text-align:center; font-weight:700;">내역</td></tr>
      ${(c.wageItems || []).map((it) => `<tr><td style="${td}">${it.label}</td><td style="${td} text-align:right;">${money(it.amount)}</td><td style="${td}">${it.note || ""}</td></tr>`).join("")}
      <tr><td style="${td} font-weight:700;">월급 총액</td><td style="${td} text-align:right; font-weight:700;">${money((c.wageItems || []).reduce((sum, it) => sum + (Number(it.amount) || 0), 0))}</td><td style="${td}"></td></tr>
    </table>
    <div>② 지급일: ${c.payDayLabel || "매월 1일부터 말일까지 계산하여 (익월 10일) 지급한다."}</div>
    <div>③ 지급방법 : 을의 예금통장으로 입금</div>
    <div>④ 지각, 조퇴, 결근 등의 경우에는 당해 시간급을 공제한다.</div>
    <div>⑤ 급여명세서는 절대 기밀을 유지하며 이를 위반 시에는 이로 인한 모든 불이익을 감수한다.</div>
    <div>⑥ 1개월 미만 근무하고 퇴사 또는 인수인계를 하지 않고 퇴사 등에는 일할계산하여 지급한다.</div>
    <div>⑦ 퇴사시 회사에 가불 또는 변상금이 있는 경우에는 금품청산시 "을"의 상계 요청이 있는 것으로 간주한다.</div>
    <div>⑧ 퇴직금은 1주 소정근로시간이 15시간 이상이며, 1년 이상 계속 근로한 직원이 퇴직 시 지급하며 퇴직연금에 가입 처리할 수 있다.</div>
    <div>⑨ 월 중간퇴사할 경우 금품청산은 임금지급일까지 연장하기로 동의한다.</div>
    ${agreeLine()}
    ${c.probationOn ? `<div>${c.probationMonths || 3}개월을 수습기간으로 정하며 수습기간동안 월급여의 ${c.probationPayPercent || 90}%지급에 동의한다</div>${agreeLine()}` : ""}

    <div style="font-weight:900; margin-top:8px;">6. 연차유급휴가: 1주 평균 소정근로시간이 15시간 이상인 직원에 대해 근로기준법에 따라 지급한다.</div>

    <div style="font-weight:900; margin-top:8px;">7. 계약해지</div>
    <div>① "갑"은 "을"이 다음 각 호의 어느 하나에 해당할 경우에는 수습 또는 시용기간(각 3개월), 근무 기간 중이라도 변명을 들은 후, 해지사유와 일자를 명시한 서면으로 1개월 전에 통지하고, 본 계약을 해지할 수 있다.</div>
    <div>&nbsp;&nbsp;1. 업무태만 및 근로계약서 제출 해태·거부한 경우<br/>&nbsp;&nbsp;2. 고객에 대한 불친절 등 민원을 야기한 경우<br/>&nbsp;&nbsp;3. 결근이나 업무지시를 불이행한 경우<br/>&nbsp;&nbsp;4. 정년(만60세) 및 휴직 등 당연퇴직 사유가 발생한 경우<br/>&nbsp;&nbsp;5. 기타 사규위반이나 경영상 부득이한 경우</div>
    <div>② "을"은 본인의 사유에 의하여 계약해지를 원할 때는 해지를 원하는 날의 1개월 전에 "갑"에게 통보하여야 한다.</div>

    <div style="font-weight:900; margin-top:8px;">8. 개인정보 등</div>
    <div>① "을"은 4대보험 관리 등을 위해 자신의 성명, 주소, 주민번호, 전화번호 등 개인정보를 근로기간 및 그 후 3년간 사용자가 수집·이용함에 (동의)한다. "을"은 동의하지 않을 권리가 있으나, 이용 동의를 거부할 경우 4대보험 가입이 되지 아니하는 등 불이익을 받을 수 있다.</div>
    ${agreeLine()}
    <div>② "을"은 회사의 업무상 복무관리를 위해 회사의 컴퓨터 열람, CCTV설치 활용 및 관리 등에 동의한다.</div>
    ${agreeLine()}

    <div style="font-weight:900; margin-top:8px;">9. 기타: 본 계약서는 "근로자"에게 교부되었음을 확인하며, 명시되지 아니한 사항은 취업규칙 및 관계법규에 따른다.</div>
    ${agreeLine("교부 확인")}

    <div style="text-align:center; margin-top:26px; font-weight:700; font-size:15px;">${c.signDateLabel}</div>
    <table style="width:100%; margin-top:14px; font-size:13px; border-collapse:collapse;">
      <tr>
        <td style="width:120px; font-weight:700; padding:10px 0; vertical-align:middle;">사용자(갑)</td>
        <td style="padding:10px 0;">
          <div style="display:flex; align-items:center; gap:8px;">
            <span>${c.companyName}&nbsp;&nbsp;&nbsp;대표&nbsp;&nbsp;${c.companyRepName}</span>
            ${c.seal ? `<img src="${c.seal}" style="height:44px; max-width:66px; object-fit:contain;" />` : `<span>(인)</span>`}
          </div>
        </td>
      </tr>
      <tr>
        <td style="font-weight:700; padding:14px 0; vertical-align:middle;">근로자(을)</td>
        <td style="padding:14px 0;">
          <div style="display:flex; align-items:center; gap:8px;">
            <span>${c.workerName}</span>
            ${c.sig ? `<img src="${c.sig}" style="height:38px; max-width:90px; object-fit:contain;" />` : `<span style="display:inline-block; width:90px; border-bottom:1px solid #000;">&nbsp;</span>`}
          </div>
        </td>
      </tr>
    </table>
  </div>`;
}

/* ─────────────────────────  유틸  ───────────────────────── */
const pad = (n) => String(n).padStart(2, "0");
const dKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const WD = ["일", "월", "화", "수", "목", "금", "토"];
const money = (n) => Math.round(n).toLocaleString("ko-KR");
const hm = (h) => { const m = Math.max(0, Math.round(h * 60)); return `${Math.floor(m / 60)}시간 ${m % 60}분`; };
const hmc = (h) => { const m = Math.max(0, Math.round(h * 60)); return `${Math.floor(m / 60)}:${pad(m % 60)}`; };
// 노트북·PC처럼 가로로 넓은 화면에서는 폰 화면 비율 그대로 화면 높이에 맞춰 앱 전체를 키움(폰·세로 화면은 그대로 1배)
(function installDesktopZoom() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const apply = () => {
    try {
      const w = window.innerWidth, h = window.innerHeight;
      // 이미 확대돼 있으면 원래 크기 기준으로 다시 계산(브라우저 확대/축소로 크기가 바뀌어도 맞게)
      const z = w >= 900 && w / h >= 1.25 ? Math.round(Math.min(2, Math.max(1, h / 720)) * 100) / 100 : 1;
      const root = document.getElementById("root");
      if (root) root.style.zoom = z === 1 ? "" : String(z);
      document.documentElement.style.setProperty("--dz", String(z));
    } catch (e) {}
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply); else apply();
  window.addEventListener("resize", apply);
})();
// 공지가 어느 현장에 대한 것인지 — 근무자 화면에 현장 이름표로 보여줌
const noticeSiteNames = (n, d) => {
  if (n.audience === "site") return (n.siteIds || []).map((id) => (d.sites || []).find((x) => x.id === id)?.name).filter(Boolean);
  return [];
};
const NoticeSiteTag = ({ n, data, style }) => {
  const names = noticeSiteNames(n, data);
  const label = n.audience === "site" ? (names.length ? names.join(" · ") : "") : n.audience === "all" ? "전체 현장" : "";
  if (!label) return null;
  return <span style={{ display: "inline-block", fontSize: 11.5, fontWeight: 800, color: "#fff", background: n.audience === "site" ? C.aquaDeep : C.sub, padding: "2px 8px", ...style }}>📍 {label}</span>;
};
// 내가 대신 근무하기로 확정(수락·승인)된 양도 건 — 달력 표시와 D-7 알림에 같이 씀
const incomingCoversFor = (data, workerId) => (data.transfers || []).filter((t) =>
  t.status === "approved" && (t.toWorkerId === workerId || t.assignedWorkerId === workerId) && t.fromWorkerId !== workerId);
const daysUntil = (dateKey) => Math.round((parseKey(dateKey).getTime() - parseKey(dKey(new Date())).getTime()) / 86400000);
// 관리자가 아직 열어보지 않은 근무자 사진·영상 — "확인했다"는 표시는 기기가 아니라 서버(data)에 저장돼서
// 어느 관리자 기기에서 봐도 같이 사라짐. photoSeenSince 이전에 올라온 예전 사진은 모두 확인된 걸로 침.
const isPhotoUnseen = (r, data) => r.authorRole !== "admin" && !r.adminSeenAt && r.createdAt > ((data.settings && data.settings.photoSeenSince) || "9999");
const dtStr = (iso) => { if (!iso) return ""; const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
// 용품 요청의 단계별 일시(예전 기록은 respondedAt으로 대체)와 수령 확인 상태를 한곳에서 계산
const supplyTimes = (r) => ({
  requestedAt: r.createdAt || "",
  approvedAt: r.approvedAt || (r.status === "approved" ? r.respondedAt : "") || "",
  deliveredAt: r.deliveredAt || (r.status === "delivered" ? r.respondedAt : "") || "",
  receivedAt: r.receivedAt || "",
});
const recvLabel = (r) => (r.receiveStatus === "ok" ? "수령 확인" : r.receiveStatus === "missing" ? "미수령/불일치" : "");
const tstr = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const uid = () => Math.random().toString(36).slice(2, 10);
const dist = (m) => (m == null ? "—" : m < 1000 ? `${Math.round(m)}m` : `${(m / 1000).toFixed(1)}km`);

/* 현장 필터 칩 정렬: 미확인이 있는 현장 먼저, 그다음 전체 개수 많은 순 */
function sortSitesByActivity(sites, countFn, unconfirmedFn) {
  return [...sites].sort((a, b) => {
    const au = unconfirmedFn(a.id) > 0 ? 1 : 0;
    const bu = unconfirmedFn(b.id) > 0 ? 1 : 0;
    if (au !== bu) return bu - au;
    return countFn(b.id) - countFn(a.id);
  });
}

function haversine(a, b) {
  const R = 6371000, rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
function nearestSite(loc, sites) {
  let best = null;
  sites.forEach((s) => { const d = haversine(loc, s); if (!best || d < best.d) best = { site: s, d }; });
  return best;
}
const TOL = (acc) => Math.min(acc || 0, 50); // GPS 오차 보정 상한 50m (예전 100m — 신호 나쁜 사람이 멀리서도 통과하는 걸 줄이려고 낮춤)
// 출근 위치가 여러 현장 반경에 동시에 들어오면(겹치는 현장), 거리와 상관없이 근무자에게 설정된 현장으로 인식함.
// 설정된 현장이 겹친 곳 중에 없거나 한 곳만 걸리면 기존 방식(가장 가까운 현장)을 그대로 씀.
function pickSiteForWorker(loc, sites, worker) {
  const n = nearestSite(loc, sites);
  const inside = sites.filter((s) => haversine(loc, s) - TOL(loc.acc) <= s.radius);
  if (inside.length >= 2) {
    const order = [worker?.siteId, ...(worker?.siteIds || [])].filter(Boolean);
    for (const id of order) {
      const m = inside.find((x) => x.id === id);
      if (m) return { site: m, d: haversine(loc, m) };
    }
  }
  return n;
}

const DEFAULTS = {
  workers: [], sites: [], records: [], bindings: {}, bindLog: [], adjustments: {}, transfers: [], notices: [], siteReports: [], supplyRequests: [], payslipSigns: [], siteManuals: [], closurePeriods: [], supplyCatalog: [], checklistItems: [], dailyChecklists: [], contractRequests: [], workerContracts: [], inventory: [], inventoryLog: [], barcodeMap: {},
  settings: {
    payMode: "shift",        // shift = 타임제, hourly = 시간제
    shiftHours: 2,           // 1타임 기본 시간
    shiftPay: 30000,         // 1타임 지급액
    otThreshold: 30,         // 이 분을 넘겨야 추가근무 인정
    otPay: 7500,             // 인정 1회당 추가 지급액
    otRepeat: true,          // 기준 분 단위로 반복 가산
    shortThreshold: 15,      // 이 분 이상 모자라면 부족으로 표시
    wage: 15000, stdHours: 8, otPremium: false, autoBreak: true,
    adminPin: null, geofence: true, defaultRadius: 200, companyName: "대신치워주는남자",
    holidays: [], holidayMultiplier: 1.5,
  },
};
const DEV_DEFAULT = { deviceId: null, workerId: null, boundAt: null };

function migrate(p) {
  const d = { ...DEFAULTS, ...p, settings: { ...DEFAULTS.settings, ...(p.settings || {}) } };
  if (!d.settings.photoSeenSince) d.settings.photoSeenSince = new Date().toISOString(); // 사진 "미확인" 표시의 기준 시점(이전 사진은 확인된 걸로 침)
  d.sites = (d.sites || []).map((s) => {
    const site = typeof s === "string" ? { id: uid(), name: s, lat: null, lng: null, radius: d.settings.defaultRadius } : s;
    return { workDays: [], startTime: "", endTime: "", ...site };
  });
  d.bindings = d.bindings || {}; d.bindLog = d.bindLog || []; d.adjustments = d.adjustments || {};
  d.workers = (d.workers || []).map((w) => {
    let x = w.code ? w : { ...w, code: String(Math.floor(100000 + Math.random() * 900000)) };
    if (!Array.isArray(x.siteIds)) x = { ...x, siteIds: x.siteId ? [x.siteId] : [] };
    if (!x.paySettingsBySite) x = { ...x, paySettingsBySite: {} };
    if (!Array.isArray(x.leaderSiteIds)) x = { ...x, leaderSiteIds: x.isTeamLead ? (x.siteIds || (x.siteId ? [x.siteId] : [])) : [] };
    x = { ...x, isTeamLead: x.leaderSiteIds.length > 0 };
    if (!Array.isArray(x.allowances)) x = { ...x, allowances: [] };
    if (typeof x.canSelfLogOneOff !== "boolean") x = { ...x, canSelfLogOneOff: false };
    return x;
  });
  d.transfers = (Array.isArray(d.transfers) ? d.transfers : []).map((t) => ({
    assignedWorkerId: null, assignedWorkerName: null, ...t,
  }));
  d.notices = (Array.isArray(d.notices) ? d.notices : []).map((n) => ({ readBy: [], ...n }));
  d.siteReports = Array.isArray(d.siteReports) ? d.siteReports : [];
  d.supplyRequests = Array.isArray(d.supplyRequests) ? d.supplyRequests : [];
  d.payslipSigns = Array.isArray(d.payslipSigns) ? d.payslipSigns : [];
  d.siteManuals = Array.isArray(d.siteManuals) ? d.siteManuals : [];
  d.closurePeriods = Array.isArray(d.closurePeriods) ? d.closurePeriods : [];
  d.supplyCatalog = Array.isArray(d.supplyCatalog) ? d.supplyCatalog : [];
  d.inventory = Array.isArray(d.inventory) ? d.inventory : [];
  d.inventoryLog = Array.isArray(d.inventoryLog) ? d.inventoryLog : [];
  {
    // 예전 가상 '본사 창고'(__hq__)로 만들어진 재고·기록·요청은 현장 목록의 「본사」 현장으로 옮겨 붙임
    const hqRealId = hqIdOf(d);
    if (hqRealId) {
      const fix = (a) => (Array.isArray(a) && a.some((x) => x && x.siteId === "__hq__") ? a.map((x) => (x && x.siteId === "__hq__" ? { ...x, siteId: hqRealId, ...(x.siteName ? { siteName: "본사" } : {}) } : x)) : a);
      d.inventory = fix(d.inventory); d.inventoryLog = fix(d.inventoryLog); d.supplyRequests = fix(d.supplyRequests);
    }
  }
  d.barcodeMap = d.barcodeMap && typeof d.barcodeMap === "object" && !Array.isArray(d.barcodeMap) ? d.barcodeMap : {};
  // 재고 추이(주/월별 그래프)를 보려면 시점별 기록이 있어야 하는데, 이 기능이 생기기 전부터 있던
  // 품목은 기록이 하나도 없음. 그런 품목은 "지금 수량"을 첫 기록으로 한 번 심어줘서, 최소한 오늘부터는
  // 추이가 쌓이기 시작하게 함(이 기능 도입 이전 과거 수치는 알 수 없으므로 되살릴 수는 없음).
  if (d.inventory.length > 0) {
    const loggedItemIds = new Set(d.inventoryLog.map((l) => l.itemId));
    const seeds = d.inventory.filter((it) => !loggedItemIds.has(it.id)).map((it) => ({
      id: uid(), itemId: it.id, siteId: it.siteId, itemName: it.name,
      qty: Number(it.qty) || 0, at: it.updatedAt || new Date().toISOString(),
    }));
    if (seeds.length > 0) d.inventoryLog = [...d.inventoryLog, ...seeds];
  }
  // 예전 버전(품목당 구매처 1곳)으로 저장된 데이터를, 여러 구매처를 담는 새 구조로 자동 변환
  d.supplyCatalog = d.supplyCatalog.map((c) => (
    c.vendors ? c : { ...c, vendors: (c.vendor || c.unitPrice != null) ? [{ vendor: c.vendor || "", method: c.method || "online", unitPrice: c.unitPrice ?? null }] : [] }
  ));
  delete d.deviceWorkerId;
  d.checklistItems = Array.isArray(d.checklistItems) ? d.checklistItems : [
    { id: uid(), text: "화장실 청소 완료" },
    { id: uid(), text: "쓰레기통 비움" },
    { id: uid(), text: "바닥 청소 완료" },
    { id: uid(), text: "비품(휴지·세제 등) 보충 확인" },
    { id: uid(), text: "출입구·공용공간 정리 완료" },
    { id: uid(), text: "안전사고 없음" },
  ];
  d.dailyChecklists = Array.isArray(d.dailyChecklists) ? d.dailyChecklists : [];
  d.contractRequests = Array.isArray(d.contractRequests) ? d.contractRequests : [];
  d.workerContracts = Array.isArray(d.workerContracts) ? d.workerContracts : [];
  // "지난 계약서 이력" 기능은 여러 문제가 반복돼서 완전히 없애기로 함 — 근무자당 "현재 계약서" 하나만 유지.
  // 기존에 쌓여있던 이력 데이터는 한 번에 정리함(그 근무자의 현재 계약서 자체는 그대로 유지됨).
  if (!d.settings._contractHistoryRemoved) {
    d.workerContracts = [];
    d.settings._contractHistoryRemoved = true;
  }
  if (d.settings.contractCompanyName == null) d.settings.contractCompanyName = "주식회사 이엘씨";
  // 예전 버전에서, 출근할 때는 대신근무로 자동 인식이 안 됐다가(예: 승인이 늦게 남) 나중에 근무자가
  // "그날 근무가 어떤 거였는지" 확인만 했던 기록은 capBase(기본근무+대신근무 혼합 확정)는 true인데
  // coverForId/coverForName/transferId는 계속 비어있는 채로 저장돼 있었음. 이 상태에선 "대신근무 여부"를
  // 판단하는 기준(isExtra||coverForName)이 계속 false라서, 근무기록탭·출근현황판에는 대신근무로 전혀
  // 안 잡히고 달력에서만(capBase만 보고 판단) 금액이 보이는 식으로 화면마다 다르게 나왔음. 이미 저장된
  // 그런 기록을, 같은 날짜·근무자로 걸려있는 승인된 대신근무 배정 기록을 찾아 자동으로 채워서 고침.
  if (Array.isArray(d.records) && d.records.some((r) => r.capBase && !r.isExtra && !r.coverForName)) {
    d.records = d.records.map((r) => {
      if (!(r.capBase && !r.isExtra && !r.coverForName)) return r;
      const t = (d.transfers || []).find((x) =>
        x.status === "approved" && x.toWorkerId === r.workerId && x.date === r.date && (!x.siteId || x.siteId === r.siteId)
      );
      if (!t) return r;
      return { ...r, coverForId: t.fromWorkerId ?? null, coverForName: t.fromWorkerName ?? null, transferId: t.id ?? null };
    });
  }
  return d;
}

/* 정산서 계산 */
const EMPTY_ADJ = { extraLabel: "", extra: 0, deductLabel: "", deduct: 0, tax: false, memo: "" };
function payslipCalc(data, workerId, ym) {
  const worker = data.workers.find((w) => w.id === workerId);
  const recs = data.records
    .filter((r) => r.workerId === workerId && r.date.slice(0, 7) === ym && r.clockOut)
    .sort((a, b) => a.date.localeCompare(b.date) || a.clockIn.localeCompare(b.clockIn));
  const agg = aggregate(recs, worker, data.settings);
  const adj = { ...EMPTY_ADJ, ...(data.adjustments[`${workerId}:${ym}`] || {}) };
  // 정규직(월급 고정)으로 등록된 근무자는, 출퇴근 시간으로 계산하지 않고 매달 같은 금액을 그대로 기본급으로 씀.
  // 다만 출퇴근 기록 자체는 그대로 보여줘서(출근 확인용) 참고할 수 있게 함.
  const isFixedSalary = !!worker?.fixedSalary;
  const base = isFixedSalary ? Math.round(Number(worker.fixedMonthlyPay) || 0) : Math.round(agg.pay);
  const coverPay = Math.round(agg.coverPay || 0); // 대신 근무 — 정상 타임과 별도 항목으로 표시하되, 지급액에는 반드시 포함
  const oneOffPay = Math.round(agg.oneOffPay || 0); // 일회성 현장 근무 — 마찬가지
  const coverRecs = recs.filter((r) => r.isExtra || !!r.coverForName);
  const oneOffRecs = recs.filter((r) => !r.isExtra && !r.coverForName && r.flatPay != null);
  const allowances = (worker?.allowances || []).filter((a) => Number(a.amount) > 0);
  const allowanceTotal = allowances.reduce((sum, a) => sum + Number(a.amount || 0), 0);
  const extra = (Number(adj.extra) || 0) + allowanceTotal;
  const gross = base + coverPay + oneOffPay + extra;
  const tax = adj.tax ? Math.floor((gross * 0.033) / 10) * 10 : 0;
  const deduct = Number(adj.deduct) || 0;
  return { worker, recs, agg, adj, base, isFixedSalary, coverPay, oneOffPay, coverRecs, oneOffRecs, extra, allowances, allowanceTotal, gross, tax, deduct, net: gross - tax - deduct };
}
const ymLabel = (ym) => `${ym.slice(0, 4)}년 ${Number(ym.slice(5, 7))}월`;

const autoBreakH = (g) => (g >= 8 ? 1 : g >= 4 ? 0.5 : 0);
// 정규직의 "1일 소정근로시간"은 항상 계약 출퇴근시각(fixedWorkStart~fixedWorkEnd)에서 그 자리에서 직접 계산함 —
// 저장돼 있는 worker.stdHours 캐시값을 쓰지 않으므로, 계산식이 나중에 바뀌어도(예: 휴게시간 반영 방식 변경)
// 예전에 저장된 낡은 값 때문에 추가/부족이 틀어지는 일 없이 항상 최신 계약시각 기준으로 정확하게 나옴.
function fixedStdHoursOf(worker) {
  const [sh, sm] = (worker?.fixedWorkStart ?? "09:00").split(":").map(Number);
  const [eh, em] = (worker?.fixedWorkEnd ?? "18:00").split(":").map(Number);
  let diffMin = (eh * 60 + em) - (sh * 60 + sm);
  if (diffMin < 0) diffMin += 24 * 60;
  return diffMin / 60;
}
const minStr = (m) => {
  const r = Math.round(Math.abs(m));
  return r < 60 ? `${r}분` : r % 60 === 0 ? `${r / 60}시간` : `${Math.floor(r / 60)}시간 ${r % 60}분`;
};

function isHoliday(date, settings) {
  return !!(settings.holidays && settings.holidays.includes(date));
}

// 공휴일과는 별개로, "방학 기간"처럼 특정 현장이 통째로 쉬는 기간을 관리자가 미리 설정해둘 수 있음.
// 1.5배 같은 급여 배율은 없고, 그냥 "이 기간엔 원래 안 나와도 되는 날"이라는 안내용.
// recurringDays가 있으면 "이 기간 동안, 지정한 요일마다 반복" 방식으로 판정함 (예: 매주 화요일 휴무).
// siteIds는 근무자가 소속된 현장 전부(배열)를 넘겨야 함 — 여러 현장 중 한 곳만 휴무여도 놓치지 않기 위함.
// 반환값: { label, siteName(전체 현장 대상이면 null) } | null
function closureInfoFor(date, siteIds, closurePeriods, sites) {
  const mySiteIds = Array.isArray(siteIds) ? siteIds : (siteIds ? [siteIds] : []);
  const matchesDay = (c) => {
    if (date < c.startDate || date > c.endDate) return false;
    if (c.recurringDays && c.recurringDays.length > 0) {
      return c.recurringDays.includes(parseKey(date).getDay());
    }
    return true;
  };
  for (const c of (closurePeriods || [])) {
    if (!matchesDay(c)) continue;
    if (!c.siteIds || c.siteIds.length === 0) {
      return { label: c.label, siteName: null }; // 전체 현장 대상
    }
    const matchedSiteId = mySiteIds.find((sid) => c.siteIds.includes(sid));
    if (matchedSiteId) {
      const siteName = sites?.find((s) => s.id === matchedSiteId)?.name || null;
      return { label: c.label, siteName };
    }
  }
  return null;
}
// 하위 호환용 — 기존처럼 라벨 문자열만 필요한 곳에서 사용
function closureLabelFor(date, siteId, closurePeriods) {
  const info = closureInfoFor(date, siteId, closurePeriods, null);
  return info ? info.label : null;
}

// 추가근무 시간을 "N회 + M분" 형태로 표시 (1회 = 120분 기준). 실제 급여는 otMin(30분 단위) 그대로 계산되고, 이건 표시용.
const OT_UNIT_MIN = 120;
function otLabel(otMin) {
  if (!otMin) return "";
  const units = Math.floor(otMin / OT_UNIT_MIN);
  const rest = otMin % OT_UNIT_MIN;
  if (units > 0 && rest > 0) return `${units}회 +${minStr(rest)}`;
  if (units > 0) return `${units}회`;
  return `+${minStr(rest)}`;
}

// 정부 발표 기준 공휴일 (관공서의 공휴일에 관한 규정 / law.go.kr). 음력 명절은 매년 날짜가 달라 연도별로 미리 계산해둠.
const KR_HOLIDAYS = {
  "2026": [
    ["2026-01-01", "신정"],
    ["2026-02-16", "설날 연휴"], ["2026-02-17", "설날"], ["2026-02-18", "설날 연휴"],
    ["2026-03-01", "삼일절"], ["2026-03-02", "삼일절 대체휴일"],
    ["2026-05-01", "근로자의 날"],
    ["2026-05-05", "어린이날"],
    ["2026-05-24", "부처님오신날"], ["2026-05-25", "부처님오신날 대체휴일"],
    ["2026-06-06", "현충일"],
    ["2026-08-15", "광복절"], ["2026-08-17", "광복절 대체휴일"],
    ["2026-09-24", "추석 연휴"], ["2026-09-25", "추석"], ["2026-09-26", "추석 연휴"],
    ["2026-10-03", "개천절"], ["2026-10-05", "개천절 대체휴일"],
    ["2026-10-09", "한글날"],
    ["2026-12-25", "크리스마스"],
  ],
  "2027": [
    ["2027-01-01", "신정"],
    ["2027-02-06", "설날 대체휴일"], ["2027-02-07", "설날"], ["2027-02-08", "설날 연휴"], ["2027-02-09", "설날 연휴"],
    ["2027-03-01", "삼일절"],
    ["2027-05-01", "근로자의 날"],
    ["2027-05-05", "어린이날"],
    ["2027-05-13", "부처님오신날"],
    ["2027-06-06", "현충일"], ["2027-06-07", "현충일 대체휴일"],
    ["2027-08-15", "광복절"], ["2027-08-16", "광복절 대체휴일"],
    ["2027-09-14", "추석 연휴"], ["2027-09-15", "추석"], ["2027-09-16", "추석 연휴"],
    ["2027-10-03", "개천절"], ["2027-10-04", "개천절 대체휴일"],
    ["2027-10-09", "한글날"], ["2027-10-11", "한글날 대체휴일"],
    ["2027-12-25", "크리스마스"], ["2027-12-27", "크리스마스 대체휴일"],
  ],
};

function calcRec(rec, worker, settings) {
  if (!rec.clockOut) return { open: true, gross: 0, brk: 0, net: 0 };
  const i = new Date(rec.clockIn).getTime();
  let o = new Date(rec.clockOut).getTime();
  if (o <= i) o += 86400000;
  const gross = (o - i) / 3600000;
  let brk = 0;
  if (worker?.fixedSalary) {
    // 정규직은 휴게·점심시간도 그대로 근무시간에 포함 — 출퇴근 찍은 시간 그대로가 곧 근무시간
    brk = 0;
  } else if (rec.breakMinutes != null) brk = rec.breakMinutes / 60;
  else if (settings.payMode !== "shift" && settings.autoBreak) brk = autoBreakH(gross);
  return { open: false, gross, brk, net: Math.max(0, gross - brk) };
}

/* 근무자의 특정 현장 급여 오버라이드가 있으면 그걸, 없으면 근무자 기본값, 그것도 없으면 전체 설정값 */
function resolvePay(worker, siteId, settings) {
  const ov = worker?.paySettingsBySite?.[siteId];
  return {
    wage: ov?.wage ?? worker?.wage ?? settings.wage,
    stdHours: ov?.stdHours ?? worker?.stdHours ?? settings.stdHours,
    shiftHours: ov?.shiftHours ?? worker?.shiftHours ?? settings.shiftHours,
    shiftPay: ov?.shiftPay ?? worker?.shiftPay ?? settings.shiftPay,
    // "시간" 필드 자체가 이 근무자의 하루 몫(예: 4시간=2타임 합쳐진 값)을 그대로 나타내므로,
    // 별도의 "하루 타임 수" 곱셈은 필요 없음 — 대신근무와 섞인 날 본인 몫 구분에는 이 shiftHours를 그대로 씀
  };
}

/* 기록 한 건(= 한 타임)의 판정과 금액 */
function calcPay(rec, worker, settings) {
  const c = calcRec(rec, worker, settings);
  if (c.open) return { ...c, open: true, pay: 0 };
  const holiday = isHoliday(rec.date, settings);
  // 일회성 근무(고정 금액)는 시급/타임 계산을 건너뛰고 지정한 금액을 그대로 사용
  if (rec.flatPay != null) {
    const pending = rec.oneOffStatus === "pending";
    const pay = pending ? 0 : (Number(rec.flatPay) || 0);
    return { ...c, open: false, pay, base: pay, otPay: 0, blocks: 0, diffMin: 0, otMin: 0, shortMin: 0, overMin: 0, holiday, flat: true, pending };
  }
  const hMult = holiday ? (settings.holidayMultiplier || 1.5) : 1;
  const rp = resolvePay(worker, rec.siteId, settings);
  if (settings.payMode !== "shift") {
    const wage = rp.wage;
    // capBase: "기본근무+대체근무" 확정된 기록은 본인 기본시간만큼만 정상 지급,
    // 초과분은 관리자의 "결근자 몫 나누기"에서 따로 배분되므로 여기서 중복으로 계산하지 않음
    const payHours = rec.capBase ? Math.min(c.net, rp.stdHours) : c.net;
    const pay = payHours * wage * hMult;
    return { ...c, open: false, pay, base: pay, otPay: 0, blocks: 0, diffMin: 0, otMin: 0, shortMin: 0, holiday };
  }
  const sh = rp.shiftHours;
  const sp = rp.shiftPay * hMult;
  if (rec.capBase) {
    return { ...c, open: false, base: sp, otPay: 0, pay: sp, blocks: 0, diffMin: 0, holiday, otMin: 0, shortMin: 0, overMin: 0, target: sh };
  }
  const isCoverRec = rec.isExtra || !!rec.coverForName; // 대신 근무 기록 여부
  if (worker?.fixedSalary && !isCoverRec) {
    // 정규직은 회사가 타임제(1타임 몇 시간 단위)여도 "1타임 초과분" 개념을 적용하면 안 됨 —
    // 하루 종일 한 번에 출퇴근을 찍는 정규직 기록을 "1타임(예: 2시간)보다 훨씬 길다"는 식으로 계산하면
    // 실제로는 정상 근무인데도 추가근무가 몇 시간씩 부풀려짐. 정규직은 항상 "1일 소정근로시간(계약시간)"
    // 대비로만 초과·부족을 판단하고, 금액(돈)은 이 함수에서 절대 만들지 않음(0으로 고정).
    // ※ 단, 이건 "본인 정규직 근무"일 때만 적용 — 대신근무(다른 사람 자리 커버)는 정규직이어도
    // 실제 타임제 급여(1타임당 지급액)로 정상 지급되어야 하므로 이 분기를 타면 안 됨(아래 일반 로직으로).
    const std = fixedStdHoursOf(worker);
    const diffMinF = Math.round((c.net - std) * 60);
    return {
      ...c, open: false, base: 0, otPay: 0, pay: 0, blocks: 0, diffMin: diffMinF, holiday,
      otMin: Math.max(0, diffMinF), shortMin: Math.max(0, -diffMinF), overMin: Math.max(0, diffMinF), target: std,
    };
  }
  const th = Math.max(1, settings.otThreshold);
  const diffMin = Math.round((c.net - sh) * 60);
  let blocks = 0;
  if (diffMin >= th) blocks = settings.otRepeat ? Math.floor(diffMin / th) : 1;
  const otPay = blocks * settings.otPay * hMult;
  return {
    ...c, open: false, base: sp, otPay, pay: sp + otPay, blocks, diffMin, holiday,
    otMin: blocks * th, shortMin: Math.max(0, -diffMin), overMin: Math.max(0, diffMin), target: sh,
  };
}

// 정규직(월급 고정) 근무자의 급여 구성을 "기본급 X · 식대 Y · 총 Z원" 형태로 요약 — 여러 화면에서 재사용
function fixedSalaryLine(worker) {
  const items = worker.fixedSalaryItems && worker.fixedSalaryItems.length > 0
    ? worker.fixedSalaryItems
    : [{ label: "기본급", amount: worker.fixedMonthlyPay || 0 }];
  const total = items.reduce((sum, it) => sum + (Number(it.amount) || 0), 0);
  if (items.length === 1) return `${items[0].label} ${money(items[0].amount)}원`;
  return `${items.map((it) => `${it.label} ${money(it.amount)}원`).join(" · ")} · 총 ${money(total)}원`;
}
function aggregate(records, worker, settings) {
  const shift = settings.payMode === "shift";
  const isFixedWorker = !!worker?.fixedSalary; // 정규직은 회사가 타임제여도, 부족/초과 계산은 항상 "1일 기준시간 비교" 방식으로
  const std = isFixedWorker ? fixedStdHoursOf(worker) : ((worker?.stdHours != null && worker.stdHours > 0) ? worker.stdHours : (settings.stdHours > 0 ? settings.stdHours : 8));
  const sh = worker?.shiftHours ?? settings.shiftHours;
  const byDate = {};
  let net = 0, pay = 0, times = 0, base = 0, otPay = 0, blocks = 0;
  let otMin = 0, shortMin = 0, overMin = 0, flags = 0;
  let holidayNet = 0, holidayPay = 0, holidayDays = 0;
  let flatTotal = 0; // 일회성/고정금액 합계 — 공휴일 배율 미적용, 있는 그대로
  let coverCount = 0, coverMin = 0, coverPay = 0; // 대신 근무(휴무자 대체) 전용 집계 — 실제 근무시간·지급합계와 분리
  let oneOffCount = 0, oneOffMin = 0, oneOffPay = 0; // 순수 일회성 현장 근무 전용 집계 — 마찬가지로 분리

  records.forEach((r) => {
    if (r.outFlag) flags++;
    const p = calcPay(r, worker, settings);
    const isCover = r.isExtra || !!r.coverForName; // 대신 근무 여부
    if (p.open) {
      // 아직 퇴근 전(진행 중)이라 시간·금액은 계산할 수 없지만, "대신근무 몇 건"이라는 건수에는 반영해야
      // 지금 진행 중인 대신근무까지 포함해서 정확한 횟수가 보임(끝난 뒤에 시간·금액이 채워짐)
      if (isCover) coverCount++;
      return;
    }
    const isPureOneOff = !isCover && r.flatPay != null; // 대신근무가 아닌, 순수 일회성 현장 근무

    if (isCover) {
      // 자동으로 "본인 몫 vs 대신근무 몫"을 추측하는 건 위험함 — 순수 대신근무인 날이 본인 평소
      // 근무시간과 비슷하면 통째로 "본인근무"로 잘못 흡수되는 경우가 있었음. 그래서 이제는 명시적으로
      // "기본근무+대체근무 혼합"이라고 확정(capBase)된 기록만 분리하고, 그 외(확인 전 · 순수 대신근무로
      // 확인됨)는 안전하게 전체를 그대로 대신근무로 처리함. 정확한 분리는 근무자가 퇴근 후 받는
      // "근무 유형 확인" 절차에서 확정됨.
      if (r.capBase && r.flatPay == null) {
        const rp2 = resolvePay(worker, r.siteId, settings);
        const ownHours = shift ? rp2.shiftHours : std;
        const extraHours = Math.max(0, p.net - ownHours);
        const ownNet = Math.min(p.net, ownHours);
        coverCount++;
        if (extraHours > 0.001) {
          const hMult2 = p.holiday ? (settings.holidayMultiplier || 1.5) : 1;
          // 대신근무 몫은 "이 현장의 일반적인 1타임"(회사 표준) 단위로 몇 개인지 반올림해서 계산함 —
          // 실제 출퇴근이 2시간 3분처럼 정확히 안 맞아도 깔끔한 원 단위로 나오고, 이 근무자 개인 단가가
          // 표준의 배수(예: 4시간=2타임)로 설정돼 있어도 항상 정확한 "타임 수 × 표준단가"가 나옴.
          const extraUnits = Math.round(extraHours / settings.shiftHours);
          const extraPay = shift
            ? extraUnits * settings.shiftPay * hMult2
            : extraHours * rp2.wage * hMult2;
          coverMin += extraHours * 60; coverPay += extraPay;
        }
        if (ownNet > 0.001) {
          const hMult3 = p.holiday ? (settings.holidayMultiplier || 1.5) : 1;
          // 본인 몫은 이 근무자 개인의 1타임 단가 기준으로 몇 개인지 반올림해서 계산(개인 근무니까 개인 단가 적용)
          const ownUnits = shift ? Math.round(ownNet / rp2.shiftHours) : null;
          const ownPay = shift
            ? ownUnits * rp2.shiftPay * hMult3
            : ownNet * rp2.wage * hMult3;
          times += ownNet / (shift ? rp2.shiftHours : 1); net += ownNet; pay += ownPay;
          if (shift && !isFixedWorker && !p.holiday) base += ownPay;
          const b2 = byDate[r.date] || (byDate[r.date] = { net: 0, target: 0, times: 0, holiday: p.holiday, wageSum: 0, flatNet: 0, flatPay: 0 });
          b2.net += ownNet; b2.times += ownNet / (shift ? rp2.shiftHours : 1); b2.target += shift ? sh : 0;
          if (!p.holiday) b2.wageSum += rp2.wage * ownNet;
        }
        return;
      }
      coverCount++; coverMin += p.net * 60;
      if (shift && r.flatPay == null) {
        // 순수 대신근무(확인 전 포함)는 calcPay의 "1타임 초과분(otThreshold)" 방식이 아니라,
        // 이 세션 전체가 회사 표준 1타임 몇 개에 해당하는지 반올림해서 "타임 수 × 표준단가"로 계산함.
        // (그래야 한 번에 길게 출퇴근을 찍어도 "6시간 = 3타임"처럼 깔끔하게 맞음 — calcPay.pay를 그대로
        // 쓰면 임계값(otThreshold) 단위로만 끊어 세는 연장근무 계산이 섞여서 실제 타임 수와 어긋났었음.)
        const hMult4 = p.holiday ? (settings.holidayMultiplier || 1.5) : 1;
        const coverUnits = Math.round(p.net / settings.shiftHours);
        coverPay += coverUnits * settings.shiftPay * hMult4;
      } else {
        coverPay += p.pay;
      }
      return;
    }
    if (isPureOneOff) {
      oneOffCount++; oneOffMin += p.net * 60; oneOffPay += p.pay;
      return; // 마찬가지로 실제 근무시간·지급합계에는 포함하지 않음
    }
    const rp = resolvePay(worker, r.siteId, settings);
    // "1타임"이 근무자·현장마다 다를 수 있음(예: 이 사람은 이 현장에서 1타임=4시간/60,000원 —
    // 회사 표준(2시간/30,000원)의 2배). 그동안 레코드 1건을 무조건 "1타임"으로만 세서,
    // 이런 경우 실제로는 2타임어치인데 1타임으로 잘못 표시되고, 지급액(타임수×표준단가)과도 안 맞았음.
    // 그래서 "그 레코드의 실제 1타임 금액이 회사 표준의 몇 배인지"를 가중치로 곱해서 셈.
    const timeWeight = (shift && rp.shiftPay > 0 && settings.shiftPay > 0) ? (rp.shiftPay / settings.shiftPay) : 1;
    times += timeWeight; net += p.net; pay += p.pay;
    const b = byDate[r.date] || (byDate[r.date] = { net: 0, target: 0, times: 0, holiday: p.holiday, wageSum: 0, flatNet: 0, flatPay: 0 });
    b.net += p.net; b.times += timeWeight; b.target += shift ? sh : 0;
    if (p.flat) {
      // 일회성 근무는 시간·요일과 무관하게 지정된 금액 그대로 — 시급 재계산 대상에서 제외
      b.flatNet += p.net; b.flatPay += p.pay; flatTotal += p.pay;
    } else {
      b.wageSum += rp.wage * p.net; // 같은 날 여러 현장(시급 다름) 근무 시 시간가중 평균 시급용
      if (p.holiday) { holidayNet += p.net; holidayPay += p.pay; }
    }
    if (shift && !isFixedWorker) {
      if (!p.holiday && !p.flat) { base += p.base; otPay += p.otPay; }
      blocks += p.blocks;
      otMin += p.otMin; shortMin += p.shortMin; overMin += p.overMin;
    }
  });

  if (!shift || isFixedWorker) {
    const hMult = settings.holidayMultiplier || 1.5;
    holidayPay = 0;
    Object.entries(byDate).forEach(([date, b]) => {
      b.target = std;
      const wageNet = Math.max(0, b.net - b.flatNet); // 일회성 근무 시간은 시급 계산에서 제외
      const avgWage = wageNet > 0 ? b.wageSum / wageNet : settings.wage;
      if (b.holiday) {
        holidayDays++;
        holidayPay += wageNet * avgWage * hMult;
        return;
      }
      const dayOt = Math.max(0, wageNet - std);
      const dayReg = wageNet - dayOt;
      if (dayOt > 0) otMin += dayOt * 60; else shortMin += Math.max(0, std - wageNet) * 60;
      base += dayReg * avgWage;
      otPay += settings.otPremium ? dayOt * avgWage * 1.5 : dayOt * avgWage;
    });
    pay = base + otPay + holidayPay;
    overMin = otMin;
  } else {
    Object.entries(byDate).forEach(([date, b]) => { if (b.holiday) holidayDays++; });
  }

  // times는 시간을 일일이 더해서 계산하다 보니 미세한 소수점 오차가 쌓여 반올림이 어긋날 수 있었음.
  // 그래서 타임제일 때는, 시간을 더하는 대신 "실제 계산된 정상 지급액(base) ÷ 회사 표준 1타임 금액"으로
  // 거꾸로 계산함 — 이렇게 하면 "타임 수 × 표준단가 = 지급액"이 오차 없이 항상 정확히 맞음.
  const finalTimes = (shift && !isFixedWorker && settings.shiftPay > 0) ? Math.round(base / settings.shiftPay) : Math.round(times);
  const roundedByDate = {};
  Object.entries(byDate).forEach(([date, b]) => { roundedByDate[date] = { ...b, times: Math.round(b.times) }; });

  return {
    net, days: Object.keys(byDate).length, times: finalTimes, pay, base, otPay, blocks,
    otMin, shortMin, overMin, ot: otMin / 60, short: shortMin / 60,
    holidayNet, holidayPay, holidayDays, holidayMultiplier: settings.holidayMultiplier || 1.5,
    byDate: roundedByDate, std, sh, wage: worker?.wage ?? settings.wage, flags, shift,
    coverCount, coverMin, coverPay, oneOffCount, oneOffMin, oneOffPay,
  };
}


function rangeOf(mode, anchor) {
  const a = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
  if (mode === "day") return [a, a];
  if (mode === "week") { const s = new Date(a); s.setDate(a.getDate() - ((a.getDay() + 6) % 7)); const e = new Date(s); e.setDate(s.getDate() + 6); return [s, e]; }
  if (mode === "month") return [new Date(a.getFullYear(), a.getMonth(), 1), new Date(a.getFullYear(), a.getMonth() + 1, 0)];
  return [new Date(a.getFullYear(), 0, 1), new Date(a.getFullYear(), 11, 31)];
}
function shift(mode, anchor, dir) {
  const a = new Date(anchor);
  if (mode === "day") a.setDate(a.getDate() + dir);
  if (mode === "week") a.setDate(a.getDate() + 7 * dir);
  if (mode === "month") a.setMonth(a.getMonth() + dir, 1);
  if (mode === "year") a.setFullYear(a.getFullYear() + dir, 0, 1);
  return a;
}
function labelOf(mode, anchor) {
  const [s, e] = rangeOf(mode, anchor);
  if (mode === "day") return `${s.getMonth() + 1}월 ${s.getDate()}일 (${WD[s.getDay()]})`;
  if (mode === "week") return `${s.getMonth() + 1}.${s.getDate()} – ${e.getMonth() + 1}.${e.getDate()}`;
  if (mode === "month") return `${s.getFullYear()}년 ${s.getMonth() + 1}월`;
  return `${s.getFullYear()}년`;
}

function getLoc() {
  return new Promise((res) => {
    if (!navigator.geolocation) return res(null);
    const t = setTimeout(() => res(null), 11000);
    navigator.geolocation.getCurrentPosition(
      (p) => { clearTimeout(t); res({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), acc: Math.round(p.coords.accuracy) }); },
      () => { clearTimeout(t); res(null); },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  });
}

function sampleData() {
  const sites = [
    { id: "s1", name: "강남타워", lat: 37.4979, lng: 127.0276, radius: 200 },
    { id: "s2", name: "판교 A동", lat: 37.3948, lng: 127.1112, radius: 200 },
    { id: "s3", name: "서초 오피스", lat: 37.4837, lng: 127.0324, radius: 150 },
  ];
  const workers = [
    { id: "w1", name: "김순자", siteId: "s1" },
    { id: "w2", name: "박영호", siteId: "s2" },
    { id: "w3", name: "이미경", siteId: "s3" },
  ];
  // 한 타임 2시간 기준: 정상 / 조금 초과 / 30분 넘게 초과 / 부족 이 섞이도록
  const mins = [118, 125, 152, 100, 120, 135, 168, 112, 122, 145, 96, 130];
  const records = [];
  const today = new Date();
  for (let i = 0; i < 34; i++) {
    const d = new Date(today); d.setDate(today.getDate() - i);
    if (d.getDay() === 0) continue;
    workers.forEach((w, wi) => {
      if ((i + wi) % 7 === 3) return;
      const s = sites[wi];
      const times = wi === 0 && i % 3 === 0 ? 2 : 1;   // 김순자는 가끔 하루 두 타임
      for (let t = 0; t < times; t++) {
        const m = mins[(i * 3 + wi * 5 + t * 7) % mins.length];
        const ci = new Date(d); ci.setHours(t === 0 ? 8 : 14, [0, 5, 12, 2][(i + wi) % 4], 0, 0);
        const co = new Date(ci.getTime() + m * 60000);
        const far = i === 5 && wi === 0 && t === 0;
        records.push({
          id: uid(), workerId: w.id, date: dKey(d), site: s.name, siteId: s.id,
          clockIn: ci.toISOString(), clockOut: co.toISOString(), breakMinutes: null,
          inLoc: { lat: s.lat, lng: s.lng, acc: 12 }, inDist: 20 + wi * 9,
          outLoc: null, outDist: far ? 3400 : 40, outFlag: far,
          note: i === 2 && wi === 1 ? "지하 3층 왁스 작업 추가" : "",
        });
      }
    });
  }
  return { ...DEFAULTS, sites, workers, records };
}

/* ─────────────────────────  공용 UI  ───────────────────────── */
const Eyebrow = ({ children, dark }) => (
  <div style={{ fontSize: 10.5, letterSpacing: "0.14em", fontWeight: 700, color: dark ? C.onDarkSub : C.sub }}>{children}</div>
);
const Num = ({ children, size = 22, color = C.text, weight = 900 }) => (
  <span style={{ fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: size, fontWeight: weight, color, letterSpacing: "-0.015em" }}>{children}</span>
);
function Tile({ children, style, onClick, soft }) {
  return (
    <div onClick={onClick} className={onClick ? "pressable" : ""} style={{
      background: soft ? C.tileSoft : C.tile, padding: 14, cursor: onClick ? "pointer" : "default",
      borderRadius: RADIUS_SM, boxShadow: soft ? "none" : SHADOW_SM,
      ...style,
    }}>
      {children}
    </div>
  );
}
// 기기 뒤로가기(안드로이드 물리/제스처 버튼, 아이폰 스와이프)를 누르면
// 앱이 꺼지는 대신 지금 열려있는 화면/팝업만 닫히도록 만드는 공용 훅.
//
// 여러 팝업이 동시에 열려있을 수 있어서(모달 안에 모달 등), 전역으로 "지금 열려있는 것들"을
// 하나의 스택으로 관리함. 버튼으로 닫을 때는 스택에서만 빼고 브라우저 히스토리는 절대 안 건드림 —
// 이렇게 해야 "X 버튼 눌렀는데 엉뚱하게 관리자 잠금까지 풀리는" 것 같은 충돌이 안 생김.
// 실제 기기 뒤로가기가 눌렸을 때만 스택 맨 위(가장 최근에 연 것) 하나를 닫음.
const __backStack = [];
let __backListenerReady = false;
function __ensureBackListener() {
  if (__backListenerReady) return;
  __backListenerReady = true;
  window.addEventListener("popstate", () => {
    const top = __backStack.pop();
    if (!top) return; // 더 닫을 게 없으면 실제 뒤로가기/앱 종료가 그대로 일어나게 둠
    top.onBack();
    if (__backStack.length > 0) {
      // 아직 열려있는 게 남아있으면, 다음 뒤로가기도 또 잡아채도록 가드를 다시 쌓아둠
      window.history.pushState({ __guard: true }, "");
    }
  });
}
// 화면(전체화면 오버레이) 자체의 스크롤뿐 아니라, 그 위로 실제로 스크롤되고 있는
// 상위 컨테이너들까지 전부 맨 위로 되돌림. position:absolute 오버레이는 CSS상
// "가장 가까운 position 지정된 조상" 기준으로 배치되는데, 그 조상이 스크롤된 상태였다면
// 오버레이 자신의 스크롤만 0으로 만들어도 화면엔 스크롤된 위치가 그대로 보일 수 있어서 필요함.
function resetScrollChain(el) {
  if (!el) return;
  let node = el;
  let depth = 0;
  while (node && depth < 8) {
    if (node.scrollTop > 0) node.scrollTop = 0;
    node = node.parentElement;
    depth++;
  }
  window.scrollTo(0, 0);
}
function useScrollTop(ref, deps) {
  useEffect(() => {
    resetScrollChain(ref.current);
    const raf = requestAnimationFrame(() => resetScrollChain(ref.current));
    // eslint-disable-next-line
  }, deps);
}

function useBackClose(open, onClose) {
  useEffect(() => {
    if (!open) return;
    __ensureBackListener();
    const entry = { onBack: onClose };
    const wasEmpty = __backStack.length === 0;
    __backStack.push(entry);
    if (wasEmpty) window.history.pushState({ __guard: true }, "");
    return () => {
      const idx = __backStack.indexOf(entry);
      if (idx >= 0) __backStack.splice(idx, 1);
    };
  }, [open]);
}
// 값이 바뀔 때마다(예: 관리자 화면 안에서 탭을 옮길 때) "이전 값으로" 되돌아갈 수 있게
// 같은 전역 스택에 단계를 쌓아주는 훅. 뒤로가기를 누르면 바로 전 단계로 돌아감.
function useBackHistoryValue(value, onBack) {
  const prevRef = useRef(value);
  useEffect(() => {
    if (prevRef.current === value) return;
    __ensureBackListener();
    const fromValue = prevRef.current;
    const entry = { onBack: () => onBack(fromValue) };
    const wasEmpty = __backStack.length === 0;
    __backStack.push(entry);
    if (wasEmpty) window.history.pushState({ __guard: true }, "");
    prevRef.current = value;
  }, [value]);
}

function Modal({ open, onClose, children, title }) {
  useBackClose(open, onClose);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4"
      style={{ background: "rgba(4,12,18,0.6)", backdropFilter: "blur(3px)", animation: "backdropIn 0.2s ease" }}
      onClick={onClose}>
      <div className="w-full" style={{
        background: C.tile, maxHeight: "85%", maxWidth: 420, overflowY: "auto",
        borderRadius: RADIUS_LG, boxShadow: "0 24px 60px rgba(0,0,0,0.5), 0 8px 20px rgba(0,0,0,0.3)",
        animation: "modalIn 0.22s cubic-bezier(0.2,0.8,0.3,1)",
      }} onClick={(e) => e.stopPropagation()}>
        {title && (
          <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: `1px solid ${C.line}` }}>
            <div style={{ fontWeight: 800, fontSize: 15, color: C.text }}>{title}</div>
            <button onClick={onClose} className="p-1"><X size={18} color={C.sub} /></button>
          </div>
        )}
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}
const Btn = ({ children, onClick, kind = "primary", full, small, disabled }) => {
  const st = {
    primary: { background: C.aquaDeep, color: "#fff", border: "none", boxShadow: disabled ? "none" : `0 3px 10px ${C.aquaDeep}55, 0 1px 2px rgba(0,0,0,0.15)` },
    ghost: { background: C.tile, color: C.sub, border: `1px solid ${C.line}`, boxShadow: SHADOW_SM },
    danger: { background: "transparent", color: C.coral, border: `1px solid ${C.coral}` },
  }[kind];
  return (
    <button onClick={onClick} disabled={disabled} className={`btn-press ${full ? "w-full" : ""}`}
      style={{
        ...st, opacity: disabled ? 0.35 : 1, padding: small ? "8px 12px" : "13px 16px",
        fontSize: small ? 13 : 14.5, fontWeight: 700, fontFamily: SANS,
        borderRadius: RADIUS_SM, transition: "transform 0.1s ease, box-shadow 0.1s ease, filter 0.1s ease",
      }}>
      {children}
    </button>
  );
};
const Field = ({ label, children }) => (
  <label className="block mb-3">
    <div className="mb-1.5"><Eyebrow>{label}</Eyebrow></div>
    {children}
  </label>
);
const inputStyle = { width: "100%", padding: "11px 12px", border: `1px solid ${C.line}`, background: C.tileSoft, fontSize: 15, fontFamily: SANS, color: C.text, outline: "none", borderRadius: RADIUS_SM };
const Row = ({ k, v, mono }) => (
  <div className="flex items-center justify-between gap-3">
    <span style={{ fontSize: 13, color: C.sub, fontWeight: 700, flexShrink: 0 }}>{k}</span>
    <span style={{ fontSize: 14, color: C.text, fontWeight: 800, fontFamily: mono ? MONO : SANS, textAlign: "right" }}>{v}</span>
  </div>
);

/* ─────────────────────────  앱  ───────────────────────── */
// 대표 승인 링크(/?approve=<id>.<token>)로 들어오면 관리자 앱 대신 승인 화면만 보여줌
const __approveLink = (() => {
  try {
    const q = new URLSearchParams(window.location.search).get("approve");
    if (!q) return null;
    const [id, token] = q.split(".");
    return id && token ? { id, token } : null;
  } catch (e) { return null; }
})();
// 알림을 눌러 앱이 열렸을 때 곧바로 품의서 화면으로 가기 위한 정보 (?approvals=1)
const __approvalsLink = (() => {
  try {
    if (new URLSearchParams(window.location.search).get("approvals") !== "1") return null;
    window.history.replaceState(window.history.state, "", window.location.pathname);
    return { used: false };
  } catch (e) { return null; }
})();
export default function App() {
  const m = typeof window !== "undefined" && window.location.pathname.match(/^\/join\/([a-f0-9]{32})\/?$/);
  if (m) return <JoinPage token={m[1]} />;
  return __approveLink ? <CeoApprovalPage id={__approveLink.id} token={__approveLink.token} /> : <MainApp />;
}
function MainApp() {
  const [data, setData] = useState(null);
  const [dev, setDev] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("clock");
  const [unlocked, setUnlocked] = useState(false);
  const [revealAdmin, setRevealAdmin] = useState(false);
  const [inviteInfo, setInviteInfo] = useState(null);
  const [now, setNow] = useState(new Date());
  const [toast, setToast] = useState("");
  const dataRef = useRef(null), devRef = useRef(null);

  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 2600); return () => clearTimeout(t); }, [toast]);

  useEffect(() => {
    (async () => {
      let d = DEFAULTS, v = { ...DEV_DEFAULT };
      try { const r = await loadShared(); if (r) d = migrate(r); } catch (e) {}
      const dv = loadDevice(); if (dv) v = { ...DEV_DEFAULT, ...dv };
      if (!v.deviceId) {
        v.deviceId = uid() + uid();
        saveDevice(v);
      }

      // 초대 링크로 들어온 경우 자동으로 이 기기를 그 근무자와 연결
      // 지원 형식 1) /invite/근무자ID  (권장 — 메신저 앱에서 안 잘림)
      // 지원 형식 2) ?w=근무자ID       (구버전 호환용)
      let inviteResult = null;
      try {
        const params = new URLSearchParams(window.location.search);
        const pathMatch = window.location.pathname.match(/\/invite\/([a-zA-Z0-9]+)/);
        const inviteId = (pathMatch && pathMatch[1]) || params.get("w");
        if (inviteId) {
          const w = (d.workers || []).find((x) => x.id === inviteId);
          if (!w) {
            inviteResult = { ok: false, reason: "notfound", id: inviteId, count: (d.workers || []).length };
          } else if (v.workerId === w.id) {
            inviteResult = { ok: true, name: w.name, already: true };
          } else {
            const at = new Date().toISOString();
            v = { ...v, workerId: w.id, boundAt: at };
            saveDevice(v);
            const prev = d.bindings[w.id];
            const changed = prev && prev.deviceId !== v.deviceId;
            d = {
              ...d,
              bindings: { ...d.bindings, [w.id]: { deviceId: v.deviceId, at } },
              bindLog: changed
                ? [{ workerId: w.id, at, from: prev.deviceId.slice(0, 6), to: v.deviceId.slice(0, 6) }, ...d.bindLog].slice(0, 30)
                : d.bindLog,
            };
            try { await saveShared(d); inviteResult = { ok: true, name: w.name }; }
            catch (e) { inviteResult = { ok: false, reason: "savefail" }; }
          }
          const url = new URL(window.location.href);
          url.searchParams.delete("w");
          window.history.replaceState({}, "", "/" + url.search);
        }
      } catch (e) { inviteResult = { ok: false, reason: "error", msg: String(e && e.message || e) }; }
      if (inviteResult) setInviteInfo(inviteResult);

      dataRef.current = d; devRef.current = v;
      setData(d); setDev(v); setLoading(false);
    })();
  }, []);

  const lastLocalWriteRef = useRef(0);
  // 여러 저장 요청(버튼 여러 개를 빠르게 누르는 경우 등)이 동시에 진행되면,
  // 각자 "저장 직전 서버 최신본을 읽어오는" 시점이 서로 겹쳐서, 나중에 끝난 저장이 먼저 것을 덮어써버리는
  // 경합(race condition)이 생길 수 있었음 — 그래서 아래 세 함수(update/saveConfirmed/saveConfirmedVerified) 전부
  // 이 하나의 줄(큐)에 연결해서, 항상 하나씩 순서대로만(이전 저장이 완전히 끝난 뒤에) 처리되게 함.
  //
  // 그런데 그것만으로는 부족했음: "끄기"처럼 현재값을 반전시키는(!x.active) 방식의 변경은, 매번 서버에서
  // 새로 읽어온 값 위에 적용하다 보니 — 연달아 누른 두 번째 클릭이 큐에서 실행될 때, 서버에서 읽어온 값이
  // "첫 번째 클릭이 아직 저장되기 전"의 옛날 값이면, 그 위에 첫 번째 클릭의 낙관적 결과가 통째로 씻겨나갔음.
  // 그래서 지금 큐에 몇 개가 밀려있는지 추적해서, "배치의 첫 번째 작업"일 때만 서버와 동기화하고,
  // 연달아 밀린 나머지 작업들은 서버 재조회 없이 "지금 로컬에 쌓여있는 최신 상태"를 그대로 이어받아 처리함.
  const writeQueueRef = useRef(Promise.resolve());
  const pendingWritesRef = useRef(0);
  const enqueueWrite = (fn) => {
    const isFirstInBatch = pendingWritesRef.current === 0;
    pendingWritesRef.current++;
    const run = writeQueueRef.current.then(() => fn(isFirstInBatch), () => fn(isFirstInBatch));
    writeQueueRef.current = run.catch(() => {}).finally(() => { pendingWritesRef.current--; });
    return run;
  };
  const saveConfirmedVerified = useCallback((mut, verifyFn, maxAttempts = 3) => enqueueWrite(async (isFirstInBatch) => {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        let base = dataRef.current;
        if (isFirstInBatch || attempt > 1) {
          try {
            const latest = await loadShared();
            if (latest) base = migrate(latest);
          } catch (e) {}
        }
        const next = await saveWithConflictRetry(base, mut);
        // 저장하자마자 바로 믿지 않고, 잠깐 기다렸다가 서버에서 다시 읽어와서 실제로 반영됐는지 확인함.
        // 출퇴근은 돈과 직결된 유일한 증거라서, 느리더라도 이 확인 과정을 두 번(시간차를 두고) 반드시 거침 —
        // 1차 확인 직후에 다른 곳에서 뒤늦게 덮어쓰는 경우까지 잡아내기 위함.
        await new Promise((res) => setTimeout(res, 1000));
        let confirmed = false;
        try {
          const check = await loadShared();
          const fresh = check ? migrate(check) : null;
          if (fresh && verifyFn(fresh)) confirmed = true;
        } catch (e) {}
        if (confirmed) {
          // 2차 재확인 — 조금 더 기다렸다가 정말로 그대로 남아있는지 한 번 더 봄
          await new Promise((res) => setTimeout(res, 1500));
          try {
            const check2 = await loadShared();
            const fresh2 = check2 ? migrate(check2) : null;
            if (fresh2 && verifyFn(fresh2)) {
              dataRef.current = fresh2; setData(fresh2);
              lastLocalWriteRef.current = Date.now();
              return true;
            }
            // 2차에서 사라졌으면 확정하지 않고 재시도로 넘어감(다시 저장 시도)
          } catch (e) {
            // 재확인 자체가 네트워크로 실패한 거면, 1차 확인 결과를 믿고 통과시킴
            dataRef.current = check ? migrate(check) : dataRef.current;
            lastLocalWriteRef.current = Date.now();
            return true;
          }
        }
      } catch (e) {}
      // 실패했으면 다음 시도 전에 잠깐 쉼
      if (attempt < maxAttempts) await new Promise((res) => setTimeout(res, 600));
    }
    setToast("저장 확인에 실패했어요 — 인터넷 연결을 확인하고 다시 눌러주세요");
    return false;
  }), []);
  // 서버에는 이미 반영된 변경을 화면(로컬)에도 바로 반영 — 전체를 다시 저장하지 않음
  const applyLocal = useCallback((mut) => {
    const next = mut(dataRef.current);
    dataRef.current = next; setData(next);
    lastLocalWriteRef.current = Date.now();
  }, []);
  const update = useCallback((mut) => {
    // 화면은 일단 즉시 반응하도록 지금 알고 있는 내용 기준으로 먼저 반영(빠른 반응)
    const optimistic = typeof mut === "function" ? mut(dataRef.current) : mut;
    dataRef.current = optimistic; setData(optimistic);
    lastLocalWriteRef.current = Date.now();
    // 실제 서버 저장은 큐에 줄 세워서, 이전에 진행 중이던 다른 저장이 완전히 끝난 뒤에만 시작함
    return enqueueWrite(async (isFirstInBatch) => {
      try {
        // 배치의 첫 작업만 서버와 동기화(다른 기기의 변경사항 반영). 연달아 밀린 나머지는
        // 이미 로컬에 쌓여있는 최신 상태(앞선 낙관적 업데이트들 포함)를 그대로 이어받아야,
        // "반전(toggle)" 방식의 변경이 서로 씻겨나가지 않음.
        let base = dataRef.current;
        if (isFirstInBatch) {
          try {
            const latest = await loadShared();
            if (latest) base = migrate(latest);
          } catch (e) {}
        }
        // 다른 기기(휴대폰+PC 등)가 거의 동시에 저장하면, 서버가 버전 충돌을 감지해서 거절할 수 있음 —
        // 그러면 최신본을 다시 받아와서 내 변경사항을 그 위에 재적용해 자동으로 다시 시도함.
        const finalNext = await saveWithConflictRetry(base, mut);
        dataRef.current = finalNext; setData(finalNext);
      } catch (e) {
        setToast("저장 실패 — 인터넷 연결을 확인해 주세요");
      }
    });
  }, []);

  // 출근·퇴근처럼 "실제로 저장됐는지"가 중요한 동작 전용 — 저장이 서버에 확인된 뒤에만 화면을 바꿈.
  const saveConfirmed = useCallback((mut) => enqueueWrite(async (isFirstInBatch) => {
    try {
      let base = dataRef.current;
      if (isFirstInBatch) {
        try {
          const latest = await loadShared();
          if (latest) base = migrate(latest);
        } catch (e) {}
      }
      const next = await saveWithConflictRetry(base, mut);
      dataRef.current = next; setData(next);
      lastLocalWriteRef.current = Date.now();
      return true;
    } catch (e) {
      setToast("저장에 실패했어요 — 인터넷 연결을 확인하고 다시 눌러주세요");
      return false;
    }
  }), []);

  // 다른 기기에서 바뀐 내용(양도 요청, 사진 등)을 놓치지 않도록, 주기적으로 + 화면에 돌아올 때 자동 새로고침
  // 단, 방금 이 화면에서 직접 저장한 지 얼마 안 됐으면 건너뜀 — 저장이 서버에 완전히 반영되기 전에
  // 자동 새로고침이 옛날 버전으로 덮어써서 방금 등록한 내용이 사라지는 문제를 막기 위함.
  // (force=true면 이 시간 가드는 무시하지만, 그래도 "진행 중인 저장" 자체는 절대 앞지르지 않도록 같은 큐에 태움 —
  //  안 그러면 버튼을 눌러 저장이 큐에 들어간 바로 그 순간 탭 전환 등으로 새로고침이 끼어들어서,
  //  아직 반영 안 된 예전 데이터로 화면을 덮어써버리는 문제가 있었음.)
  const refreshShared = useCallback((force) => {
    const sinceWrite = Date.now() - lastLocalWriteRef.current;
    if (!force && sinceWrite < 15000) return Promise.resolve();
    return enqueueWrite(async (isFirstInBatch) => {
      // 큐에 아직 처리되지 않은 다른 저장 작업이 밀려있으면(=배치의 첫 번째가 아니면), 이 새로고침은 그냥 건너뜀.
      // 그 저장 작업들이 끝나면 어차피 최신 상태가 되니, 굳이 서버의(그 저장들이 아직 반영 안 된) 오래된 값으로
      // 지금 화면에 쌓여있는 로컬의 최신 변경사항을 덮어쓸 필요가 없음 — 오히려 덮어쓰면 방금 누른 게 사라져 보임.
      if (!isFirstInBatch) return;
      // 저장소 특성상, 저장이 성공한 직후 곧바로 다시 읽으면 아주 잠깐(몇 초) 옛날 값이 나올 수 있음.
      // 그래서 강제 새로고침이라도, 방금(5초 이내) 로컬에서 뭔가 저장했다면 그만큼 남은 시간을 기다렸다가 읽음 —
      // 안 그러면 방금 누른 게 잠깐 원래대로 보였다가 나중에 저절로 다시 맞는 값으로 바뀌는 것처럼 보임.
      const minDelay = 5000;
      if (sinceWrite < minDelay) await new Promise((res) => setTimeout(res, minDelay - sinceWrite));
      try {
        const r = await loadShared();
        if (r) { const fresh = migrate(r); dataRef.current = fresh; setData(fresh); }
      } catch (e) {}
    });
  }, []);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") refreshShared(); }, 20000);
    const onVis = () => { if (document.visibilityState === "visible") refreshShared(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("focus", onVis); };
  }, [refreshShared]);

  const updateDev = useCallback(async (mut) => {
    const next = typeof mut === "function" ? mut(devRef.current) : mut;
    devRef.current = next; setDev(next);
    saveDevice(next);
  }, []);

  // 데이터가 다 불러와지면 index.html의 커버(스플래시) 화면에 "이제 닫아도 돼"라고 알려줌 — 커버가 닫힌 뒤 또 로딩 화면이 뜨는 걸 막기 위함
  const appReady = !(loading || !data || !dev);
  useEffect(() => { if (appReady) { try { window.dispatchEvent(new Event("app-ready")); } catch (e) {} } }, [appReady]);

  const goTab = (k) => { if (k === "clock") { setUnlocked(false); setRevealAdmin(false); } setTab(k); };

  if (loading || !data || !dev) {
    return (
      <div style={{ background: "#1D232A", minHeight: "calc(100vh / var(--dz, 1))" }} />
    );
  }

  return (
    <div style={{ background: C.bg, fontFamily: SANS, minHeight: "max(720px, calc(100vh / var(--dz, 1)))" }}>
      <style>{`
        @keyframes modalIn { from { opacity:0; transform:translateY(14px) scale(0.97); } to { opacity:1; transform:translateY(0) scale(1); } }
        @keyframes backdropIn { from { opacity:0; } to { opacity:1; } }
        .pressable { transition: transform 0.12s ease, box-shadow 0.12s ease; }
        .pressable:active { transform: scale(0.97); }
        .btn-press:active { transform: scale(0.96); filter: brightness(0.94); }
      `}</style>
      <div className="relative mx-auto flex flex-col" style={{
        maxWidth: 560, minHeight: "max(720px, calc(100vh / var(--dz, 1)))", overflow: "hidden",
        background: `radial-gradient(120% 60% at 50% 0%, ${C.bgSoft} 0%, ${C.bg} 55%)`,
      }}>
        <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
          {tab === "clock" && <ClockTab data={data} update={update} applyLocal={applyLocal} saveConfirmed={saveConfirmed} saveConfirmedVerified={saveConfirmedVerified} dev={dev} now={now} setToast={setToast} goTab={goTab} onRevealAdmin={() => setRevealAdmin(true)} inviteInfo={inviteInfo} onRefresh={refreshShared} />}
          {tab === "admin" && (
            unlocked
              ? <AdminArea data={data} update={update} saveConfirmed={saveConfirmed} dev={dev} updateDev={updateDev} setToast={setToast} onLock={() => setUnlocked(false)} onRefresh={refreshShared} />
              : <AdminGate data={data} update={update} setToast={setToast} onPass={() => setUnlocked(true)} />
          )}
        </div>

        <div className="sticky bottom-0 grid gap-0.5" style={{ background: C.grout, borderTop: `1px solid ${C.lineDark}`, boxShadow: "0 -6px 16px rgba(0,0,0,0.25)", gridTemplateColumns: (dev.workerId && !revealAdmin) ? "1fr" : "1fr 1fr" }}>
          {[["clock", "출퇴근", Clock3], ["admin", "관리자", Lock]]
            .filter(([k]) => k === "clock" || !dev.workerId || revealAdmin)
            .map(([k, l, I]) => {
              let badge = 0;
              if (k === "admin") {
                const lastSeenNotices = localStorage.getItem("cleanwork:lastSeenNotices") || "";
                badge = (data.siteReports || []).filter((r) => isPhotoUnseen(r, data)).length
                  + (data.supplyRequests || []).filter((r) => r.status === "requested").length
                  + (data.records || []).filter((r) => r.flatPay != null && r.oneOffStatus === "pending").length
                  + (data.transfers || []).filter((t) => t.status === "pending").length
                  + (data.notices || []).filter((n) => n.createdBy && n.createdBy !== "admin" && n.createdAt > lastSeenNotices).length;
              }
              return (
                <button key={k} onClick={() => goTab(k)} className="relative flex flex-col items-center justify-center gap-1 py-3"
                  style={{ background: tab === k ? C.bgSoft : C.bg, color: tab === k ? C.aqua : C.onDarkSub }}>
                  <div className="relative">
                    <I size={19} />
                    {badge > 0 && (
                      <span style={{
                        position: "absolute", top: -4, right: -8, minWidth: 15, height: 15, borderRadius: 999,
                        background: C.red, color: "#fff", fontSize: 9, fontWeight: 900,
                        display: "flex", alignItems: "center", justifyContent: "center", padding: "0 3px",
                      }}>{badge > 9 ? "9+" : badge}</span>
                    )}
                  </div>
                  <span style={{ fontSize: 11, fontWeight: 700 }}>{l}</span>
                </button>
              );
            })}
        </div>

        {toast && (
          <div className="fixed left-0 right-0 flex justify-center px-6" style={{ bottom: 78, zIndex: 200 }}>
            <div style={{ background: C.onDark, color: C.text, fontSize: 13, fontWeight: 700, padding: "10px 16px", textAlign: "center", maxWidth: 340, boxShadow: "0 6px 20px rgba(0,0,0,0.35)" }}>{toast}</div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ─────────────────────────  근무자 화면  ───────────────────────── */
/* ───────────── 근무자 정보 입력 화면 (/join/<링크>) — 관리자가 보낸 1회용 링크로만 열림 ───────────── */
const JOIN_BANKS = ["국민은행", "신한은행", "우리은행", "하나은행", "농협은행", "기업은행", "카카오뱅크", "토스뱅크", "케이뱅크", "우체국", "새마을금고", "신협", "SC제일은행", "부산은행", "대구은행", "광주은행", "전북은행", "경남은행", "제주은행", "수협은행", "산업은행"];
function JoinPage({ token }) {
  const [st, setSt] = useState("loading"); // loading | ready | invalid | used | expired | done
  const [name, setName] = useState("");
  const [f, setF] = useState({ phone: "", address: "", bankName: "", accountNumber: "", accountHolder: "", ssn: "" });
  const [consent, setConsent] = useState(false);
  const [showSsn, setShowSsn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    (async () => {
      try {
        const r = await fetch(`/api/onboard?t=${token}`, { cache: "no-store" });
        const j = await r.json().catch(() => ({}));
        if (j.ok) { setName(j.name || ""); setSt("ready"); }
        else setSt(j.reason === "used" ? "used" : j.reason === "expired" ? "expired" : "invalid");
      } catch (e) { setSt("invalid"); }
    })();
  }, [token]);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = async () => {
    setErr("");
    if (!consent) { setErr("개인정보 수집·이용에 동의해 주세요"); return; }
    setBusy(true);
    try {
      const r = await fetch("/api/onboard", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "submit", t: token, consent: true, ...f }) });
      const j = await r.json().catch(() => ({}));
      if (j.ok) { setF({ phone: "", address: "", bankName: "", accountNumber: "", accountHolder: "", ssn: "" }); setSt("done"); }
      else setErr(j.error || "저장하지 못했어요. 잠시 후 다시 시도해 주세요");
    } catch (e) { setErr("인터넷 연결을 확인하고 다시 시도해 주세요"); }
    setBusy(false);
  };
  const inp = { width: "100%", padding: "12px 12px", fontSize: 15, border: `1px solid ${C.line}`, background: "#fff", color: C.text, borderRadius: 0 };
  const lab = { fontSize: 12.5, fontWeight: 800, color: C.text, marginTop: 14, marginBottom: 5, display: "block" };
  const msg = { loading: "확인하는 중…", invalid: "올바르지 않은 링크예요. 관리자에게 새 링크를 요청해 주세요.", used: "이미 입력이 끝난 링크예요. 수정이 필요하면 관리자에게 말씀해 주세요.", expired: "링크 사용 기간(7일)이 지났어요. 관리자에게 새 링크를 요청해 주세요.", done: "입력이 완료됐어요. 감사합니다! 이 화면은 닫으셔도 돼요." };
  return (
    <div style={{ minHeight: "100vh", background: C.bg, display: "flex", justifyContent: "center", padding: "24px 14px", fontFamily: "inherit" }}>
      <div style={{ width: "100%", maxWidth: 440 }}>
        <div style={{ color: C.onDark, fontSize: 13, fontWeight: 800, marginBottom: 4 }}>(주)이엘씨_대치남</div>
        <div style={{ color: C.onDark, fontSize: 22, fontWeight: 900, marginBottom: 14 }}>근무자 정보 입력</div>
        <div style={{ background: C.tile, padding: 18 }}>
          {st !== "ready" ? (
            <div style={{ fontSize: 14.5, color: st === "done" ? ST.complete : C.text, fontWeight: 700, lineHeight: 1.6 }}>{msg[st]}</div>
          ) : (
            <>
              <div style={{ fontSize: 14, color: C.text, lineHeight: 1.6 }}><b>{name}</b>님, 근로계약서 작성과 급여 지급에 필요한 정보를 입력해 주세요.</div>
              <div style={{ background: C.tileSoft, padding: "11px 12px", marginTop: 12, fontSize: 12, color: C.sub, lineHeight: 1.65 }}>
                <b style={{ color: C.text }}>개인정보 수집·이용 안내</b><br />
                · 수집 항목: 휴대폰 번호, 주소, 은행·계좌번호, 주민등록번호<br />
                · 이용 목적: 근로계약서 작성, 급여 지급<br />
                · 주민등록번호는 근로계약서 작성이 끝나면 앱 서버에서 삭제돼요.<br />
                · 입력한 정보는 위 목적 외에는 사용하지 않아요.
              </div>
              <label style={lab}>휴대폰 번호</label>
              <input style={inp} inputMode="tel" autoComplete="tel" placeholder="010-0000-0000" value={f.phone} onChange={set("phone")} />
              <label style={lab}>주소</label>
              <input style={inp} autoComplete="street-address" placeholder="예: 경기도 하남시 ○○로 00, 101동 101호" value={f.address} onChange={set("address")} />
              <label style={lab}>급여 받을 계좌 (본인 명의)</label>
              <select style={inp} value={f.bankName} onChange={set("bankName")}>
                <option value="">은행 선택</option>
                {JOIN_BANKS.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
              <input style={{ ...inp, marginTop: 8 }} inputMode="numeric" autoComplete="off" placeholder="계좌번호 (숫자만)" value={f.accountNumber} onChange={set("accountNumber")} />
              <label style={lab}>주민등록번호</label>
              <div className="flex gap-2">
                <input style={inp} type={showSsn ? "text" : "password"} inputMode="numeric" autoComplete="off" placeholder="000000-0000000" value={f.ssn} onChange={set("ssn")} maxLength={14} />
                <button type="button" onClick={() => setShowSsn((v) => !v)} style={{ padding: "0 12px", fontSize: 12.5, fontWeight: 800, color: C.sub, border: `1px solid ${C.line}`, flexShrink: 0 }}>{showSsn ? "가리기" : "보기"}</button>
              </div>
              <label className="flex items-start gap-2" style={{ marginTop: 16, fontSize: 13, color: C.text, lineHeight: 1.5 }}>
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 3, width: 18, height: 18 }} />
                <span>위 개인정보 수집·이용 안내를 읽었고 동의합니다.</span>
              </label>
              {err && <div style={{ marginTop: 12, fontSize: 13, fontWeight: 800, color: "#B91C1C" }}>{err}</div>}
              <button onClick={submit} disabled={busy} style={{ width: "100%", marginTop: 16, padding: "14px 0", fontSize: 15, fontWeight: 900, color: "#fff", background: busy ? C.sub : "#B9720A" }}>
                {busy ? "저장하는 중…" : "제출하기"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ClockTab({ data, update, applyLocal, saveConfirmed, saveConfirmedVerified, dev, now, setToast, goTab, onRevealAdmin, inviteInfo, onRefresh }) {
  const { workers, sites, records, settings } = data;
  const [confirm, setConfirm] = useState(null);
  const [chk, setChk] = useState({ state: "idle" });
  const [manualSite, setManualSite] = useState("");
  const [todayCoverType, setTodayCoverType] = useState(null); // "onlyCover" | "mixed" — 출근 시점에 물어보는 오늘 근무 유형
  const [xferOpen, setXferOpen] = useState(false);
  const [calOpen, setCalOpen] = useState(false);
  const [xferForm, setXferForm] = useState({ date: "", siteId: "", names: [""], message: "" });
  const worker = workers.find((w) => w.id === dev.workerId) || null;
  const today = dKey(now);
  const transfers = data.transfers || [];

  // 앱을 켜놓고 있는 동안, 근무자 배정 현장 500m 반경 진입/이탈을 감지해서
  // 출근/퇴근 버튼을 안 눌렀을 수도 있으니 소리+진동+배너로 알려줌
  const PROX_RADIUS = 500;
  const [proxAlert, setProxAlert] = useState(null); // { type: "in"|"out", site }
  const proxStateRef = useRef({}); // siteId -> "near" | "far" (마지막으로 감지된 상태, 중복 알림 방지용)
  useEffect(() => {
    if (!worker || !("geolocation" in navigator)) return;
    const mySites = (worker.siteIds || (worker.siteId ? [worker.siteId] : []))
      .map((id) => sites.find((s) => s.id === id))
      .filter((s) => s && s.lat != null && s.lng != null);
    if (mySites.length === 0) return;

    const openToday = records.find((r) => r.workerId === worker.id && r.date === today && !r.clockOut);

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        mySites.forEach((s) => {
          const d = haversine(here, s);
          const near = d <= PROX_RADIUS;
          const prev = proxStateRef.current[s.id];
          if (prev === undefined) { proxStateRef.current[s.id] = near ? "near" : "far"; return; } // 첫 위치는 기준으로만 저장, 알림 안 울림
          if (near && prev === "far") {
            proxStateRef.current[s.id] = "near";
            if (!openToday) fireProxAlert("in", s);
          } else if (!near && prev === "near") {
            proxStateRef.current[s.id] = "far";
            if (openToday && openToday.site === s.name) fireProxAlert("out", s);
          }
        });
      },
      () => {}, { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
    // eslint-disable-next-line
  }, [worker?.id, records.length]);

  const fireProxAlert = (type, site) => {
    setProxAlert({ type, site });
    try {
      if (navigator.vibrate) navigator.vibrate(type === "in" ? [200, 100, 200, 100, 200] : [400, 150, 400]);
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.25, 0.5].forEach((t) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = "sine"; o.frequency.value = type === "in" ? 880 : 660;
        g.gain.setValueAtTime(0.001, ctx.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.2);
        o.connect(g); g.connect(ctx.destination);
        o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.22);
      });
    } catch (e) {}
  };

  const myAssignedTransfers = worker ? (data.transfers || []).filter((t) => t.status === "assigned" && t.assignedWorkerId === worker.id) : [];
  // 대신 근무 예정 알림: 7일 전부터 당일까지 홈에 계속 표시, 앱을 열 때 건별로 하루 한 번 팝업
  const upcomingCovers = worker ? incomingCoversFor(data, worker.id)
    .filter((t) => !t.fulfilledRecordId && daysUntil(t.date) >= 0 && daysUntil(t.date) <= 7)
    .sort((a, b) => a.date.localeCompare(b.date)) : [];
  const [coverAlertOpen, setCoverAlertOpen] = useState(false);
  useEffect(() => {
    if (upcomingCovers.length === 0) return;
    try {
      const key = "cleanwork:coverAlertSeen";
      const seen = JSON.parse(localStorage.getItem(key) || "{}");
      const todayK = dKey(new Date());
      if (upcomingCovers.some((t) => seen[t.id] !== todayK)) setCoverAlertOpen(true);
    } catch (e) { setCoverAlertOpen(true); }
  }, [upcomingCovers.map((t) => t.id).join(",")]);
  const closeCoverAlert = () => {
    try {
      const key = "cleanwork:coverAlertSeen";
      const seen = JSON.parse(localStorage.getItem(key) || "{}");
      upcomingCovers.forEach((t) => { seen[t.id] = dKey(new Date()); });
      localStorage.setItem(key, JSON.stringify(seen));
    } catch (e) {}
    setCoverAlertOpen(false);
  };
  const respondAssignedTransfer = (t, accept) => {
    update((d) => ({
      ...d,
      transfers: (d.transfers || []).map((x) => (x.id !== t.id ? x : accept
        ? { ...x, status: "approved", toWorkerId: worker.id, toWorkerName: worker.name, respondedAt: new Date().toISOString() }
        : { ...x, status: "pending", assignedWorkerId: null, assignedWorkerName: null, respondedAt: new Date().toISOString() })),
    }));
    setToast(accept ? "수락했습니다 — 그날 출근하면 자동으로 반영돼요" : "거절했습니다. 관리자에게 전달돼요");
  };

  const myPendingSigns = worker ? (data.payslipSigns || []).filter((x) => x.workerId === worker.id && !x.signedAt) : [];
  // 이미 서명한 정산서 중 최근 3건 — 내용을 다시 볼 수만 있고, 서명은 한번 완료되면 근무자가 취소할 수 없음(급여 지급이 끝난 정산서 보호)
  const mySignedSigns = worker ? (data.payslipSigns || []).filter((x) => x.workerId === worker.id && x.signedAt).sort((a, b) => (b.ym || "").localeCompare(a.ym || "") || b.signedAt.localeCompare(a.signedAt)) : [];
  const [payslipsOpen, setPayslipsOpen] = useState(false);
  useBackClose(payslipsOpen, () => setPayslipsOpen(false));
  const myContractRequest = worker ? (data.contractRequests || []).find((x) => x.workerId === worker.id) : null;
  const [contractSignOpen, setContractSignOpen] = useState(false);
  const [contractSigData, setContractSigData] = useState(null);
  const [contractSignBusy, setContractSignBusy] = useState(false);
  const [contractDoneFileId, setContractDoneFileId] = useState(null);
  const submitContractSign = async () => {
    if (!contractSigData) { setToast("서명을 먼저 그려주세요"); return; }
    setContractSignBusy(true);
    try {
      const settings = data.settings;
      const fname = `근로계약서_${myContractRequest.workerName}.pdf`;
      const html = buildContractHtml({
        companyName: settings.contractCompanyName || settings.companyName || "", companyRepName: settings.companyRepName || "", companyAddress: settings.companyAddress || "",
        workerName: myContractRequest.workerName, workerAddress: myContractRequest.workerAddress, workerPhone: myContractRequest.workerPhone,
        ssn: myContractRequest.ssn, hireDate: myContractRequest.contractStart,
        contractStart: myContractRequest.contractStart, contractEnd: myContractRequest.contractEnd, siteName: myContractRequest.siteName,
        workDaysLabel: myContractRequest.workDaysLabel, offDayLabel: myContractRequest.offDayLabel, hoursLabel: myContractRequest.hoursLabel, breakLabel: myContractRequest.breakLabel, netHoursLabel: myContractRequest.netHoursLabel,
        wageItems: myContractRequest.wageItems, payDayLabel: myContractRequest.payDayLabel,
        siteIsCustom: myContractRequest.siteIsCustom, jobDesc: myContractRequest.jobDesc, probationOn: myContractRequest.probationOn, probationMonths: myContractRequest.probationMonths, probationPayPercent: myContractRequest.probationPayPercent, probationEnd: myContractRequest.probationEnd,
        signDateLabel: `${parseKey(today).getFullYear()}년 ${parseKey(today).getMonth() + 1}월 ${parseKey(today).getDate()}일`,
        sig: contractSigData, seal: settings.companySealFileId ? photoUrl(settings.companySealFileId) : null,
      });
      const blob = await htmlToPdfBlob(html, 780);
      const fileId = await uploadPdfBlob(blob, fname);
      const signedAt = new Date().toISOString();
      const targetWorkerId = worker.id, targetReqId = myContractRequest.id;
      const ok = await saveConfirmedVerified(
        (d) => ({
          ...d,
          workers: d.workers.map((w) => (w.id === targetWorkerId ? { ...w, contractFileId: fileId, contractFileName: fname, contractStartDate: myContractRequest.contractStart, contractEndDate: myContractRequest.contractEnd, contractSignedAt: signedAt } : w)),
          contractRequests: (d.contractRequests || []).filter((x) => x.id !== targetReqId), // 주민번호 등 앱 데이터에서 완전히 제거
        }),
        (fresh) => {
          const w = fresh.workers.find((x) => x.id === targetWorkerId);
          return !!w && w.contractFileId === fileId;
        }
      );
      if (!ok) { setToast("저장 확인에 실패했어요 — 인터넷 연결을 확인하고 다시 시도해 주세요"); setContractSignBusy(false); return; }
      setContractDoneFileId(fileId);
      setContractSigData(null);
    } catch (e) {
      setToast("계약서 생성에 실패했어요 — 인터넷 연결을 확인해 주세요");
    } finally {
      setContractSignBusy(false);
    }
  };

  // 대신 근무하기로 확정된 날, 퇴근까지 완료했는데 아직 "대체근무만/기본근무+대체근무" 확인을 안 한 건이 있으면 물어봄
  const myCoverConfirmNeeded = useMemo(() => {
    if (!worker) return [];
    return (data.transfers || []).filter((t) =>
      // 예전엔 "관리자가 직접 배정한 경우(noRequest)"만 이 확인을 물어봤는데, 근무자가 직접 양도 요청을
      // 보내서 승인받은 경우(가장 흔한 경우)엔 이 확인 자체가 안 떠서, 본인근무+대신근무가 섞인 날을
      // 구분할 방법이 없었음. 그래서 승인된 대신근무는 방식과 상관없이 전부 이 확인 대상에 포함시킴.
      t.status === "approved" && (t.assignedWorkerId === worker.id || t.toWorkerId === worker.id) && !t.coverType
    ).map((t) => {
      const recs = records.filter((r) => r.workerId === worker.id && r.date === t.date && (!t.siteId || r.siteId === t.siteId) && r.clockOut && r.flatPay == null);
      return { t, recs };
    }).filter((x) => x.recs.length > 0); // 실제로 그날 그 현장에서 퇴근까지 완료한 기록이 있어야 물어봄
  }, [worker, data.transfers, records]);

  const [coverConfirmFor, setCoverConfirmFor] = useState(null); // { t, recs }
  const answerCoverConfirm = (mixed) => {
    const { t, recs } = coverConfirmFor;
    update((d) => {
      // 이 확인창은 "승인이 늦게 나서(또는 현장이 늦게 맞춰져서) 출근 시점엔 대신근무로 자동 인식되지
      // 못했던" 기록을 다루는 경우가 대부분임 — 그래서 출근 당시엔 coverForId/coverForName/transferId가
      // 비어있는 채로 남아있을 수 있음. 여기서 capBase만 설정하고 이 값들을 채워주지 않으면, 이 기록은
      // capBase는 true인데 isCover(=isExtra||coverForName, 근무기록탭·출근현황판이 대신근무 여부를 판단하는
      // 기준)는 계속 false로 남아서 화면마다 다르게 보이는 불일치가 생김. 그래서 mixed 여부와 상관없이
      // 항상 "이 기록은 t가 나타내는 대신근무다"라는 걸 명확히 함께 채워 넣음(이미 값이 있으면 유지).
      const recs2 = d.records.map((r) => {
        if (!recs.some((x) => x.id === r.id)) return r;
        return {
          ...r,
          coverForId: r.coverForId ?? t.fromWorkerId ?? null,
          coverForName: r.coverForName || t.fromWorkerName || null,
          transferId: r.transferId ?? t.id ?? null,
          capBase: mixed, // 본인 기본 1타임만큼은 정상 지급 확정, 초과분은 관리자의 균등/비례 분배 대상으로 남겨둠(중복 계산 방지)
        };
      });
      const totalNet = recs.reduce((sum, r) => sum + calcRec(r, worker, d.settings).net, 0);
      const rp = resolvePay(worker, recs[0]?.siteId, d.settings);
      const baseHours = d.settings.payMode === "shift" ? rp.shiftHours : rp.stdHours;
      const excessHours = mixed ? Math.max(0, totalNet - baseHours) : totalNet;
      return {
        ...d,
        records: recs2,
        transfers: (d.transfers || []).map((x) => (x.id === t.id
          ? { ...x, coverType: mixed ? "mixed" : "pure", confirmedAt: new Date().toISOString(), excessHours, baseHours }
          : x)),
      };
    });
    setToast("확인해주셔서 감사해요 — 관리자가 정확한 금액을 배분해드릴 거예요");
    setCoverConfirmFor(null);
  };

  const [signOpen, setSignOpen] = useState(null); // payslipSigns entry
  const [sigData, setSigData] = useState(null);
  const [signBusy, setSignBusy] = useState(false);
  const submitSign = async () => {
    if (!sigData) { setToast("서명을 먼저 그려주세요"); return; }
    setSignBusy(true);
    try {
      // 관리자가 그 사이 서명 요청을 취소(회수)했거나 이미 서명이 끝난 건이면, 서명이 저장된 것처럼 보이지 않게 먼저 확인
      try {
        const latest = await loadShared();
        const cur = latest ? (latest.payslipSigns || []).find((x) => x.id === signOpen.id) : null;
        if (latest && (!cur || cur.signedAt)) {
          setToast(!cur ? "관리자가 이 정산서 전달을 취소했어요 — 서명할 수 없어요" : "이미 서명이 완료된 정산서예요");
          setSignOpen(null); setSigData(null);
          return;
        }
      } catch (e) {}
      await update((d) => ({
        ...d,
        payslipSigns: (d.payslipSigns || []).map((x) => (x.id === signOpen.id && !x.signedAt ? { ...x, signedAt: new Date().toISOString(), signatureDataUrl: sigData } : x)),
      }));
      setToast("서명이 완료됐습니다");
      setSignOpen(null); setSigData(null);
    } catch (e) {
      setToast("저장에 실패했어요 — 인터넷 연결을 확인해 주세요");
    } finally {
      setSignBusy(false);
    }
  };

  const [leadNoticeOpen, setLeadNoticeOpen] = useState(false);
  const [myNoticeViewer, setMyNoticeViewer] = useState(null);
  const [leadNoticeForm, setLeadNoticeForm] = useState({ title: "", message: "", days: "3", audience: "site", siteIds: [], workerIds: [] });
  const myLeaderSiteIds = worker ? (worker.leaderSiteIds || []) : [];
  const mySiteNames = worker ? myLeaderSiteIds.map((id) => sites.find((s) => s.id === id)?.name).filter(Boolean) : [];
  const myLeadNotices = worker ? (data.notices || []).filter((n) => n.createdBy === worker.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5) : [];
  const openLeadNotice = () => { setLeadNoticeForm({ id: null, title: "", message: "", days: "3", audience: "site", siteIds: [...myLeaderSiteIds], workerIds: [], files: [], previews: [], videoFile: null, videoPreview: "", kind: "none", photoIds: [], startDate: null }); setLeadNoticeOpen(true); };
  // 팀장 본인이 보낸 공지를 제출 후에도 직접 고칠 수 있게 — 기존 값을 그대로 불러와 같은 작성 폼으로 수정
  const openEditLeadNotice = (n) => {
    const days = Math.max(1, Math.round((parseKey(n.endDate).getTime() - parseKey(n.startDate).getTime()) / 86400000) + 1);
    setLeadNoticeForm({
      id: n.id, title: n.title, message: n.message || "", days: String(days),
      audience: n.audience, siteIds: n.audience === "site" ? (n.siteIds || []) : [...myLeaderSiteIds],
      workerIds: n.audience === "custom" ? (n.workerIds || []) : [],
      files: [], previews: [], videoFile: null, videoPreview: n.kind === "video" && n.photoIds?.[0] ? photoUrl(n.photoIds[0]) : "",
      kind: n.kind || "none", photoIds: n.photoIds || [], startDate: n.startDate,
    });
    setMyNoticeViewer(null);
    setLeadNoticeOpen(true);
  };

  // 일일체크리스트 — 내가 팀장인 현장 중 "체크리스트 대상"으로 켜둔 곳들
  const myChecklistSites = sites.filter((s) => clCanDo(s, worker, data.workers) && clPeriodsOf(s, data).length > 0);

  // 팀장 전용: 우리 현장 재고 관리 — 관리자 PIN 없이도, 본인이 담당하는 현장의 재고만
  // 보고 추가·수정할 수 있게 함(다른 현장 재고는 안 보임). 관리자용과 같은 화면·기능을 그대로 씀.
  const [leadInvOpen, setLeadInvOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);

  // 팀장 전용: 우리 현장 출퇴근 현황(시간만) — 여러 층을 오가며 작업하는 현장에서, 팀원들이 제때
  // 출근했는지 관리자 없이도 실시간으로 확인할 수 있게 함. 급여·금액은 전혀 안 보여주고 시간만 보여줌.
  const [leadAttOpen, setLeadAttOpen] = useState(false);
  const todayKey0 = dKey(now);
  const [leadAttDate, setLeadAttDate] = useState(todayKey0); // 팀장이 달력처럼 날짜를 넘겨보며 과거 기록도 확인 가능
  const isLeadAttToday = leadAttDate === todayKey0;
  const myTeamRows = useMemo(() => {
    if (!worker || myLeaderSiteIds.length === 0) return [];
    return data.workers
      .filter((w) => w.id !== worker.id && (w.siteIds || (w.siteId ? [w.siteId] : [])).some((id) => myLeaderSiteIds.includes(id)))
      .map((w) => {
        const recs = data.records.filter((r) => r.workerId === w.id && r.date === leadAttDate && myLeaderSiteIds.includes(r.siteId));
        const latest = recs.slice().sort((a, b) => b.clockIn.localeCompare(a.clockIn))[0];
        let status, statusLabel;
        if (!latest) { status = "none"; statusLabel = isLeadAttToday ? "출근 전" : "기록 없음"; }
        else if (!latest.clockOut) { status = "in"; statusLabel = isLeadAttToday ? "근무 중" : "퇴근 안함"; }
        else { status = "out"; statusLabel = "퇴근함"; }
        const site = sites.find((s) => s.id === latest?.siteId);
        return { w, latest, status, statusLabel, siteName: site?.name };
      })
      .sort((a, b) => (a.status === "none" ? 0 : 1) - (b.status === "none" ? 0 : 1) || a.w.name.localeCompare(b.w.name));
  }, [worker, myLeaderSiteIds, data.workers, data.records, leadAttDate, isLeadAttToday, sites]);
  // 체크리스트(일일·주간·월간) — 거짓·악용을 줄이기 위한 규칙:
  //  ① 그 현장에 "출근 중"일 때만 열 수 있음  ② 제출 순간 위치가 현장 반경 안이어야 함(위치·거리 기록)
  //  ③ 모든 항목을 직접 골라야 하고(기본값 없음), "못 했음"은 사유 필수  ④ 주기(일/주/월)당 1건, 고치면 이전 내용이 기록으로 남음
  //  ⑤ 관리자가 켜면 사진 필수(카메라 촬영)  ⑥ 너무 빨리 제출·전부 '했음'·출근 직후 제출 등은 관리자 화면에 표시
  const [clTarget, setClTarget] = useState(null); // { siteId, period, key }
  const [clAns, setClAns] = useState({});
  const [clWhy, setClWhy] = useState({});
  const [clFiles, setClFiles] = useState([]);
  const [clPrev, setClPrev] = useState([]);
  const [clBusy, setClBusy] = useState(false);
  const clOpenedAt = useRef(0);
  const clOpenRec = (siteId) => (data.records || []).find((r) => r.workerId === worker?.id && r.siteId === siteId && !r.clockOut && Date.now() - new Date(r.clockIn).getTime() < 20 * 3600 * 1000);
  const openChecklist = (siteId, period, group = "") => {
    const s = sites.find((x) => x.id === siteId);
    if (!s || !worker) return;
    if (!clOpenRec(siteId)) { setToast("이 현장에 출근한 상태에서만 작성할 수 있어요"); return; }
    const win = clGWindow(period, s.checklist && s.checklist.sched && s.checklist.sched[period], group, today);
    if (win.state === "before") { setToast(`${clMD(win.start)}부터 작성할 수 있어요`); return; }
    const key = win.key + (group !== "" ? "#" + group : "");
    const ex = clRecOf(data, siteId, period, key);
    const a = {}, w = {};
    if (ex && ex.items) ex.items.forEach((i) => { a[i.id] = i.ok; w[i.id] = i.reason || ""; });
    setClAns(a); setClWhy(w); setClFiles([]); setClPrev([]);
    clOpenedAt.current = Date.now();
    setClTarget({ siteId, period, key, group });
  };
  const clPickPhotos = (list) => {
    const arr = Array.from(list || []).filter((f) => f.type.startsWith("image/")).slice(0, 5 - clFiles.length);
    if (!arr.length) return;
    setClFiles((x) => [...x, ...arr]);
    setClPrev((x) => [...x, ...arr.map((f) => URL.createObjectURL(f))]);
  };
  const submitChecklist = async () => {
    if (!clTarget || clBusy) return;
    const { siteId, period, key, group = "" } = clTarget;
    const s = sites.find((x) => x.id === siteId);
    const items = period === "daily" ? clItems(s, data, period) : clItems(s, data, period, group);
    const ex = clRecOf(data, siteId, period, key);
    const need = !!(s.checklist && s.checklist.needPhoto);
    if (items.some((i) => clAns[i.id] !== true && clAns[i.id] !== false)) { setToast("모든 항목에서 '했음' 또는 '못 했음'을 골라 주세요"); return; }
    if (items.some((i) => clAns[i.id] === false && String(clWhy[i.id] || "").trim().length < 2)) { setToast("'못 했음' 항목은 이유를 적어 주세요"); return; }
    if (need && clFiles.length === 0 && !(ex && (ex.photoIds || []).length)) { setToast("현장 사진을 1장 이상 찍어 주세요"); return; }
    const rec = clOpenRec(siteId);
    if (!rec) { setToast("출근 중일 때만 제출할 수 있어요"); return; }
    setClBusy(true);
    try {
      const loc = await getLoc();
      let dist = null;
      if (s.lat != null && s.lng != null) {
        if (!loc) { setToast("위치를 확인하지 못했어요. 위치 권한을 켜고 현장 안에서 다시 시도해 주세요"); setClBusy(false); return; }
        dist = Math.round(haversine(loc, s));
        if (dist - TOL(loc.acc) > s.radius) { setToast(`현장 안에서만 제출할 수 있어요 (지금 현장에서 약 ${dist}m 떨어져 있어요)`); setClBusy(false); return; }
      }
      let newIds = [];
      try { for (const f of clFiles) newIds.push(await uploadPhoto(f)); }
      catch (e) { setToast("사진을 올리지 못했어요. 인터넷 연결을 확인해 주세요"); setClBusy(false); return; }
      const nowMs = Date.now();
      const spent = nowMs - clOpenedAt.current;
      const photoIds = [...((ex && ex.photoIds) || []), ...newIds];
      const rows = items.map((i) => ({ id: i.id, text: i.text, ok: clAns[i.id] === true, reason: clAns[i.id] === false ? String(clWhy[i.id]).trim().slice(0, 120) : "" }));
      const flags = [];
      if (spent < Math.max(15000, items.length * 2500)) flags.push("fast");
      if (rows.every((r) => r.ok) && photoIds.length === 0) flags.push("allYes");
      if (loc && loc.acc > 50) flags.push("lowAcc");
      if (nowMs - new Date(rec.clockIn).getTime() < 10 * 60 * 1000) flags.push("early");
      if (clGWindow(period, s.checklist && s.checklist.sched && s.checklist.sched[period], group, today).state === "late") flags.push("late");
      const answers = {}; rows.forEach((r) => { answers[r.id] = r.ok; });
      update((d) => {
        const list = [...(d.dailyChecklists || [])];
        const idx = list.findIndex((c) => c.siteId === siteId && (c.period || "daily") === period && (c.periodKey || c.date) === key);
        const prev = idx >= 0 ? list[idx] : null;
        const entry = {
          id: prev ? prev.id : uid(), period, periodKey: key, group, date: today, siteId, siteName: s.name,
          workerId: worker.id, workerName: worker.name, items: rows, answers, photoIds,
          loc: loc ? { lat: loc.lat, lng: loc.lng, acc: loc.acc } : null, dist, flags,
          submittedAt: new Date(nowMs).toISOString(),
          revisions: prev ? [...(prev.revisions || []), { at: prev.submittedAt, by: prev.workerName, items: prev.items || null, answers: prev.answers || null }].slice(-10) : [],
        };
        if (idx >= 0) list[idx] = entry; else list.push(entry);
        return { ...d, dailyChecklists: list };
      });
      setToast(`${clLabel(period)} 체크리스트를 저장했습니다`);
      setClTarget(null);
    } finally { setClBusy(false); }
  };

  const myWorkerSiteIds2 = worker ? (worker.siteIds || (worker.siteId ? [worker.siteId] : [])) : [];
  const scanSiteIds = [...new Set([...myWorkerSiteIds2, ...myLeaderSiteIds])];

  // 내가 팀장인 현장 소속 근무자들만 (선택한 사람 옵션에 노출할 대상)
  const myTeamWorkers = worker ? workers.filter((w) => {
    if (w.id === worker.id) return false;
    const wSites = w.siteIds || (w.siteId ? [w.siteId] : []);
    return wSites.some((id) => myLeaderSiteIds.includes(id));
  }) : [];

  // 사진/영상 열람: 내가 올린 것(어느 현장이든) + 내가 소속된 현장에 올라온 모든 게시물(동료·팀장·관리자가 올린 것 전부).
  // 내가 팀장인 현장의 게시물도 당연히 전부 보임.
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryViewer, setGalleryViewer] = useState(null);
  const myVisibleReports = worker ? (data.siteReports || []).filter((r) => {
    if (r.workerId === worker.id) return true; // 내가 올린 것
    if (myLeaderSiteIds.includes(r.siteId)) return true; // 내가 팀장인 현장 = 전부 다 보임
    if (myWorkerSiteIds2.includes(r.siteId)) return true; // 내가 소속된 현장 = 동료가 올린 것도 보임
    return false;
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : [];

  // 현장 매뉴얼: 내가 속한 현장의 매뉴얼만
  const myManuals = worker ? (data.siteManuals || []).filter((m) => myWorkerSiteIds2.includes(m.siteId)) : [];
  const [manualOpen, setManualOpen] = useState(false);

  const [leadNoticeSaveBusy, setLeadNoticeSaveBusy] = useState(false);
  const pickLeadNoticeFiles = (fileList) => {
    const arr = Array.from(fileList || []).filter(Boolean);
    if (arr.length === 0) return;
    setLeadNoticeForm((f) => {
      const nextFiles = [...(f.files || []), ...arr].slice(0, 6);
      const nextPreviews = nextFiles.map((x) => URL.createObjectURL(x));
      return { ...f, files: nextFiles, previews: nextPreviews, kind: "photo" };
    });
  };
  const removeLeadNoticePhotoAt = (idx) => {
    setLeadNoticeForm((f) => ({ ...f, files: f.files.filter((_, i) => i !== idx), previews: f.previews.filter((_, i) => i !== idx) }));
  };
  const pickLeadNoticeVideo = (file) => {
    if (!file) return;
    const err = checkVideoSize(file);
    if (err) { setToast(err); return; }
    setLeadNoticeForm((f) => ({ ...f, videoFile: file, videoPreview: URL.createObjectURL(file), kind: "video" }));
  };
  const submitLeadNotice = async () => {
    if (!leadNoticeForm.title.trim()) { setToast("제목을 입력해 주세요"); return; }
    if (myLeaderSiteIds.length === 0) { setToast("팀장으로 임명된 현장이 없어서 공지를 보낼 수 없어요"); return; }
    const siteIds = leadNoticeForm.audience === "site" ? leadNoticeForm.siteIds.filter((id) => myLeaderSiteIds.includes(id)) : [];
    const workerIds = leadNoticeForm.audience === "custom" ? leadNoticeForm.workerIds.filter((id) => myTeamWorkers.some((w) => w.id === id)) : [];
    if (leadNoticeForm.audience === "site" && siteIds.length === 0) { setToast("현장을 한 곳 이상 선택해 주세요"); return; }
    if (leadNoticeForm.audience === "custom" && workerIds.length === 0) { setToast("받는 사람을 한 명 이상 선택해 주세요"); return; }
    setLeadNoticeSaveBusy(true);
    // 수정일 땐 기존에 올려둔 사진·영상을 그대로 유지하고(새로 고른 파일이 있을 때만 교체),
    // 새로 작성일 땐 빈 배열에서 시작함
    let photoIds = leadNoticeForm.photoIds || [];
    let kind = leadNoticeForm.kind === "none" ? null : leadNoticeForm.kind;
    try {
      if (leadNoticeForm.kind === "video" && leadNoticeForm.videoFile) {
        photoIds = [await uploadVideo(leadNoticeForm.videoFile)];
      } else if (leadNoticeForm.kind === "photo" && (leadNoticeForm.files || []).length > 0) {
        photoIds = [];
        for (const f of leadNoticeForm.files) photoIds.push(await uploadPhoto(f));
      }
    } catch (e) {
      setLeadNoticeSaveBusy(false);
      setToast("사진·영상 업로드에 실패했어요 — 인터넷 연결을 확인해 주세요");
      return;
    }
    const siteNames = siteIds.map((id) => sites.find((s) => s.id === id)?.name).filter(Boolean);
    // 수정일 땐 처음 올렸던 시작일을 그대로 유지(노출 기간만 "며칠간"으로 다시 계산) — 새로 작성할 땐 오늘부터
    const start = leadNoticeForm.id && leadNoticeForm.startDate ? leadNoticeForm.startDate : dKey(new Date());
    const endD = parseKey(start); endD.setDate(endD.getDate() + (Number(leadNoticeForm.days) || 1) - 1);
    const newLeadNoticeId = uid();
    update((d) => ({
      ...d,
      notices: leadNoticeForm.id
        ? (d.notices || []).map((x) => (x.id === leadNoticeForm.id ? {
            ...x, title: leadNoticeForm.title.trim(), message: leadNoticeForm.message.trim(),
            audience: leadNoticeForm.audience, siteIds, siteName: siteNames.join("·"), workerIds,
            startDate: start, endDate: dKey(endD), photoIds, kind,
          } : x))
        : [...(d.notices || []), {
            id: newLeadNoticeId, title: leadNoticeForm.title.trim(), message: leadNoticeForm.message.trim(),
            audience: leadNoticeForm.audience, siteIds, siteName: siteNames.join("·"), workerIds,
            startDate: start, endDate: dKey(endD), active: true, photoIds, kind,
            createdAt: new Date().toISOString(), createdBy: worker.id, createdByName: worker.name,
          }],
    }));
    setLeadNoticeSaveBusy(false);
    if (!leadNoticeForm.id) notifyPush({ type: "notice", id: newLeadNoticeId });
    setToast(leadNoticeForm.id ? "공지를 수정했습니다" : "공지를 보냈습니다");
    setLeadNoticeOpen(false);
  };

  const [chatOpen, setChatOpen] = useState(() => !!(__chatLink && __chatLink.role === "worker" && !__chatLink.used));
  useEffect(() => { if (__chatLink && __chatLink.role === "worker") __chatLink.used = true; }, []);
  const workerChat = useChatUnread("worker", worker ? worker.id : null);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [photoForm, setPhotoForm] = useState({ siteId: "", category: "작업 후", note: "", files: [], previews: [], file: null, preview: "", kind: "photo" });
  const [photoBusy, setPhotoBusy] = useState(false);
  const openPhoto = () => {
    setPhotoForm({ siteId: worker?.siteId || myWorkerSiteIds2[0] || "", category: "작업 후", note: "", files: [], previews: [], file: null, preview: "", kind: "photo" });
    setPhotoOpen(true);
  };
  const pickPhotoFiles = (fileList) => {
    const arr = Array.from(fileList || []).filter(Boolean);
    if (arr.length === 0) return;
    if (photoForm.kind === "video") {
      // 영상은 1개만
      const err = checkVideoSize(arr[0]);
      if (err) { setToast(err); return; }
      setPhotoForm((p) => ({ ...p, file: arr[0], preview: URL.createObjectURL(arr[0]) }));
    } else {
      // 사진은 여러 장 계속 추가 가능 (최대 10장)
      setPhotoForm((p) => {
        const nextFiles = [...p.files, ...arr].slice(0, 10);
        const nextPreviews = nextFiles.map((f) => URL.createObjectURL(f));
        return { ...p, files: nextFiles, previews: nextPreviews };
      });
    }
  };
  const removePhotoAt = (idx) => {
    setPhotoForm((p) => {
      const nextFiles = p.files.filter((_, i) => i !== idx);
      const nextPreviews = p.previews.filter((_, i) => i !== idx);
      return { ...p, files: nextFiles, previews: nextPreviews };
    });
  };
  const submitPhoto = async () => {
    const hasMedia = photoForm.kind === "video" ? !!photoForm.file : photoForm.files.length > 0;
    if (!hasMedia && !photoForm.note.trim()) { setToast("사진·영상을 첨부하거나, 최소한 내용을 입력해 주세요"); return; }
    const s = sites.find((x) => x.id === photoForm.siteId);
    const authorRole = (worker.leaderSiteIds || []).includes(photoForm.siteId) ? "leader" : "worker";
    setPhotoBusy(true);
    try {
      let mediaIds = [];
      if (photoForm.kind === "video" && photoForm.file) {
        mediaIds = [await uploadVideo(photoForm.file)];
      } else if (photoForm.kind === "photo" && photoForm.files.length > 0) {
        // 여러 장을 순서대로 업로드
        for (const f of photoForm.files) {
          mediaIds.push(await uploadPhoto(f));
        }
      }
      update((d) => ({
        ...d,
        siteReports: [...(d.siteReports || []), {
          id: uid(), date: today, siteId: s?.id || null, siteName: s?.name || "현장 미지정",
          workerId: worker.id, workerName: worker.name, authorRole,
          category: photoForm.category, note: photoForm.note.trim(),
          photoIds: mediaIds, photoId: mediaIds[0] || null, // photoId는 하위호환용
          kind: mediaIds.length > 0 ? photoForm.kind : "text",
          createdAt: new Date().toISOString(),
        }],
      }));
      setToast(mediaIds.length > 1 ? `사진 ${mediaIds.length}장이 등록됐습니다` : mediaIds.length === 1 ? (photoForm.kind === "video" ? "영상이 등록됐습니다" : "사진이 등록됐습니다") : "내용이 등록됐습니다");
      setPhotoOpen(false);
    } catch (e) {
      setToast(e.message || "업로드에 실패했습니다 — 인터넷 연결을 확인해 주세요");
    } finally {
      setPhotoBusy(false);
    }
  };

  const [supplyOpen, setSupplyOpen] = useState(false);
  const [supplyForm, setSupplyForm] = useState({ siteId: "", items: [{ itemName: "", qty: "1", unit: "개" }], note: "" });
  // 품목명 자동완성 — 용품 목록 + 이전 요청에 쓰인 이름(많이 쓴 순). 눌러서 고르면 이름이 통일돼서 구매 정보 자동 입력이 잘 연결됨
  const [sugRow, setSugRow] = useState(-1);
  const supplyNames = useMemo(() => {
    const nk = (t) => (t || "").trim().toLowerCase().replace(/\s+/g, "");
    const sid = supplyForm.siteId;
    const m = new Map();
    (data.supplyCatalog || []).forEach((c) => { const k = nk(c.itemName); if (k) m.set(k, { name: c.itemName.trim(), unit: unitOf(c.unit), n: 3, siteN: 0, inv: false, at: "" }); });
    // 전체 근무자가 요청한 내역 기준(이름 통일). 선택한 현장에서 쓴 이름은 더 위로
    [...(data.supplyRequests || [])].sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || "")).forEach((r) => {
      const k = nk(r.itemName); if (!k) return;
      const cur = m.get(k) || { name: r.itemName.trim(), unit: "", n: 0, siteN: 0, inv: false, at: "" };
      m.set(k, { ...cur, name: cur.n && !cur.at ? cur.name : r.itemName.trim(), unit: unitOf(r.unit) || cur.unit, n: cur.n + 1, siteN: cur.siteN + (sid && r.siteId === sid ? 1 : 0), at: r.createdAt || cur.at });
    });
    // 이 현장 재고에 등록된 품목 이름이 최우선 — 재고와 요청 이름이 같아야 재고·금액 계산이 안 꼬임
    (data.inventory || []).filter((x) => sid && x.siteId === sid).forEach((x) => {
      const k = nk(x.name); if (!k) return;
      const cur = m.get(k) || { name: x.name.trim(), unit: "", n: 0, siteN: 0, inv: true, at: "" };
      m.set(k, { ...cur, name: x.name.trim(), unit: unitOf(x.unit) || cur.unit, inv: true });
    });
    return [...m.values()].sort((a, b) => (b.inv - a.inv) || b.siteN - a.siteN || b.n - a.n || (b.at || "").localeCompare(a.at || ""));
  }, [data.supplyCatalog, data.supplyRequests, data.inventory, supplyForm.siteId]);
  const suggestFor = (text) => {
    const q = (text || "").trim().toLowerCase().replace(/\s+/g, "");
    return supplyNames.filter((x) => { const k = x.name.toLowerCase().replace(/\s+/g, ""); return k !== q && (!q || k.includes(q) || q.includes(k)); }).slice(0, 6);
  };
  const openSupply = () => {
    setSupplyForm({ siteId: worker?.siteId || sites[0]?.id || "", items: [{ itemName: "", qty: "1", unit: "개" }], note: "" });
    setSupplyOpen(true);
  };
  const submitSupply = () => {
    const validItems = supplyForm.items.filter((it) => it.itemName.trim());
    if (validItems.length === 0) { setToast("품목을 한 개 이상 입력해 주세요"); return; }
    const s = sites.find((x) => x.id === supplyForm.siteId);
    const at = new Date().toISOString();
    const batchId = validItems.length > 1 ? uid() : null; // 여러 품목을 한 번에 요청했으면 같은 묶음으로 표시
    update((d) => ({
      ...d,
      supplyRequests: [
        ...(d.supplyRequests || []),
        ...validItems.map((it) => ({
          id: uid(), date: today, siteId: s?.id || null, siteName: s?.name || "현장 미지정",
          workerId: worker.id, workerName: worker.name,
          itemName: it.itemName.trim(), qty: Number(it.qty) || 1, unit: unitOf(it.unit) || "개", note: supplyForm.note.trim(),
          status: "requested", createdAt: at, respondedAt: null, batchId,
        })),
      ],
    }));
    setToast(validItems.length > 1 ? `용품 ${validItems.length}종을 요청했습니다` : "용품을 요청했습니다");
    setSupplyOpen(false);
  };

  // 용품 요청 내역 확인: 본인이 요청한 건 누구나, 팀장은 담당 현장에서 올라온 요청 전체를 볼 수 있음
  const [supplyHistoryOpen, setSupplyHistoryOpen] = useState(false);
  const mySupplyRequests = worker ? (data.supplyRequests || [])
    .filter((r) => r.workerId === worker.id || myLeaderSiteIds.includes(r.siteId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : [];
  // 전달완료됐지만 아직 수령 확인을 안 한 내 요청 — 같이 요청한 묶음끼리 모아서 품목별로 체크
  const [recvChecks, setRecvChecks] = useState({});
  const [recvBusy, setRecvBusy] = useState(false);
  const pendingRecvGroups = (() => {
    const mine = mySupplyRequests.filter((r) => worker && r.workerId === worker.id && r.status === "delivered" && !r.receiveStatus);
    const map = new Map();
    mine.forEach((r) => { const k = r.batchId || r.id; if (!map.has(k)) map.set(k, []); map.get(k).push(r); });
    return [...map.values()];
  })();
  const confirmReceive = async (group, allOk) => {
    const unchecked = allOk ? [] : group.filter((r) => !recvChecks[r.id]);
    if (unchecked.length > 0 && !window.confirm(`체크하지 않은 ${unchecked.length}개 품목(${unchecked.map((r) => r.itemName).join(", ")})은 "미수령/불일치"로 관리자에게 전달돼요. 계속할까요?`)) return;
    setRecvBusy(true);
    const at = new Date().toISOString();
    const ids = new Set(group.map((r) => r.id));
    const ok = await saveConfirmed((d) => ({
      ...d,
      supplyRequests: (d.supplyRequests || []).map((x) => (ids.has(x.id) && !x.receiveStatus
        ? { ...x, receiveStatus: (allOk || recvChecks[x.id]) ? "ok" : "missing", receivedAt: at, receivedByName: worker.name }
        : x)),
    }));
    setRecvBusy(false);
    if (ok) setToast(unchecked.length ? "수령 확인을 전달했습니다 (미수령 품목은 관리자가 확인해요)" : "수령 완료 처리했습니다");
  };
  const supplyStatusBadge = (status) => {
    const map = {
      requested: [C.aqua, C.bg, "요청됨"],
      approved: [C.blue, "#fff", "승인됨"],
      delivered: [C.aquaDeep, "#fff", "전달완료"],
      declined: [C.lineDark, C.onDarkSub, "거절됨"],
    };
    const [bg, col, label] = map[status] || map.requested;
    return <span style={{ fontSize: 9.5, fontWeight: 800, color: col, background: bg, padding: "2px 6px", whiteSpace: "nowrap" }}>{label}</span>;
  };

  const [noticeQueue, setNoticeQueue] = useState([]);
  const [noticeShown, setNoticeShown] = useState(null);
  useEffect(() => {
    if (!worker) return;
    const seenKey = "cleanwork:noticeSeen";
    let seen = {};
    try { seen = JSON.parse(localStorage.getItem(seenKey) || "{}"); } catch (e) {}
    const myWorkerSiteIds = worker.siteIds || (worker.siteId ? [worker.siteId] : []);
    const due = (data.notices || []).filter((n) => {
      if (!n.active) return false;
      if (today < n.startDate || today > n.endDate) return false;
      if (n.audience === "custom" && !(n.workerIds || []).includes(worker.id)) return false;
      if (n.audience === "site" && !(n.siteIds || []).some((id) => myWorkerSiteIds.includes(id))) return false;
      return seen[`${n.id}:${today}`] !== true;
    });
    if (due.length > 0) {
      setNoticeQueue(due.slice(1));
      setNoticeShown(due[0]);
    }
    // eslint-disable-next-line
  }, [worker?.id, today]);
  // 지금 나에게 해당되는(노출 기간 중인) 공지 전체 — 팝업을 한번 닫아도 언제든 다시 볼 수 있게
  const myActiveNotices = useMemo(() => {
    if (!worker) return [];
    const myWorkerSiteIds = worker.siteIds || (worker.siteId ? [worker.siteId] : []);
    return (data.notices || []).filter((n) => {
      if (!n.active) return false;
      if (today < n.startDate || today > n.endDate) return false;
      if (n.audience === "custom" && !(n.workerIds || []).includes(worker.id)) return false;
      if (n.audience === "site" && !(n.siteIds || []).some((id) => myWorkerSiteIds.includes(id))) return false;
      return true;
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [worker, data.notices, today]);
  // 지금 노출 중인지 여부와 무관하게, 나에게 해당됐던 공지 전체 — 월별로 지난 공지도 다시 볼 수 있게
  const myAllNotices = useMemo(() => {
    if (!worker) return [];
    const myWorkerSiteIds = worker.siteIds || (worker.siteId ? [worker.siteId] : []);
    return (data.notices || []).filter((n) => {
      if (n.audience === "custom" && !(n.workerIds || []).includes(worker.id)) return false;
      if (n.audience === "site" && !(n.siteIds || []).some((id) => myWorkerSiteIds.includes(id))) return false;
      return true;
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [worker, data.notices]);
  const myNoticeMonths = [...new Set(myAllNotices.map((n) => n.createdAt.slice(0, 7)))].sort().reverse();
  const [noticeMonthFilter, setNoticeMonthFilter] = useState(null); // null = "지금 해당되는 것만"
  const [noticeListOpen, setNoticeListOpen] = useState(false);
  const [noticeReadViewer, setNoticeReadViewer] = useState(null);

  // 어떤 화면(자동 팝업이든, 나중에 다시 찾아본 목록이든)에서 봤든 상관없이,
  // "확인" 버튼을 실제로 눌렀을 때만 확인자 명단에 기록됨
  const markNoticeRead = (noticeId) => {
    if (!noticeId) return;
    update((d) => ({
      ...d,
      notices: (d.notices || []).map((n) => {
        if (n.id !== noticeId) return n;
        const readBy = n.readBy || [];
        if (readBy.some((r) => r.workerId === worker.id)) return n; // 이미 기록됨
        return { ...n, readBy: [...readBy, { workerId: worker.id, workerName: worker.name, readAt: new Date().toISOString() }] };
      }),
    }));
  };
  const dismissNotice = () => {
    if (noticeShown) {
      try {
        const seenKey = "cleanwork:noticeSeen";
        const seen = JSON.parse(localStorage.getItem(seenKey) || "{}");
        seen[`${noticeShown.id}:${today}`] = true;
        localStorage.setItem(seenKey, JSON.stringify(seen));
      } catch (e) {}
      markNoticeRead(noticeShown.id); // 관리자가 "누가 확인했는지" 볼 수 있도록 공유 데이터에도 기록
    }
    if (noticeQueue.length > 0) {
      setNoticeShown(noticeQueue[0]);
      setNoticeQueue(noticeQueue.slice(1));
    } else {
      setNoticeShown(null);
    }
  };

  const myOutgoing = worker ? transfers.filter((t) => t.fromWorkerId === worker.id) : [];
  const recentOutgoing = [...myOutgoing].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5);
  const timeLabel = (t) => (t.startTime && t.endTime ? `${t.startTime}–${t.endTime}` : "하루 전체");

  const openXfer = () => {
    const defSiteId = worker?.siteId || sites[0]?.id || "";
    setXferForm({ date: today, siteId: defSiteId, names: [""], message: "" });
    setXferOpen(true);
  };
  const submitXfer = () => {
    const s = sites.find((x) => x.id === xferForm.siteId);
    const names = xferForm.names.map((n) => n.trim()).filter(Boolean);
    if (names.length === 0) { setToast("대신 근무할 사람의 이름을 한 명 이상 입력해 주세요"); return; }
    if (!xferForm.date) { setToast("날짜를 선택해 주세요"); return; }
    const at = new Date().toISOString();
    update((d) => ({
      ...d,
      transfers: [
        ...(d.transfers || []),
        ...names.map((toWorkerName) => ({
          id: uid(), date: xferForm.date, siteId: s?.id || null, siteName: s?.name || "현장 미지정",
          fromWorkerId: worker.id, fromWorkerName: worker.name,
          toWorkerId: null, toWorkerName, toRegistered: false,
          assignedWorkerId: null, assignedWorkerName: null,
          startTime: null, endTime: null,
          message: xferForm.message.trim(), status: "pending",
          createdAt: at, respondedAt: null, fulfilledRecordId: null,
        })),
      ],
    }));
    setToast(names.length > 1
      ? `${names.join(", ")}님에게 ${xferForm.date.slice(5)} 근무 양도를 요청했습니다`
      : `${names[0]}님에게 ${xferForm.date.slice(5)} 근무 양도를 요청했습니다`);
    setXferOpen(false);
  };
  const cancelXfer = (id) => {
    update((d) => ({
      ...d,
      transfers: (d.transfers || []).map((x) => (x.id === id ? { ...x, status: "cancelled", respondedAt: new Date().toISOString() } : x)),
    }));
    setToast("요청을 취소했습니다");
  };

  const open = useMemo(() => {
    if (!worker) return null;
    // 자정을 넘겨서 근무하는 경우(예: 밤 11시 출근 → 새벽 1시 퇴근)까지 놓치지 않도록,
    // "오늘 날짜"로만 찾지 않고 "아직 퇴근 안 한 기록 중 출근한 지 20시간이 안 지난 것"을 찾음.
    // (20시간보다 오래된 미퇴근 기록은 실수로 방치된 것으로 보고 여기서는 무시 — 관리자가 별도로 정리)
    const cutoff = now.getTime() - 20 * 3600 * 1000;
    const candidates = records.filter((r) => r.workerId === worker.id && !r.clockOut && new Date(r.clockIn).getTime() > cutoff);
    if (candidates.length === 0) return null;
    return candidates.sort((a, b) => b.clockIn.localeCompare(a.clockIn))[0];
  }, [records, worker, now]);
  const doneToday = useMemo(
    () => records.filter((r) => worker && r.workerId === worker.id && r.date === today && r.clockOut).slice(-1)[0],
    [records, worker, today]
  );

  const geoSites = sites.filter((s) => s.lat != null);
  const geoOn = settings.geofence && geoSites.length > 0;

  const [outReason, setOutReason] = useState(""); // 현장 밖에서 퇴근할 때 꼭 적어야 하는 사유
  const openConfirm = async (kind) => {
    setConfirm(kind); setChk({ state: "loading" }); setOutReason("");
    const v = await getLoc();
    if (!v) { setChk({ state: "fail" }); return; }
    if (kind === "in") {
      if (!geoOn) {
        setManualSite(sites.find((s) => s.id === worker.siteId)?.name || sites[0]?.name || "");
        setChk({ state: "nogeo", loc: v });
        return;
      }
      const n = pickSiteForWorker(v, geoSites, worker);
      const inside = n.d - TOL(v.acc) <= n.site.radius;
      setChk({ state: inside ? "inside" : "outside", loc: v, site: n.site, d: n.d });
    } else {
      const s = sites.find((x) => x.id === open.siteId) || sites.find((x) => x.name === open.site);
      const d = s && s.lat != null ? haversine(v, s) : null;
      const outside = d != null && d - TOL(v.acc) > s.radius;
      setChk({ state: "outdone", loc: v, site: s, d, outside });
    }
  };

  const [clockBusy, setClockBusy] = useState(false);
  const clockBusyRef = useRef(false); // 화면 렌더 지연으로 버튼이 미처 비활성화되기 전에 중복 클릭되는 것까지 막는 즉시 잠금
  const doClockIn = async () => {
    if (clockBusyRef.current) return;
    clockBusyRef.current = true;
    setClockBusy(true);
    const ts = new Date();
    const s = chk.state === "inside" ? chk.site : sites.find((x) => x.name === manualSite);
    const dateKey = dKey(ts);
    const recId = uid();
    // ① 빠른 저장(작은 요청 한 번) — 서버가 안전하게 합쳐 저장. 안 되면 ② 예전 방식으로 저장
    const coverF = (data.transfers || []).find((t) => t.status === "approved" && t.toWorkerId === worker.id && t.date === dateKey && t.siteId === s?.id && !t.fulfilledRecordId);
    const fastRec = {
      id: recId, workerId: worker.id, date: dateKey, site: s?.name || "현장 미지정", siteId: s?.id || null,
      clockIn: ts.toISOString(), inLoc: chk.loc, inDist: chk.state === "inside" ? Math.round(chk.d) : null, deviceId: dev.deviceId,
      coverForId: coverF?.fromWorkerId || null, coverForName: coverF?.fromWorkerName || null, transferId: coverF?.id || null,
      coverStart: coverF?.startTime || null, coverEnd: coverF?.endTime || null, capBase: coverF ? todayCoverType === "mixed" : false,
    };
    const fastRes = await punchPost({ op: "in", record: fastRec });
    if (fastRes) {
      applyLocal((d) => (d.records.some((r) => r.id === fastRes.record.id) ? d : {
        ...d, records: [...d.records, fastRes.record],
        transfers: coverF && fastRes.record.id === recId ? (d.transfers || []).map((t) => (t.id === coverF.id ? { ...t, fulfilledRecordId: recId } : t)) : d.transfers,
      }));
    }
    const ok = fastRes ? true : await saveConfirmedVerified(
      (d) => {
        // 혹시라도 이미 (자정을 넘겨서든) 퇴근 안 한 최근 출근 기록이 있으면 중복으로 또 만들지 않음
        const cutoff = ts.getTime() - 20 * 3600 * 1000;
        const already = d.records.some((r) => r.workerId === worker.id && !r.clockOut && new Date(r.clockIn).getTime() > cutoff);
        if (already) return d;
        const cover = (d.transfers || []).find((t) => t.status === "approved" && t.toWorkerId === worker.id && t.date === dateKey && t.siteId === s?.id && !t.fulfilledRecordId);
        return {
          ...d,
          records: [...d.records, {
            id: recId, workerId: worker.id, date: dateKey,
            site: s?.name || "현장 미지정", siteId: s?.id || null,
            clockIn: ts.toISOString(), clockOut: null, breakMinutes: null,
            inLoc: chk.loc, inDist: chk.state === "inside" ? Math.round(chk.d) : null,
            outLoc: null, outDist: null, outFlag: false,
            deviceId: dev.deviceId, note: "",
            coverForId: cover?.fromWorkerId || null, coverForName: cover?.fromWorkerName || null, transferId: cover?.id || null,
            coverStart: cover?.startTime || null, coverEnd: cover?.endTime || null,
            // 출근 시점에 직접 물어봐서 받은 답 — "제 근무도 같이 해요"를 선택했으면 나중에 정산할 때
            // 본인 정상 몫과 대신근무 몫을 정확히 나눠서 계산함(capBase). 안 물어본 경우(대신근무 배정 자체가 없던 경우)는 무관.
            capBase: cover ? todayCoverType === "mixed" : false,
          }],
          transfers: cover ? (d.transfers || []).map((t) => (t.id === cover.id ? { ...t, fulfilledRecordId: recId } : t)) : d.transfers,
        };
      },
      (fresh) => {
        const cutoff = ts.getTime() - 20 * 3600 * 1000;
        return fresh.records.some((r) => r.workerId === worker.id && !r.clockOut && new Date(r.clockIn).getTime() > cutoff);
      }
    );
    clockBusyRef.current = false;
    setClockBusy(false);
    if (!ok) return; // 실패하면 확인 팝업을 그대로 열어둬서 다시 시도할 수 있게 함
    const cover = coverF || (data.transfers || []).find((t) => t.fulfilledRecordId === recId);
    setConfirm(null);
    setToast(cover ? `출근 처리됐습니다 · ${cover.fromWorkerName}님 대신 근무` : `출근 처리됐습니다 · ${pad(ts.getHours())}:${pad(ts.getMinutes())}`);
    setTodayCoverType(null);
  };
  const doClockOut = async () => {
    if (clockBusyRef.current) return;
    clockBusyRef.current = true;
    setClockBusy(true);
    const ts = new Date();
    const targetId = open.id;
    const expectedOutFlag = !!chk.outside;
    const reason = expectedOutFlag ? outReason.trim().slice(0, 120) : "";
    const fastOut = await punchPost({ op: "out", recordId: targetId, patch: { clockOut: ts.toISOString(), outLoc: chk.loc || null, outDist: chk.d != null ? Math.round(chk.d) : null, outFlag: expectedOutFlag, outReason: reason } });
    if (fastOut) applyLocal((d) => ({ ...d, records: d.records.map((r) => (r.id === targetId ? fastOut.record : r)) }));
    const ok = fastOut ? true : await saveConfirmedVerified(
      (d) => ({
        ...d, records: d.records.map((r) => (r.id === targetId ? {
          ...r, clockOut: ts.toISOString(), outLoc: chk.loc || null,
          outDist: chk.d != null ? Math.round(chk.d) : null, outFlag: expectedOutFlag,
          ...(reason ? { outReason: reason, note: `${r.note ? r.note + " / " : ""}[현장 밖 퇴근 사유] ${reason}` } : {}),
        } : r)),
      }),
      (fresh) => {
        const r = fresh.records.find((x) => x.id === targetId);
        return !!r && !!r.clockOut && !!r.outFlag === expectedOutFlag;
      }
    );
    clockBusyRef.current = false;
    setClockBusy(false);
    if (!ok) return;
    setConfirm(null);
    setClockOutDone({ outside: expectedOutFlag, time: `${pad(ts.getHours())}:${pad(ts.getMinutes())}`, site: open?.site || "현장" });
    setToast(chk.outside ? "퇴근 처리됐습니다 · 현장 밖으로 기록됨" : `퇴근 처리됐습니다 · ${pad(ts.getHours())}:${pad(ts.getMinutes())}`);
  };

  const [codeInput, setCodeInput] = useState("");
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeErr, setCodeErr] = useState("");
  const submitCode = async () => {
    const w = workers.find((x) => x.code === codeInput.trim());
    if (!w) { setCodeErr("일치하는 코드가 없어요. 다시 확인해 주세요."); return; }
    setCodeBusy(true); setCodeErr("");
    const at = new Date().toISOString();
    const nextDev = { ...dev, workerId: w.id, boundAt: at };
    saveDevice(nextDev);
    const prev = data.bindings[w.id];
    const changed = prev && prev.deviceId !== dev.deviceId;
    try {
      await update((d) => ({
        ...d,
        bindings: { ...d.bindings, [w.id]: { deviceId: dev.deviceId, at } },
        bindLog: changed
          ? [{ workerId: w.id, at, from: prev.deviceId.slice(0, 6), to: dev.deviceId.slice(0, 6) }, ...d.bindLog].slice(0, 30)
          : d.bindLog,
      }));
      setToast(`${w.name}님으로 연결됐습니다`);
      window.location.reload();
    } catch (e) {
      setCodeErr("연결에 실패했어요. 인터넷 연결을 확인해 주세요.");
    } finally {
      setCodeBusy(false);
    }
  };

  if (!worker) {
    return (
      <div className="px-5 pt-20 pb-10" style={{ flex: 1 }}>
        <Eyebrow dark>기기 등록이 필요합니다</Eyebrow>
        <div style={{ color: C.onDark, fontSize: 25, fontWeight: 900, lineHeight: 1.35, marginTop: 10 }}>
          이 휴대폰을 쓸 근무자가<br />아직 등록되지 않았습니다.
        </div>
        <div style={{ color: C.onDarkSub, fontSize: 14, marginTop: 12, lineHeight: 1.6 }}>
          관리자에게 받은 <b style={{ color: C.onDark }}>6자리 연결 코드</b>를 아래에 입력해 주세요.
        </div>

        <div className="mt-5">
          <input value={codeInput} onChange={(e) => { setCodeInput(e.target.value.replace(/\D/g, "").slice(0, 6)); setCodeErr(""); }}
            inputMode="numeric" placeholder="123456" maxLength={6}
            style={{
              width: "100%", padding: "16px 14px", fontSize: 26, fontWeight: 900, letterSpacing: "0.3em", textAlign: "center",
              background: C.bgSoft, border: `1.5px solid ${C.lineDark}`, color: C.onDark, borderRadius: RADIUS_SM, fontFamily: MONO,
            }} />
          {codeErr && <div style={{ color: C.red, fontSize: 12.5, marginTop: 8, fontWeight: 700 }}>{codeErr}</div>}
          <div style={{ marginTop: 12 }}>
            <Btn full onClick={submitCode} disabled={codeInput.length !== 6 || codeBusy}>
              {codeBusy ? "연결 중…" : "연결하기"}
            </Btn>
          </div>
        </div>

        {inviteInfo && !inviteInfo.ok && (
          <div style={{ marginTop: 16, background: "#3A1414", border: `1px solid ${C.red}`, padding: 12, fontSize: 12.5, color: "#FFC9C4", lineHeight: 1.6 }}>
            {inviteInfo.reason === "notfound" && (
              <>연결 링크는 열렸지만, 그 근무자를 찾지 못했어요. 위 6자리 코드로 연결해 주세요.</>
            )}
            {inviteInfo.reason === "savefail" && <>연결 정보를 저장하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.</>}
            {inviteInfo.reason === "error" && <>오류가 발생했어요: {inviteInfo.msg}</>}
          </div>
        )}
        <div className="mt-6 flex flex-col gap-2">
          {workers.length === 0 && <Btn full kind="ghost" onClick={() => update(sampleData())}>샘플 데이터로 먼저 둘러보기</Btn>}
          <button onClick={() => goTab("admin")} style={{ marginTop: 8, fontSize: 12, color: C.onDarkSub, fontWeight: 700, textAlign: "center" }}>
            관리자이신가요? 관리자 탭 열기
          </button>
        </div>
      </div>
    );
  }

  const std = worker.fixedSalary ? fixedStdHoursOf(worker) : (worker.stdHours ?? settings.stdHours);
  const elapsed = open ? (now.getTime() - new Date(open.clockIn).getTime()) / 1000 : 0;
  const prog = open ? Math.min(1, elapsed / 3600 / std) : 0;
  const R = 112, CIRC = 2 * Math.PI * R;
  const canGo = confirm === "out" || chk.state === "inside" || chk.state === "nogeo";

  const [wRefreshing, setWRefreshing] = useState(false);
  const [clockOutDone, setClockOutDone] = useState(null); // null | { outside, time, site }

  // 퇴근이 서버에 확실히 확인된 직후엔, 다른 화면으로 자연스럽게 넘어가는 대신
  // 이렇게 전용 완료 화면으로 딱 멈춰서 확실히 마무리 짓게 함. 이 화면에 있는 동안은
  // 아무 것도 추가로 저장하지 않으니, 이 상태를 보신 뒤엔 앱을 종료하셔도 안전해요.
  if (clockOutDone) {
    return (
      <div className="flex flex-col items-center justify-center px-6" style={{ flex: 1 }}>
        <div style={{
          width: 96, height: 96, borderRadius: 999, background: clockOutDone.outside ? ST.outside : ST.complete,
          display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 8px 24px rgba(0,0,0,0.35)",
        }}>
          <Check size={48} color="#fff" strokeWidth={3} />
        </div>
        <div style={{ color: C.onDark, fontSize: 22, fontWeight: 900, marginTop: 22, textAlign: "center" }}>
          퇴근 처리가 확실히 완료됐어요
        </div>
        <div style={{ color: C.onDarkSub, fontSize: 14, marginTop: 8, textAlign: "center", lineHeight: 1.6 }}>
          {clockOutDone.site} · {clockOutDone.time}<br />
          {clockOutDone.outside && <span style={{ color: ST.outside, fontWeight: 700 }}>현장 밖에서 처리된 것으로 기록됐어요.<br /></span>}
          서버에 두 번 확인까지 마쳤어요.
        </div>
        <div style={{
          marginTop: 24, background: C.bgSoft, border: `1px solid ${C.lineDark}`, borderRadius: RADIUS_SM,
          padding: "14px 18px", maxWidth: 300, textAlign: "center",
        }}>
          <div style={{ color: C.aqua, fontSize: 13.5, fontWeight: 800 }}>이제 앱을 종료하셔도 안전해요</div>
          <div style={{ color: C.onDarkSub, fontSize: 12, marginTop: 4, lineHeight: 1.5 }}>
            홈 화면으로 나가시거나 앱을 완전히 꺼주셔도 오늘 퇴근 기록은 그대로 유지돼요.
          </div>
        </div>
        <button onClick={() => setClockOutDone(null)} className="mt-6" style={{ color: C.onDarkSub, fontSize: 13, fontWeight: 700, textDecoration: "underline" }}>
          그래도 화면으로 돌아가기
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center px-5" style={{ flex: 1, paddingTop: 40, paddingBottom: 32 }}>
      <div className="w-full flex items-center justify-between" style={{ maxWidth: 320 }}>
        <div style={{ width: 30 }} />
        <Eyebrow dark>{now.getFullYear()}년 {now.getMonth() + 1}월 {now.getDate()}일 {WD[now.getDay()]}요일</Eyebrow>
        <button onClick={async () => { setWRefreshing(true); await onRefresh(true); setWRefreshing(false); setToast("최신 내용으로 새로고침했습니다"); }}
          title="새로고침" style={{ width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <RefreshCw size={15} color={C.onDarkSub} className={wRefreshing ? "animate-spin" : ""} />
        </button>
      </div>
      <div className="mt-1.5"><Num size={40} color={C.onDark} weight={800}>{pad(now.getHours())}:{pad(now.getMinutes())}:{pad(now.getSeconds())}</Num></div>
      <div onClick={() => {
        const now2 = Date.now();
        const last = window.__tapLog || [];
        const recent = [...last.filter((t) => now2 - t < 3000), now2];
        window.__tapLog = recent;
        if (recent.length >= 5) { window.__tapLog = []; onRevealAdmin(); setToast("관리자 탭이 임시로 열렸습니다"); }
      }} style={{ color: C.onDark, fontSize: 17, fontWeight: 800, marginTop: 14, cursor: "default" }}>{worker.name} 님</div>

      <button onClick={() => openConfirm(open ? "out" : "in")} className="relative" style={{ width: 264, height: 264, marginTop: 34 }}>
        <svg width="264" height="264" viewBox="0 0 264 264" style={{ position: "absolute", inset: 0 }}>
          <defs>
            <filter id="circShadow" x="-40%" y="-40%" width="180%" height="180%">
              <feDropShadow dx="0" dy="6" stdDeviation="10" floodColor="#000" floodOpacity="0.35" />
            </filter>
            <radialGradient id="circGloss" cx="35%" cy="28%" r="75%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
              <stop offset="55%" stopColor="#ffffff" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="132" cy="132" r={R} fill="none" stroke={C.lineDark} strokeWidth="11" />
          {open && (
            <circle cx="132" cy="132" r={R} fill="none" stroke={C.aqua} strokeWidth="11"
              strokeDasharray={CIRC} strokeDashoffset={CIRC * (1 - prog)} strokeLinecap="butt"
              transform="rotate(-90 132 132)" style={{ transition: "stroke-dashoffset 0.6s linear" }} />
          )}
          <circle cx="132" cy="132" r={R - 13} fill={open ? C.bgSoft : C.aquaDeep} filter="url(#circShadow)" />
          <circle cx="132" cy="132" r={R - 13} fill="url(#circGloss)" />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          {open ? (
            <>
              <Eyebrow dark>근무 중 · {open.site}</Eyebrow>
              <div className="mt-2"><Num size={40} color={C.onDark} weight={800}>
                {pad(Math.floor(elapsed / 3600))}:{pad(Math.floor(elapsed / 60) % 60)}:{pad(Math.floor(elapsed) % 60)}
              </Num></div>
              <div style={{ marginTop: 12, color: C.aqua, fontSize: 21, fontWeight: 900, letterSpacing: "0.06em" }}>퇴근</div>
            </>
          ) : (
            <>
              <div style={{ color: "#fff", fontSize: 46, fontWeight: 900, letterSpacing: "0.04em" }}>출근</div>
              <div style={{ color: "rgba(255,255,255,0.72)", fontSize: 13.5, fontWeight: 700, marginTop: 5 }}>눌러서 기록하기</div>
            </>
          )}
        </div>
      </button>

      <div style={{ marginTop: 26, minHeight: 22, textAlign: "center" }}>
        {open ? (
          <div style={{ color: C.onDarkSub, fontSize: 13, fontWeight: 700, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>{tstr(open.clockIn)} 출근 완료</div>
        ) : doneToday ? (
          <div className="flex items-center gap-1.5" style={{ color: C.onDarkSub, fontSize: 13, fontWeight: 700, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>
            <Check size={14} color={C.aqua} /> 오늘 {tstr(doneToday.clockIn)} – {tstr(doneToday.clockOut)} 완료
          </div>
        ) : (
          <div style={{ color: C.onDarkSub, fontSize: 13 }}>오늘 출근 기록이 아직 없습니다.</div>
        )}
      </div>

      {/* 공지사항 다시 보기 */}
      {myActiveNotices.length > 0 && (
        <div className="w-full" style={{ maxWidth: 320, marginTop: 22 }}>
          <button onClick={() => setNoticeListOpen(true)} className="w-full flex items-center justify-center gap-2 relative"
            style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}`, padding: "12px 0", color: C.onDark, fontSize: 13.5, fontWeight: 800 }}>
            <Bell size={15} /> 공지사항 ({myActiveNotices.length})
          </button>
        </div>
      )}

      {/* 내 출퇴근 캘린더 */}
      <div className="w-full" style={{ maxWidth: 320, marginTop: 10 }}>
        <button onClick={() => setCalOpen(true)} className="w-full flex items-center justify-center gap-2"
          style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}`, padding: "12px 0", color: C.onDark, fontSize: 13.5, fontWeight: 800 }}>
          <CalendarDays size={15} /> 내 출퇴근 캘린더
        </button>
      </div>

      {worker?.contractFileId && (
        <div className="w-full" style={{ maxWidth: 320, marginTop: 10 }}>
          <button onClick={() => triggerDownload(worker.contractFileId, worker.contractFileName || "근로계약서.pdf", setToast)} className="w-full flex items-center justify-center gap-2"
            style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}`, padding: "12px 0", color: C.onDark, fontSize: 13.5, fontWeight: 800 }}>
            <FileText size={15} /> 내 근로계약서 다운로드
          </button>
          <div style={{ fontSize: 10.5, color: C.onDarkSub, marginTop: 5, textAlign: "center", lineHeight: 1.5 }}>
            아이폰에서 파일만 열리고 저장이 안 되면, 화면 위의 공유 아이콘(⬆️)을 눌러 "파일에 저장"을 선택해 주세요.
          </div>
        </div>
      )}

      {/* 근무 양도 요청하기 */}
      <div className="w-full" style={{ maxWidth: 320, marginTop: 10 }}>
        <button onClick={openXfer} className="w-full flex items-center justify-center gap-2"
          style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}`, padding: "12px 0", color: C.onDark, fontSize: 13.5, fontWeight: 800 }}>
          <Repeat size={15} /> 근무 양도 요청하기
        </button>

        {recentOutgoing.length > 0 && (
          <div style={{ marginTop: 10 }}>
            {recentOutgoing.map((t) => (
              <div key={t.id} className="flex items-center justify-between" style={{ padding: "8px 2px", borderBottom: `1px solid ${C.lineDark}` }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: C.onDark }}>
                    {t.date.slice(5).replace("-", "/")} · {t.toWorkerName}님에게 요청
                  </div>
                  <div style={{ fontSize: 11, color: C.onDarkSub, marginTop: 1 }}>{t.siteName}{t.startTime ? ` · ${t.startTime}–${t.endTime}` : " · 하루 전체"}</div>
                </div>
                <div className="flex items-center gap-2" style={{ flexShrink: 0 }}>
                  <span style={{
                    fontSize: 10.5, fontWeight: 800, padding: "2px 7px",
                    color: t.status === "approved" ? "#fff" : t.status === "assigned" ? "#fff" : t.status === "declined" || t.status === "cancelled" ? C.onDarkSub : C.bg,
                    background: t.status === "approved" ? ST.complete : t.status === "assigned" ? ST.pending : t.status === "pending" ? C.aqua : "transparent",
                    border: t.status === "declined" || t.status === "cancelled" ? `1px solid ${C.lineDark}` : "none",
                  }}>
                    {t.status === "pending" ? "관리자 확인 중" : t.status === "assigned" ? `${t.assignedWorkerName} 승인 대기` : t.status === "approved" ? "승인 완료" : t.status === "declined" ? "거절됨" : "취소됨"}
                  </span>
                  {t.status === "pending" && (
                    <button onClick={() => cancelXfer(t.id)} title="요청 취소"><X size={14} color={C.onDarkSub} /></button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 나에게 온 대신 근무 요청 */}
      {myAssignedTransfers.length > 0 && (
        <div className="w-full" style={{ maxWidth: 320, marginTop: 12 }}>
          {myAssignedTransfers.map((t) => (
            <div key={t.id} style={{ background: C.tile, padding: 14, marginBottom: 8, border: `1.5px solid ${C.blue}` }}>
              <div className="flex items-center gap-1.5" style={{ color: C.blue, fontSize: 11.5, fontWeight: 800 }}>
                <Repeat size={12} /> 대신 근무 요청이 왔어요
              </div>
              <div style={{ fontSize: 14.5, fontWeight: 800, color: C.text, marginTop: 6 }}>
                {t.date.slice(5).replace("-", "/")} · {t.siteName}
              </div>
              <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3 }}>{t.fromWorkerName}님의 근무를 대신 부탁받았어요</div>
              {t.message && <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4 }}>"{t.message}"</div>}
              <div className="grid grid-cols-2 gap-2 mt-3">
                <Btn kind="ghost" small onClick={() => respondAssignedTransfer(t, false)}>거절</Btn>
                <Btn small onClick={() => respondAssignedTransfer(t, true)}>수락하기</Btn>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 대신 근무 예정 (D-7 ~ 당일) */}
      {upcomingCovers.length > 0 && (
        <div className="w-full" style={{ maxWidth: 320, marginTop: 12 }}>
          {upcomingCovers.map((t) => {
            const dd = daysUntil(t.date);
            return (
              <div key={t.id} style={{ background: C.tile, padding: 14, marginBottom: 8, border: `1.5px solid ${ST.cover}` }}>
                <div className="flex items-center gap-1.5" style={{ color: ST.cover, fontSize: 11.5, fontWeight: 800 }}>
                  <Repeat size={12} /> 대신 근무 예정 · {dd === 0 ? "오늘" : `D-${dd}`}
                </div>
                <div style={{ fontSize: 14.5, fontWeight: 800, color: C.text, marginTop: 6 }}>
                  {t.date.slice(5).replace("-", "/")} ({WD[parseKey(t.date).getDay()]}) · {t.siteName}{t.startTime ? ` · ${t.startTime}–${t.endTime}` : ""}
                </div>
                <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3 }}>{t.fromWorkerName}님의 근무를 대신해요</div>
              </div>
            );
          })}
        </div>
      )}
      <Modal open={coverAlertOpen} onClose={closeCoverAlert}>
        <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>📅 대신 근무 예정 알림</div>
        <div className="mt-3 flex flex-col gap-2">
          {upcomingCovers.map((t) => {
            const dd = daysUntil(t.date);
            return (
              <Tile key={t.id} style={{ padding: "11px 13px" }}>
                <div style={{ fontSize: 14, fontWeight: 900, color: ST.cover }}>{dd === 0 ? "오늘" : `${dd}일 뒤`} · {t.date.slice(5).replace("-", "/")} ({WD[parseKey(t.date).getDay()]})</div>
                <div style={{ fontSize: 13, fontWeight: 800, color: C.text, marginTop: 3 }}>{t.siteName}{t.startTime ? ` · ${t.startTime}–${t.endTime}` : ""}</div>
                <div style={{ fontSize: 12, color: C.sub, marginTop: 2 }}>{t.fromWorkerName}님의 근무를 대신해요</div>
              </Tile>
            );
          })}
        </div>
        <div className="mt-4"><Btn full onClick={closeCoverAlert}>확인했어요</Btn></div>
      </Modal>

      {/* 대체근무 유형 확인 (퇴근 완료 후) */}
      {myCoverConfirmNeeded.length > 0 && (
        <div className="w-full" style={{ maxWidth: 320, marginTop: 12 }}>
          {myCoverConfirmNeeded.map(({ t, recs }) => (
            <div key={t.id} style={{ background: C.tile, padding: 14, marginBottom: 8, border: `1.5px solid #8B5CF6` }}>
              <div className="flex items-center gap-1.5" style={{ color: "#8B5CF6", fontSize: 11.5, fontWeight: 800 }}>
                <ShieldCheck size={12} /> 근무 확인이 필요해요
              </div>
              <div style={{ fontSize: 14.5, fontWeight: 800, color: C.text, marginTop: 6 }}>
                {t.date.slice(5).replace("-", "/")} · {t.siteName}
              </div>
              <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3 }}>{t.fromWorkerName}님 대신 근무하신 것, 정확한 급여 계산을 위해 확인이 필요해요</div>
              <div className="mt-3">
                <Btn full small onClick={() => setCoverConfirmFor({ t, recs })}>근무 유형 확인하기</Btn>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 대체근무 유형 선택 모달 */}
      <Modal open={!!coverConfirmFor} onClose={() => setCoverConfirmFor(null)}>
        {coverConfirmFor && (
          <>
            <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>근무 유형 확인</div>
            <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4, lineHeight: 1.5 }}>
              {coverConfirmFor.t.date} · <b style={{ color: C.text }}>{coverConfirmFor.t.siteName}</b>에서 {coverConfirmFor.t.fromWorkerName}님 대신 근무하신 것, 어떤 근무였나요?
            </div>
            <div className="flex flex-col gap-2 mt-4">
              <button onClick={() => answerCoverConfirm(false)} className="pressable text-left"
                style={{ padding: "14px 16px", background: C.tileSoft, border: `1.5px solid ${C.line}` }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: C.text }}>대체근무만 했어요</div>
                <div style={{ fontSize: 11.5, color: C.sub, marginTop: 3 }}>그날 제 원래 근무는 없었고, 오직 대신 근무만 했어요</div>
              </button>
              <button onClick={() => answerCoverConfirm(true)} className="pressable text-left"
                style={{ padding: "14px 16px", background: C.tileSoft, border: `1.5px solid ${C.line}` }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: C.text }}>기본근무 + 대체근무를 했어요</div>
                <div style={{ fontSize: 11.5, color: C.sub, marginTop: 3 }}>제 원래 근무를 하면서, 추가로 대신 근무까지 했어요</div>
              </button>
            </div>
          </>
        )}
      </Modal>

      {/* 정산서 보기 버튼 — 정산서가 홈 화면에 계속 쌓이지 않도록 별도 화면으로 분리 */}
      {worker && (
        <div className="w-full" style={{ maxWidth: 320, marginTop: 8 }}>
          <button onClick={() => setPayslipsOpen(true)} className="w-full flex items-center justify-center gap-1.5"
            style={{ background: C.bgSoft, border: `1px solid ${myPendingSigns.length > 0 ? C.aqua : C.lineDark}`, padding: "12px 0", color: C.onDark, fontSize: 12.5, fontWeight: 800 }}>
            <Receipt size={14} /> 정산서
            {myPendingSigns.length > 0 && (
              <span style={{ minWidth: 18, height: 18, borderRadius: 999, background: C.red, color: "#fff", fontSize: 10.5, fontWeight: 900, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "0 5px", marginLeft: 4 }}>{myPendingSigns.length}</span>
            )}
            {myPendingSigns.length > 0 && <span style={{ color: C.aqua, fontSize: 11, fontWeight: 800 }}>서명 필요</span>}
          </button>
        </div>
      )}
      {payslipsOpen && worker && (
        <div style={{ position: "fixed", inset: 0, zIndex: 45, background: C.bg, display: "flex", flexDirection: "column", fontFamily: SANS }}>
          <div className="flex items-center gap-2 px-3" style={{ height: 54, borderBottom: `1px solid ${C.lineDark}`, flexShrink: 0, paddingTop: "env(safe-area-inset-top)" }}>
            <button onClick={() => setPayslipsOpen(false)} className="flex items-center justify-center" style={{ width: 36, height: 36 }}><ChevronLeft size={22} color={C.onDark} /></button>
            <div style={{ fontSize: 15.5, fontWeight: 900, color: C.onDark }}>정산서</div>
          </div>
          <div style={{ flex: 1, overflowY: "auto", padding: "14px 16px 30px", WebkitOverflowScrolling: "touch" }}>
            <div style={{ maxWidth: 420, margin: "0 auto" }}>
              {myPendingSigns.length === 0 && mySignedSigns.length === 0 && (
                <div style={{ textAlign: "center", color: C.onDarkSub, fontSize: 13, padding: "50px 10px", lineHeight: 1.7 }}>아직 받은 정산서가 없어요.<br />관리자가 정산서를 보내면 여기에 표시돼요.</div>
              )}
              {myPendingSigns.length > 0 && (
                <>
                  <div style={{ fontSize: 12, fontWeight: 900, color: C.aqua, margin: "2px 2px 8px" }}>확인 · 서명이 필요해요 ({myPendingSigns.length})</div>
                  {myPendingSigns.map((sgn) => (
                    <div key={sgn.id} style={{ background: C.tile, padding: 14, marginBottom: 8, border: `1.5px solid ${C.aquaDeep}` }}>
                      <div style={{ fontSize: 14.5, fontWeight: 800, color: C.text }}>{ymLabel(sgn.ym)} 근무 정산서</div>
                      <div style={{ fontSize: 13, color: C.coral, fontWeight: 900, marginTop: 2 }}>실지급액 {money(sgn.snapshot.net_pay)}원</div>
                      <div className="mt-3">
                        <Btn full small onClick={() => { setSignOpen(sgn); setSigData(null); }}>정산서 확인하고 서명하기</Btn>
                      </div>
                    </div>
                  ))}
                </>
              )}
              {mySignedSigns.length > 0 && (
                <>
                  <div style={{ fontSize: 12, fontWeight: 900, color: C.onDarkSub, margin: "14px 2px 8px" }}>서명 완료한 정산서 ({mySignedSigns.length})</div>
                  {mySignedSigns.map((sgn, i) => {
                    const yr = (sgn.ym || "").slice(0, 4);
                    const showYr = i === 0 || (mySignedSigns[i - 1].ym || "").slice(0, 4) !== yr;
                    return (
                      <div key={sgn.id}>
                        {showYr && <div style={{ fontSize: 11.5, fontWeight: 900, color: C.onDark, margin: "10px 2px 6px" }}>{yr}년</div>}
                        <div className="flex items-center justify-between gap-2" style={{ background: C.tile, padding: "12px 14px", marginBottom: 6, border: `1px solid ${C.lineDark}` }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 14, fontWeight: 800, color: C.text }}>{ymLabel(sgn.ym)} 근무 정산서</div>
                            <div style={{ fontSize: 12.5, color: C.coral, fontWeight: 900, marginTop: 2 }}>실지급액 {money(sgn.snapshot.net_pay)}원</div>
                            <div className="flex items-center gap-1" style={{ color: ST.complete, fontSize: 11, fontWeight: 800, marginTop: 3 }}><Check size={11} /> 서명 완료 · {sgn.signedAt.slice(0, 10)}</div>
                          </div>
                          <div style={{ flexShrink: 0 }}>
                            <Btn kind="ghost" small onClick={() => { setSignOpen(sgn); setSigData(null); }}>내용 보기</Btn>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {myContractRequest && (
        <div className="w-full" style={{ maxWidth: 320, marginTop: 12 }}>
          <div style={{ background: C.tile, padding: 14, border: `1.5px solid #0369A1` }}>
            <div className="flex items-center gap-1.5" style={{ color: "#0369A1", fontSize: 11.5, fontWeight: 800 }}>
              <FileText size={12} /> 근로계약서 서명이 필요해요
            </div>
            <div style={{ fontSize: 14.5, fontWeight: 800, color: C.text, marginTop: 6 }}>
              {myContractRequest.contractStart} ~ {myContractRequest.contractEnd} · {myContractRequest.siteName}
            </div>
            <div className="mt-3">
              <Btn full small onClick={() => { setContractSignOpen(true); setContractSigData(null); setContractDoneFileId(null); }}>내용 확인하고 서명하기</Btn>
            </div>
          </div>
        </div>
      )}

      {/* 정산서 확인 · 서명 */}
      <Modal open={!!signOpen} onClose={() => !signBusy && setSignOpen(null)}>
        {signOpen && (
          <>
            <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>{ymLabel(signOpen.ym)} 근무 정산서</div>
            <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3 }}>{signOpen.company}</div>
            {signOpen.snapshot.model ? (
              <div className="mt-3" style={{ maxHeight: "calc(52vh / var(--dz, 1))", overflowY: "auto", paddingRight: 2 }}>
                <PayslipDetail m={signOpen.snapshot.model} />
              </div>
            ) : (
              <>
            <div className="mt-4" style={{ background: C.tileSoft, padding: 13 }}>
              {(() => {
                const s = signOpen.snapshot;
                // 예전에 보낸 정산서(수당·대신근무·일회성 근무를 따로 안 담던 시절)는 s.allowances가
                // 없으므로, 그때는 옛날 방식(기타 수당 한 줄)으로 그대로 보여줌 — 있으면 새 방식으로 항목별 표시
                const legacy = s.allowances === undefined;
                return (
                  <>
                    {s.isFixedSalary && s.fixedSalaryItems ? (
                      s.fixedSalaryItems.map((it) => <Row key={it.id} k={it.label} v={`${money(it.amount)}원`} />)
                    ) : (
                      <Row k={s.shift ? "기본 타임" : "기본급"} v={`${money(s.base)}원`} />
                    )}
                    {s.otPay > 0 && <Row k={s.shift ? "추가근무" : "연장근무"} v={`${money(s.otPay)}원`} />}
                    {s.holidayPay > 0 && <Row k="공휴일 근무" v={`${money(s.holidayPay)}원`} />}
                    {legacy ? (
                      s.extra > 0 && <Row k={s.extraLabel || "기타 수당"} v={`${money(s.extra)}원`} />
                    ) : (
                      <>
                        {(s.allowances || []).map((a) => <Row key={a.id} k={a.label} v={`${money(a.amount)}원`} />)}
                        {s.manualExtra > 0 && <Row k={s.extraLabel || "기타 수당"} v={`${money(s.manualExtra)}원`} />}
                        {s.coverPay > 0 && <Row k={`대신 근무${s.coverCount ? ` (${s.coverCount}건)` : ""}`} v={`${money(s.coverPay)}원`} />}
                        {s.oneOffPay > 0 && <Row k={`일회성 현장 근무${s.oneOffCount ? ` (${s.oneOffCount}건)` : ""}`} v={`${money(s.oneOffPay)}원`} />}
                      </>
                    )}
                    <div style={{ borderTop: `1px solid ${C.line}`, margin: "8px 0" }} />
                    <Row k="지급 합계" v={`${money(s.gross)}원`} />
                    {s.tax > 0 && <Row k="원천징수" v={`−${money(s.tax)}원`} />}
                    {s.deduct > 0 && <Row k={s.deductLabel || "기타 공제"} v={`−${money(s.deduct)}원`} />}
                  </>
                );
              })()}
            </div>
            <div className="mt-2" style={{ background: C.text, padding: "13px 14px" }}>
              <div style={{ color: "rgba(255,255,255,0.7)", fontSize: 10.5, letterSpacing: "0.1em" }}>실지급액</div>
              <div style={{ color: "#fff", fontSize: 20, fontWeight: 900, marginTop: 3, whiteSpace: "nowrap" }}>{money(signOpen.snapshot.net_pay)}원</div>
            </div>

              </>
            )}

            {signOpen.signedAt ? (
              <div className="mt-4">
                <div style={{ fontSize: 12, color: C.sub, marginBottom: 6 }}>{signOpen.signedAt.slice(0, 10)} 서명 완료</div>
                {signOpen.signatureDataUrl && <img src={signOpen.signatureDataUrl} style={{ height: 50, background: "#fff", border: `1px solid ${C.line}`, padding: 4 }} />}
                <div className="mt-3"><Btn kind="ghost" full onClick={() => setSignOpen(null)}>닫기</Btn></div>
              </div>
            ) : (
              <>
            <div className="mt-4">
              <Eyebrow>서명</Eyebrow>
              <div className="mt-1.5"><SignaturePad onChange={setSigData} /></div>
              <div style={{ fontSize: 11, color: C.sub, marginTop: 6, lineHeight: 1.5 }}>
                서명하면 위 내용을 확인했다는 의미로 관리자에게 전달돼요.
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 mt-4">
              <Btn kind="ghost" full disabled={signBusy} onClick={() => setSignOpen(null)}>나중에</Btn>
              <Btn full disabled={signBusy || !sigData} onClick={submitSign}>{signBusy ? "저장 중…" : "서명 완료"}</Btn>
            </div>
              </>
            )}
          </>
        )}
      </Modal>

      {/* 근로계약서 확인 · 서명 */}
      <Modal open={contractSignOpen} onClose={() => { if (contractSignBusy) return; setContractSignOpen(false); setContractDoneFileId(null); }}>
        {contractDoneFileId ? (
          <div className="flex flex-col items-center text-center" style={{ padding: "10px 0" }}>
            <div style={{ width: 64, height: 64, borderRadius: 999, background: ST.complete, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 14 }}>
              <Check size={32} color="#fff" strokeWidth={3} />
            </div>
            <div style={{ fontSize: 16.5, fontWeight: 900, color: C.text }}>근로계약서 서명이 완료됐습니다</div>
            <div style={{ fontSize: 12, color: C.sub, marginTop: 6, lineHeight: 1.6 }}>회사 도장까지 자동으로 찍힌 최종 PDF가<br />생성되어 저장됐어요.</div>
            <div className="w-full mt-5" onClick={() => triggerDownload(contractDoneFileId, `근로계약서_${myContractRequest?.workerName || ""}.pdf`, setToast)}>
              <Btn full><span className="flex items-center justify-center gap-1.5"><Download size={14} /> 내 계약서 PDF 다운로드</span></Btn>
            </div>
            <div style={{ fontSize: 10.5, color: C.sub, marginTop: 8, lineHeight: 1.5 }}>
              아이폰에서 파일만 열리고 저장이 안 되면, 화면 위의 공유 아이콘(⬆️)을 눌러 "파일에 저장"을 선택해 주세요.
            </div>
            <button onClick={() => { setContractSignOpen(false); setContractDoneFileId(null); }} className="mt-3" style={{ fontSize: 12.5, color: C.sub, fontWeight: 700 }}>닫기</button>
          </div>
        ) : myContractRequest && (
          <>
            <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>근로계약서 확인</div>
            <div style={{ fontSize: 12, color: C.sub, marginTop: 3, marginBottom: 10 }}>내용을 꼼꼼히 확인한 뒤 아래에 서명해 주세요.</div>
            <div style={{ maxHeight: 380, overflowY: "auto", border: `1px solid ${C.line}`, background: "#fff" }}>
              <div style={{ transform: "scale(0.62)", transformOrigin: "top left", width: "161%" }}
                dangerouslySetInnerHTML={{ __html: buildContractHtml({
                  companyName: data.settings.contractCompanyName || data.settings.companyName || "", companyRepName: data.settings.companyRepName || "", companyAddress: data.settings.companyAddress || "",
                  workerName: myContractRequest.workerName, workerAddress: myContractRequest.workerAddress, workerPhone: myContractRequest.workerPhone,
                  ssn: myContractRequest.ssn, hireDate: myContractRequest.contractStart,
                  contractStart: myContractRequest.contractStart, contractEnd: myContractRequest.contractEnd, siteName: myContractRequest.siteName,
                  workDaysLabel: myContractRequest.workDaysLabel, offDayLabel: myContractRequest.offDayLabel, hoursLabel: myContractRequest.hoursLabel, breakLabel: myContractRequest.breakLabel, netHoursLabel: myContractRequest.netHoursLabel,
                  wageItems: myContractRequest.wageItems, payDayLabel: myContractRequest.payDayLabel,
                  siteIsCustom: myContractRequest.siteIsCustom, jobDesc: myContractRequest.jobDesc, probationOn: myContractRequest.probationOn, probationMonths: myContractRequest.probationMonths, probationPayPercent: myContractRequest.probationPayPercent, probationEnd: myContractRequest.probationEnd,
                  signDateLabel: `${parseKey(today).getFullYear()}년 ${parseKey(today).getMonth() + 1}월 ${parseKey(today).getDate()}일`,
                  sig: contractSigData, seal: data.settings.companySealFileId ? photoUrl(data.settings.companySealFileId) : null,
                }) }} />
            </div>
            <div className="mt-4">
              <Eyebrow>여기에 서명해 주세요</Eyebrow>
              <div className="mt-1.5"><SignaturePad onChange={setContractSigData} /></div>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-4">
              <Btn kind="ghost" full disabled={contractSignBusy} onClick={() => setContractSignOpen(false)}>나중에</Btn>
              <Btn full disabled={contractSignBusy || !contractSigData} onClick={submitContractSign}>{contractSignBusy ? "저장 중…" : "서명 완료"}</Btn>
            </div>
          </>
        )}
      </Modal>

      {/* 체크리스트 작성 (일일·주간·월간) */}
      <Modal open={!!clTarget} onClose={() => !clBusy && setClTarget(null)}>
        {clTarget && (() => {
          const cs = sites.find((x) => x.id === clTarget.siteId);
          const items = cs ? (clTarget.period === "daily" ? clItems(cs, data, clTarget.period) : clItems(cs, data, clTarget.period, clTarget.group || "")) : [];
          const need = !!(cs && cs.checklist && cs.checklist.needPhoto);
          const ex = clRecOf(data, clTarget.siteId, clTarget.period, clTarget.key);
          const pick = (id, v) => setClAns((a) => ({ ...a, [id]: v }));
          const btn = (on, color) => ({ flex: 1, padding: "9px 0", fontSize: 13, fontWeight: 900, color: on ? "#fff" : C.sub, background: on ? color : C.tile, border: `1px solid ${on ? color : C.line}` });
          return (
            <>
              <div style={{ fontSize: 20, fontWeight: 900, color: C.text }}>{cs?.name} {clLabel(clTarget.period)}{clTarget.group ? ` (${clGLabel(clTarget.period, clTarget.group)})` : ""} 체크리스트</div>
              <div style={{ fontSize: 12, color: C.sub, marginTop: 4 }}>{clPeriodText(clTarget.period, clTarget.key)} · {worker.name}{ex ? " · 이미 제출함 (고치면 이전 내용은 기록으로 남아요)" : ""}</div>
              <div style={{ fontSize: 11.5, color: C.sub, marginTop: 6, lineHeight: 1.55 }}>모든 항목을 직접 골라 주세요. 제출할 때 현재 위치가 확인되며, 현장 안에서만 제출할 수 있어요.</div>
              <div className="flex flex-col gap-2 mt-3" style={{ maxHeight: "52vh", overflowY: "auto" }}>
                {items.map((it) => (
                  <div key={it.id} style={{ padding: "11px 12px", background: C.tileSoft }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: C.text, marginBottom: 8 }}>{it.text}</div>
                    <div className="flex gap-2">
                      <button onClick={() => pick(it.id, true)} style={btn(clAns[it.id] === true, ST.complete)}>했음</button>
                      <button onClick={() => pick(it.id, false)} style={btn(clAns[it.id] === false, "#B91C1C")}>못 했음</button>
                    </div>
                    {clAns[it.id] === false && (
                      <input value={clWhy[it.id] || ""} onChange={(e) => setClWhy((w) => ({ ...w, [it.id]: e.target.value }))} maxLength={120}
                        placeholder="못 한 이유를 적어 주세요" style={{ width: "100%", marginTop: 8, padding: "9px 10px", fontSize: 13, border: `1px solid ${C.line}`, background: C.tile, color: C.text }} />
                    )}
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 12 }}>
                <div style={{ fontSize: 12.5, fontWeight: 800, color: C.text }}>현장 사진 {need ? "(필수)" : "(선택)"}</div>
                <div className="flex gap-2 mt-2 flex-wrap">
                  {((ex && ex.photoIds) || []).map((id) => <img key={id} src={photoUrl(id)} alt="" style={{ width: 56, height: 56, objectFit: "cover" }} />)}
                  {clPrev.map((u, i) => <img key={i} src={u} alt="" style={{ width: 56, height: 56, objectFit: "cover" }} />)}
                  {clFiles.length < 5 && (
                    <label className="flex items-center justify-center" style={{ width: 56, height: 56, border: `1px dashed ${C.lineDark}`, color: C.sub, fontSize: 22 }}>
                      +<input type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={(e) => { clPickPhotos(e.target.files); e.target.value = ""; }} />
                    </label>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 mt-4">
                <Btn kind="ghost" full disabled={clBusy} onClick={() => setClTarget(null)}>나중에</Btn>
                <Btn full disabled={clBusy || items.length === 0} onClick={submitChecklist}>{clBusy ? "확인 중…" : "제출"}</Btn>
              </div>
            </>
          );
        })()}
      </Modal>

      {myChecklistSites.length > 0 && (
        <div className="w-full flex flex-col gap-1.5" style={{ maxWidth: 320, marginTop: 10 }}>
          {myChecklistSites.flatMap((s) => clOccs(s, data, today).map((oc) => {
            const { p, win, done } = oc;
            if (!done && win.state === "before") {
              return <div key={s.id + p + oc.g} className="w-full text-center" style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}`, padding: "10px 0", color: C.onDarkSub, fontSize: 12, fontWeight: 800 }}>
                <ClipboardList size={13} style={{ display: "inline", marginRight: 5 }} />{s.name} {oc.label}체크리스트 · {clMD(win.start)}부터 작성
              </div>;
            }
            const late = !done && win.state === "late", today0 = !done && win.state === "open" && win.daysLeft === 0 && p !== "daily";
            const tail = done ? " · 작성 완료 (수정하기)" : p === "daily" ? "" : late ? ` · 마감 지남(${clMD(win.due)}) — 지금 작성` : today0 ? " · 오늘 마감" : ` · ${clMD(win.due)}까지`;
            return (
              <button key={s.id + p + oc.g} onClick={() => openChecklist(s.id, p, oc.g)} className="w-full flex items-center justify-center gap-2"
                style={{ background: done ? C.bgSoft : late ? "#B91C1C" : today0 ? "#B9720A" : "#0369A1", border: done ? `1px solid ${C.lineDark}` : "none", padding: "12px 6px", color: done ? C.aqua : "#fff", fontSize: 13, fontWeight: 900 }}>
                <ClipboardList size={15} /> {s.name} {oc.label}체크리스트{tail}
              </button>
            );
          }))}
        </div>
      )}

      {/* 팀장 전용: 현장 공지 */}
      {worker?.isTeamLead && (
        <div className="w-full" style={{ maxWidth: 320, marginTop: 10 }}>
          <button onClick={() => { setLeadAttDate(todayKey0); setLeadAttOpen(true); }} className="w-full flex items-center justify-center gap-2"
            style={{ background: C.tile, border: `1px solid ${C.line}`, padding: "12px 0", color: C.text, fontSize: 13, fontWeight: 900, marginBottom: 8 }}>
            <Clock3 size={15} /> 우리 현장 출퇴근 확인 (팀장)
          </button>
          <button onClick={() => setLeadInvOpen(true)} className="w-full flex items-center justify-center gap-2"
            style={{ background: C.tile, border: `1px solid ${C.line}`, padding: "12px 0", color: C.text, fontSize: 13, fontWeight: 900, marginBottom: 8 }}>
            <Boxes size={15} /> 우리 현장 재고 관리 (팀장)
          </button>
          <button onClick={openLeadNotice} className="w-full flex items-center justify-center gap-2"
            style={{ background: C.amber, border: "none", padding: "12px 0", color: "#3D2600", fontSize: 13, fontWeight: 900 }}>
            <ShieldCheck size={15} /> 우리 현장 공지 작성 (팀장)
          </button>
          {myLeadNotices.length > 0 && (
            <div style={{ marginTop: 8 }}>
              {myLeadNotices.map((n) => {
                const live = n.active && today >= n.startDate && today <= n.endDate;
                return (
                  <button key={n.id} onClick={() => setMyNoticeViewer(n)} className="w-full flex items-center justify-between pressable" style={{ padding: "7px 2px", borderBottom: `1px solid ${C.lineDark}`, textAlign: "left" }}>
                    <div style={{ fontSize: 12, color: C.onDark, fontWeight: 700 }}>{n.title}</div>
                    <span style={{ fontSize: 10, fontWeight: 800, color: live ? "#fff" : C.onDarkSub, background: live ? C.blue : "transparent", padding: "2px 6px" }}>
                      {live ? "노출 중" : "종료"}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 팀장 전용: 우리 현장 출퇴근 확인(시간만) */}
      <Modal open={leadAttOpen} onClose={() => setLeadAttOpen(false)}>
        <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>우리 현장 출퇴근 확인</div>
        <div style={{ fontSize: 12, color: C.sub, marginTop: 3, marginBottom: 10 }}>
          {mySiteNames.join(", ") || "담당 현장"} · 시간만 표시돼요
        </div>
        <div className="flex items-center justify-between gap-2 mb-3" style={{ background: C.tileSoft, padding: "8px 10px" }}>
          <button onClick={() => setLeadAttDate(dKey(new Date(new Date(leadAttDate).getTime() - 86400000)))} className="pressable" style={{ padding: 4 }}>
            <ChevronLeft size={18} color={C.text} />
          </button>
          <div className="flex items-center gap-2" style={{ position: "relative" }}>
            <span style={{ fontSize: 14, fontWeight: 800, color: C.text, textDecoration: "underline", textDecorationStyle: "dotted", textUnderlineOffset: 3 }}>
              📅 {isLeadAttToday ? "오늘" : `${leadAttDate.slice(5).replace("-", "/")}`} <span style={{ color: C.sub, fontWeight: 700 }}>({WD[parseKey(leadAttDate).getDay()]})</span>
            </span>
            {/* 화면엔 안 보이지만 이 영역 위에 그대로 겹쳐서, 탭하면 휴대폰 기본 달력이 떠서 원하는 날짜로 한 번에 이동 가능 */}
            <input type="date" value={leadAttDate} max={todayKey0}
              onChange={(e) => e.target.value && setLeadAttDate(e.target.value)}
              style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }} />
            {!isLeadAttToday && (
              <button onClick={() => setLeadAttDate(todayKey0)} className="pressable" style={{ fontSize: 11, fontWeight: 800, color: C.aquaDeep, border: `1px solid ${C.aquaDeep}`, padding: "2px 7px" }}>오늘로</button>
            )}
          </div>
          <button onClick={() => setLeadAttDate(dKey(new Date(new Date(leadAttDate).getTime() + 86400000)))} disabled={isLeadAttToday} className="pressable" style={{ padding: 4, opacity: isLeadAttToday ? 0.3 : 1 }}>
            <ChevronRight size={18} color={C.text} />
          </button>
        </div>
        <div className="flex flex-col gap-1.5" style={{ maxHeight: 440, overflowY: "auto" }}>
          {myTeamRows.map(({ w, latest, status, statusLabel, siteName }) => (
            <div key={w.id} style={{ background: C.tileSoft, padding: "11px 13px" }}>
              <div className="flex items-center justify-between">
                <span style={{ fontSize: 14, fontWeight: 800, color: C.text }}>{w.name}</span>
                <span style={{
                  fontSize: 10.5, fontWeight: 900, padding: "2px 7px",
                  color: status === "none" ? "#fff" : status === "in" ? "#fff" : C.sub,
                  background: status === "none" ? C.red : status === "in" ? ST.complete : "transparent",
                  border: status === "out" ? `1px solid ${C.line}` : "none",
                }}>{statusLabel}</span>
              </div>
              <div style={{ fontSize: 12, color: C.sub, marginTop: 3, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>
                {latest ? (
                  <>출근 {tstr(latest.clockIn)}{latest.clockOut && ` · 퇴근 ${tstr(latest.clockOut)}`}{siteName ? ` · ${siteName}` : ""}</>
                ) : (isLeadAttToday ? "아직 출근 기록이 없어요" : "이날 출근 기록이 없어요")}
              </div>
            </div>
          ))}
          {myTeamRows.length === 0 && (
            <div style={{ fontSize: 13, color: C.sub, textAlign: "center", padding: "20px 0" }}>우리 현장에 배정된 다른 근무자가 없어요.</div>
          )}
        </div>
      </Modal>

      {/* 팀장 전용: 우리 현장 재고 관리 — 관리자와 같은 화면·기능을 그대로 쓰되, 본인 담당 현장으로만 제한 */}
      <Modal open={leadInvOpen} onClose={() => setLeadInvOpen(false)} title="우리 현장 재고 관리">
        {myLeaderSiteIds.length === 0 ? (
          <div style={{ fontSize: 13, color: C.sub, textAlign: "center", padding: "20px 0" }}>담당으로 지정된 현장이 없어요 — 관리자에게 문의해 주세요.</div>
        ) : (
          <InventoryAdminView data={data} update={update} setToast={setToast} siteIds={myLeaderSiteIds} readOnlyNaming who={worker ? { id: worker.id, name: worker.name } : null} />
        )}
      </Modal>

      {/* 내가 작성한 공지 확인 (읽기 전용) */}
      <Modal open={!!myNoticeViewer} onClose={() => setMyNoticeViewer(null)}>
        {myNoticeViewer && (
          <>
            <div className="flex items-center gap-1.5">
              <span style={{ fontSize: 9.5, fontWeight: 900, color: "#7A4E07", background: C.amber, padding: "2px 6px" }}>내가 작성함</span>
              {(myNoticeViewer.active && today >= myNoticeViewer.startDate && today <= myNoticeViewer.endDate) && (
                <span style={{ fontSize: 9.5, fontWeight: 800, color: "#fff", background: C.blue, padding: "2px 6px" }}>노출 중</span>
              )}
            </div>
            <div style={{ fontSize: 20, fontWeight: 900, color: C.text, marginTop: 10 }}>{myNoticeViewer.title}</div>
            {myNoticeViewer.message && <div style={{ fontSize: 14, color: C.text, marginTop: 10, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{myNoticeViewer.message}</div>}
            {myNoticeViewer.kind === "video" && myNoticeViewer.photoIds?.length > 0 && (
              <video src={photoUrl(myNoticeViewer.photoIds[0])} controls style={{ width: "100%", borderRadius: RADIUS_SM, marginTop: 12, background: "#000" }} />
            )}
            {myNoticeViewer.kind === "photo" && myNoticeViewer.photoIds?.length > 0 && (
              <div className="flex flex-col gap-2 mt-3">
                {myNoticeViewer.photoIds.map((pid) => <img key={pid} src={photoUrl(pid)} style={{ width: "100%", borderRadius: RADIUS_SM, display: "block" }} />)}
              </div>
            )}
            <div style={{ fontSize: 12.5, color: C.sub, marginTop: 14, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>
              노출 기간 {myNoticeViewer.startDate} ~ {myNoticeViewer.endDate}
            </div>
            <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4 }}>
              대상: {myNoticeViewer.audience === "custom"
                ? `${(myNoticeViewer.workerIds || []).length}명 지정 (${(myNoticeViewer.workerIds || []).map((id) => workers.find((w) => w.id === id)?.name).filter(Boolean).join("·")})`
                : `${myNoticeViewer.siteName || "소속 현장"} 근무자`}
            </div>

            {(() => {
              const targetIds = myNoticeViewer.audience === "custom" ? (myNoticeViewer.workerIds || [])
                : workers.filter((w) => (w.siteIds || (w.siteId ? [w.siteId] : [])).some((id) => (myNoticeViewer.siteIds || []).includes(id))).map((w) => w.id);
              const readBy = myNoticeViewer.readBy || [];
              const readIds = readBy.map((r) => r.workerId);
              const unread = workers.filter((w) => targetIds.includes(w.id) && !readIds.includes(w.id));
              return (
                <div className="mt-4" style={{ background: C.tileSoft, padding: 12 }}>
                  <Eyebrow>확인 현황 · {readBy.length}/{targetIds.length}명</Eyebrow>
                  {readBy.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {[...readBy].sort((a, b) => a.readAt.localeCompare(b.readAt)).map((r) => (
                        <span key={r.workerId} style={{ fontSize: 11, fontWeight: 700, color: "#3B6D11", background: "#EAF3DE", padding: "3px 8px" }}>
                          ✓ {r.workerName}
                        </span>
                      ))}
                    </div>
                  )}
                  {unread.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {unread.map((w) => (
                        <span key={w.id} style={{ fontSize: 11, fontWeight: 700, color: C.sub, background: C.tile, border: `1px solid ${C.line}`, padding: "3px 8px" }}>
                          {w.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="grid grid-cols-2 gap-2 mt-4">
              <Btn kind="ghost" full onClick={() => setMyNoticeViewer(null)}>닫기</Btn>
              <Btn full onClick={() => openEditLeadNotice(myNoticeViewer)}>수정하기</Btn>
            </div>
          </>
        )}
      </Modal>

      {/* 팀장 공지 작성/수정 모달 */}
      <Modal open={leadNoticeOpen} onClose={() => setLeadNoticeOpen(false)}>
        <div style={{ fontSize: 20, fontWeight: 900, color: C.text }}>{leadNoticeForm.id ? "우리 현장 공지 수정" : "우리 현장 공지 작성"}</div>
        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4, lineHeight: 1.5 }}>
          내가 팀장인 현장({mySiteNames.join("·") || "소속 현장"}) 안에서만 전달돼요. 관리자도 이 공지를 확인·수정할 수 있어요.
        </div>
        <div className="mt-4 flex flex-col gap-2.5">
          <Field label="제목">
            <input value={leadNoticeForm.title} onChange={(e) => setLeadNoticeForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="예: 내일 오전 안전점검 있습니다" style={inputStyle} />
          </Field>
          <Field label="내용 (선택)">
            <textarea value={leadNoticeForm.message} onChange={(e) => setLeadNoticeForm((f) => ({ ...f, message: e.target.value }))}
              rows={3} style={{ ...inputStyle, resize: "none" }} />
          </Field>

          <Field label="사진·영상 첨부 (선택)">
            <div className="grid grid-cols-2 gap-1.5 mb-2">
              {[["photo", "사진"], ["video", "동영상"]].map(([k, l]) => (
                <button key={k} onClick={() => setLeadNoticeForm((f) => ({ ...f, kind: f.kind === k ? "none" : k, files: [], previews: [], videoFile: null, videoPreview: "" }))}
                  style={{ padding: "8px 0", fontSize: 12, fontWeight: 800, background: leadNoticeForm.kind === k ? C.aquaDeep : C.tileSoft, color: leadNoticeForm.kind === k ? "#fff" : C.sub }}>{l}</button>
              ))}
            </div>
            {leadNoticeForm.kind === "photo" && (
              <div className="grid grid-cols-3 gap-2">
                {(leadNoticeForm.previews || []).map((src, i) => (
                  <div key={i} className="relative" style={{ aspectRatio: "1" }}>
                    <img src={src} style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: RADIUS_SM, display: "block" }} />
                    <button onClick={() => removeLeadNoticePhotoAt(i)} style={{ position: "absolute", top: 4, right: 4, background: "rgba(0,0,0,0.6)", borderRadius: 999, padding: 4 }}><X size={11} color="#fff" /></button>
                  </div>
                ))}
                {(leadNoticeForm.files || []).length < 6 && (
                  <label style={{ aspectRatio: "1", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", border: `1.5px dashed ${C.line}`, borderRadius: RADIUS_SM, cursor: "pointer", background: C.tileSoft }}>
                    <Camera size={18} color={C.sub} />
                    <div style={{ fontSize: 10.5, color: C.sub, fontWeight: 700, marginTop: 4 }}>선택</div>
                    <input type="file" accept="image/*" multiple style={{ display: "none" }} onChange={(e) => { pickLeadNoticeFiles(e.target.files); e.target.value = ""; }} />
                  </label>
                )}
              </div>
            )}
            {leadNoticeForm.kind === "video" && (
              leadNoticeForm.videoPreview ? (
                <div className="relative">
                  <video src={leadNoticeForm.videoPreview} controls style={{ width: "100%", borderRadius: RADIUS_SM, background: "#000" }} />
                  <button onClick={() => setLeadNoticeForm((f) => ({ ...f, videoFile: null, videoPreview: "" }))} style={{ position: "absolute", top: 8, right: 8, background: "rgba(0,0,0,0.6)", borderRadius: 999, padding: 6 }}><X size={14} color="#fff" /></button>
                </div>
              ) : (
                <label style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", border: `1.5px dashed ${C.line}`, borderRadius: RADIUS_SM, padding: "22px 0", cursor: "pointer", background: C.tileSoft }}>
                  <Camera size={20} color={C.sub} />
                  <div style={{ fontSize: 11.5, color: C.sub, fontWeight: 700, marginTop: 6 }}>눌러서 영상 선택 (최대 500MB)</div>
                  <input type="file" accept="video/*" style={{ display: "none" }} onChange={(e) => pickLeadNoticeVideo(e.target.files?.[0])} />
                </label>
              )
            )}
          </Field>

          <Field label="받는 대상">
            <div className="grid grid-cols-2 gap-1.5">
              {[["site", "현장 선택"], ["custom", "선택한 사람"]].map(([k, l]) => (
                <button key={k} onClick={() => setLeadNoticeForm((f) => ({ ...f, audience: k }))}
                  style={{ padding: "9px 0", fontSize: 12.5, fontWeight: 800, background: leadNoticeForm.audience === k ? C.aquaDeep : C.tileSoft, color: leadNoticeForm.audience === k ? "#fff" : C.sub }}>{l}</button>
              ))}
            </div>

            {leadNoticeForm.audience === "site" && (
              <div className="flex flex-wrap gap-1.5 mt-2.5">
                {myLeaderSiteIds.length === 0 && <div style={{ fontSize: 12.5, color: C.sub }}>팀장으로 임명된 현장이 없어요.</div>}
                {myLeaderSiteIds.map((id) => {
                  const site = sites.find((s) => s.id === id);
                  if (!site) return null;
                  const on = leadNoticeForm.siteIds.includes(id);
                  return (
                    <button key={id} onClick={() => setLeadNoticeForm((f) => ({
                      ...f, siteIds: on ? f.siteIds.filter((x) => x !== id) : [...f.siteIds, id],
                    }))}
                      style={{ padding: "7px 11px", fontSize: 12.5, fontWeight: 800, background: on ? C.aquaDeep : C.tileSoft, color: on ? "#fff" : C.sub }}>
                      {site.name}
                    </button>
                  );
                })}
              </div>
            )}

            {leadNoticeForm.audience === "custom" && (
              <div className="flex flex-col gap-1 mt-2.5" style={{ maxHeight: 180, overflowY: "auto" }}>
                {myTeamWorkers.length === 0 && <div style={{ fontSize: 12.5, color: C.sub }}>내 현장에 다른 근무자가 없어요.</div>}
                {myTeamWorkers.map((w) => {
                  const on = leadNoticeForm.workerIds.includes(w.id);
                  return (
                    <label key={w.id} className="flex items-center gap-2" style={{ padding: "7px 2px", cursor: "pointer" }}>
                      <input type="checkbox" checked={on} onChange={() => setLeadNoticeForm((f) => ({
                        ...f, workerIds: on ? f.workerIds.filter((x) => x !== w.id) : [...f.workerIds, w.id],
                      }))} />
                      <span style={{ fontSize: 13, color: C.text, fontWeight: 700 }}>{w.name}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </Field>

          <Field label="며칠간 보여줄지">
            <input type="number" min="1" value={leadNoticeForm.days} onChange={(e) => setLeadNoticeForm((f) => ({ ...f, days: e.target.value }))} style={inputStyle} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-2 mt-4">
          <Btn kind="ghost" full disabled={leadNoticeSaveBusy} onClick={() => setLeadNoticeOpen(false)}>취소</Btn>
          <Btn full disabled={leadNoticeSaveBusy} onClick={submitLeadNotice}>{leadNoticeSaveBusy ? "저장 중…" : leadNoticeForm.id ? "수정 저장" : "공지 보내기"}</Btn>
        </div>
      </Modal>

      {/* 현장 게시물 보기 · 현장 매뉴얼 */}
      {worker && (myVisibleReports.length > 0 || myManuals.length > 0) && (
        <div className="w-full grid grid-cols-2 gap-2" style={{ maxWidth: 320, marginTop: 8 }}>
          {myVisibleReports.length > 0 ? (
            <button onClick={() => setGalleryOpen(true)} className="flex items-center justify-center gap-1.5 relative"
              style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}`, padding: "12px 0", color: C.onDark, fontSize: 12.5, fontWeight: 800 }}>
              <ImageIcon size={14} /> 현장 게시물 ({myVisibleReports.length})
            </button>
          ) : <div />}
          {myManuals.length > 0 ? (
            <button onClick={() => setManualOpen(true)} className="flex items-center justify-center gap-1.5"
              style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}`, padding: "12px 0", color: C.onDark, fontSize: 12.5, fontWeight: 800 }}>
              <FileText size={14} /> 현장 매뉴얼 ({myManuals.length})
            </button>
          ) : <div />}
        </div>
      )}

      {/* 현장 게시물 갤러리 */}
      <Modal open={galleryOpen} onClose={() => setGalleryOpen(false)}>
        <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>현장 게시물</div>
        <div style={{ fontSize: 12, color: C.sub, marginTop: 3, marginBottom: 14 }}>
          내가 올린 것과 우리 현장 근무자·팀장이 올린 사진·영상을 볼 수 있어요.
        </div>
        {myVisibleReports.length === 0 ? (
          <div style={{ fontSize: 13, color: C.sub, padding: "20px 0", textAlign: "center" }}>아직 게시물이 없습니다.</div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {myVisibleReports.map((r) => (
              <div key={r.id} onClick={() => setGalleryViewer(r)} className="pressable" style={{ cursor: "pointer" }}>
                <div style={{ position: "relative", borderRadius: RADIUS_SM, overflow: "hidden", boxShadow: SHADOW_SM, aspectRatio: "1", background: "#000" }}>
                  {r.kind === "video" ? (
                    <>
                      <video src={photoUrl(photoIdsOf(r)[0])} muted style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                      <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.25)" }}>
                        <div style={{ width: 30, height: 30, borderRadius: 999, background: "rgba(0,0,0,0.55)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                          <div style={{ width: 0, height: 0, borderTop: "6px solid transparent", borderBottom: "6px solid transparent", borderLeft: "10px solid #fff", marginLeft: 2 }} />
                        </div>
                      </div>
                    </>
                  ) : r.kind === "text" ? (
                    <div style={{ width: "100%", height: "100%", background: C.tileSoft, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 10 }}>
                      <FileText size={22} color={C.sub} />
                      <div style={{ fontSize: 11, color: C.sub, marginTop: 6, textAlign: "center", lineHeight: 1.4, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical" }}>
                        {r.note || "내용"}
                      </div>
                    </div>
                  ) : (
                    <img src={photoUrl(photoIdsOf(r)[0])} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                  )}
                  {photoIdsOf(r).length > 1 && (
                    <span style={{ position: "absolute", bottom: 6, right: 6, fontSize: 9.5, fontWeight: 900, color: "#fff", background: "rgba(0,0,0,0.6)", padding: "1px 6px", whiteSpace: "nowrap" }}>
                      {photoIdsOf(r).length}장
                    </span>
                  )}
                  {r.authorRole === "leader" && (
                    <span style={{ position: "absolute", top: 6, left: 6, fontSize: 9, fontWeight: 900, color: "#7A4E07", background: C.amber, padding: "1px 5px" }}>팀장</span>
                  )}
                  {r.authorRole === "admin" && (
                    <span style={{ position: "absolute", top: 6, left: 6, fontSize: 9, fontWeight: 900, color: "#fff", background: C.aquaDeep, padding: "1px 5px", whiteSpace: "nowrap" }}>관리자</span>
                  )}
                </div>
                <div style={{ fontSize: 10.5, color: C.onDarkSub, marginTop: 3 }}>{r.workerId === worker.id ? "내가 올림" : r.workerName} · {r.date.slice(5)}{r.siteName ? ` · ${r.siteName}` : ""}</div>
              </div>
            ))}
          </div>
        )}
      </Modal>
      <Modal open={!!galleryViewer} onClose={() => setGalleryViewer(null)}>
        {galleryViewer && (
          <>
            {galleryViewer.kind === "video" ? (
              <div className="relative">
                <video src={photoUrl(photoIdsOf(galleryViewer)[0])} controls autoPlay style={{ width: "100%", borderRadius: RADIUS_SM, display: "block", background: "#000" }} />
                <a href={photoUrl(photoIdsOf(galleryViewer)[0])} download={`${galleryViewer.siteName}_${galleryViewer.date}_영상.mp4`}
                  className="flex items-center gap-1" style={{ position: "absolute", top: 8, right: 8, background: "rgba(0,0,0,0.6)", color: "#fff", fontSize: 11, fontWeight: 800, padding: "5px 9px", borderRadius: 6 }}>
                  <Download size={12} /> 다운로드
                </a>
              </div>
            ) : galleryViewer.kind === "text" ? null : (
              <div className="flex flex-col gap-2">
                {photoIdsOf(galleryViewer).map((pid, i) => (
                  <div key={pid} className="relative">
                    <img src={photoUrl(pid)} style={{ width: "100%", borderRadius: RADIUS_SM, display: "block" }} />
                    <a href={photoUrl(pid)} download={`${galleryViewer.siteName}_${galleryViewer.date}_${i + 1}.jpg`}
                      className="flex items-center gap-1" style={{ position: "absolute", top: 8, right: 8, background: "rgba(0,0,0,0.6)", color: "#fff", fontSize: 11, fontWeight: 800, padding: "5px 9px", borderRadius: 6 }}>
                      <Download size={12} /> 다운로드
                    </a>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center gap-2 mt-3">
              <span style={{ fontSize: 11, fontWeight: 800, color: C.sub }}>{galleryViewer.category}</span>
              {galleryViewer.authorRole === "leader" && <span style={{ fontSize: 10, fontWeight: 900, color: "#7A4E07", background: C.amber, padding: "1px 5px" }}>팀장</span>}
              {galleryViewer.authorRole === "admin" && <span style={{ fontSize: 10, fontWeight: 900, color: "#fff", background: C.aquaDeep, padding: "1px 5px", whiteSpace: "nowrap" }}>관리자</span>}
              <span style={{ fontSize: 12.5, color: C.sub, fontWeight: 700 }}>{galleryViewer.siteName} · {galleryViewer.workerName} · {galleryViewer.date}</span>
            </div>
            {galleryViewer.note && <div style={{ fontSize: 13, color: C.text, marginTop: 8, lineHeight: 1.6 }}>{galleryViewer.note}</div>}
          </>
        )}
      </Modal>

      {/* 현장 매뉴얼 */}
      <Modal open={manualOpen} onClose={() => setManualOpen(false)}>
        <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>현장 매뉴얼</div>
        <div style={{ fontSize: 12, color: C.sub, marginTop: 3, marginBottom: 14 }}>관리자가 등록한 우리 현장 매뉴얼이에요.</div>
        {myManuals.length === 0 ? (
          <div style={{ fontSize: 13, color: C.sub, padding: "20px 0", textAlign: "center" }}>등록된 매뉴얼이 없습니다.</div>
        ) : (
          <div className="flex flex-col gap-0.5" style={{ background: C.grout }}>
            {myManuals.map((m) => (
              <a key={m.id} href={photoUrl(m.fileId)} target="_blank" rel="noreferrer" className="pressable" style={{ display: "block" }}>
                <Tile style={{ padding: "13px 14px" }}>
                  <div className="flex items-center gap-2.5">
                    <FileText size={18} color={C.aquaDeep} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: C.text }}>{m.fileName}</div>
                      <div style={{ fontSize: 11, color: C.sub, marginTop: 2 }}>{m.siteName} · 열람/다운로드</div>
                    </div>
                  </div>
                </Tile>
              </a>
            ))}
          </div>
        )}
      </Modal>

      {/* 현장 사진 등록 · 용품 요청 */}
      <div className="w-full grid grid-cols-2 gap-2" style={{ maxWidth: 320, marginTop: 8 }}>
        <button onClick={openPhoto} className="flex items-center justify-center gap-1.5"
          style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}`, padding: "12px 0", color: C.onDark, fontSize: 12.5, fontWeight: 800 }}>
          <Camera size={14} /> 현장 사진 등록
        </button>
        <button onClick={openSupply} className="flex items-center justify-center gap-1.5"
          style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}`, padding: "12px 0", color: C.onDark, fontSize: 12.5, fontWeight: 800 }}>
          <Package size={14} /> 용품 요청
        </button>
      </div>
      {worker && <WorkerPushPrompt workerId={worker.id} setToast={setToast} />}
      {worker && <UmbrellaWorkerCards worker={worker} data={data} setToast={setToast} />}
      {worker && scanSiteIds.length > 0 && (
        <div className="w-full" style={{ maxWidth: 320, marginTop: 8 }}>
          <button onClick={() => setScanOpen(true)} className="w-full flex items-center justify-center gap-1.5"
            style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}`, padding: "12px 0", color: C.onDark, fontSize: 12.5, fontWeight: 800 }}>
            <Boxes size={14} /> 재고 스캔 (출고·입고)
          </button>
        </div>
      )}
      {scanOpen && worker && <StockScanScreen data={data} update={update} setToast={setToast} onClose={() => setScanOpen(false)} siteIds={scanSiteIds} who={{ id: worker.id, name: worker.name }} initialSiteId={worker.siteId} />}
      {worker && (
        <div className="w-full" style={{ maxWidth: 320, marginTop: 8 }}>
          <button onClick={() => setChatOpen(true)} className="w-full flex items-center justify-center gap-1.5 relative"
            style={{ background: C.bgSoft, border: `1px solid ${workerChat.unread > 0 ? C.aqua : C.lineDark}`, padding: "12px 0", color: C.onDark, fontSize: 12.5, fontWeight: 800 }}>
            <MessageCircle size={14} /> 관리자와 채팅
            {workerChat.unread > 0 && (
              <span style={{ minWidth: 18, height: 18, borderRadius: 999, background: C.red, color: "#fff", fontSize: 10.5, fontWeight: 900, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "0 5px", marginLeft: 4 }}>{workerChat.unread > 99 ? "99+" : workerChat.unread}</span>
            )}
          </button>
        </div>
      )}
      {chatOpen && worker && <ChatRoom role="worker" workerId={worker.id} workerName={worker.name} onBack={() => { setChatOpen(false); workerChat.reload(); }} setToast={setToast} />}
      {pendingRecvGroups.length > 0 && (
        <div className="w-full" style={{ maxWidth: 320, marginTop: 8 }}>
          <button onClick={() => setSupplyHistoryOpen(true)} className="w-full flex items-center justify-center gap-1.5"
            style={{ background: C.aqua, border: `1px solid ${C.aqua}`, padding: "13px 0", color: C.bg, fontSize: 13.5, fontWeight: 900 }}>
            <Package size={15} /> 📦 전달된 용품 {pendingRecvGroups.reduce((n, g) => n + g.length, 0)}건 — 수령 확인하기
          </button>
        </div>
      )}
      {mySupplyRequests.length > 0 && (
        <div className="w-full" style={{ maxWidth: 320, marginTop: 8 }}>
          <button onClick={() => setSupplyHistoryOpen(true)} className="w-full flex items-center justify-center gap-1.5"
            style={{ background: "transparent", border: `1px solid ${C.lineDark}`, padding: "10px 0", color: C.onDarkSub, fontSize: 12, fontWeight: 800 }}>
            <ClipboardList size={13} /> {myLeaderSiteIds.length > 0 ? "우리 현장 용품 요청 내역" : "내 용품 요청 내역"} ({mySupplyRequests.length})
          </button>
        </div>
      )}

      {/* 용품 요청 내역 — 요청한 사람 본인, 그리고 해당 현장 팀장이 요청·전달완료 시각을 확인할 수 있음 */}
      <Modal open={supplyHistoryOpen} onClose={() => setSupplyHistoryOpen(false)}>
        <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>{myLeaderSiteIds.length > 0 ? "우리 현장 용품 요청 내역" : "내 용품 요청 내역"}</div>
        <div className="mt-3 flex flex-col gap-2" style={{ maxHeight: 460, overflowY: "auto" }}>
          {pendingRecvGroups.length > 1 && (
            <div style={{ border: `2px solid ${C.aquaDeep}`, padding: "11px 13px", background: C.tile }}>
              <div style={{ fontSize: 13, fontWeight: 900, color: C.aquaDeep }}>📦 전달된 용품 {pendingRecvGroups.reduce((n, g) => n + g.length, 0)}건을 한 번에</div>
              <div style={{ fontSize: 11, color: C.sub, marginTop: 2 }}>아래 묶음 전부 받았다면 한 번에 수령 확인할 수 있어요. 빠진 게 있으면 아래에서 묶음별로 체크해 주세요.</div>
              <div className="mt-2.5"><Btn full disabled={recvBusy} onClick={() => {
                const all = pendingRecvGroups.flat();
                if (window.confirm(`전달된 용품 ${all.length}건을 전부 받았다고 확인할까요?`)) confirmReceive(all, true);
              }}>{recvBusy ? "처리 중…" : `전부 한 번에 받았어요 (${pendingRecvGroups.reduce((n, g) => n + g.length, 0)}건)`}</Btn></div>
            </div>
          )}
          {pendingRecvGroups.map((group) => (
            <div key={group[0].id} style={{ border: `2px solid ${C.aquaDeep}`, padding: "11px 13px", background: C.tile }}>
              <div style={{ fontSize: 13, fontWeight: 900, color: C.aquaDeep }}>📦 용품이 전달됐어요 — 받은 품목을 체크해 주세요</div>
              <div style={{ fontSize: 11, color: C.sub, marginTop: 2 }}>{group[0].siteName} · {dtStr(supplyTimes(group[0]).deliveredAt)} 전달</div>
              <div className="flex flex-col gap-1.5 mt-2">
                {group.map((r) => (
                  <label key={r.id} className="flex items-center gap-2" style={{ fontSize: 14, fontWeight: 800, color: C.text }}>
                    <input type="checkbox" checked={!!recvChecks[r.id]} onChange={(e) => setRecvChecks((c) => ({ ...c, [r.id]: e.target.checked }))} style={{ width: 20, height: 20 }} />
                    <span>{r.itemName} <span style={{ color: C.coral }}>×{r.qty}{unitOf(r.unit)}</span></span>
                  </label>
                ))}
              </div>
              <div className="mt-2.5"><Btn full disabled={recvBusy} onClick={() => confirmReceive(group, true)}>{recvBusy ? "처리 중…" : "전부 받았어요"}</Btn></div>
              <div className="mt-1.5"><Btn full small kind="ghost" disabled={recvBusy} onClick={() => confirmReceive(group)}>체크한 것만 받았어요 (나머지는 미수령)</Btn></div>
            </div>
          ))}
          {mySupplyRequests.map((r) => (
            <Tile key={r.id} style={{ padding: "11px 13px" }}>
              <div className="flex items-start justify-between gap-2">
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: C.text }}>{r.itemName} <span style={{ color: C.coral }}>×{r.qty}{unitOf(r.unit)}</span></div>
                  <div style={{ fontSize: 11.5, color: C.sub, marginTop: 3 }}>
                    {r.siteName}{r.workerId !== worker.id ? ` · ${r.workerName}` : ""}
                  </div>
                  <div style={{ fontSize: 11.5, color: C.sub, marginTop: 3, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>
                    {dKey(new Date(r.createdAt))} {tstr(r.createdAt)} 요청
                  </div>
                  {supplyTimes(r).approvedAt && r.status !== "declined" && (
                    <div style={{ fontSize: 11.5, color: C.blue, marginTop: 2, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>{dtStr(supplyTimes(r).approvedAt)} 승인</div>
                  )}
                  {r.status === "delivered" && supplyTimes(r).deliveredAt && (
                    <div style={{ fontSize: 11.5, color: C.aquaDeep, marginTop: 2, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>
                      {dtStr(supplyTimes(r).deliveredAt)} 전달완료
                    </div>
                  )}
                  {r.receiveStatus === "ok" && <div style={{ fontSize: 11.5, color: C.aquaDeep, marginTop: 2, fontWeight: 800, fontFamily: MONO }}>✓ {dtStr(r.receivedAt)} 수령 확인</div>}
                  {r.receiveStatus === "missing" && <div style={{ fontSize: 11.5, color: C.red, marginTop: 2, fontWeight: 800, fontFamily: MONO }}>⚠ {dtStr(r.receivedAt)} 미수령/불일치</div>}
                  {r.note && <div style={{ fontSize: 11.5, color: C.sub, marginTop: 3 }}>{r.note}</div>}
                </div>
                {supplyStatusBadge(r.status)}
              </div>
            </Tile>
          ))}
          {mySupplyRequests.length === 0 && (
            <div style={{ fontSize: 13, color: C.sub, textAlign: "center", padding: "20px 0" }}>요청 내역이 없어요.</div>
          )}
        </div>
        <div className="mt-4">
          <Btn full kind="ghost" onClick={() => setSupplyHistoryOpen(false)}>닫기</Btn>
        </div>
      </Modal>

      {/* 현장 사진 등록 작성 */}
      <Modal open={photoOpen} onClose={() => !photoBusy && setPhotoOpen(false)}>
        <div style={{ fontSize: 20, fontWeight: 900, color: C.text }}>현장 {photoForm.kind === "video" ? "영상" : photoForm.kind === "text" ? "기록" : "사진"} 등록</div>
        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4, lineHeight: 1.5 }}>
          시설 훼손, 작업 전후 등을 기록으로 남기면 관리자가 현장·날짜별로 확인할 수 있어요.
        </div>
        <div className="mt-4 flex flex-col gap-2.5">
          <Field label="유형">
            <div className="grid grid-cols-3 gap-1.5">
              {[["photo", "사진", Camera], ["video", "동영상", ImageIcon], ["text", "글 작성", FileText]].map(([k, l, Icon]) => (
                <button key={k} onClick={() => setPhotoForm((f) => ({ ...f, kind: k, file: null, preview: "", files: [], previews: [] }))}
                  className="flex items-center justify-center gap-1.5"
                  style={{ padding: "9px 0", fontSize: 12.5, fontWeight: 800, background: photoForm.kind === k ? C.aquaDeep : C.tileSoft, color: photoForm.kind === k ? "#fff" : C.sub }}>
                  <Icon size={13} />{l}
                </button>
              ))}
            </div>
          </Field>
          {myWorkerSiteIds2.length > 1 && (
            <Field label="현장">
              <select value={photoForm.siteId} onChange={(e) => setPhotoForm((f) => ({ ...f, siteId: e.target.value }))} style={inputStyle}>
                {myWorkerSiteIds2.map((id) => sites.find((s) => s.id === id)).filter(Boolean).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="구분">
            <div className="grid grid-cols-2 gap-1.5">
              {["작업 전", "작업 후", "시설 훼손", "기타"].map((c) => (
                <button key={c} onClick={() => setPhotoForm((f) => ({ ...f, category: c }))}
                  style={{ padding: "9px 0", fontSize: 12.5, fontWeight: 800, background: photoForm.category === c ? C.aquaDeep : C.tileSoft, color: photoForm.category === c ? "#fff" : C.sub }}>{c}</button>
              ))}
            </div>
          </Field>
          {photoForm.kind !== "text" && (
            <Field label={photoForm.kind === "video" ? "동영상" : `사진 (여러 장 가능, 최대 10장)${photoForm.files.length ? ` · ${photoForm.files.length}장 선택됨` : ""}`}>
              {photoForm.kind === "video" ? (
                photoForm.preview ? (
                  <div className="relative">
                    <video src={photoForm.preview} controls style={{ width: "100%", borderRadius: RADIUS_SM, display: "block", background: "#000" }} />
                    <button onClick={() => setPhotoForm((f) => ({ ...f, file: null, preview: "" }))}
                      style={{ position: "absolute", top: 8, right: 8, background: "rgba(0,0,0,0.6)", borderRadius: 999, padding: 6 }}>
                      <X size={14} color="#fff" />
                    </button>
                  </div>
                ) : (
                  <label style={{
                    display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                    border: `1.5px dashed ${C.line}`, borderRadius: RADIUS_SM, padding: "28px 0", cursor: "pointer", background: C.tileSoft,
                  }}>
                    <Camera size={22} color={C.sub} />
                    <div style={{ fontSize: 12.5, color: C.sub, fontWeight: 700, marginTop: 8 }}>눌러서 영상 촬영 또는 선택</div>
                    <input type="file" accept="video/*" style={{ display: "none" }}
                      onChange={(e) => pickPhotoFiles(e.target.files)} />
                  </label>
                )
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {photoForm.previews.map((src, i) => (
                    <div key={i} className="relative" style={{ aspectRatio: "1" }}>
                      <img src={src} style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: RADIUS_SM, display: "block" }} />
                      <button onClick={() => removePhotoAt(i)}
                        style={{ position: "absolute", top: 4, right: 4, background: "rgba(0,0,0,0.6)", borderRadius: 999, padding: 4 }}>
                        <X size={11} color="#fff" />
                      </button>
                    </div>
                  ))}
                  {photoForm.files.length < 10 && (
                    <label style={{
                      aspectRatio: "1", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                      border: `1.5px dashed ${C.line}`, borderRadius: RADIUS_SM, cursor: "pointer", background: C.tileSoft,
                    }}>
                      <Camera size={18} color={C.sub} />
                      <div style={{ fontSize: 10.5, color: C.sub, fontWeight: 700, marginTop: 4 }}>{photoForm.files.length > 0 ? "추가" : "촬영/선택"}</div>
                      <input type="file" accept="image/*" multiple style={{ display: "none" }}
                        onChange={(e) => { pickPhotoFiles(e.target.files); e.target.value = ""; }} />
                    </label>
                  )}
                </div>
              )}
              {photoForm.kind === "video" && (
                <div style={{ fontSize: 11.5, color: C.amber, marginTop: 6, lineHeight: 1.5 }}>
                  가능하면 30초 이내로 짧게 촬영해 주세요. 길게 찍으면 업로드가 오래 걸릴 수 있어요 (최대 500MB).
                </div>
              )}
            </Field>
          )}
          <Field label={photoForm.kind === "text" ? "내용" : "메모 (선택)"}>
            <textarea value={photoForm.note} onChange={(e) => setPhotoForm((f) => ({ ...f, note: e.target.value }))}
              placeholder="예: 3층 창틀 파손 확인" rows={photoForm.kind === "text" ? 5 : 2} style={{ ...inputStyle, resize: "none" }} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-2 mt-4">
          <Btn kind="ghost" full disabled={photoBusy} onClick={() => setPhotoOpen(false)}>취소</Btn>
          <Btn full disabled={photoBusy} onClick={submitPhoto}>{photoBusy ? "업로드 중…" : "등록하기"}</Btn>
        </div>
      </Modal>

      {/* 용품 요청 작성 */}
      <Modal open={supplyOpen} onClose={() => setSupplyOpen(false)}>
        <div style={{ fontSize: 20, fontWeight: 900, color: C.text }}>근무 용품 요청</div>
        <div style={{ fontSize: 12, color: C.sub, marginTop: 4 }}>한 번에 여러 종류를 같이 요청할 수 있어요.</div>
        <div className="mt-4 flex flex-col gap-2.5">
          {sites.length > 1 && (
            <Field label="현장">
              <select value={supplyForm.siteId} onChange={(e) => setSupplyForm((f) => ({ ...f, siteId: e.target.value }))} style={inputStyle}>
                {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
          )}
          <div>
            <Eyebrow>품목</Eyebrow>
            <div className="flex flex-col gap-2 mt-2">
              {supplyForm.items.map((it, i) => (
                <div key={i} className="flex items-center gap-2" style={{ flexWrap: "wrap" }}>
                  <div style={{ flex: 2, minWidth: 0, position: "relative" }}>
                    <input value={it.itemName} onFocus={() => setSugRow(i)} onBlur={() => setTimeout(() => setSugRow((r) => (r === i ? -1 : r)), 150)} onChange={(e) => {
                      const next = [...supplyForm.items]; next[i] = { ...it, itemName: e.target.value };
                      setSupplyForm((f) => ({ ...f, items: next }));
                    }} placeholder="예: 고무장갑, 세제, 대걸레" style={{ ...inputStyle, width: "100%" }} />
                    {sugRow === i && suggestFor(it.itemName).length > 0 && (
                      <div style={{ position: "absolute", left: 0, right: 0, top: "100%", zIndex: 30, background: C.tile, border: `1px solid ${C.line}`, boxShadow: "0 6px 16px rgba(0,0,0,.18)", maxHeight: 220, overflowY: "auto" }}>
                        <div style={{ fontSize: 10.5, color: C.sub, padding: "5px 10px 2px" }}>이전에 쓴 이름 — 눌러서 고르세요</div>
                        {suggestFor(it.itemName).map((sg) => (
                          <button key={sg.name} type="button"
                            onPointerDown={(e) => {
                              e.preventDefault();
                              const next = [...supplyForm.items]; next[i] = { ...it, itemName: sg.name, ...(sg.unit ? { unit: sg.unit } : {}) };
                              setSupplyForm((f) => ({ ...f, items: next }));
                              setSugRow(-1);
                            }}
                            style={{ display: "block", width: "100%", textAlign: "left", padding: "9px 10px", fontSize: 13.5, fontWeight: 700, color: C.text, borderTop: `1px solid ${C.line}` }}>
                            {sg.name}{sg.unit ? <span style={{ color: C.sub, fontWeight: 600, fontSize: 11.5 }}> · {sg.unit}</span> : null}{sg.inv ? <span style={{ color: C.aquaDeep, fontWeight: 800, fontSize: 10.5 }}> · 우리 현장 재고</span> : null}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <input type="number" min="1" value={it.qty} onChange={(e) => {
                    const next = [...supplyForm.items]; next[i] = { ...it, qty: e.target.value };
                    setSupplyForm((f) => ({ ...f, items: next }));
                  }} style={{ ...inputStyle, flex: 1 }} />
                  <UnitPicker value={it.unit} onChange={(u) => {
                    const next = [...supplyForm.items]; next[i] = { ...it, unit: u };
                    setSupplyForm((f) => ({ ...f, items: next }));
                  }} style={{ width: 84, flex: "0 0 84px" }} />
                  {supplyForm.items.length > 1 && (
                    <button onClick={() => setSupplyForm((f) => ({ ...f, items: f.items.filter((_, idx) => idx !== i) }))}>
                      <X size={16} color={C.sub} />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <button onClick={() => setSupplyForm((f) => ({ ...f, items: [...f.items, { itemName: "", qty: "1", unit: "개" }] }))}
              className="flex items-center gap-1 mt-2" style={{ fontSize: 12, fontWeight: 800, color: C.aquaDeep }}>
              <Plus size={13} /> 품목 추가
            </button>
          </div>
          <Field label="메모 (선택 · 전체 공통)">
            <textarea value={supplyForm.note} onChange={(e) => setSupplyForm((f) => ({ ...f, note: e.target.value }))}
              placeholder="예: 빨리 필요해요" rows={2} style={{ ...inputStyle, resize: "none" }} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-2 mt-4">
          <Btn kind="ghost" full onClick={() => setSupplyOpen(false)}>취소</Btn>
          <Btn full onClick={submitSupply}>요청 보내기</Btn>
        </div>
      </Modal>

      {/* 양도 요청 작성 */}
      <Modal open={xferOpen} onClose={() => setXferOpen(false)}>
        <div style={{ fontSize: 20, fontWeight: 900, color: C.text }}>근무 양도 요청</div>
        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4, lineHeight: 1.5 }}>
          선택한 날짜의 근무를 다른 사람에게 대신 부탁해요. 관리자가 확인하고 승인하면 반영돼요.
        </div>
        <div className="mt-4 flex flex-col gap-2.5">
          <Field label="날짜">
            <input type="date" value={xferForm.date} onChange={(e) => setXferForm((f) => ({ ...f, date: e.target.value }))} style={inputStyle} />
          </Field>
          <Field label="현장">
            <select value={xferForm.siteId} onChange={(e) => setXferForm((f) => ({ ...f, siteId: e.target.value }))} style={inputStyle}>
              {sites.length === 0 && <option value="">등록된 현장이 없습니다</option>}
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="대신 근무할 사람 (여러 명 가능)">
            <div className="flex flex-col gap-2">
              {xferForm.names.map((name, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input type="text" value={name}
                    onChange={(e) => {
                      const next = [...xferForm.names]; next[i] = e.target.value;
                      setXferForm((f) => ({ ...f, names: next }));
                    }}
                    placeholder="이름 (예: 김관리자)" style={inputStyle} />
                  {xferForm.names.length > 1 && (
                    <button onClick={() => setXferForm((f) => ({ ...f, names: f.names.filter((_, idx) => idx !== i) }))}>
                      <X size={16} color={C.sub} />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <button onClick={() => setXferForm((f) => ({ ...f, names: [...f.names, ""] }))}
              className="flex items-center gap-1 mt-2" style={{ fontSize: 12, fontWeight: 800, color: C.aquaDeep }}>
              <Plus size={13} /> 대신할 사람 추가
            </button>
            <div style={{ fontSize: 11.5, color: C.sub, marginTop: 8, lineHeight: 1.5 }}>
              예: 2시간 근무를 1시간씩 두 명이 나눠서 대신할 경우, 이름을 두 명 다 추가해 주세요. 각각 별도 요청으로 접수되고, 관리자가 "양도" 탭에서 확인 후 승인 처리해요.
            </div>
          </Field>
          <Field label="메시지 (선택)">
            <textarea value={xferForm.message} onChange={(e) => setXferForm((f) => ({ ...f, message: e.target.value }))}
              placeholder="예: 그날 병원 예약이 있어서 부탁드려요" rows={2} style={{ ...inputStyle, resize: "none" }} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-2 mt-4">
          <Btn kind="ghost" full onClick={() => setXferOpen(false)}>취소</Btn>
          <Btn full onClick={submitXfer}>요청 보내기</Btn>
        </div>
      </Modal>

      {/* 공지사항 */}
      <Modal open={!!noticeShown} onClose={dismissNotice}>
        {noticeShown && (
          <>
            <div className="flex items-center gap-2" style={{ color: C.blue, fontSize: 11.5, fontWeight: 800 }}>
              <Bell size={13} /> 공지사항 · {noticeShown.createdByName || "관리자"}
            </div>
            <div style={{ marginTop: 8 }}><NoticeSiteTag n={noticeShown} data={data} /></div>
            <div style={{ fontSize: 20, fontWeight: 900, color: C.text, marginTop: 8, lineHeight: 1.35 }}>{noticeShown.title}</div>
            {noticeShown.message && (
              <div style={{ fontSize: 14, color: C.sub, marginTop: 10, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{noticeShown.message}</div>
            )}
            {noticeShown.kind === "video" && noticeShown.photoIds?.length > 0 && (
              <video src={photoUrl(noticeShown.photoIds[0])} controls style={{ width: "100%", borderRadius: RADIUS_SM, marginTop: 12, background: "#000" }} />
            )}
            {noticeShown.kind === "photo" && noticeShown.photoIds?.length > 0 && (
              <div className="flex flex-col gap-2 mt-3">
                {noticeShown.photoIds.map((pid) => <img key={pid} src={photoUrl(pid)} style={{ width: "100%", borderRadius: RADIUS_SM, display: "block" }} />)}
              </div>
            )}
            <div className="mt-5">
              <Btn full onClick={dismissNotice}>확인했어요{noticeQueue.length > 0 ? ` (다음 공지 ${noticeQueue.length}건)` : ""}</Btn>
            </div>
          </>
        )}
      </Modal>

      {/* 공지사항 목록 (언제든 다시 보기) */}
      <Modal open={noticeListOpen} onClose={() => setNoticeListOpen(false)}>
        <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>공지사항</div>
        <div style={{ fontSize: 12, color: C.sub, marginTop: 3, marginBottom: 10 }}>
          {noticeMonthFilter ? `${ymLabel(noticeMonthFilter)}에 온 공지예요.` : "지금 나에게 해당되는 공지예요."}
        </div>
        {myNoticeMonths.length > 0 && (
          <div className="flex gap-1.5 mb-3" style={{ overflowX: "auto" }}>
            <button onClick={() => setNoticeMonthFilter(null)}
              style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 800, padding: "5px 10px", background: noticeMonthFilter === null ? C.aquaDeep : C.tileSoft, color: noticeMonthFilter === null ? "#fff" : C.sub }}>
              지금 것만
            </button>
            {myNoticeMonths.map((ym) => (
              <button key={ym} onClick={() => setNoticeMonthFilter(ym)}
                style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 800, padding: "5px 10px", background: noticeMonthFilter === ym ? C.aquaDeep : C.tileSoft, color: noticeMonthFilter === ym ? "#fff" : C.sub }}>
                {ymLabel(ym)}
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-col gap-0.5" style={{ background: C.grout, maxHeight: 380, overflowY: "auto" }}>
          {(noticeMonthFilter ? myAllNotices.filter((n) => n.createdAt.slice(0, 7) === noticeMonthFilter) : myActiveNotices).map((n) => (
            <Tile key={n.id} onClick={() => { setNoticeListOpen(false); setNoticeReadViewer(n); }} style={{ padding: "12px 14px" }}>
              <div style={{ marginBottom: 4 }}><NoticeSiteTag n={n} data={data} /></div>
              <div style={{ fontSize: 14, fontWeight: 800, color: C.text }}>{n.title}</div>
              <div style={{ fontSize: 11.5, color: C.sub, marginTop: 3 }}>{n.createdByName || "관리자"} · {n.createdAt.slice(0, 10)}</div>
            </Tile>
          ))}
          {(noticeMonthFilter ? myAllNotices.filter((n) => n.createdAt.slice(0, 7) === noticeMonthFilter) : myActiveNotices).length === 0 && (
            <Tile><div style={{ fontSize: 13, color: C.sub, textAlign: "center", padding: "10px 0" }}>{noticeMonthFilter ? "이 달엔 온 공지가 없어요." : "지금 해당되는 공지가 없어요."}</div></Tile>
          )}
        </div>
      </Modal>

      {/* 공지사항 상세 (다시 보기용) */}
      <Modal open={!!noticeReadViewer} onClose={() => setNoticeReadViewer(null)}>
        {noticeReadViewer && (
          <>
            <div className="flex items-center gap-2" style={{ color: C.blue, fontSize: 11.5, fontWeight: 800 }}>
              <Bell size={13} /> 공지사항 · {noticeReadViewer.createdByName || "관리자"}
            </div>
            <div style={{ marginTop: 8 }}><NoticeSiteTag n={noticeReadViewer} data={data} /></div>
            <div style={{ fontSize: 20, fontWeight: 900, color: C.text, marginTop: 8, lineHeight: 1.35 }}>{noticeReadViewer.title}</div>
            {noticeReadViewer.message && (
              <div style={{ fontSize: 14, color: C.sub, marginTop: 10, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{noticeReadViewer.message}</div>
            )}
            {noticeReadViewer.kind === "video" && noticeReadViewer.photoIds?.length > 0 && (
              <video src={photoUrl(noticeReadViewer.photoIds[0])} controls style={{ width: "100%", borderRadius: RADIUS_SM, marginTop: 12, background: "#000" }} />
            )}
            {noticeReadViewer.kind === "photo" && noticeReadViewer.photoIds?.length > 0 && (
              <div className="flex flex-col gap-2 mt-3">
                {noticeReadViewer.photoIds.map((pid) => <img key={pid} src={photoUrl(pid)} style={{ width: "100%", borderRadius: RADIUS_SM, display: "block" }} />)}
              </div>
            )}
            <div style={{ fontSize: 11.5, color: C.sub, marginTop: 14, fontFamily: MONO }}>
              노출 기간 {noticeReadViewer.startDate} ~ {noticeReadViewer.endDate}
            </div>
            <div className="mt-5">
              {(noticeReadViewer.readBy || []).some((r) => r.workerId === worker.id) ? (
                <div className="flex items-center justify-center gap-1.5" style={{ padding: "13px 0", background: "#EAF3DE", color: "#3B6D11", fontSize: 14, fontWeight: 800 }}>
                  <Check size={16} strokeWidth={3} /> 확인 완료
                </div>
              ) : (
                <Btn full onClick={() => { markNoticeRead(noticeReadViewer.id); setNoticeReadViewer(null); }}>확인</Btn>
              )}
            </div>
          </>
        )}
      </Modal>

      {/* 재확인 팝업 */}
      <Modal open={!!confirm} onClose={() => setConfirm(null)}>
        <div style={{ fontSize: 22, fontWeight: 900, color: C.text, lineHeight: 1.35 }}>
          {confirm === "in" ? "출근 처리 하시겠습니까?" : "퇴근 처리 하시겠습니까?"}
        </div>

        {/* 현장 확인 배너 */}
        <div className="mt-4 flex items-start gap-2.5" style={{
          padding: "12px 13px",
          background: chk.state === "inside" ? "#FBF0DC" : chk.state === "loading" ? C.tileSoft : chk.state === "nogeo" ? C.tileSoft : "#FFF4E0",
          border: `1px solid ${chk.state === "inside" ? C.aquaDeep : chk.state === "outside" || chk.state === "fail" ? C.amber : C.line}`,
        }}>
          {chk.state === "loading" && <Loader2 size={17} className="animate-spin" color={C.sub} style={{ flexShrink: 0, marginTop: 1 }} />}
          {chk.state === "inside" && <Crosshair size={17} color={C.aquaDeep} style={{ flexShrink: 0, marginTop: 1 }} />}
          {(chk.state === "outside" || chk.state === "fail") && <ShieldAlert size={17} color={C.amber} style={{ flexShrink: 0, marginTop: 1 }} />}
          {(chk.state === "nogeo" || chk.state === "outdone") && <MapPin size={17} color={C.sub} style={{ flexShrink: 0, marginTop: 1 }} />}
          <div style={{ minWidth: 0 }}>
            {chk.state === "loading" && <div style={{ fontSize: 13.5, fontWeight: 700, color: C.sub }}>현장 위치를 확인하고 있습니다…</div>}
            {chk.state === "inside" && (
              <>
                <div style={{ fontSize: 14.5, fontWeight: 800, color: C.text }}>{chk.site.name} 현장 안</div>
                <div style={{ fontSize: 13.5, color: C.sub, marginTop: 2, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>중심에서 {dist(chk.d)} · 허용 반경 {chk.site.radius}m</div>
              </>
            )}
            {chk.state === "outside" && (
              <>
                <div style={{ fontSize: 14.5, fontWeight: 800, color: C.text }}>현장에서 벗어나 있습니다</div>
                <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3, lineHeight: 1.55 }}>
                  가장 가까운 {chk.site.name}까지 {dist(chk.d)}. 현장에 도착한 뒤 다시 눌러주세요.
                </div>
              </>
            )}
            {chk.state === "fail" && (
              <>
                <div style={{ fontSize: 14.5, fontWeight: 800, color: C.text }}>위치를 확인할 수 없습니다</div>
                <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3, lineHeight: 1.55 }}>
                  {confirm === "in"
                    ? "휴대폰 위치 권한을 켜고 실외에서 다시 시도해 주세요. 계속 안 되면 관리자에게 알려주세요."
                    : "위치 없이 퇴근 시각만 기록됩니다."}
                </div>
              </>
            )}
            {chk.state === "nogeo" && (
              <div style={{ fontSize: 12.5, color: C.sub, lineHeight: 1.55 }}>
                현장 좌표가 아직 등록되지 않아 위치 확인 없이 기록됩니다.
              </div>
            )}
            {chk.state === "outdone" && (
              <div style={{ fontSize: 14, color: C.sub, lineHeight: 1.55, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>
                {chk.d == null ? "현장 좌표 없음" : `${chk.site.name}에서 ${dist(chk.d)}`}
                {chk.outside && <span style={{ color: ST.outside, fontWeight: 800 }}> · 현장 밖 퇴근으로 표시됩니다</span>}
              </div>
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-col gap-0.5" style={{ background: C.line }}>
          <Tile soft style={{ padding: "11px 14px" }}><Row k="근무자" v={worker.name} /></Tile>
          <Tile soft style={{ padding: "11px 14px" }}>
            <Row k={confirm === "in" ? "출근 시각" : "퇴근 시각"} v={`${now.getMonth() + 1}/${now.getDate()} ${pad(now.getHours())}:${pad(now.getMinutes())}`} mono />
          </Tile>
          {confirm === "out" && open && (
            <Tile soft style={{ padding: "11px 14px" }}><Row k="근무시간" v={hm((now.getTime() - new Date(open.clockIn).getTime()) / 3600000)} mono /></Tile>
          )}
          <Tile soft style={{ padding: "11px 14px" }}>
            {confirm === "in" && chk.state === "nogeo" && sites.length > 1 ? (
              <div className="flex items-center justify-between gap-3">
                <span style={{ fontSize: 13, color: C.sub, fontWeight: 700 }}>현장</span>
                <select value={manualSite} onChange={(e) => setManualSite(e.target.value)}
                  style={{ ...inputStyle, width: "auto", padding: "6px 8px", fontSize: 13.5, fontWeight: 800, background: C.tile }}>
                  {sites.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
                </select>
              </div>
            ) : (
              <Row k="현장" v={
                confirm === "out" ? open.site
                  : chk.state === "inside" ? chk.site.name
                    : chk.state === "nogeo" ? (manualSite || "현장 미지정") : "확인 중"
              } />
            )}
          </Tile>
        </div>

        {confirm === "out" && chk.state === "outdone" && chk.outside && (
          <div className="mt-3" style={{ background: "#FFF4E0", border: `1px solid ${C.amber}`, padding: "12px 13px" }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: C.text }}>현장 밖에서 퇴근하려고 해요</div>
            <div style={{ fontSize: 12, color: C.sub, margin: "4px 0 8px", lineHeight: 1.5 }}>퇴근은 현장(건물) 안에서 눌러 주세요. 어쩔 수 없는 사정이면 사유를 적어야 퇴근할 수 있고, 관리자에게 「현장 밖 퇴근」으로 표시돼요.</div>
            <textarea value={outReason} onChange={(e) => setOutReason(e.target.value)} rows={2} maxLength={120}
              placeholder="예: 지하 주차장이라 위치가 안 잡혀요" style={{ ...inputStyle, resize: "none", background: "#fff" }} />
          </div>
        )}

        {(() => {
          if (confirm !== "in") return null;
          // 지금 출근하려는 현장을 기준으로, 오늘 나에게 승인된 대신근무 배정이 있는지 확인
          const targetSiteId = chk.state === "inside" ? chk.site?.id : sites.find((x) => x.name === manualSite)?.id;
          const todayCover = (data.transfers || []).find((t) =>
            t.status === "approved" && t.toWorkerId === worker.id && t.date === dKey(now) && t.siteId === targetSiteId && !t.fulfilledRecordId
          );
          if (!todayCover) return null;
          return (
            <div className="mt-3" style={{ background: "#EAF2FB", border: `1px solid ${C.blue}`, padding: "12px 13px" }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: C.text }}>오늘 {todayCover.fromWorkerName}님 대신 근무하시는 날이에요</div>
              <div style={{ fontSize: 12, color: C.sub, marginTop: 4, marginBottom: 8 }}>오늘 근무가 어떤 건지 골라주세요 — 나중에 지급액을 정확히 나누는 데 쓰여요.</div>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => setTodayCoverType("onlyCover")}
                  style={{ padding: "10px 0", fontSize: 12.5, fontWeight: 800, background: todayCoverType === "onlyCover" ? C.blue : "#fff", color: todayCoverType === "onlyCover" ? "#fff" : C.text, border: `1px solid ${C.blue}` }}>
                  대신근무만 해요
                </button>
                <button onClick={() => setTodayCoverType("mixed")}
                  style={{ padding: "10px 0", fontSize: 12.5, fontWeight: 800, background: todayCoverType === "mixed" ? C.blue : "#fff", color: todayCoverType === "mixed" ? "#fff" : C.text, border: `1px solid ${C.blue}` }}>
                  제 근무도 같이 해요
                </button>
              </div>
            </div>
          );
        })()}

        <div className="grid grid-cols-2 gap-2 mt-4">
          <Btn kind="ghost" full disabled={clockBusy} onClick={() => { setConfirm(null); setTodayCoverType(null); }}>{canGo ? "취소" : "닫기"}</Btn>
          <Btn full disabled={!canGo || clockBusy || (confirm === "out" && chk.state === "outdone" && !!chk.outside && outReason.trim().length < 2) || (confirm === "in" && (() => {
            const targetSiteId = chk.state === "inside" ? chk.site?.id : sites.find((x) => x.name === manualSite)?.id;
            const todayCover = (data.transfers || []).find((t) =>
              t.status === "approved" && t.toWorkerId === worker.id && t.date === dKey(now) && t.siteId === targetSiteId && !t.fulfilledRecordId
            );
            return !!todayCover && !todayCoverType;
          })())} onClick={confirm === "in" ? doClockIn : doClockOut}>
            {clockBusy ? "저장 중…" : confirm === "in" ? "출근하기" : "퇴근하기"}
          </Btn>
        </div>
      </Modal>

      {calOpen && worker && (
        <AttendanceCalendar data={data} workerId={worker.id} onClose={() => setCalOpen(false)} update={update} saveConfirmed={saveConfirmed} canAdd={!!worker.canSelfLogOneOff} setToast={setToast} />
      )}

      {/* 현장 500m 진입/이탈 알림 */}
      {proxAlert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-5" style={{ background: "rgba(4,12,18,0.72)" }}>
          <div className="pressable" style={{
            width: "100%", maxWidth: 360, background: proxAlert.type === "in" ? C.aquaDeep : C.red,
            borderRadius: RADIUS_LG, padding: "28px 22px", textAlign: "center", boxShadow: "0 24px 60px rgba(0,0,0,0.5)",
            animation: "modalIn 0.22s cubic-bezier(0.2,0.8,0.3,1)",
          }}>
            <div style={{ fontSize: 34 }}>{proxAlert.type === "in" ? "📍" : "🚶"}</div>
            <div style={{ fontSize: 19, fontWeight: 900, color: "#fff", marginTop: 10 }}>
              {proxAlert.type === "in" ? `${proxAlert.site.name} 근처예요` : `${proxAlert.site.name}에서 멀어졌어요`}
            </div>
            <div style={{ fontSize: 13.5, color: "rgba(255,255,255,0.85)", marginTop: 8, lineHeight: 1.5 }}>
              {proxAlert.type === "in" ? "출근 버튼을 안 누르셨다면 지금 눌러주세요." : "혹시 퇴근 버튼을 안 누르셨나요? 확인해 주세요."}
            </div>
            <button onClick={() => setProxAlert(null)} className="w-full mt-5"
              style={{ background: "#fff", color: proxAlert.type === "in" ? C.aquaDeep : C.red, fontWeight: 900, fontSize: 14, padding: "12px 0", borderRadius: RADIUS_SM }}>
              확인했어요
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────  관리자 잠금  ───────────────────────── */
function AdminGate({ data, update, setToast, onPass }) {
  const saved = data.settings.adminPin;
  const [pin, setPin] = useState("");
  const [first, setFirst] = useState("");
  const [err, setErr] = useState("");
  const [reset, setReset] = useState(false);
  const creating = !saved;

  const submit = (v) => {
    if (creating) {
      if (!first) { setFirst(v); setPin(""); return; }
      if (first === v) { update((d) => ({ ...d, settings: { ...d.settings, adminPin: v } })); setToast("관리자 PIN을 설정했습니다"); onPass(); }
      else { setErr("두 번 입력한 번호가 다릅니다"); setFirst(""); setPin(""); }
      return;
    }
    if (v === saved) onPass();
    else { setErr("PIN이 맞지 않습니다"); setPin(""); }
  };
  const push = (n) => {
    if (pin.length >= 4) return;
    const next = pin + n;
    setPin(next); setErr("");
    if (next.length === 4) setTimeout(() => submit(next), 130);
  };

  return (
    <div className="flex flex-col items-center px-6" style={{ flex: 1, paddingTop: 52, paddingBottom: 24 }}>
      <ShieldCheck size={30} color={C.aqua} />
      <div style={{ color: C.onDark, fontSize: 21, fontWeight: 900, marginTop: 14 }}>
        {creating ? (first ? "한 번 더 입력하세요" : "관리자 PIN을 만드세요") : "관리자 PIN을 입력하세요"}
      </div>
      <div style={{ color: C.onDarkSub, fontSize: 13, marginTop: 8, textAlign: "center", lineHeight: 1.6, maxWidth: 300 }}>
        근무 기록과 급여, 기기 연결은 이 번호를 아는 사람만 다룰 수 있습니다.
      </div>

      <div className="flex gap-3 mt-8">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} style={{ width: 15, height: 15, borderRadius: 999, background: i < pin.length ? C.aqua : "transparent", border: `2px solid ${i < pin.length ? C.aqua : C.lineDark}` }} />
        ))}
      </div>
      <div style={{ color: C.coral, fontSize: 12.5, fontWeight: 700, marginTop: 12, minHeight: 18 }}>{err}</div>

      <div className="grid grid-cols-3 gap-0.5 mt-3" style={{ background: C.grout, width: "100%", maxWidth: 300 }}>
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"].map((k, i) => (
          <button key={i} disabled={k === ""} onClick={() => (k === "del" ? setPin(pin.slice(0, -1)) : k && push(k))}
            className="flex items-center justify-center"
            style={{ background: k === "" ? C.bg : C.bgSoft, height: 62, color: C.onDark, fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: 22, fontWeight: 700 }}>
            {k === "del" ? <Delete size={20} color={C.onDarkSub} /> : k}
          </button>
        ))}
      </div>

      {!creating && (
        <button onClick={() => setReset(true)} style={{ color: C.onDarkSub, fontSize: 12, marginTop: 20, textDecoration: "underline" }}>
          PIN을 잊으셨나요?
        </button>
      )}

      <Modal open={reset} onClose={() => setReset(false)} title="PIN 재설정">
        <div style={{ fontSize: 14.5, color: C.text, lineHeight: 1.65 }}>
          PIN을 되찾을 방법은 없습니다. 계속하면 근무자, 현장, 모든 출퇴근 기록이 함께 지워지고 처음부터 다시 시작합니다.
        </div>
        <div className="grid grid-cols-2 gap-2 mt-4">
          <Btn kind="ghost" full onClick={() => setReset(false)}>취소</Btn>
          <Btn kind="danger" full onClick={() => { update(DEFAULTS); setReset(false); setPin(""); setToast("초기화했습니다"); }}>지우고 다시 시작</Btn>
        </div>
      </Modal>
    </div>
  );
}

/* ─────────────────────────  관리자 영역  ───────────────────────── */
function AdminArea({ data, update, saveConfirmed, dev, updateDev, setToast, onLock, onRefresh }) {
  const [view, setView] = useState(() => (__chatLink && __chatLink.role === "admin" && !__chatLink.used ? "chat" : (__approvalsLink && !__approvalsLink.used ? "supplies" : "records")));
  const chatInitialWorker = useRef(__chatLink && __chatLink.role === "admin" && !__chatLink.used ? __chatLink.w : "");
  useEffect(() => { if (__chatLink) __chatLink.used = true; if (__approvalsLink) __approvalsLink.used = true; }, []);
  const chatUnread = useChatUnread("admin", null);
  const [settingsAutoOpenReqId, setSettingsAutoOpenReqId] = useState(null); // 배너 눌렀을 때 설정에서 바로 열어줄 서명요청 id
  const [seenTick, setSeenTick] = useState(0); // 배지 갱신 트리거
  const [refreshing, setRefreshing] = useState(false);

  // 관리자 화면 안에서 탭을 옮겨다닌 순서를 기억해뒀다가,
  // 기기 뒤로가기를 누르면 방문했던 순서 그대로 이전 탭으로 돌아가게 함.
  // 더 돌아갈 탭이 없으면(맨 처음 들어왔던 시점) 잠그기(onLock)로 넘어감.
  useBackHistoryValue(view, (prevView) => setView(prevView));
  const onLockRef = useRef(onLock);
  onLockRef.current = onLock;
  useEffect(() => {
    __ensureBackListener();
    const entry = { onBack: () => onLockRef.current() };
    const wasEmpty = __backStack.length === 0;
    __backStack.push(entry);
    if (wasEmpty) window.history.pushState({ __guard: true }, "");
    return () => {
      const idx = __backStack.indexOf(entry);
      if (idx >= 0) __backStack.splice(idx, 1);
    };
  }, []);

  const lastSeenNotices = localStorage.getItem("cleanwork:lastSeenNotices") || "";
  const photoBadge = (data.siteReports || []).filter((r) => isPhotoUnseen(r, data)).length;
  const supplyBadge = (data.supplyRequests || []).filter((r) => r.status === "requested").length;
  const oneOffBadge = (data.records || []).filter((r) => r.flatPay != null && r.oneOffStatus === "pending").length;
  const transferBadge = (data.transfers || []).filter((t) => t.status === "pending").length;
  const noticeBadge = (data.notices || []).filter((n) => n.createdBy && n.createdBy !== "admin" && n.createdAt > lastSeenNotices).length;
  const today0 = dKey(new Date());
  const expiringWorkers = (data.workers || []).filter((w) => {
    if (!w.contractEndDate) return false;
    const daysLeft = Math.round((parseKey(w.contractEndDate) - parseKey(today0)) / 86400000);
    return daysLeft <= 14; // 만료됐거나 2주 이내
  });
  const pendingContractSigns = data.contractRequests || [];

  const goView = (k) => {
    setView(k);
    if (k === "notices") { localStorage.setItem("cleanwork:lastSeenNotices", new Date().toISOString()); setSeenTick((t) => t + 1); }
  };

  const tabs = [
    ["records", "근무 기록", ClipboardList, oneOffBadge],
    ["transfers", "양도", Repeat, transferBadge],
    ["photos", "사진", Camera, photoBadge],
    ["supplies", "용품", Package, supplyBadge],
    ["inventory", "재고", Boxes, 0],
    ["chat", "채팅", MessageCircle, chatUnread.unread],
    ["notices", "공지", Bell, noticeBadge],
    ["settings", "설정", SettingsIcon, expiringWorkers.length + pendingContractSigns.length],
  ];
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      {pendingContractSigns.length > 0 && view !== "settings" && (
        <button onClick={() => { setSettingsAutoOpenReqId(pendingContractSigns[0].id); goView("settings"); }} className="mx-4 mt-3 flex items-center gap-2" style={{ background: "#E0F2FE", padding: "10px 13px" }}>
          <FileText size={15} color="#0369A1" />
          <span style={{ fontSize: 12.5, fontWeight: 700, color: C.text, textAlign: "left" }}>
            {pendingContractSigns.map((r) => r.workerName).join(", ")}님 근로계약서 서명 대기 중이에요
          </span>
          <ChevronRight size={14} color={C.sub} style={{ marginLeft: "auto", flexShrink: 0 }} />
        </button>
      )}
      {expiringWorkers.length > 0 && view !== "settings" && (
        <button onClick={() => goView("settings")} className="mx-4 mt-3 flex items-center gap-2" style={{ background: "#FFF4E0", padding: "10px 13px" }}>
          <AlertTriangle size={15} color={C.amber} />
          <span style={{ fontSize: 12.5, fontWeight: 700, color: C.text, textAlign: "left" }}>
            {expiringWorkers.map((w) => w.name).join(", ")}님 근로계약 종료가 임박했어요
          </span>
          <ChevronRight size={14} color={C.sub} style={{ marginLeft: "auto", flexShrink: 0 }} />
        </button>
      )}
      <div className="flex items-center px-4 pt-4 gap-2">
        <div className="flex gap-0.5" style={{ background: C.grout, flex: 1, overflowX: "auto" }}>
          {tabs.map(([k, l, I, badge]) => (
            <button key={k} onClick={() => goView(k)} className="relative flex items-center justify-center gap-1.5 py-2.5 px-3"
              style={{ background: view === k ? C.aqua : C.bgSoft, color: view === k ? C.bg : C.onDarkSub, fontSize: 12.5, fontWeight: 800, flexShrink: 0, whiteSpace: "nowrap" }}>
              <I size={13} />{l}
              {badge > 0 && (
                <span style={{
                  position: "absolute", top: 3, right: 3, minWidth: 15, height: 15, borderRadius: 999,
                  background: C.red, color: "#fff", fontSize: 9, fontWeight: 900,
                  display: "flex", alignItems: "center", justifyContent: "center", padding: "0 3px",
                }}>{badge > 9 ? "9+" : badge}</span>
              )}
            </button>
          ))}
        </div>
        <button onClick={async () => { setRefreshing(true); await onRefresh(true); setRefreshing(false); setToast("최신 내용으로 새로고침했습니다"); }}
          className="flex items-center justify-center" title="새로고침"
          style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}`, width: 42, height: 40, flexShrink: 0 }}>
          <RefreshCw size={16} color={C.onDarkSub} className={refreshing ? "animate-spin" : ""} />
        </button>
        <button onClick={onLock} className="flex items-center justify-center" title="잠그기"
          style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}`, width: 42, height: 40, flexShrink: 0 }}>
          <Lock size={16} color={C.onDarkSub} />
        </button>
      </div>
      {view === "records" && <RecordsView data={data} update={update} saveConfirmed={saveConfirmed} dev={dev} setToast={setToast} />}
      {view === "transfers" && <TransferAdminView data={data} update={update} setToast={setToast} />}
      {view === "photos" && <PhotoAdminView data={data} update={update} setToast={setToast} />}
      {view === "supplies" && <SupplyAdminView data={data} update={update} setToast={setToast} />}
      {view === "inventory" && <InventoryAdminView data={data} update={update} setToast={setToast} canCreate />}
      {view === "chat" && <ChatAdminView data={data} inbox={chatUnread.inbox} onReload={chatUnread.reload} setToast={setToast} initialWorkerId={chatInitialWorker.current} />}
      {view === "notices" && <NoticeAdminView data={data} update={update} setToast={setToast} />}
      {view === "settings" && <SettingsView data={data} update={update} dev={dev} updateDev={updateDev} setToast={setToast} autoOpenContractReqId={settingsAutoOpenReqId} onAutoOpenHandled={() => setSettingsAutoOpenReqId(null)} />}
    </div>
  );
}

/* ─────────────────────────  근무자 ↔ 관리자 1:1 채팅  ───────────────────────── */
// 채팅 서버: netlify/functions/chat.js (/api/chat). 앱이 켜져 있고 채팅방이 열려 있는 동안 3초마다 새 메시지를 확인함.
// 앱이 닫혀 있을 때는 푸시 알림(웹 푸시)으로 알려줌.
const CHAT_POLL_MS = 3000;
// 알림을 눌러서 앱이 열렸을 때 곧바로 채팅방으로 가기 위한 정보 (주소 뒤의 ?chat=... 를 한 번만 읽고 지움)
const __chatLink = (() => {
  try {
    const q = new URLSearchParams(window.location.search);
    const c = q.get("chat");
    if (!c) return null;
    const r = { role: c === "admin" ? "admin" : "worker", w: q.get("w") || "", used: false };
    window.history.replaceState(window.history.state, "", window.location.pathname);
    return r;
  } catch (e) { return null; }
})();
const chatGet = async (qs) => {
  const r = await fetch(`/api/chat?${qs}`, { cache: "no-store" });
  if (!r.ok) throw new Error("chat get failed");
  return r.json();
};
const chatPost = async (body) => {
  const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error("chat post failed");
  return r.json();
};
const urlB64ToUint8Array = (b64) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};
const chatPushSupported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
// 푸시 알림 켜기(권한 요청 포함) / 이미 허용돼 있으면 구독 정보만 서버에 다시 등록. owner = "admin" 또는 근무자 id
async function enableChatPush(owner, askPermission) {
  if (!chatPushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") {
    if (!askPermission) return "default";
    const p = await Notification.requestPermission();
    if (p !== "granted") return "denied";
  }
  const { key } = await chatGet("action=vapid");
  if (!key) return "server-off";
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, rej) => setTimeout(() => rej(new Error("sw timeout")), 6000))]);
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(key) });
  await chatPost({ action: "subscribe", owner, sub: sub.toJSON() });
  return "ok";
}
// 공지·용품 전달 알림 요청 — 서버가 실제 기록을 확인한 뒤 해당 근무자에게만 보냄(실패해도 앱 동작엔 영향 없음)
const notifyPush = (body) => { try { chatPost({ action: "notify", ...body }).catch(() => {}); } catch (e) {} };
// 근무자 홈: 알림을 아직 안 켠 기기에 켜기 버튼을 보여줌(이미 켠 기기는 조용히 다시 등록)
function WorkerPushPrompt({ workerId, setToast }) {
  const [state, setState] = useState(() => (!chatPushSupported() ? "unsupported" : Notification.permission));
  useEffect(() => {
    if (workerId && chatPushSupported() && Notification.permission === "granted") enableChatPush(workerId, false).catch(() => {});
  }, [workerId]);
  if (!workerId || state === "unsupported" || state === "granted") return null;
  const turnOn = async () => {
    try {
      const r = await enableChatPush(workerId, true);
      if (r === "ok") { setState("granted"); setToast && setToast("알림을 켰어요 — 공지·용품 전달·메시지를 알려드려요"); }
      else if (r === "denied") { setState("denied"); setToast && setToast("알림이 차단돼 있어요. 휴대폰 설정에서 이 앱의 알림을 허용해 주세요"); }
      else if (r === "server-off") setToast && setToast("알림 서버 설정이 아직 안 돼 있어요. 관리자에게 문의해 주세요");
      else setToast && setToast("이 기기에서는 알림을 켤 수 없어요(홈 화면에 앱으로 추가한 뒤 다시 시도해 주세요)");
    } catch (e) { setToast && setToast("알림을 켜지 못했어요. 잠시 후 다시 시도해 주세요"); }
  };
  if (state === "denied") return null;
  return (
    <div className="w-full" style={{ maxWidth: 320, marginTop: 8 }}>
      <button onClick={turnOn} className="w-full flex items-center justify-center gap-1.5"
        style={{ background: C.aqua, color: C.bg, padding: "11px 0", fontSize: 12.5, fontWeight: 900 }}>
        <Bell size={14} /> 알림 켜기 (공지 · 용품 전달 · 메시지)
      </button>
    </div>
  );
}
/* ───────────── 우산꽂이 (날씨 연동) ─────────────
   현장 설정(site.umbrella)에 층·담당자·기준을 적어두면, 서버(/api/umbrella + 10분마다 도는 umbrella-cron)가
   기상청 예보를 보고 담당자에게 푸시 알림을 보냄. 근무자는 층별로 "설치 완료/회수 완료"를 눌러 체크. */
async function umbGet(siteId, forecast = true) {
  const r = await fetch(`/api/umbrella?site=${encodeURIComponent(siteId)}${forecast ? "" : "&forecast=0"}`, { cache: "no-store" });
  if (!r.ok) throw new Error("fail");
  return r.json();
}
async function umbPost(body) {
  const r = await fetch("/api/umbrella", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "fail");
  return j;
}
const umbWhen = (ms) => {
  if (!ms) return "";
  const d = new Date(ms); const p = (n) => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const umbKindText = (k) => (k === "snow" ? "눈" : "비");
function umbDayText(label, w) {
  if (!w) return "";
  if (w.manual) return `${label}: ${w.need ? "우산꽂이 필요 (관리자 지정)" : "우산꽂이 불필요 (관리자 지정)"}`;
  if (!w.known) return label === "오늘" && new Date(Date.now() + 9 * 3600000).getUTCHours() >= 18 ? `${label}: 근무 시간이 지나 예보를 표시하지 않아요` : `${label}: 예보 정보 없음`;
  return w.need ? `${label}: ${umbKindText(w.kind)} 예보 ${w.pop}% → 우산꽂이 필요` : `${label}: 비·눈 예보 없음 (최대 ${w.pop}%)`;
}
// 층 목록: 이름을 안 적은 층은 "1번째 층"처럼 순서로 표시
const umbFloors = (u) => ((u && u.floors) || []).filter((f) => f && f.id).map((f, i) => (f.name ? f : { ...f, name: `${i + 1}번째 층` }));
// 다음 근무일 표시 이름 (내일 / 12/14(월))
const umbNextLabel = (n) => (!n ? "" : n.gap === 1 ? "내일" : `${Number(n.date.slice(5, 7))}/${Number(n.date.slice(8, 10))}(${"일월화수목금토"[n.dow]})`);
// 층별 담당자: 그 층에 따로 지정한 사람이 있으면 그 사람들, 없으면 현장 전체 담당자
const umbSetupIds = (u, f) => (f && Array.isArray(f.setupIds) && f.setupIds.length ? f.setupIds : (u.setupIds || []));
const umbRetrIds = (u, f) => (f && Array.isArray(f.retrieveIds) && f.retrieveIds.length ? f.retrieveIds : (u.retrieveIds || []));
const umbFloorState = (st, fid) => (st && st.state && st.state.floors && st.state.floors[fid]) || {};

// 층별 우산꽂이 개수: 층에 따로 적었으면 그 값, 아니면 현장 기본값(없으면 4)
// 알림 시각 기본값(서버와 같은 계산): 근무시간·설치방식에서 자동으로 정해짐
const hmMin = (v, d) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || "")); return m ? Number(m[1]) * 60 + Number(m[2]) : d; };
const minHm = (n) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
const umbAlertDefaults = (u) => {
  const ws = hmMin(u.workStart, 420), we = hmMin(u.workEnd, 960), prev = u.setupWhen !== "morning";
  return prev
    ? { setupFrom: minHm(we - 100), setupTo: minHm(we - 10), retrFrom: minHm(we - 90), retrTo: minHm(we), retrMornAt: minHm(ws + 30) }
    : { setupFrom: "05:00", setupTo: "06:10", retrFrom: minHm(we - 90), retrTo: minHm(we), retrMornAt: minHm(ws + 30) };
};
const umbCount = (u, f) => { const n = Number(f && f.count); return n >= 1 ? Math.floor(n) : (Number(u && u.count) >= 1 ? Math.floor(Number(u.count)) : 4); };
// 층별 위치 안내: 창고(꺼낼 곳)/놓을 자리를 여러 곳, 곳마다 사진 여러 장. (예전의 한 곳+사진 한 장 형식도 그대로 읽음)
const umbPlaces = (f, kind, u) => {
  if (u && (kind === "storage" ? u.sharedStorage : u.sharedSpot)) { // 모든 층이 같은 창고/자리를 쓰는 경우
    return ((kind === "storage" ? u.storages : u.spots) || []).map((x) => ({ id: x.id, text: x.text || "", photos: (x.photos || []).filter(Boolean) }));
  }
  const arr = kind === "storage" ? f.storages : f.spots;
  if (Array.isArray(arr)) return arr.map((x) => ({ id: x.id, text: x.text || "", photos: (x.photos || []).filter(Boolean) }));
  const t = kind === "storage" ? f.storage : f.spot, ph = kind === "storage" ? f.storagePhoto : f.spotPhoto;
  return t || ph ? [{ id: "legacy-" + kind, text: t || "", photos: ph ? [ph] : [] }] : [];
};
// 한 층에 적어 둔 창고/자리 한 곳을 다른 층으로 옮김 (설명·사진 그대로)
function umbMovePlace(um, fromId, kind, pid, toId) {
  const fl = (um && um.floors) || [];
  const from = fl.find((x) => x.id === fromId), to = fl.find((x) => x.id === toId);
  if (!from || !to || fromId === toId) return um;
  const key = kind === "storage" ? "storages" : "spots";
  const clear = kind === "storage" ? { storage: "", storagePhoto: null } : { spot: "", spotPhoto: null };
  const fromList = umbPlaces(from, kind), item = fromList.find((x) => x.id === pid);
  if (!item) return um;
  const toList = umbPlaces(to, kind);
  return { ...um, floors: fl.map((x) => (x.id === fromId ? { ...x, [key]: fromList.filter((y) => y.id !== pid), ...clear } : x.id === toId ? { ...x, [key]: [...toList, { ...item, id: uid() }], ...clear } : x)) };
}
function UmbrellaTaskModal({ open, onClose, site, workerId, st, setSt, setToast }) {
  const u = site.umbrella || {};
  const floors = umbFloors(u);
  const canSetupF = (f) => umbSetupIds(u, f).includes(workerId) || workerId === "admin";
  const canRetrieveF = (f) => umbRetrIds(u, f).includes(workerId) || workerId === "admin";
  const canSetup = floors.some(canSetupF);
  const canRetrieve = floors.some(canRetrieveF);
  const [busy, setBusy] = useState("");
  const [zoom, setZoom] = useState(null);
  const check = async (f, phase, undo) => {
    setBusy(f.id + phase);
    try {
      const j = await umbPost({ action: "check", siteId: site.id, floorId: f.id, phase, workerId, undo: !!undo });
      setSt((p) => ({ ...(p || {}), state: j.state }));
      setToast && setToast(undo ? "취소했어요" : phase === "setup" ? `${f.name || "층"} 설치 완료로 체크했어요` : `${f.name || "층"} 회수 완료로 체크했어요`);
    } catch (e) { setToast && setToast("체크하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요"); }
    setBusy("");
  };
  return (
    <Modal open={open} onClose={onClose} title={`☔ 우산꽂이 · ${site.name}`}>
      <div style={{ padding: "12px 14px 16px" }}>
        {st && st.error && <div style={{ fontSize: 12, color: C.amber, fontWeight: 700, marginBottom: 8 }}>날씨를 불러오지 못했어요 — 관리자가 알려주는 지시를 따라 주세요</div>}
        {st && (st.today || st.tomorrow) && (
          <div style={{ background: C.tileSoft, border: `1px solid ${C.line}`, padding: "9px 11px", fontSize: 12.5, color: C.text, lineHeight: 1.7, marginBottom: 10, fontWeight: 600 }}>
            <div>{umbDayText("오늘", st.today)}</div>
            <div>{umbDayText("내일", st.tomorrow)}</div>
            {st.next && st.next.gap > 1 && <div>{umbDayText(umbNextLabel(st.next), st.next)}</div>}
          </div>
        )}
        <div style={{ fontSize: 11.5, color: C.sub, lineHeight: 1.6, marginBottom: 10 }}>
          {canSetup && <div>{u.setupWhen === "morning" ? "🌅 설치: 비·눈 오는 날, 직원 출근 전에 창고에서 꺼내 지정 자리에 놓기" : "🌅 설치: 다음 근무일에 비·눈이 오면, 전날 퇴근 전에 창고에서 꺼내 지정 자리에 놓기"}</div>}
          {canRetrieve && <div>🌇 회수: 비·눈이 그친 뒤 당일 또는 다음 날 퇴근 전에 걷어서 창고에 다시 넣기</div>}
        </div>
        {floors.length === 0 && <div style={{ fontSize: 13, color: C.sub }}>등록된 층이 없어요.</div>}
        {floors.map((f) => {
          const fs = umbFloorState(st, f.id);
          const isOut = !!fs.out;
          const canSetup = canSetupF(f), canRetrieve = canRetrieveF(f);
          return (
            <div key={f.id} style={{ border: `1px solid ${isOut ? C.aquaDeep : C.line}`, padding: 12, marginBottom: 10, background: C.tile }}>
              <div className="flex items-center justify-between" style={{ marginBottom: 6 }}>
                <div style={{ fontSize: 15, fontWeight: 900, color: C.text }}>{f.name || "층"} <span style={{ fontSize: 12, color: C.sub, fontWeight: 700 }}>· 우산꽂이 {umbCount(u, f)}개</span></div>
                <div style={{ fontSize: 11.5, fontWeight: 800, color: isOut ? C.aquaDeep : C.sub }}>{isOut ? "🟠 설치됨" : "창고 보관 중"}</div>
              </div>
              {fs.at && <div style={{ fontSize: 11, color: C.sub, marginBottom: 6 }}>{fs.byName ? `${fs.byName} · ` : ""}{umbWhen(fs.at)}</div>}
              {[["storage", "① 꺼낼 곳 (창고)", "창고"], ["spot", "② 놓을 자리", "놓을 자리"]].map(([kind, title, alt]) => {
                const list = umbPlaces(f, kind, u).filter((x) => x.text || x.photos.length);
                if (!list.length) return null;
                return (
                  <div key={kind} style={{ marginBottom: 8 }}>
                    <div style={{ fontSize: 11, fontWeight: 800, color: C.sub, marginBottom: 3 }}>{title}{list.length > 1 ? ` — ${list.length}곳` : ""}</div>
                    {list.map((pl, i) => (
                      <div key={pl.id} style={{ marginBottom: i < list.length - 1 ? 10 : 0, paddingLeft: list.length > 1 ? 8 : 0, borderLeft: list.length > 1 ? `3px solid ${C.line}` : "none" }}>
                        {list.length > 1 && <div style={{ fontSize: 12, fontWeight: 900, color: C.text, marginBottom: 2 }}>{i + 1}번째 {alt}</div>}
                        {pl.text && <div style={{ fontSize: 13, color: C.text, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{pl.text}</div>}
                        {pl.photos.length > 0 && (
                          <div style={{ display: "grid", gridTemplateColumns: pl.photos.length === 1 ? "1fr" : "1fr 1fr", gap: 5, marginTop: 5 }}>
                            {pl.photos.map((ph) => <img key={ph} src={photoUrl(ph)} alt={alt} onClick={() => setZoom(ph)} style={{ width: "100%", height: pl.photos.length === 1 ? "auto" : 120, maxHeight: pl.photos.length === 1 ? 190 : 120, objectFit: "cover", border: `1px solid ${C.line}` }} />)}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })}
              {umbPlaces(f, "storage", u).length === 0 && umbPlaces(f, "spot", u).length === 0 && <div style={{ fontSize: 12, color: C.sub, marginBottom: 8 }}>위치 안내가 아직 등록되지 않았어요. 관리자에게 문의해 주세요.</div>}
              {!isOut && canSetup && (
                <Btn full small onClick={() => check(f, "setup")} disabled={busy === f.id + "setup"}>✔ 설치 완료 ({umbCount(u, f)}개 놓았어요)</Btn>
              )}
              {isOut && canRetrieve && (
                <Btn full small onClick={() => check(f, "retrieve")} disabled={busy === f.id + "retrieve"}>✔ 회수 완료 (창고에 넣었어요)</Btn>
              )}
              {isOut && canSetup && !canRetrieve && fs.phase === "setup" && (
                <button onClick={() => check(f, "setup", true)} style={{ fontSize: 12, color: C.sub, textDecoration: "underline", marginTop: 2 }}>잘못 눌렀어요 (설치 취소)</button>
              )}
              {!isOut && canRetrieve && !canSetup && fs.phase === "retrieve" && (
                <button onClick={() => check(f, "retrieve", true)} style={{ fontSize: 12, color: C.sub, textDecoration: "underline", marginTop: 2 }}>잘못 눌렀어요 (회수 취소)</button>
              )}
            </div>
          );
        })}
      </div>
      {zoom && (
        <div onClick={() => setZoom(null)} className="fixed inset-0 flex items-center justify-center" style={{ background: "rgba(0,0,0,0.88)", zIndex: 80 }}>
          <img src={photoUrl(zoom)} alt="" style={{ maxWidth: "96%", maxHeight: "92%" }} />
        </div>
      )}
    </Modal>
  );
}

function UmbrellaSiteCard({ site, worker, setToast, initSt }) {
  const [st, setSt] = useState(initSt || null);
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => {
    try { setSt(await umbGet(site.id)); } catch (e) { /* 다음 확인 때 다시 시도 */ }
  }, [site.id]);
  useEffect(() => {
    load();
    const t = setInterval(load, 120000);
    const onVis = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [load]);
  const u = site.umbrella || {};
  const floors = umbFloors(u);
  const mySetup = floors.filter((f) => umbSetupIds(u, f).includes(worker.id));
  const myRetr = floors.filter((f) => umbRetrIds(u, f).includes(worker.id));
  const canSetup = mySetup.length > 0;
  const outN = floors.filter((f) => umbFloorState(st, f.id).out).length;
  const inMine = mySetup.filter((f) => !umbFloorState(st, f.id).out).length;
  const outMine = myRetr.filter((f) => umbFloorState(st, f.id).out).length;
  const todayNeed = !!(st && st.today && st.today.need);
  const nextNeed = !!(st && st.next && st.next.need);
  const prevMode = u.setupWhen !== "morning";
  const needSetup = todayNeed || (prevMode && nextNeed);   // 전날 설치 방식: 다음 근무일에 필요해도 설치해야 함
  const keep = todayNeed || nextNeed;                      // 오늘이나 다음 근무일에 또 필요하면 회수하지 않음
  const todo = (inMine > 0 && needSetup) || (outMine > 0 && st && st.today && !keep);
  let line = "상태를 불러오는 중…";
  if (st) {
    line = umbDayText("오늘", st.today) || (st.error ? "날씨를 불러오지 못했어요" : "");
    if (prevMode && st.next && st.next.need) line += ` · ${umbDayText(umbNextLabel(st.next), st.next)}`;
  }
  return (
    <div className="w-full" style={{ maxWidth: 320, marginTop: 8 }}>
      <button onClick={() => { setOpen(true); load(); }} className="w-full text-left"
        style={{ background: todo ? C.aqua : C.bgSoft, border: `1px solid ${todo ? C.aqua : C.lineDark}`, padding: "11px 13px", color: todo ? C.bg : C.onDark }}>
        <div style={{ fontSize: 13, fontWeight: 900 }}>☔ 우산꽂이 · {site.name}{todo ? (inMine > 0 && needSetup ? " — 설치해 주세요" : " — 회수해 주세요") : ""}</div>
        <div style={{ fontSize: 11.5, marginTop: 3, opacity: 0.85, lineHeight: 1.5 }}>
          {line}{floors.length > 0 ? ` · 설치됨 ${outN}/${floors.length}층` : ""}
        </div>
      </button>
      <UmbrellaTaskModal open={open} onClose={() => setOpen(false)} site={site} workerId={worker.id} st={st} setSt={setSt} setToast={setToast} />
    </div>
  );
}

function UmbrellaWorkerCards({ worker, data, setToast }) {
  const sites = (data.sites || []).filter((s) => s.umbrella && s.umbrella.enabled && ((s.umbrella.setupIds || []).includes(worker.id) || (s.umbrella.retrieveIds || []).includes(worker.id) || (s.umbrella.floors || []).some((f) => (f.setupIds || []).includes(worker.id) || (f.retrieveIds || []).includes(worker.id))));
  if (!sites.length) return null;
  return <>{sites.map((s) => <UmbrellaSiteCard key={s.id} site={s} worker={worker} setToast={setToast} />)}</>;
}

// 관리자: 현장 수정 화면 안의 우산꽂이 설정
/* ───────────── 현장 체크리스트 (일일·주간·월간) — 관리자 사이트의 "청소 범위"에서 항목을 가져옴 ─────────────
   site.checklist = { linkId, linkName, daily, weekly, monthly, needPhoto, items:{daily:[{id,zone,task,off?}],weekly:[],monthly:[]}, syncedAt }
   (예전 방식: site.checklistEnabled + data.checklistItems 는 연결 안 한 현장의 "일일"로 그대로 동작) */
const CL_PERIODS = [["daily", "일일"], ["weekly", "주간"], ["monthly", "월간"]];
const clLabel = (p) => (CL_PERIODS.find((x) => x[0] === p) || [0, "일일"])[1];
function clPeriodKey(p, todayStr) {
  if (p === "monthly") return todayStr.slice(0, 7);
  if (p === "weekly") { const d = parseKey(todayStr); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return dKey(d); } // 그 주 월요일
  return todayStr;
}
function clPeriodText(p, key0) {
  const [key, g] = String(key0).split("#");
  const sfx = g ? ` · ${clGLabel(p, g)}` : "";
  return clPeriodText0(p, key) + sfx;
}
function clPeriodText0(p, key) {
  if (p === "monthly") return `${Number(key.slice(5, 7))}월`;
  if (p === "weekly") { const s = parseKey(key), e = new Date(s); e.setDate(e.getDate() + 6); return `${s.getMonth() + 1}/${s.getDate()}~${e.getMonth() + 1}/${e.getDate()} 주`; }
  return `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`;
}
// 주간·월간 작성 기간: 관리자가 정한 "열리는 요일/날짜 ~ 마감 요일/날짜" (안 정하면 주=월~일, 월=1일~말일). 서버(ops-link.js)와 같은 계산.
const clHas = (v) => v !== undefined && v !== null && v !== "";
function clWindow(p, sched, todayStr) {
  const DAYMS = 86400000, toMs = (x) => Date.parse(x + "T00:00:00Z"), ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
  const t = toMs(todayStr), sc = sched || {};
  let key, start, due;
  if (p === "weekly") {
    const mon = t - ((new Date(t).getUTCDay() + 6) % 7) * DAYMS, off = (d) => (Number(d) + 6) % 7;
    const so = clHas(sc.startDow) ? off(sc.startDow) : 0;
    let dof = clHas(sc.dueDow) ? off(sc.dueDow) : 6; if (dof < so) dof = so;
    key = ymd(mon); start = ymd(mon + so * DAYMS); due = ymd(mon + dof * DAYMS);
  } else if (p === "monthly") {
    const y = Number(todayStr.slice(0, 4)), m = Number(todayStr.slice(5, 7)), last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const sd = Math.min(Math.max(clHas(sc.startDay) ? Number(sc.startDay) : 1, 1), last);
    const dd = clHas(sc.dueDay) ? Math.min(Math.max(Number(sc.dueDay), sd), last) : last;
    key = todayStr.slice(0, 7); start = `${key}-${String(sd).padStart(2, "0")}`; due = `${key}-${String(dd).padStart(2, "0")}`;
  } else { key = todayStr; start = todayStr; due = todayStr; }
  const state = todayStr < start ? "before" : todayStr > due ? "late" : "open";
  return { key, start, due, state, daysLeft: Math.round((toMs(due) - t) / DAYMS), lateDays: Math.max(0, Math.round((t - toMs(due)) / DAYMS)) };
}
const clMD = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const clOn = (site, p) => { const c = site.checklist || {}; return c[p] === undefined ? (p === "daily" && !!site.checklistEnabled) : !!c[p]; };
// g(묶음)를 주면 그 요일/날짜가 지정된 항목만, g가 ""이면 요일·날짜를 따로 안 정한 항목만, 안 주면 전부
const clDaysOf = (i) => (Array.isArray(i.days) ? i.days : clHas(i.day) ? [i.day] : []).map(Number);
const clMatchG = (i, g) => { const d = clDaysOf(i); return g === "" ? d.length === 0 : d.includes(Number(g)); };
function clItems(site, data, p, g) {
  const c = site.checklist || {};
  const list = ((c.items && c.items[p]) || []).filter((i) => !i.off && (g === undefined || clMatchG(i, g))).map((i) => ({ id: i.id, text: i.zone ? `${i.zone} · ${i.task}` : i.task }));
  if (p === "daily" && list.length === 0 && !c.linkId) return (data.checklistItems || []).map((i) => ({ id: i.id, text: i.text }));
  return list;
}
const CL_DOW = ["일", "월", "화", "수", "목", "금", "토"];
const clGLabel = (p, g) => (g === "" || g === undefined ? "" : p === "weekly" ? `${CL_DOW[Number(g)]}요일` : `${g}일`);
function clGWindow(p, sched, g, todayStr) {
  if (g === "" || g === undefined || p === "daily") return clWindow(p, sched, todayStr);
  return clWindow(p, p === "weekly" ? { startDow: Number(g), dueDow: Number(g) } : { startDay: Number(g), dueDay: Number(g) }, todayStr);
}
// 오늘 기준 "작성해야 하는 체크리스트 묶음" 목록 — 주기별로, 항목마다 요일/날짜를 정했으면 그 요일/날짜끼리 따로 묶임
function clOccs(site, data, todayStr) {
  const out = [];
  CL_PERIODS.forEach(([p]) => {
    if (!clOn(site, p)) return;
    const all = ((site.checklist && site.checklist.items && site.checklist.items[p]) || []).filter((i) => !i.off);
    const gs = p === "daily" ? [""] : [...new Set(all.flatMap((i) => { const d = clDaysOf(i); return d.length ? d.map(String) : [""]; }))].sort((a, b) => (a === "") - (b === "") || Number(a) - Number(b));
    (p === "daily" && all.length === 0 ? [""] : gs).forEach((g) => {
      const items = p === "daily" ? clItems(site, data, p) : clItems(site, data, p, g);
      if (!items.length) return;
      const win = clGWindow(p, site.checklist && site.checklist.sched && site.checklist.sched[p], g, todayStr);
      const key = win.key + (g !== "" ? "#" + g : "");
      out.push({ p, g, items, win, key, label: clLabel(p) + (g !== "" ? ` (${clGLabel(p, g)})` : ""), done: !!clRecOf(data, site.id, p, key) });
    });
  });
  return out;
}
// 누가 이 현장 체크리스트를 쓸 수 있나: 관리자가 지정한 사람이 한 명이라도 있으면 그 사람들만, 아무도 지정 안 했으면 예전처럼 그 현장 팀장
const clCanDo = (site, worker, workers) => {
  if (!worker) return false;
  const designated = (workers || []).some((w) => !w.retired && !w.resigned && (w.checklistSiteIds || []).includes(site.id)); // 퇴사자 지정은 무시
  return designated ? (worker.checklistSiteIds || []).includes(site.id) : (worker.leaderSiteIds || []).includes(site.id);
};
const clPeriodsOf = (site, data) => CL_PERIODS.map((x) => x[0]).filter((p) => clOn(site, p) && clItems(site, data, p).length > 0);
const clRecOf = (data, siteId, p, key) => (data.dailyChecklists || []).find((c) => c.siteId === siteId && (c.period || "daily") === p && (c.periodKey || c.date) === key);
const opsGet = async (qs) => {
  const r = await fetch(`/api/ops-link?${qs}`, { cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "연결 실패");
  return j;
};
const CL_FLAGS = { late: "마감 후 제출", fast: "너무 빨리 제출", allYes: "전부 '했음'·사진 없음", lowAcc: "위치 정확도 낮음", early: "출근 직후 제출" };

function ChecklistLinkEditor({ sEdit, setSEdit, setToast, data }) {
  const c = sEdit.checklist || {};
  const setC = (patch) => setSEdit((p) => ({ ...p, checklist: { ...(p.checklist || {}), ...patch } }));
  const [sites, setSites] = useState(null);
  const [busy, setBusy] = useState("");
  const loadSites = async () => {
    setBusy("sites");
    try { const j = await opsGet("action=sites"); setSites(j.sites || []); }
    catch (e) { setToast(`관리 사이트 목록을 못 불러왔어요 (${e.message})`); }
    setBusy("");
  };
  const loadScope = async () => {
    if (!c.linkId) { setToast("먼저 연결할 현장을 골라 주세요"); return; }
    setBusy("scope");
    try {
      const j = await opsGet(`action=scope&site=${encodeURIComponent(c.linkId)}`);
      const prev = (c.items || {});
      const items = {};
      ["daily", "weekly", "monthly"].forEach((pp) => {
        const old = prev[pp] || [];
        const byId = new Map(old.map((i) => [i.id, i]));
        const fresh = (j.items[pp] || []).map((i) => { const o = byId.get(i.id); return o ? { ...i, task: o.edited ? o.task : i.task, edited: o.edited, off: o.off } : i; });
        items[pp] = [...fresh, ...old.filter((i) => i.custom)]; // 직접 추가한 항목은 새로고침해도 유지, 수정·삭제한 것도 그대로
      });
      setC({ items, linkName: j.name, syncedAt: new Date().toISOString() });
      setToast(`불러왔어요 — 일일 ${items.daily.length} · 주간 ${items.weekly.length} · 월간 ${items.monthly.length}개`);
    } catch (e) { setToast(`청소 범위를 못 불러왔어요 (${e.message})`); }
    setBusy("");
  };
  const setItems = (p, fn) => setC({ items: { ...(c.items || {}), [p]: fn((c.items || {})[p] || []) } });
  const editItem = (p, id, task) => setItems(p, (l) => l.map((i) => (i.id === id ? { ...i, task, edited: true } : i)));
  const delItem = (p, id) => setItems(p, (l) => l.filter((i) => !(i.id === id && i.custom)).map((i) => (i.id === id ? { ...i, off: true } : i)));
  const restoreItem = (p, id) => setItems(p, (l) => l.map((i) => (i.id === id ? { ...i, off: false } : i)));
  const [addTxt, setAddTxt] = useState({});
  const addItem = (p) => {
    const t = String(addTxt[p] || "").trim();
    if (!t) return;
    setItems(p, (l) => [...l, { id: "c" + uid(), zone: "", task: t, freq: "직접 추가", custom: true }]);
    setAddTxt((x) => ({ ...x, [p]: "" }));
  };
  const legacy = !c.linkId;
  const chip = (on) => ({ padding: "9px 6px", fontSize: 12.5, fontWeight: 800, background: on ? C.aquaDeep : C.tile, color: on ? "#fff" : C.sub, border: `1px solid ${on ? C.aquaDeep : C.line}` });
  return (
    <div className="mb-3" style={{ background: C.tileSoft, border: `1px solid ${C.line}`, padding: 13 }}>
      <Eyebrow>팀장 체크리스트 (일일·주간·월간)</Eyebrow>
      <div style={{ fontSize: 11.5, color: C.sub, lineHeight: 1.6, margin: "4px 0 10px" }}>
        관리자 사이트 "정기 현장 관리"에 적어 둔 청소 범위에서 항목을 만들어요. 매일·주 3~5회 → 일일, 주 1~2회 → 주간, 월 1~2회 → 월간. 분기·연·수시 항목은 넣지 않아요.
      </div>
      <div className="flex gap-2">
        <select value={c.linkId || ""} onChange={(e) => { const s = (sites || []).find((x) => x.id === e.target.value); setC({ linkId: e.target.value, linkName: s ? s.name : c.linkName }); }}
          style={{ flex: 1, padding: "10px 8px", border: `1px solid ${C.line}`, background: C.tile, color: C.text, fontSize: 13 }}>
          <option value="">연결 안 함 (예전 공통 항목 사용)</option>
          {c.linkId && !(sites || []).some((x) => x.id === c.linkId) && <option value={c.linkId}>{c.linkName || "연결됨"}</option>}
          {(sites || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <button onClick={loadSites} disabled={busy === "sites"} style={{ padding: "0 12px", fontSize: 12, fontWeight: 800, color: C.aqua, border: `1px solid ${C.line}`, background: C.tile }}>
          {busy === "sites" ? "…" : "목록 불러오기"}
        </button>
      </div>
      {c.linkId && (
        <button onClick={loadScope} disabled={busy === "scope"} className="w-full mt-2" style={{ padding: "10px 0", fontSize: 12.5, fontWeight: 900, color: "#fff", background: "#0369A1" }}>
          {busy === "scope" ? "불러오는 중…" : `청소 범위 불러오기 / 새로고침${c.syncedAt ? ` (마지막 ${String(c.syncedAt).slice(5, 16).replace("T", " ")})` : ""}`}
        </button>
      )}
      <div className="grid grid-cols-3 gap-2 mt-3">
        {CL_PERIODS.map(([p, label]) => {
          const n = legacy && p === "daily" ? 0 : ((c.items || {})[p] || []).filter((i) => !i.off).length;
          const on = clOn(sEdit, p);
          return (
            <button key={p} onClick={() => setC({ [p]: !on })} style={chip(on)}>
              {label} {on ? "켬" : "끔"}
              <div style={{ fontSize: 10.5, fontWeight: 600, opacity: 0.85 }}>{legacy && p === "daily" ? "공통 항목" : `${n}개`}</div>
            </button>
          );
        })}
      </div>
      {!legacy && CL_PERIODS.some(([p]) => clOn(sEdit, p) && ((c.items || {})[p] || []).filter((i) => !i.off).length === 0) && (
        <div style={{ fontSize: 11.5, color: ST.late || "#B45309", marginTop: 6 }}>켜 둔 주기 중 항목이 0개인 곳은 근무자 화면에 나타나지 않아요. "청소 범위 불러오기"를 눌러 주세요.</div>
      )}
      {(() => {
        const all = ((data && data.workers) || []).filter((w) => !w.retired && !w.resigned);
        const onSite = (w) => (w.siteIds || (w.siteId ? [w.siteId] : [])).includes(sEdit.id);
        const picked = sEdit.clWorkers || all.filter((w) => (w.checklistSiteIds || []).includes(sEdit.id)).map((w) => w.id);
        const list = [...all].sort((a, b) => Number(onSite(b)) - Number(onSite(a)));
        return (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12.5, fontWeight: 800, color: C.text }}>작성할 사람</div>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {list.map((w) => {
                const on = picked.includes(w.id);
                return (
                  <button key={w.id} onClick={() => setSEdit((p) => ({ ...p, clWorkers: on ? picked.filter((x) => x !== w.id) : [...picked, w.id] }))}
                    style={{ padding: "7px 11px", fontSize: 12.5, fontWeight: 800, background: on ? "#0369A1" : C.tile, color: on ? "#fff" : C.sub, border: `1px solid ${on ? "#0369A1" : C.line}`, opacity: onSite(w) ? 1 : 0.6 }}>
                    {w.name}{w.isTeamLead && (w.leaderSiteIds || []).includes(sEdit.id) ? " (팀장)" : ""}
                  </button>
                );
              })}
            </div>
            <div style={{ fontSize: 11.5, color: C.sub, marginTop: 6, lineHeight: 1.5 }}>
              고른 사람만 이 현장 체크리스트를 쓸 수 있어요(팀장이어도 안 고르면 못 써요). 아무도 안 고르면 이 현장 팀장이 써요. 다른 현장 소속 근무자는 흐리게 표시돼요.
            </div>
          </div>
        );
      })()}
      <div style={{ marginTop: 10 }}>
        <Toggle label="사진 필수" first desc="제출할 때 현장 사진을 1장 이상 찍어야 해요 (카메라로 바로 촬영)" on={!!c.needPhoto} onChange={(v) => setC({ needPhoto: v })} />
      </div>
      {["weekly", "monthly"].some((p) => clOn(sEdit, p)) && (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 12.5, fontWeight: 800, color: C.text }}>작성 기간 (주간·월간)</div>
          {(() => {
            const sc = c.sched || {};
            const setS = (p, patch) => setC({ sched: { ...sc, [p]: { ...(sc[p] || {}), ...patch } } });
            const sel = { padding: "8px 6px", fontSize: 12.5, border: `1px solid ${C.line}`, background: C.tile, color: C.text };
            const DOW = ["일", "월", "화", "수", "목", "금", "토"];
            const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);
            return (
              <>
                {[["weekly", "주간", "Dow", DOW.map((d, i) => [i, `${d}요일`]), "월요일", "일요일", 1], ["monthly", "월간", "Day", DAYS.map((d) => [d, `${d}일`]), "1일", "말일", 1]].map(([p, label, suf, opts, d0, d1, def]) => {
                  if (!clOn(sEdit, p)) return null;
                  const cur = sc[p] || {}, sk = "start" + suf, dk = "due" + suf;
                  const isDay = clHas(cur[sk]) && cur[sk] === cur[dk];
                  const modeBtn = (on) => ({ padding: "6px 10px", fontSize: 12, fontWeight: 800, background: on ? "#0369A1" : C.tile, color: on ? "#fff" : C.sub, border: `1px solid ${on ? "#0369A1" : C.line}` });
                  return (
                    <div key={p} style={{ marginTop: 10, padding: "9px 10px", background: C.tile, border: `1px solid ${C.line}` }}>
                      <div className="flex items-center gap-1.5">
                        <span style={{ fontSize: 12.5, fontWeight: 900, color: C.text, width: 38 }}>{label}</span>
                        <button onClick={() => setS(p, { [dk]: "" })} style={modeBtn(!isDay)}>기간으로</button>
                        <button onClick={() => { const v = clHas(cur[sk]) ? cur[sk] : def; setS(p, { [sk]: v, [dk]: v }); }} style={modeBtn(isDay)}>이날 하루만</button>
                      </div>
                      {isDay ? (
                        <div className="flex items-center gap-1.5 mt-2" style={{ fontSize: 12.5, color: C.text }}>
                          <span>{p === "weekly" ? "매주" : "매월"}</span>
                          <select value={cur[sk]} onChange={(e) => setS(p, { [sk]: Number(e.target.value), [dk]: Number(e.target.value) })} style={sel}>
                            {opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                          </select>
                          <span>에만 작성</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 mt-2" style={{ fontSize: 12.5, color: C.text }}>
                          <select value={clHas(cur[sk]) ? cur[sk] : ""} onChange={(e) => setS(p, { [sk]: e.target.value === "" ? "" : Number(e.target.value) })} style={sel}>
                            <option value="">{d0}</option>{opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                          </select>
                          <span>부터</span>
                          <select value={clHas(cur[dk]) ? cur[dk] : ""} onChange={(e) => setS(p, { [dk]: e.target.value === "" ? "" : Number(e.target.value) })} style={sel}>
                            <option value="">{d1}</option>{opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                          </select>
                          <span>까지</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            );
          })()}
          <div style={{ fontSize: 11.5, color: C.sub, marginTop: 6, lineHeight: 1.5 }}>
            "이날 하루만"은 그날에만 열려요. 항목마다 요일·날짜를 따로 고르면(항목 오른쪽 "기본" 칸) 같은 요일·날짜끼리 따로 묶여서 그날에만 열려요. 시작 전에는 근무자 화면에 "○/○부터 작성"으로만 보이고 열리지 않아요. 마감 전날·마감일 아침 8시에 담당 근무자에게 알림이 가고, 마감이 지나면 관리자에게도 알림이 가요(마감 후에도 작성은 할 수 있고 "마감 후 제출"로 표시돼요). 안 정하면 주간은 월~일, 월간은 1일~말일이에요. 근무 요일과 겹치는지 꼭 확인해 주세요.
          </div>
        </div>
      )}
      {!legacy && CL_PERIODS.map(([p, label]) => {
        const list = (c.items || {})[p] || [];
        return (
          <div key={p} style={{ marginTop: 12, opacity: clOn(sEdit, p) ? 1 : 0.55 }}>
            <div style={{ fontSize: 12.5, fontWeight: 900, color: C.text }}>
              {label} 체크리스트 항목 ({list.filter((i) => !i.off).length}개){!clOn(sEdit, p) && <span style={{ color: C.sub, fontWeight: 600 }}> — 꺼져 있어요</span>}
            </div>
            <div className="flex flex-col gap-1 mt-1" style={{ maxHeight: 300, overflowY: "auto" }}>
              {list.length === 0 && <div style={{ fontSize: 12, color: C.sub }}>항목이 없어요. 아래에서 직접 추가하거나 "청소 범위 불러오기"를 눌러 주세요.</div>}
              {list.map((i) => (
                <div key={i.id} style={{ background: C.tile, border: `1px solid ${C.line}` }}>
                <div className="flex items-center gap-1.5" style={{ background: C.tile, border: `1px solid ${C.line}`, padding: "4px 6px", opacity: i.off ? 0.5 : 1 }}>
                  {i.zone && <span style={{ fontSize: 10.5, fontWeight: 800, color: C.sub, flexShrink: 0, maxWidth: 70, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{i.zone}</span>}
                  <input value={i.task} disabled={!!i.off} onChange={(e) => editItem(p, i.id, e.target.value)} maxLength={80}
                    style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: C.text, background: "transparent", border: "none", outline: "none", textDecoration: i.off ? "line-through" : "none" }} />
                  <span style={{ fontSize: 10, color: C.sub, flexShrink: 0 }}>{i.custom ? "추가" : i.freq}</span>
                  {i.off
                    ? <button onClick={() => restoreItem(p, i.id)} style={{ fontSize: 11, fontWeight: 800, color: C.aqua, flexShrink: 0 }}>복원</button>
                    : <button onClick={() => delItem(p, i.id)} style={{ fontSize: 11, fontWeight: 800, color: "#B91C1C", flexShrink: 0 }}>삭제</button>}
                </div>
                {p !== "daily" && !i.off && (() => {
                  const days = clDaysOf(i);
                  const setDays = (arr) => setItems(p, (l) => l.map((x) => (x.id === i.id ? { ...x, days: [...new Set(arr)].sort((a, b) => a - b), day: undefined } : x)));
                  const need = Number(((String(i.freq || "").match(p === "weekly" ? /주\s*(\d)\s*회/ : /월\s*(\d)\s*회/) || [])[1]) || 0);
                  const chip = (on) => ({ padding: "3px 8px", fontSize: 11.5, fontWeight: 800, background: on ? "#0369A1" : C.tileSoft, color: on ? "#fff" : C.sub, border: `1px solid ${on ? "#0369A1" : C.line}` });
                  return (
                    <div className="flex flex-wrap items-center gap-1" style={{ padding: "0 6px 4px", marginTop: -1 }}>
                      <span style={{ fontSize: 10.5, color: C.sub, marginRight: 2 }}>{p === "weekly" ? "요일" : "날짜"}</span>
                      {p === "weekly"
                        ? CL_DOW.map((d, k) => <button key={k} onClick={() => setDays(days.includes(k) ? days.filter((x) => x !== k) : [...days, k])} style={chip(days.includes(k))}>{d}</button>)
                        : <>
                            {days.map((d) => <button key={d} onClick={() => setDays(days.filter((x) => x !== d))} style={chip(true)}>{d}일 ✕</button>)}
                            <select value="" onChange={(e) => { if (e.target.value) setDays([...days, Number(e.target.value)]); }} style={{ fontSize: 11, padding: "3px 2px", border: `1px solid ${C.line}`, background: C.tileSoft, color: C.text }}>
                              <option value="">+ 날짜</option>
                              {Array.from({ length: 31 }, (_, k) => k + 1).filter((d) => !days.includes(d)).map((d) => <option key={d} value={d}>{d}일</option>)}
                            </select>
                          </>}
                      {days.length === 0 && <span style={{ fontSize: 10.5, color: C.sub }}>안 고르면 위 "작성 기간"을 따라요</span>}
                      {need > 1 && days.length > 0 && days.length !== need && <span style={{ fontSize: 10.5, color: "#B9720A", fontWeight: 800 }}>{i.freq}인데 {days.length}개 선택됨</span>}
                    </div>
                  );
                })()}
                </div>
              ))}
            </div>
            <div className="flex gap-1.5 mt-1">
              <input value={addTxt[p] || ""} onChange={(e) => setAddTxt((x) => ({ ...x, [p]: e.target.value }))} maxLength={80}
                onKeyDown={(e) => { if (e.key === "Enter") addItem(p); }}
                placeholder={`${label} 항목 직접 추가`} style={{ flex: 1, minWidth: 0, padding: "8px 9px", fontSize: 12.5, border: `1px solid ${C.line}`, background: C.tile, color: C.text }} />
              <button onClick={() => addItem(p)} style={{ padding: "0 14px", fontSize: 12.5, fontWeight: 900, color: "#fff", background: "#0369A1" }}>추가</button>
            </div>
          </div>
        );
      })}
      {!legacy && <div style={{ fontSize: 11, color: C.sub, marginTop: 8, lineHeight: 1.5 }}>수정·삭제·추가한 내용은 아래 "저장"을 눌러야 적용돼요. 청소 범위를 다시 불러와도 직접 고친 항목과 추가한 항목은 유지돼요. 삭제한 항목은 "복원"으로 되돌릴 수 있어요.</div>}
    </div>
  );
}

/* 서버 출퇴근 보증 기록 ↔ 근무 기록 대조 (눌렀는데 기록이 없다는 민원 확인·복구용) */
function PunchAuditPanel({ data, setToast }) {
  const [entries, setEntries] = useState(null);
  const [busy, setBusy] = useState("");
  const pinH = { "x-admin-pin": String(data.settings.adminPin || "") };
  const load = async () => {
    setBusy("load");
    try {
      const r = await fetch("/api/punch?days=7", { headers: pinH, cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!j.ok) { setToast(r.status === 401 ? "관리자 PIN이 맞지 않아요" : "불러오지 못했어요"); setBusy(""); return; }
      setEntries(j.entries || []);
    } catch (e) { setToast("불러오지 못했어요"); }
    setBusy("");
  };
  const recs = new Map((data.records || []).map((r) => [r.id, r]));
  const wName = (id) => ((data.workers || []).find((w) => w.id === id) || {}).name || "?";
  const fmt = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const missing = (entries || []).filter((e) => {
    if (e.kind === "in") return !recs.has(e.id);
    const r = recs.get(e.id); return !r || !r.clockOut;
  }).sort((a, b) => a.at - b.at);
  const restore = async (list) => {
    setBusy("restore");
    let n = 0;
    for (const e of [...list].sort((a, b) => (a.kind === "in" ? 0 : 1) - (b.kind === "in" ? 0 : 1))) { // 출근 먼저, 퇴근은 그다음
      try {
        const r = await fetch("/api/punch", { method: "POST", headers: { "Content-Type": "application/json", ...pinH }, body: JSON.stringify({ op: "restore", kind: e.kind, id: e.id, at: e.at }) });
        const j = await r.json().catch(() => ({}));
        if (j.restored) n++;
      } catch (err) {}
    }
    setBusy("");
    setToast(n ? `${n}건을 복구했어요. 화면을 새로고침합니다` : "복구할 항목이 없었어요");
    if (n) setTimeout(() => window.location.reload(), 1200);
  };
  return (
    <Sec title="출퇴근 서버 기록 대조 (최근 7일)">
      <Tile>
        <div style={{ fontSize: 12.5, color: C.sub, lineHeight: 1.6 }}>
          근무자가 출근·퇴근을 눌렀을 때 서버가 따로 남겨 둔 기록과 지금 근무 기록을 비교해요. "눌렀는데 기록이 없어요" 민원이 들어오면 여기서 확인하고 복구할 수 있어요.
          (빠른 저장 방식으로 처리된 출퇴근만 대조돼요)
        </div>
        <button onClick={load} disabled={busy === "load"} className="w-full mt-2" style={{ padding: "10px 0", fontSize: 13, fontWeight: 900, color: "#fff", background: "#0369A1" }}>{busy === "load" ? "불러오는 중…" : "대조하기"}</button>
        {entries && (
          <div style={{ marginTop: 10 }}>
            <div style={{ fontSize: 12.5, fontWeight: 900, color: missing.length ? "#B91C1C" : ST.complete }}>
              {missing.length ? `기록이 빠진 ${missing.length}건` : `이상 없음 (서버 기록 ${entries.length}건 모두 근무 기록에 있어요)`}
            </div>
            {missing.map((e) => {
              const w = e.kind === "in" ? e.record.workerId : e.workerId;
              return (
                <div key={e.kind + e.id} className="flex items-center justify-between gap-2" style={{ padding: "7px 0", borderBottom: `1px solid ${C.line}` }}>
                  <div style={{ fontSize: 12.5, color: C.text }}>
                    {wName(w)} · {e.kind === "in" ? `출근 ${fmt(e.record.clockIn)}${e.record.site ? " · " + e.record.site : ""}` : `퇴근 ${fmt(e.patch.clockOut)}`}
                    <div style={{ fontSize: 11, color: C.sub }}>{recs.has(e.id) ? "출근은 있고 퇴근이 비어 있어요" : "근무 기록에 없어요"}</div>
                  </div>
                  <button onClick={() => restore([e])} disabled={busy === "restore"} style={{ fontSize: 12, fontWeight: 900, color: "#fff", background: "#B9720A", padding: "6px 10px", flexShrink: 0 }}>복구</button>
                </div>
              );
            })}
            {missing.length > 1 && <button onClick={() => restore(missing)} disabled={busy === "restore"} className="w-full mt-2" style={{ padding: "9px 0", fontSize: 12.5, fontWeight: 900, color: "#fff", background: "#B9720A" }}>전부 복구</button>}
          </div>
        )}
      </Tile>
    </Sec>
  );
}

function ChecklistAdminPanel({ data }) {
  const today = dKey(new Date());
  const sites = data.sites || [];
  const missing = [];
  sites.forEach((s) => clOccs(s, data, today).forEach((oc) => {
    if (!oc.done) missing.push({ s, p: oc.p, key: oc.key, win: oc.win, label: oc.label });
  }));
  missing.sort((a, b) => (a.win.state === "late" ? 0 : 1) - (b.win.state === "late" ? 0 : 1));
  const recs = [...(data.dailyChecklists || [])].sort((a, b) => String(b.submittedAt || b.date).localeCompare(String(a.submittedAt || a.date))).slice(0, 40);
  return (
    <Sec title="체크리스트 제출 현황">
      <Tile>
        <div style={{ fontSize: 12, fontWeight: 900, color: C.text, marginBottom: 6 }}>아직 안 낸 곳 (지연이 먼저)</div>
        {missing.length === 0 && <div style={{ fontSize: 12.5, color: C.sub }}>없어요 (켜 둔 체크리스트가 없거나 모두 제출됨)</div>}
        {missing.map((m) => (
          <div key={m.s.id + m.p} style={{ fontSize: 12.5, color: C.text, padding: "2px 0" }}>
            • {m.s.name} — {m.label} ({clPeriodText(m.p, m.key)}){" "}
            {m.win.state === "late" ? <span style={{ color: "#B91C1C", fontWeight: 800 }}>지연 {m.win.lateDays}일 (마감 {clMD(m.win.due)})</span>
              : m.win.state === "before" ? <span style={{ color: C.sub, fontWeight: 800 }}>{clMD(m.win.start)}부터</span>
              : m.p === "daily" ? <span style={{ color: "#B91C1C", fontWeight: 800 }}>미작성</span>
              : <span style={{ color: m.win.daysLeft <= 1 ? "#B9720A" : C.sub, fontWeight: 800 }}>{m.win.daysLeft === 0 ? "오늘 마감" : `마감 ${clMD(m.win.due)} (D-${m.win.daysLeft})`}</span>}
          </div>
        ))}
      </Tile>
      {recs.length === 0 && <Tile><div style={{ color: C.sub, fontSize: 13 }}>아직 제출된 체크리스트가 없어요.</div></Tile>}
      {recs.map((r) => {
        const p = r.period || "daily";
        const bad = (r.items || []).filter((i) => i.ok === false);
        const flags = (r.flags || []).filter((f) => CL_FLAGS[f]);
        return (
          <Tile key={r.id}>
            <div style={{ fontSize: 13, fontWeight: 900, color: C.text }}>{r.siteName} · {clLabel(p)} ({clPeriodText(p, r.periodKey || r.date)})</div>
            <div style={{ fontSize: 11.5, color: C.sub, marginTop: 2 }}>
              {r.workerName} · {String(r.submittedAt || "").slice(5, 16).replace("T", " ")}
              {r.dist != null ? ` · 현장에서 ${r.dist}m` : ""}{(r.revisions || []).length ? ` · 수정 ${(r.revisions || []).length}회` : ""}
            </div>
            <div style={{ fontSize: 12.5, marginTop: 6, color: bad.length ? "#B91C1C" : ST.complete, fontWeight: 800 }}>
              {r.items ? (bad.length ? `못 한 항목 ${bad.length}개 / 전체 ${r.items.length}개` : `전체 ${r.items.length}개 모두 했음`) : "(예전 방식 기록)"}
            </div>
            {bad.map((i) => <div key={i.id} style={{ fontSize: 12, color: C.text, marginTop: 2 }}>• {i.text} — <span style={{ color: C.sub }}>{i.reason}</span></div>)}
            {flags.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-2">
                {flags.map((f) => <span key={f} style={{ fontSize: 10.5, fontWeight: 800, background: "#FEF3C7", color: "#92400E", padding: "2px 6px" }}>⚠ {CL_FLAGS[f]}</span>)}
              </div>
            )}
            {(r.photoIds || []).length > 0 && (
              <div className="flex gap-1.5 mt-2 flex-wrap">
                {r.photoIds.map((id) => <a key={id} href={photoUrl(id)} target="_blank" rel="noreferrer"><img src={photoUrl(id)} alt="" style={{ width: 64, height: 64, objectFit: "cover" }} /></a>)}
              </div>
            )}
          </Tile>
        );
      })}
    </Sec>
  );
}

// 위치 안내 편집기: 여러 곳 × 곳마다 사진 여러 장
function UmbPlaceEditor({ lab, ph, noun, list, onChange, setToast, moveTo, onMove }) {
  const [up, setUp] = useState("");
  const upd = (id, patch) => onChange(list.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const addPhotos = async (pl, files) => {
    const arr = Array.from(files || []); if (!arr.length) return;
    setUp(pl.id);
    let cur = pl.photos;
    for (const file of arr) {
      try { const id = await uploadPhoto(file); cur = [...cur, id]; }
      catch (e) { setToast("사진 한 장을 올리지 못했어요. 다시 시도해 주세요"); }
    }
    setUp("");
    return cur;
  };
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ fontSize: 12, fontWeight: 900, color: C.text, marginBottom: 4 }}>{lab} <span style={{ fontWeight: 700, color: C.sub }}>— 여러 곳이면 추가하세요</span></div>
      {list.map((pl, i) => (
        <div key={pl.id} style={{ background: "#fff", border: `1px solid ${C.line}`, padding: 8, marginBottom: 6 }}>
          <div className="flex items-center justify-between" style={{ marginBottom: 4 }}>
            <span style={{ fontSize: 11.5, fontWeight: 800, color: C.sub }}>{noun} {i + 1}</span>
            {list.length > 1 && <button onClick={() => onChange(list.filter((x) => x.id !== pl.id))} style={{ padding: 4 }}><Trash2 size={14} color={C.coral} /></button>}
          </div>
          <textarea value={pl.text} onChange={(e) => upd(pl.id, { text: e.target.value })} placeholder={ph} rows={2} style={{ ...inputStyle, resize: "vertical" }} />
          {onMove && moveTo && moveTo.length > 0 && (pl.text || pl.photos.length > 0) && (
            <select value="" onChange={(e) => { if (e.target.value) onMove(pl.id, e.target.value); }} style={{ ...inputStyle, marginTop: 6, padding: "7px 8px", fontSize: 12.5, width: "auto" }}>
              <option value="">↪ 다른 층으로 옮기기…</option>
              {moveTo.map((t) => <option key={t.id} value={t.id}>{t.name}(으)로 옮기기</option>)}
            </select>
          )}
          {pl.photos.length > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 5, marginTop: 6 }}>
              {pl.photos.map((ph2) => (
                <div key={ph2} style={{ position: "relative" }}>
                  <img src={photoUrl(ph2)} alt="" style={{ width: "100%", height: 80, objectFit: "cover", border: `1px solid ${C.line}` }} />
                  <button onClick={() => upd(pl.id, { photos: pl.photos.filter((x) => x !== ph2) })} style={{ position: "absolute", top: 2, right: 2, background: "rgba(0,0,0,.65)", color: "#fff", fontSize: 12, width: 20, height: 20, lineHeight: "20px" }}>×</button>
                </div>
              ))}
            </div>
          )}
          <label style={{ display: "inline-block", marginTop: 6, fontSize: 12, fontWeight: 800, color: C.aquaDeep, border: `1px solid ${C.aquaDeep}`, padding: "6px 10px", cursor: "pointer" }}>
            {up === pl.id ? "올리는 중…" : "📷 사진 추가 (여러 장 선택 가능)"}
            <input type="file" accept="image/*" multiple style={{ display: "none" }} onChange={async (e) => { const files = Array.from(e.target.files || []); e.target.value = ""; const cur = await addPhotos(pl, files); if (cur) upd(pl.id, { photos: cur }); }} />
          </label>
        </div>
      ))}
      <button onClick={() => onChange([...list, { id: uid(), text: "", photos: [] }])} style={{ fontSize: 12, fontWeight: 800, color: C.aquaDeep, textDecoration: "underline" }}>+ {noun} 한 곳 더 추가</button>
    </div>
  );
}

function UmbrellaConfigEditor({ sEdit, setSEdit, data, setToast }) {
  const u = sEdit.umbrella || null;
  const [up, setUp] = useState("");
  const setU = (patch) => setSEdit((p) => ({ ...p, umbrella: { ...(p.umbrella || {}), ...patch } }));
  const setFloor = (id, patch) => setSEdit((p) => ({ ...p, umbrella: { ...(p.umbrella || {}), floors: ((p.umbrella || {}).floors || []).map((f) => (f.id === id ? { ...f, ...patch } : f)) } }));
  const workers = (data.workers || []).filter((w) => !w.retired && !w.resigned);
  const onSite = (w) => (w.siteIds || (w.siteId ? [w.siteId] : [])).includes(sEdit.id);
  const sorted = [...workers].sort((a, b) => Number(onSite(b)) - Number(onSite(a)));
  const togglePick = (key, id) => {
    const cur = (u && u[key]) || [];
    setU({ [key]: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] });
  };
  const pickPhoto = async (fid, field, file) => {
    if (!file) return;
    setUp(fid + field);
    try { const id = await uploadPhoto(file); setFloor(fid, { [field]: id }); }
    catch (e) { setToast("사진을 올리지 못했어요. 다시 시도해 주세요"); }
    setUp("");
  };
  const pops = [40, 50, 60, 70, 80];
  const chip = (on) => ({ padding: "7px 11px", fontSize: 12.5, fontWeight: 800, background: on ? C.aquaDeep : C.tile, color: on ? "#fff" : C.sub, border: `1px solid ${on ? C.aquaDeep : C.line}` });
  return (
    <div className="mb-3" style={{ background: C.tileSoft, border: `1px solid ${C.line}`, padding: 13 }}>
      <Toggle label="☔ 우산꽂이 날씨 연동" first
        desc="비·눈 예보가 있으면 담당자에게 설치·회수 알림을 보내고, 층별로 체크해요"
        on={!!(u && u.enabled)}
        onChange={(v) => {
          if (!u) setSEdit({ ...sEdit, umbrella: { enabled: v, pop: 60, snowPop: 60, count: 4, days: [1, 2, 3, 4, 5], setupIds: [], retrieveIds: [], floors: [{ id: uid(), name: "", storage: "", storagePhoto: null, spot: "", spotPhoto: null }] } });
          else setU({ enabled: v });
        }} />
      {u && u.enabled && (
        <div style={{ marginTop: 6 }}>
          {(sEdit.lat === "" || sEdit.lat == null || sEdit.lng === "" || sEdit.lng == null) && (
            <div style={{ fontSize: 12, color: C.amber, fontWeight: 800, marginBottom: 8 }}>⚠ 날씨를 보려면 위 「위치」에 위도·경도가 꼭 필요해요</div>
          )}
          <Eyebrow>비 올 확률 기준</Eyebrow>
          <div className="flex gap-1.5 flex-wrap" style={{ marginTop: 6 }}>
            {pops.map((p) => <button key={p} onClick={() => setU({ pop: p })} style={chip((u.pop || 60) === p)}>{p}%</button>)}
          </div>
          <div style={{ marginTop: 10 }}><Eyebrow>눈 올 확률 기준</Eyebrow></div>
          <div className="flex gap-1.5 flex-wrap" style={{ marginTop: 6 }}>
            {pops.map((p) => <button key={p} onClick={() => setU({ snowPop: p })} style={chip((u.snowPop || u.pop || 60) === p)}>{p}%</button>)}
          </div>
          <div style={{ marginTop: 10 }}><Eyebrow>작동 요일</Eyebrow></div>
          <div className="grid grid-cols-7 gap-1" style={{ marginTop: 6 }}>
            {WD.map((w, i) => {
              const days = u.days || [1, 2, 3, 4, 5]; const on = days.includes(i);
              return <button key={i} onClick={() => setU({ days: on ? days.filter((x) => x !== i) : [...days, i].sort() })} style={{ ...chip(on), padding: "8px 0" }}>{w}</button>;
            })}
          </div>
          <div style={{ marginTop: 10 }}><Eyebrow>근무 시간</Eyebrow></div>
          <div className="flex items-center gap-2" style={{ marginTop: 6 }}>
            <input type="time" value={u.workStart || "07:00"} onChange={(e) => setU({ workStart: e.target.value })} style={{ ...inputStyle, width: 120 }} />
            <span style={{ color: C.sub }}>~</span>
            <input type="time" value={u.workEnd || "16:00"} onChange={(e) => setU({ workEnd: e.target.value })} style={{ ...inputStyle, width: 120 }} />
          </div>
          <div style={{ marginTop: 10 }}><Eyebrow>설치 방식</Eyebrow></div>
          <div className="flex gap-1.5 flex-wrap" style={{ marginTop: 6 }}>
            <button onClick={() => setU({ setupWhen: "prev" })} style={chip((u.setupWhen || "prev") === "prev")}>전날 퇴근 전에 설치</button>
            <button onClick={() => setU({ setupWhen: "morning" })} style={chip(u.setupWhen === "morning")}>당일 새벽에 설치</button>
          </div>
          <div style={{ fontSize: 11, color: C.sub, margin: "4px 0 0", lineHeight: 1.6 }}>
            {(u.setupWhen || "prev") === "prev"
              ? `다음 근무일에 비·눈 예보가 있으면 퇴근 약 100분 전부터 퇴근 10분 전까지 약 20분마다 설치 알림이 가요 (체크하면 멈춤). 금요일이면 다음 월요일분을 알려요. 출근 직후 1시간 안에는 "오늘 비 예보인데 아직 설치 전"인 경우만 다시 알려요.`
              : "전날 저녁 8시쯤 사전 공지가 가고, 당일 새벽 5~6시에 설치 알림이 가요 (체크할 때까지 약 20분마다)."}
          </div>
          <div style={{ marginTop: 10 }}><Eyebrow>알림 시각</Eyebrow></div>
          {(() => {
            const dflt = umbAlertDefaults(u); const custom = u.alertMode === "custom";
            const T = (k, w) => <input type="time" value={u[k] || dflt[k]} onChange={(e) => setU({ [k]: e.target.value })} style={{ ...inputStyle, width: w || 110, padding: "8px 8px" }} />;
            const N = (k, dv) => <input type="text" inputMode="numeric" value={u[k] === undefined || u[k] === null ? String(dv) : String(u[k])} onChange={(e) => { const v = e.target.value.replace(/[^0-9]/g, "").slice(0, 3); setU({ [k]: v === "" ? "" : Number(v) }); }} style={{ ...inputStyle, width: 56, padding: "8px 8px" }} />;
            return (
              <>
                <div className="flex gap-1.5 flex-wrap" style={{ marginTop: 6 }}>
                  <button onClick={() => setU({ alertMode: "auto" })} style={chip(!custom)}>자동 (근무시간 기준)</button>
                  <button onClick={() => setU({ alertMode: "custom", setupFrom: u.setupFrom || dflt.setupFrom, setupTo: u.setupTo || dflt.setupTo, retrFrom: u.retrFrom || dflt.retrFrom, retrTo: u.retrTo || dflt.retrTo, retrMornAt: u.retrMornAt || dflt.retrMornAt })} style={chip(custom)}>직접 정하기</button>
                </div>
                {!custom && <div style={{ fontSize: 11, color: C.sub, marginTop: 4, lineHeight: 1.6 }}>설치 알림 {dflt.setupFrom}~{dflt.setupTo} · 회수 알림 {dflt.retrFrom}~{dflt.retrTo} · 아침 회수 안내 {dflt.retrMornAt}</div>}
                {custom && (
                  <div style={{ background: C.tile, border: `1px solid ${C.line}`, padding: 10, marginTop: 6, fontSize: 12.5, color: C.text, lineHeight: 2.2 }}>
                    <div className="flex items-center gap-1.5 flex-wrap">🌅 설치 알림 {T("setupFrom")} ~ {T("setupTo")} · {N("setupEvery", 20)}분마다</div>
                    <div className="flex items-center gap-1.5 flex-wrap">🌇 회수 알림 {T("retrFrom")} ~ {T("retrTo")} · {N("retrEvery", 30)}분마다</div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button onClick={() => setU({ retrMornOn: u.retrMornOn === false })} style={chip(u.retrMornOn !== false)}>아침 회수 안내 {u.retrMornOn !== false ? "켬" : "끔"}</button>
                      {u.retrMornOn !== false && T("retrMornAt")}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button onClick={() => setU({ adminWarn: u.adminWarn === false })} style={chip(u.adminWarn !== false)}>관리자에게 미완료 경고 {u.adminWarn !== false ? "켬" : "끔"}</button>
                      {(u.setupWhen === "morning") && <button onClick={() => setU({ preEvening: u.preEvening === false })} style={chip(u.preEvening !== false)}>전날 저녁 사전 공지 {u.preEvening !== false ? "켬" : "끔"}</button>}
                    </div>
                    <div style={{ fontSize: 11, color: C.sub, lineHeight: 1.5 }}>알림은 10분 단위로 확인해서 보내요. 지정한 시각 사이에만 가고, 체크가 끝나면 멈춰요.</div>
                  </div>
                )}
              </>
            );
          })()}
          <div style={{ marginTop: 10 }}><Eyebrow>우산꽂이 기본 개수 (층에서 따로 적지 않으면 이 개수)</Eyebrow></div>
          <input type="text" inputMode="numeric" value={u.count === undefined || u.count === null ? "" : String(u.count)} placeholder="4" onChange={(e) => { const v = e.target.value.replace(/[^0-9]/g, "").slice(0, 3); setU({ count: v === "" ? "" : Number(v) }); }} style={{ ...inputStyle, marginTop: 6, width: 90 }} />

          <div style={{ marginTop: 12 }}><Eyebrow>🌅 설치 담당 — 전체 층 공통</Eyebrow></div>
          <div style={{ fontSize: 11, color: C.sub, margin: "3px 0 6px" }}>{(u.setupWhen || "prev") === "prev" ? "다음 근무일에 예보가 있으면 퇴근 전에 알림이 가요 (약 20분마다, 체크할 때까지)" : "예보가 있는 날 새벽 5~6시에 알림이 가요 (약 20분마다, 체크할 때까지)"}</div>
          <div className="flex gap-1.5 flex-wrap">
            {sorted.map((w) => <button key={w.id} onClick={() => togglePick("setupIds", w.id)} style={chip((u.setupIds || []).includes(w.id))}>{w.name}{onSite(w) ? "" : " ·타현장"}</button>)}
            {sorted.length === 0 && <span style={{ fontSize: 12, color: C.sub }}>등록된 근무자가 없어요</span>}
          </div>
          <div style={{ marginTop: 12 }}><Eyebrow>🌇 회수 담당 — 전체 층 공통</Eyebrow></div>
          <div style={{ fontSize: 11, color: C.sub, margin: "3px 0 6px" }}>날이 갠 날 아침 한 번, 퇴근 90분 전부터 퇴근까지 약 30분마다 알림이 가요 (체크하면 멈춤)</div>
          <div className="flex gap-1.5 flex-wrap">
            {sorted.map((w) => <button key={w.id} onClick={() => togglePick("retrieveIds", w.id)} style={chip((u.retrieveIds || []).includes(w.id))}>{w.name}{onSite(w) ? "" : " ·타현장"}</button>)}
          </div>

          <div style={{ marginTop: 14 }}><Eyebrow>모든 층 공통 위치 (층마다 같을 때)</Eyebrow></div>
          <div style={{ fontSize: 11, color: C.sub, margin: "3px 0 6px", lineHeight: 1.5 }}>창고나 놓을 자리가 모든 층에서 같다면 켜고 한 번만 적으세요. 켜지 않으면 아래에서 층마다 따로 적어요. 창고만, 또는 자리만 공통으로 쓸 수도 있어요.</div>
          <div className="flex gap-1.5 flex-wrap">
            <button onClick={() => setU({ sharedStorage: !u.sharedStorage, storages: u.storages || (u.sharedStorage ? u.storages : [{ id: uid(), text: "", photos: [] }]) })} style={chip(!!u.sharedStorage)}>📦 창고는 모든 층 같음</button>
            <button onClick={() => setU({ sharedSpot: !u.sharedSpot, spots: u.spots || [{ id: uid(), text: "", photos: [] }] })} style={chip(!!u.sharedSpot)}>📍 놓을 자리는 모든 층 같음</button>
          </div>
          {u.sharedStorage && <UmbPlaceEditor lab="📦 공통 꺼낼 곳 (창고)" ph="예: 지하 1층 청소용품 창고" noun="창고" list={(u.storages && u.storages.length) ? u.storages : [{ id: uid(), text: "", photos: [] }]} setToast={setToast} onChange={(nl) => setU({ storages: nl })} />}
          {u.sharedSpot && <UmbPlaceEditor lab="📍 공통 놓을 자리" ph="예: 각 층 출입문 안쪽 양옆" noun="자리" list={(u.spots && u.spots.length) ? u.spots : [{ id: uid(), text: "", photos: [] }]} setToast={setToast} onChange={(nl) => setU({ spots: nl })} />}

          <div style={{ marginTop: 14 }}><Eyebrow>층별 위치 안내</Eyebrow></div>
          <div style={{ fontSize: 11, color: C.sub, margin: "3px 0 8px", lineHeight: 1.5 }}>층마다 담당자가 다르면 아래 각 층에서 따로 고르세요 (고르지 않으면 위의 공통 담당자가 맡아요). 층마다 「꺼낼 창고」와 「놓을 자리」를 사진 + 한 줄 설명으로 남겨 두면, 처음 하는 사람도 헤매지 않아요.</div>
          {(u.floors || []).map((f, idx) => (
            <div key={f.id} style={{ background: C.tile, border: `1px solid ${C.line}`, padding: 10, marginBottom: 8 }}>
              {!f.name && <div style={{ fontSize: 11.5, color: C.amberDeep || "#B9720A", fontWeight: 800, marginBottom: 4 }}>⚠ 층 이름을 적어 주세요 (알림과 화면에 이 이름이 나와요)</div>}
              <div className="flex gap-2 items-center">
                <input value={f.name || ""} onChange={(e) => setFloor(f.id, { name: e.target.value })} placeholder="층 이름 (예: 11층)" style={{ ...inputStyle, flex: 1, ...(f.name ? {} : { border: `1.5px solid ${C.amber}` }) }} />
                <button onClick={() => setSEdit((p) => ({ ...p, umbrella: { ...p.umbrella, floors: p.umbrella.floors.filter((x) => x.id !== f.id) } }))} style={{ padding: 8 }}><Trash2 size={16} color={C.coral} /></button>
              </div>
              <div className="flex items-center gap-2" style={{ marginTop: 8 }}>
                <span style={{ fontSize: 11.5, fontWeight: 800, color: C.sub }}>☔ 이 층 우산꽂이 개수</span>
                <input type="text" inputMode="numeric" value={f.count === undefined || f.count === null ? "" : String(f.count)} placeholder={String(umbCount(u, null))} onChange={(e) => { const v = e.target.value.replace(/[^0-9]/g, "").slice(0, 3); setFloor(f.id, { count: v === "" ? "" : Number(v) }); }} style={{ ...inputStyle, width: 70 }} />
                <span style={{ fontSize: 11, color: C.sub }}>개 (비우면 기본 {umbCount(u, null)}개)</span>
              </div>
              {[["setupIds", "🌅 이 층 설치 담당 (선택)"], ["retrieveIds", "🌇 이 층 회수 담당 (선택)"]].map(([k, lab]) => (
                <div key={k} style={{ marginTop: 8 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 800, color: C.sub, marginBottom: 4 }}>{lab} — 비우면 공통 담당자</div>
                  <div className="flex gap-1.5 flex-wrap">
                    {sorted.map((w) => {
                      const cur = f[k] || [];
                      return <button key={w.id} onClick={() => setFloor(f.id, { [k]: cur.includes(w.id) ? cur.filter((x) => x !== w.id) : [...cur, w.id] })} style={chip(cur.includes(w.id))}>{w.name}</button>;
                    })}
                  </div>
                </div>
              ))}
              {[["storage", "storages", "📦 꺼낼 곳 (창고)", "예: 엘리베이터 앞 복도 끝 창고, 왼쪽 선반", "창고", u.sharedStorage], ["spot", "spots", "📍 놓을 자리", "예: 층 출입문 안쪽 양옆, 접수대 앞", "자리", u.sharedSpot]].map(([kind, key, lab, ph, noun, shared]) => {
                if (shared) return <div key={kind} style={{ marginTop: 10, fontSize: 12, color: C.sub }}>{lab}: 위의 「모든 층 공통」 안내를 써요</div>;
                const list = umbPlaces(f, kind).length ? umbPlaces(f, kind) : [{ id: uid(), text: "", photos: [] }];
                const moveTo = umbFloors(u).filter((x) => x.id !== f.id).map((x) => ({ id: x.id, name: x.name }));
                return <UmbPlaceEditor key={kind} lab={lab} ph={ph} noun={noun} list={list} setToast={setToast}
                  moveTo={moveTo} onMove={(pid, toId) => { setSEdit((p) => ({ ...p, umbrella: umbMovePlace(p.umbrella || {}, f.id, kind, pid, toId) })); setToast("옮겼어요. 아래 「저장」을 눌러야 적용돼요"); }}
                  onChange={(nl) => setFloor(f.id, kind === "storage" ? { storages: nl, storage: "", storagePhoto: null } : { spots: nl, spot: "", spotPhoto: null })} />;
              })}
            </div>
          ))}
          <Btn small kind="ghost" onClick={() => setU({ floors: [...(u.floors || []), { id: uid(), name: "", storage: "", storagePhoto: null, spot: "", spotPhoto: null }] })}>+ 층 추가</Btn>
          <div style={{ fontSize: 11, color: C.sub, marginTop: 8 }}>※ 설정은 아래 「저장」을 눌러야 적용돼요.</div>
        </div>
      )}
    </div>
  );
}

// 관리자: 저장된 현장의 실시간 우산꽂이 상태 + 수동 조절
function UmbrellaAdminPanel({ site, setToast }) {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [day, setDay] = useState("today");
  const u = site.umbrella || {};
  const floors = umbFloors(u);
  const load = useCallback(async () => { try { setSt(await umbGet(site.id)); } catch (e) { setToast("상태를 불러오지 못했어요"); } }, [site.id, setToast]);
  useEffect(() => { load(); }, [load]);
  const kstDate = (plus) => new Date(Date.now() + 9 * 3600000 + plus * 86400000).toISOString().slice(0, 10);
  const act = async (body, msg) => {
    setBusy(true);
    try { const j = await umbPost({ siteId: site.id, ...body }); setSt((p) => ({ ...(p || {}), state: j.state })); if (msg) setToast(msg); if (body.action === "manual") load(); }
    catch (e) { setToast("처리하지 못했어요"); }
    setBusy(false);
  };
  const sendTest = async () => {
    setBusy(true);
    try { const j = await umbPost({ action: "test", siteId: site.id }); setToast(j.sent ? `${j.sent}명에게 시험 알림을 보냈어요` : "알림을 받을 사람이 없어요 (담당자가 알림 켜기를 눌렀는지 확인)"); }
    catch (e) { setToast("시험 알림을 보내지 못했어요"); }
    setBusy(false);
  };
  const sendNow = async (phase) => {
    const label = phase === "setup" ? "설치" : "회수";
    const msg = window.prompt(`지금 ${label} 담당자에게 알림을 보냅니다.\n덧붙일 말이 있으면 적어 주세요 (없으면 비워 두세요)`, "");
    if (msg === null) return;
    setBusy(true);
    try { const j = await umbPost({ action: "notify", siteId: site.id, phase, message: msg }); setToast(j.sent ? `${j.sent}명에게 ${label} 알림을 보냈어요 (${(j.floors || []).join("·")})` : (j.reason || "알림을 받을 사람이 없어요")); }
    catch (e) { setToast("알림을 보내지 못했어요"); }
    setBusy(false);
  };
  const manual = st && st.state && st.state.manual;
  return (
    <div className="mb-3" style={{ background: C.tile, border: `1px solid ${C.aquaDeep}`, padding: 13 }}>
      <div className="flex items-center justify-between">
        <Eyebrow>☔ 우산꽂이 현황 (저장된 설정 기준)</Eyebrow>
        <button onClick={load} style={{ padding: 4 }}><RefreshCw size={14} color={C.sub} /></button>
      </div>
      {!st && <div style={{ fontSize: 12, color: C.sub, marginTop: 6 }}>불러오는 중…</div>}
      {st && (
        <div style={{ marginTop: 6 }}>
          {st.error && <div style={{ fontSize: 12, color: C.coral, fontWeight: 700, marginBottom: 6, lineHeight: 1.5 }}>날씨 확인 실패: {st.error}</div>}
          <div style={{ fontSize: 12.5, color: C.text, lineHeight: 1.7, fontWeight: 600 }}>
            <div>{umbDayText("오늘", st.today)}</div>
            <div>{umbDayText("내일", st.tomorrow)}</div>
          </div>
          <div style={{ marginTop: 8 }}>
            {floors.map((f) => {
              const fs = umbFloorState(st, f.id);
              return (
                <div key={f.id} className="flex items-center justify-between" style={{ fontSize: 12.5, padding: "4px 0", borderTop: `1px solid ${C.line}` }}>
                  <span style={{ fontWeight: 800 }}>{f.name || "층"}</span>
                  <span style={{ color: fs.out ? C.aquaDeep : C.sub, fontWeight: 700 }}>{fs.out ? "🟠 설치됨" : "창고 보관"}{fs.at ? ` · ${fs.byName || ""} ${umbWhen(fs.at)}` : ""}</span>
                </div>
              );
            })}
          </div>
          <div style={{ marginTop: 10, fontSize: 11.5, fontWeight: 800, color: C.sub }}>필요 여부 직접 지정 {manual ? `(현재: ${manual.date} ${manual.mode === "on" ? "필요" : "불필요"})` : "(현재: 날씨 자동)"}</div>
          <div className="flex gap-1.5 flex-wrap" style={{ marginTop: 5 }}>
            {[["today", "오늘"], ["tomorrow", "내일"]].map(([k, l]) => (
              <button key={k} onClick={() => setDay(k)} style={{ padding: "6px 10px", fontSize: 12, fontWeight: 800, background: day === k ? C.bg : C.tile, color: day === k ? "#fff" : C.sub, border: `1px solid ${C.line}` }}>{l}</button>
            ))}
            <button disabled={busy} onClick={() => act({ action: "manual", mode: "on", date: kstDate(day === "today" ? 0 : 1) }, "필요로 지정했어요")} style={{ padding: "6px 10px", fontSize: 12, fontWeight: 800, border: `1px solid ${C.aquaDeep}`, color: C.aquaDeep }}>필요</button>
            <button disabled={busy} onClick={() => act({ action: "manual", mode: "off", date: kstDate(day === "today" ? 0 : 1) }, "불필요로 지정했어요")} style={{ padding: "6px 10px", fontSize: 12, fontWeight: 800, border: `1px solid ${C.line}`, color: C.sub }}>불필요</button>
            <button disabled={busy} onClick={() => act({ action: "manual", mode: "auto" }, "날씨 자동으로 되돌렸어요")} style={{ padding: "6px 10px", fontSize: 12, fontWeight: 800, border: `1px solid ${C.line}`, color: C.sub }}>자동</button>
          </div>
          <div style={{ marginTop: 10, fontSize: 11.5, fontWeight: 800, color: C.sub }}>층 상태 한꺼번에 맞추기 (처음 시작할 때·꼬였을 때)</div>
          <div className="flex gap-1.5 flex-wrap" style={{ marginTop: 5 }}>
            <button disabled={busy} onClick={() => act({ action: "reset", out: false }, "모두 창고 보관으로 맞췄어요")} style={{ padding: "6px 10px", fontSize: 12, fontWeight: 800, border: `1px solid ${C.line}`, color: C.sub }}>모두 창고에 있음</button>
            <button disabled={busy} onClick={() => act({ action: "reset", out: true }, "모두 설치됨으로 맞췄어요")} style={{ padding: "6px 10px", fontSize: 12, fontWeight: 800, border: `1px solid ${C.line}`, color: C.sub }}>모두 설치됨</button>
            <button disabled={busy} onClick={() => sendNow("setup")} style={{ padding: "6px 10px", fontSize: 12, fontWeight: 800, border: `1px solid ${C.aquaDeep}`, color: C.aquaDeep }}>🌅 지금 설치 알림 보내기</button>
            <button disabled={busy} onClick={() => sendNow("retrieve")} style={{ padding: "6px 10px", fontSize: 12, fontWeight: 800, border: `1px solid ${C.aquaDeep}`, color: C.aquaDeep }}>🌇 지금 회수 알림 보내기</button>
            <button disabled={busy} onClick={sendTest} style={{ padding: "6px 10px", fontSize: 12, fontWeight: 800, border: `1px solid ${C.line}`, color: C.sub }}>🔔 시험 알림</button>
          </div>
        </div>
      )}
    </div>
  );
}

// 안 읽은 메시지 수 — 근무자는 내 대화방의 안 읽은 수, 관리자는 전체 합계와 근무자별 요약(inbox)
function useChatUnread(role, workerId) {
  const [unread, setUnread] = useState(0);
  const [inbox, setInbox] = useState({});
  const load = useCallback(async () => {
    try {
      if (role === "admin") {
        const d = await chatGet("action=inbox");
        const ib = d.inbox || {};
        setInbox(ib);
        setUnread(Object.values(ib).reduce((s, e) => s + (e.unreadA || 0), 0));
      } else if (workerId) {
        const d = await chatGet(`action=unread&workerId=${encodeURIComponent(workerId)}`);
        setUnread(d.unread || 0);
      }
    } catch (e) { /* 일시적인 네트워크 오류는 무시하고 다음 확인 때 다시 시도 */ }
  }, [role, workerId]);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, role === "admin" ? 8000 : 12000);
    const onVis = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [load, role]);
  return { unread, inbox, reload: load };
}
const chatDayLabel = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${WD[d.getDay()]})`;
};
const chatTime = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

function ChatRoom({ role, workerId, workerName, onBack, setToast }) {
  useBackClose(true, onBack);
  const me = role === "admin" ? "admin" : "worker";
  const [msgs, setMsgs] = useState([]);
  const [readOther, setReadOther] = useState("");
  const [text, setText] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [offline, setOffline] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [viewImg, setViewImg] = useState(null);
  const [pushState, setPushState] = useState(() => (chatPushSupported() ? Notification.permission : "unsupported"));
  const lastAtRef = useRef("");
  const listRef = useRef(null);
  const stickRef = useRef(true);
  const fileRef = useRef(null);
  const inputRef = useRef(null);
  const pushOwner = me === "admin" ? "admin" : workerId;

  const merge = useCallback((incoming) => {
    setMsgs((prev) => {
      const map = new Map(prev.map((m) => [m.id, m]));
      incoming.forEach((m) => map.set(m.id, m));
      return [...map.values()].sort((a, b) => (a.at || "").localeCompare(b.at || ""));
    });
  }, []);
  const markRead = useCallback(() => {
    chatPost({ action: "read", workerId, by: me }).catch(() => {});
  }, [workerId, me]);
  const poll = useCallback(async () => {
    try {
      const qs = `action=thread&workerId=${encodeURIComponent(workerId)}` + (lastAtRef.current ? `&since=${encodeURIComponent(lastAtRef.current)}` : "");
      const d = await chatGet(qs);
      setOffline(false);
      if (d.messages.length) {
        merge(d.messages);
        lastAtRef.current = d.messages[d.messages.length - 1].at;
        if (d.messages.some((m) => m.from !== me)) markRead();
      }
      setReadOther(me === "admin" ? d.readW : d.readA);
      setLoaded(true);
    } catch (e) { setOffline(true); }
  }, [workerId, me, merge, markRead]);

  useEffect(() => {
    poll().then(() => markRead());
    const t = setInterval(() => { if (document.visibilityState === "visible") poll(); }, CHAT_POLL_MS);
    const onVis = () => { if (document.visibilityState === "visible") { poll(); markRead(); } };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [poll, markRead]);
  // 이미 알림을 허용한 기기는 구독 정보를 조용히 다시 등록(만료 대비)
  useEffect(() => {
    if (chatPushSupported() && Notification.permission === "granted") enableChatPush(pushOwner, false).catch(() => {});
  }, [pushOwner]);

  useEffect(() => {
    const el = listRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [msgs, loaded]);
  const onScroll = () => {
    const el = listRef.current;
    if (el) stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
  };

  const deliver = async (local) => {
    try {
      const r = await chatPost({ action: "send", workerId, workerName, from: me, text: local.text, imageId: local.imageId, cid: local.id });
      merge([r.message]);
    } catch (e) {
      merge([{ ...local, pending: false, failed: true }]);
    }
  };
  const newLocal = (extra) => ({ id: uid() + Date.now().toString(36), from: me, at: new Date().toISOString(), pending: true, ...extra });
  const submit = () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    stickRef.current = true;
    const local = newLocal({ text: t.slice(0, 1000) });
    merge([local]);
    deliver(local);
    if (inputRef.current) inputRef.current.style.height = "auto";
  };
  const retry = (m) => { const l = { ...m, failed: false, pending: true }; merge([l]); deliver(l); };
  const pickImage = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    if (!f.type.startsWith("image/")) { setToast && setToast("사진만 보낼 수 있어요"); return; }
    setUploading(true);
    try {
      const imageId = await uploadPhoto(f);
      stickRef.current = true;
      const local = newLocal({ imageId });
      merge([local]);
      deliver(local);
    } catch (err) {
      setToast && setToast("사진을 보내지 못했어요. 다시 시도해 주세요");
    }
    setUploading(false);
  };
  const turnOnPush = async () => {
    try {
      const r = await enableChatPush(pushOwner, true);
      if (r === "ok") { setPushState("granted"); setToast && setToast("새 메시지 알림을 켰어요"); }
      else if (r === "denied") { setPushState("denied"); setToast && setToast("알림이 차단돼 있어요. 휴대폰 설정에서 이 앱의 알림을 허용해 주세요"); }
      else if (r === "server-off") setToast && setToast("알림 서버 설정이 아직 안 돼 있어요. 관리자에게 문의해 주세요");
      else setToast && setToast("이 기기에서는 알림을 켤 수 없어요(홈 화면에 앱으로 추가한 뒤 다시 시도해 주세요)");
    } catch (e) { setToast && setToast("알림을 켜지 못했어요. 잠시 후 다시 시도해 주세요"); }
  };

  const title = me === "admin" ? workerName : "관리자";
  const lastMine = (() => { for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].from === me && !msgs[i].pending && !msgs[i].failed) return msgs[i].id; return null; })();
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 60, background: C.bg, display: "flex", flexDirection: "column", fontFamily: SANS }}>
      <div className="flex items-center gap-2 px-3" style={{ height: 54, borderBottom: `1px solid ${C.lineDark}`, flexShrink: 0, paddingTop: "env(safe-area-inset-top)" }}>
        <button onClick={onBack} className="flex items-center justify-center" style={{ width: 36, height: 36 }}><ChevronLeft size={22} color={C.onDark} /></button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 15.5, fontWeight: 900, color: C.onDark, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{title}</div>
          <div style={{ fontSize: 10.5, color: offline ? C.coral : C.onDarkSub }}>{offline ? "연결이 불안정해요 — 다시 연결 중" : me === "admin" ? "근무자와 1:1 대화" : "관리자와 1:1 대화"}</div>
        </div>
        {pushState !== "unsupported" && pushState !== "granted" && (
          <button onClick={turnOnPush} className="flex items-center gap-1" style={{ background: C.aqua, color: C.bg, fontSize: 11, fontWeight: 900, padding: "6px 9px" }}>
            <Bell size={12} /> 알림 켜기
          </button>
        )}
      </div>

      <div ref={listRef} onScroll={onScroll} style={{ flex: 1, overflowY: "auto", padding: "12px 12px 6px", WebkitOverflowScrolling: "touch" }}>
        {!loaded && <div className="flex justify-center" style={{ padding: 30 }}><Loader2 className="animate-spin" size={20} color={C.aqua} /></div>}
        {loaded && msgs.length === 0 && (
          <div style={{ textAlign: "center", color: C.onDarkSub, fontSize: 13, padding: "40px 20px", lineHeight: 1.7 }}>
            {me === "admin" ? `${workerName}님과의 첫 대화예요.` : "관리자에게 궁금한 점이나 전달할 내용을 보내 보세요."}
          </div>
        )}
        {msgs.map((m, i) => {
          const mine = m.from === me;
          const showDay = i === 0 || chatDayLabel(msgs[i - 1].at) !== chatDayLabel(m.at);
          const read = mine && m.id === lastMine && readOther && m.at <= readOther;
          return (
            <div key={m.id}>
              {showDay && <div style={{ textAlign: "center", margin: "12px 0 8px" }}><span style={{ fontSize: 10.5, color: C.onDarkSub, background: C.bgSoft, padding: "3px 10px", borderRadius: 999 }}>{chatDayLabel(m.at)}</span></div>}
              <div className="flex items-end gap-1.5" style={{ justifyContent: mine ? "flex-end" : "flex-start", marginTop: 5 }}>
                {mine && (
                  <div style={{ fontSize: 9.5, color: m.failed ? C.coral : C.onDarkSub, textAlign: "right", flexShrink: 0, lineHeight: 1.3 }}>
                    {m.failed ? <button onClick={() => retry(m)} style={{ color: C.coral, fontWeight: 900 }}>↻ 다시 보내기</button> : m.pending ? "전송 중" : (<>{read ? <span style={{ color: C.aqua, fontWeight: 800 }}>읽음<br /></span> : null}{chatTime(m.at)}</>)}
                  </div>
                )}
                <div style={{
                  maxWidth: "74%", padding: m.imageId && !m.text ? 4 : "9px 12px", fontSize: 14.5, lineHeight: 1.5, wordBreak: "break-word", whiteSpace: "pre-wrap",
                  background: mine ? C.aqua : C.tile, color: C.text, borderRadius: 14,
                  borderBottomRightRadius: mine ? 4 : 14, borderBottomLeftRadius: mine ? 14 : 4, opacity: m.pending ? 0.7 : 1,
                }}>
                  {m.imageId && <img src={photoUrl(m.imageId)} alt="사진" loading="lazy" onClick={() => setViewImg(m.imageId)}
                    style={{ display: "block", maxWidth: "100%", maxHeight: 260, borderRadius: 10, cursor: "pointer", marginBottom: m.text ? 6 : 0 }} />}
                  {m.text}
                </div>
                {!mine && <div style={{ fontSize: 9.5, color: C.onDarkSub, flexShrink: 0 }}>{chatTime(m.at)}</div>}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-end gap-2 px-3 pt-2" style={{ borderTop: `1px solid ${C.lineDark}`, background: C.bg, flexShrink: 0, paddingBottom: "calc(10px + env(safe-area-inset-bottom))" }}>
        <input ref={fileRef} type="file" accept="image/*" onChange={pickImage} style={{ display: "none" }} />
        <button onClick={() => fileRef.current && fileRef.current.click()} disabled={uploading} className="flex items-center justify-center"
          style={{ width: 42, height: 42, background: C.bgSoft, border: `1px solid ${C.lineDark}`, flexShrink: 0, borderRadius: 12 }}>
          {uploading ? <Loader2 className="animate-spin" size={17} color={C.onDarkSub} /> : <Camera size={18} color={C.onDark} />}
        </button>
        <textarea ref={inputRef} value={text} rows={1} placeholder="메시지를 입력하세요"
          onChange={(e) => { setText(e.target.value); e.target.style.height = "auto"; e.target.style.height = Math.min(e.target.scrollHeight, 110) + "px"; }}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !("ontouchstart" in window)) { e.preventDefault(); submit(); } }}
          style={{ flex: 1, background: C.bgSoft, color: C.onDark, border: `1px solid ${C.lineDark}`, borderRadius: 12, padding: "10px 12px", fontSize: 15, resize: "none", outline: "none", maxHeight: 110, lineHeight: 1.4, fontFamily: SANS }} />
        <button onClick={submit} disabled={!text.trim()} className="flex items-center justify-center"
          style={{ width: 42, height: 42, background: text.trim() ? C.aqua : C.bgSoft, flexShrink: 0, borderRadius: 12, border: `1px solid ${text.trim() ? C.aqua : C.lineDark}` }}>
          <Send size={17} color={text.trim() ? C.bg : C.onDarkSub} />
        </button>
      </div>

      {viewImg && (
        <div onClick={() => setViewImg(null)} className="flex items-center justify-center" style={{ position: "fixed", inset: 0, zIndex: 70, background: "rgba(0,0,0,0.92)" }}>
          <img src={photoUrl(viewImg)} alt="사진" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
          <button onClick={() => setViewImg(null)} style={{ position: "absolute", top: "calc(14px + env(safe-area-inset-top))", right: 14 }}><X size={26} color="#fff" /></button>
        </div>
      )}
    </div>
  );
}

// 관리자: 근무자별 대화 목록 → 대화방
function ChatAdminView({ data, inbox, onReload, setToast, initialWorkerId }) {
  const [room, setRoom] = useState(() => {
    if (initialWorkerId) { const w = (data.workers || []).find((x) => x.id === initialWorkerId); if (w) return { id: w.id, name: w.name }; }
    return null;
  });
  const [q, setQ] = useState("");
  const rows = useMemo(() => {
    const list = (data.workers || []).map((w) => ({ w, e: inbox[w.id] }));
    const filtered = q.trim() ? list.filter((r) => r.w.name.includes(q.trim())) : list;
    return filtered.sort((a, b) => {
      const ta = a.e ? a.e.lastAt : "", tb = b.e ? b.e.lastAt : "";
      if (ta && tb) return tb.localeCompare(ta);
      if (ta) return -1;
      if (tb) return 1;
      return a.w.name.localeCompare(b.w.name, "ko");
    });
  }, [data.workers, inbox, q]);
  const fmt = (iso) => {
    const d = new Date(iso);
    return dKey(d) === dKey(new Date()) ? chatTime(iso) : `${d.getMonth() + 1}/${d.getDate()}`;
  };
  if (room) return <ChatRoom role="admin" workerId={room.id} workerName={room.name} onBack={() => { setRoom(null); onReload(); }} setToast={setToast} />;
  return (
    <div className="px-4 pt-3 pb-8" style={{ flex: 1 }}>
      <div className="flex items-center gap-2" style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}`, padding: "0 12px", height: 42 }}>
        <Search size={15} color={C.onDarkSub} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="근무자 이름 검색"
          style={{ flex: 1, background: "transparent", border: "none", outline: "none", color: C.onDark, fontSize: 14, fontFamily: SANS }} />
      </div>
      <div className="flex flex-col gap-2 mt-3">
        {rows.length === 0 && <div style={{ color: C.onDarkSub, fontSize: 13, textAlign: "center", padding: 30 }}>근무자가 없어요</div>}
        {rows.map(({ w, e }) => (
          <Tile key={w.id} onClick={() => setRoom({ id: w.id, name: w.name })} style={{ padding: "12px 14px" }}>
            <div className="flex items-center gap-3">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="flex items-center justify-between gap-2">
                  <div style={{ fontSize: 14.5, fontWeight: 800, color: C.text }}>{w.name}</div>
                  {e && e.lastAt && <div style={{ fontSize: 10.5, color: C.sub, flexShrink: 0 }}>{fmt(e.lastAt)}</div>}
                </div>
                <div className="flex items-center justify-between gap-2" style={{ marginTop: 2 }}>
                  <div style={{ fontSize: 12.5, color: C.sub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {e && e.lastAt ? `${e.lastFrom === "admin" ? "나: " : ""}${e.lastText}` : "대화 시작하기"}
                  </div>
                  {e && e.unreadA > 0 && (
                    <span style={{ minWidth: 18, height: 18, borderRadius: 999, background: C.red, color: "#fff", fontSize: 10.5, fontWeight: 900, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 5px", flexShrink: 0 }}>{e.unreadA > 99 ? "99+" : e.unreadA}</span>
                  )}
                </div>
              </div>
            </div>
          </Tile>
        ))}
      </div>
    </div>
  );
}

/* ─────────────────────────  품의서(구매 승인 요청)  ───────────────────────── */
// 관리자가 작성 → 링크를 카톡 등으로 대표에게 전달 → 대표가 링크에서 승인/반려 + 지시사항 입력. 서버: netlify/functions/approval.js (/api/approval)
const apFetch = async (qs, body) => {
  const r = await fetch(`/api/approval${qs || ""}`, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  let j = {}; try { j = await r.json(); } catch (e) { /* 응답이 비어 있으면 그대로 */ }
  if (!r.ok) { const err = new Error(j.error || "failed"); err.code = j.error; err.left = j.left; err.status = r.status; throw err; }
  return j;
};
// 대표에게 보낼 링크의 토큰은 서버에 원문이 없어서, 만든 기기에만 저장해 둠(다른 기기에서는 '새 링크 만들기' 사용)
const apTokKey = (id, key) => (key && key !== "ceo" ? `apTok:${id}:${key}` : `apTok:${id}`); // 대표 토큰은 예전 저장 방식 그대로
const apTokGet = (id, key) => { try { return localStorage.getItem(apTokKey(id, key)) || ""; } catch (e) { return ""; } };
const apTokSet = (id, t, key) => { try { localStorage.setItem(apTokKey(id, key), t); } catch (e) { /* 저장 불가 환경이면 무시 */ } };
// 서명 방식 문서의 진행 상태(다음 결재 대기자)
const apNext = (doc) => (Array.isArray(doc.signers) ? doc.signers.find((x) => !x.sig) || null : null);
const apChipText = (doc) => {
  if (doc.status === "pending" && Array.isArray(doc.signers)) { const n = apNext(doc); return n ? `${n.role} 서명 대기` : "승인 대기"; }
  return null;
};
const apLink = (id, token) => `${window.location.origin}/?approve=${id}.${token}`;
const apStatusInfo = {
  pending: ["승인 대기", "#B45309", "#FEF3C7"],
  approved: ["승인됨", "#047857", "#D1FAE5"],
  rejected: ["반려됨", "#B91C1C", "#FEE2E2"],
};
const escH = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nl2br = (s) => escH(s).replace(/\n/g, "<br/>");
const apKorDate = (k) => { if (!k) return "0000년 00월 00일"; const [y, m, d] = k.split("-"); return `${y}년 ${m}월 ${d}일`; };
const apShort = (iso) => { if (!iso) return ""; const d = new Date(iso); return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}`; };
// 단위 선택 — 자주 쓰는 단위 목록에서 고르거나 "직접 입력"으로 자유롭게 작성
const UNIT_PRESETS = ["개", "박스", "롤", "팩", "세트", "병", "통", "장", "켤레", "포", "kg", "L"];
function UnitPicker({ value, onChange, style }) {
  const v = value == null ? "" : value;
  const custom = v !== "" && !UNIT_PRESETS.includes(v);
  const [manual, setManual] = useState(false);
  const showText = manual || custom;
  return (
    <>
      <select value={showText ? "__c" : (v || "개")} onChange={(e) => {
        if (e.target.value === "__c") { setManual(true); onChange(""); } else { setManual(false); onChange(e.target.value); }
      }} style={{ ...inputStyle, ...style }}>
        {UNIT_PRESETS.map((u) => <option key={u} value={u}>{u}</option>)}
        <option value="__c">직접 입력</option>
      </select>
      {showText && <input value={v} onChange={(e) => onChange(e.target.value)} placeholder="단위 직접 입력 (예: 말, 갑)" style={{ ...inputStyle, flexBasis: "100%", ...(style && style.background ? { background: style.background } : {}) }} />}
    </>
  );
}
const unitOf = (u) => (u && String(u).trim()) || "";
// 구매 정보 계산 — 단가는 부가세 별도 금액. 공급가액 = 단가×수량, 부가세 10%, 합계(VAT 포함)
const vatCalc = (unitPrice, qty) => {
  if (unitPrice === "" || unitPrice == null || Number.isNaN(Number(unitPrice))) return null;
  const supply = Math.round(Number(unitPrice) * (Number(qty) || 1));
  const vat = Math.round(supply * 0.1);
  return { supply, vat, total: supply + vat };
};
const apCalc = (f) => {
  const supply = (f.items || []).reduce((s, it) => s + Math.round((Number(it.qty) || 0) * (Number(it.price) || 0)), 0);
  const vat = f.vatIncluded ? 0 : Math.round(supply * 0.1);
  return { supply, vat, total: supply + vat };
};
const AP_CIRC = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"];
// 품의서 양식(HTML) — 업로드해 주신 한글 양식의 구성을 그대로 따름. 화면 표시와 PDF 만들기에 같이 씀
function approvalHtml(doc) {
  const f = doc.form || {};
  const c = apCalc(f);
  const bd = "1px solid #222";
  const th = `border:${bd};background:#EDEDED;font-weight:700;text-align:center;padding:7px 4px;font-size:13px;letter-spacing:2px;white-space:nowrap`;
  const td = `border:${bd};padding:7px 10px;font-size:13px`;
  const items = (f.items || []).map((it, i) => {
    const line = Math.round((Number(it.qty) || 0) * (Number(it.price) || 0));
    return `${i === 0 ? "" : "&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;"}${AP_CIRC[i] || `(${i + 1})`}${escH(it.name)} ${money(Number(it.qty) || 0)}${escH(it.unit)} (${it.est ? "예상단가" : "단가"} ${money(Number(it.price) || 0)}원 × ${money(Number(it.qty) || 0)} = ${money(line)}원)`;
  }).join("<br/>") + ((f.items || []).some((it) => it.est) ? `<br/><span style="font-size:12px;color:#444">&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;※ 예상단가 품목은 온라인 소매가 기준이며, 실제 금액은 구매 후 정산함.</span>` : "");
  const body = `${f.intro ? nl2br(f.intro) + "<br/><br/>" : ""}<div style="text-align:center">- 아 래 -</div><br/>
    1. 공급처 : ${escH(f.supplier)}<br/>
    2. 공급품목 : ${items || "-"}<br/>
    3. 납품 예정 일자 : ${apKorDate(f.deliverDate)}<br/>
    4. 대금 예정 금액 : ${f.vatIncluded ? `합 계 ${money(c.total)}원 (부가세 포함)` : `공급가 ${money(c.supply)}원<br/>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;V A T ${money(c.vat)}원<br/>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<b>합 계 ${money(c.total)}원</b>`}<br/>
    5. 대금 지급 일자 : ${apKorDate(f.payDate)}<br/>
    6. 대금 지급 방법 : ${escH(f.payMethod)}${f.payNote ? `<br/>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;${nl2br(f.payNote)}` : ""}`;
  const dec = doc.status === "approved" ? `<div style="color:#C0392B;font-weight:900;font-size:15px;border:2px solid #C0392B;border-radius:50%;display:inline-block;padding:5px 7px">승인</div><div style="font-size:10px;margin-top:2px">${apShort(doc.decidedAt)}</div>`
    : doc.status === "rejected" ? `<div style="color:#555;font-weight:900;font-size:14px">반려</div><div style="font-size:10px;margin-top:2px">${apShort(doc.decidedAt)}</div>` : "";
  const sign = (s) => `<td style="${td};height:54px;text-align:center;width:72px;padding:3px">${s}</td>`;
  // 서명 방식 문서: 담당·이사·대표가 각자 직접 그린 서명을 결재란에 넣음. 예전 문서(서명 없음)는 기존 표시 그대로
  const sgs = Array.isArray(doc.signers) ? doc.signers : null;
  const sigCell = (x) => (x.sig
    ? `<img src="${x.sig}" style="max-width:64px;max-height:36px;display:block;margin:0 auto"/><div style="font-size:10px;margin-top:1px">${apShort(x.at)}</div>`
    : x.rejected ? `<div style="color:#B91C1C;font-weight:900;font-size:14px">반려</div><div style="font-size:10px;margin-top:2px">${apShort(x.at)}</div>` : "");
  const approvalBox = sgs
    ? `<table style="border-collapse:collapse"><tr><td rowspan="2" style="${th};width:26px;letter-spacing:0;line-height:1.5">결<br/>재<br/>란</td>${sgs.map((x) => `<td style="${th};width:72px">${x.role.split("").join(" ")}</td>`).join("")}</tr>
    <tr>${sgs.map((x) => sign(sigCell(x))).join("")}</tr></table>`
    : `<table style="border-collapse:collapse"><tr><td rowspan="2" style="${th};width:26px;letter-spacing:0;line-height:1.5">결<br/>재<br/>란</td><td style="${th};width:72px">담 당</td><td style="${th};width:72px">이 사</td><td style="${th};width:72px">대 표</td></tr>
    <tr>${sign(`<div style="font-size:12px;font-weight:700">${escH(f.authorName)}</div><div style="font-size:10px;margin-top:2px">${apShort(f.writeDate ? f.writeDate + "T00:00:00" : doc.createdAt)}</div>`)}${sign("")}${sign(dec)}</tr></table>`;
  return `<div style="width:720px;background:#fff;color:#111;font-family:'Malgun Gothic','Apple SD Gothic Neo','Noto Sans KR',sans-serif;padding:26px 28px;box-sizing:border-box">
  <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:14px">
    <div style="flex:1;text-align:center;font-size:30px;font-weight:900;letter-spacing:14px;padding-top:26px">품 의 서</div>
    ${approvalBox}
  </div>
  <table style="border-collapse:collapse;width:100%;table-layout:fixed">
    <tr><td style="${th};width:15%">문 서 번 호</td><td style="${td};width:35%;text-align:center">${escH(f.docNo) || "&nbsp;"}</td><td style="${th};width:15%">부 서</td><td style="${td};width:35%">${escH(f.dept)}</td></tr>
    <tr><td style="${th}">작 성 일 자</td><td style="${td};text-align:center">${apKorDate(f.writeDate)}</td><td style="${th}">직 급</td><td style="${td}">${escH(f.authorRank)}</td></tr>
    <tr><td style="${th}">시 행 일 자</td><td style="${td};text-align:center">${apKorDate(f.execDate)}</td><td style="${th}">기 안 자</td><td style="${td}">${escH(f.authorName)}</td></tr>
    <tr><td style="${th}">수 신/참 조</td><td style="${td};text-align:center">${escH(f.to || "품 의")}</td><td style="${th}">협 조 부 서</td><td style="${td}">${escH(f.coop)}</td></tr>
    <tr><td style="${th}">제 목</td><td style="${td}" colspan="3">${escH(f.title)}</td></tr>
    <tr><td style="${th};letter-spacing:6px" colspan="4">품 의 내 용</td></tr>
    <tr><td style="${td};line-height:1.75;min-height:300px;height:300px;vertical-align:top;padding:14px 14px" colspan="4">${body}</td></tr>
    <tr><td style="${th};letter-spacing:4px" colspan="2">총 예 상 비 용 (원)</td><td style="${td};text-align:center" colspan="2">(₩${money(c.total)})</td></tr>
    <tr><td style="${th}">첨 부</td><td style="${td}" colspan="3">${escH(f.attachments)}</td></tr>
    <tr><td style="${th}">비 고</td><td style="${td};height:48px;vertical-align:top" colspan="3">${nl2br(f.remark)}</td></tr>
  </table>
  <div style="text-align:center;font-weight:700;font-size:13.5px;margin:12px 0">위와 같은 사유로 품의 하오니 재가하여 주시기 바랍니다.</div>
  <table style="border-collapse:collapse;width:100%"><tr><td style="${th};letter-spacing:3px">• 대표자 지시사항 •</td></tr>
  <tr><td style="${td};height:74px;vertical-align:top;white-space:normal">${nl2br(doc.directive)}</td></tr></table>
</div>`;
}
const apFileName = (doc) => `품의서_${(doc.form.title || "품의서").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 40)}.pdf`;
async function apSavePdf(doc, setToast) {
  try {
    const blob = await htmlToPdfBlob(approvalHtml(doc), 720);
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = apFileName(doc);
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    setToast("PDF를 저장했어요");
  } catch (e) { setToast("PDF를 만들지 못했어요"); }
}
// 화면 폭에 맞춰 줄여서 보여줌(양식은 720px 기준)
function ScaledHtml({ html }) {
  const wrap = useRef(null), inner = useRef(null);
  const [k, setK] = useState(1), [h, setH] = useState(0);
  const fit = useCallback(() => {
    if (!wrap.current || !inner.current) return;
    const s = Math.min(1, wrap.current.clientWidth / 720);
    setK(s); setH(inner.current.offsetHeight * s);
  }, []);
  useEffect(() => { fit(); window.addEventListener("resize", fit); return () => window.removeEventListener("resize", fit); }, [fit, html]);
  return (
    <div ref={wrap} style={{ width: "100%", height: h || "auto", overflow: "hidden", background: "#fff", boxShadow: "0 2px 10px rgba(0,0,0,0.25)" }}>
      <div ref={inner} style={{ width: 720, transform: `scale(${k})`, transformOrigin: "top left" }} dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
function useApprovalDocs(ms) {
  const [docs, setDocs] = useState(null);
  const load = useCallback(async () => {
    try { const j = await apFetch("?action=list"); setDocs(j.docs || []); } catch (e) { /* 일시 오류는 다음 확인 때 다시 */ }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, ms);
    const onVis = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [load, ms]);
  return { docs, reload: load };
}
const apChip = (status, doc) => {
  const [label0, col, bg] = apStatusInfo[status] || apStatusInfo.pending;
  const label = (doc && apChipText(doc)) || label0;
  return <span style={{ fontSize: 10.5, fontWeight: 900, color: col, background: bg, padding: "2px 7px", whiteSpace: "nowrap" }}>{label}</span>;
};

// 관리자: 품의서 목록 · 작성 · 상세(카톡 보내기, PDF)
function ApprovalAdmin({ data, onClose, setToast }) {
  useBackClose(true, onClose);
  const { docs, reload } = useApprovalDocs(15000);
  const [editing, setEditing] = useState(null); // { id|null, form }
  const [viewId, setViewId] = useState(null);
  const [pinAsk, setPinAsk] = useState(null); // 새 링크 만들 때 승인 비밀번호 입력
  const [busy, setBusy] = useState(false);
  const view = viewId && docs ? docs.find((d) => d.id === viewId) : null;

  const newForm = () => {
    let last = {};
    try { last = JSON.parse(localStorage.getItem("apLast") || "{}"); } catch (e) { last = {}; }
    const now = new Date();
    return {
      docNo: "", dept: last.dept || "", authorRank: last.authorRank || "", authorName: last.authorName || "",
      writeDate: dKey(now), execDate: dKey(now), to: "품 의", coop: "", title: "", intro: "", supplier: "",
      items: [{ name: "", qty: 1, unit: "", price: 0 }], vatIncluded: false, deliverDate: "", payDate: "", payMethod: "", payNote: "", attachments: "", remark: "",
    };
  };
  const share = async (doc, token, role) => {
    const link = apLink(doc.id, token);
    const c = apCalc(doc.form);
    const text = `[품의서 ${role ? role + " 서명 요청" : "승인 요청"}]\n${doc.form.title || "구매 품의"}\n합계 ${money(c.total)}원\n링크를 열어 확인하고 ${role ? "직접 서명해 " : ""}승인/반려해 주세요.`;
    try {
      if (navigator.share) { await navigator.share({ title: "품의서 승인 요청", text, url: link }); return; }
    } catch (e) { if (e && e.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(`${text}\n${link}`); setToast("링크를 복사했어요. 카톡에 붙여넣어 보내 주세요"); }
    catch (e) { window.prompt("아래 링크를 복사해서 카톡으로 보내 주세요", link); }
  };
  const sendPdf = async (doc) => {
    setBusy(true);
    try {
      const blob = await htmlToPdfBlob(approvalHtml(doc), 720);
      const file = new File([blob], apFileName(doc), { type: "application/pdf" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: "품의서" });
      else setToast("이 기기에서는 파일 공유를 지원하지 않아요. PDF 저장 후 카톡에 첨부해 주세요");
    } catch (e) { if (!e || e.name !== "AbortError") setToast("PDF를 보내지 못했어요"); }
    setBusy(false);
  };
  const sendLink = (doc, key, role) => {
    const tok = apTokGet(doc.id, key);
    if (!tok) { if (doc.noPin) { relink(doc, key, role); return; } setPinAsk({ doc, pin: "", key, role }); return; }
    share(doc, tok, role);
  };
  const relink = async (docIn, keyIn, roleIn) => {
    const d = docIn || pinAsk.doc;
    const key = docIn ? keyIn : pinAsk.key, role = docIn ? roleIn : pinAsk.role;
    setBusy(true);
    try {
      const j = await apFetch("", { action: "relink", id: d.id, key: key || "ceo", pin: docIn ? "" : pinAsk.pin });
      apTokSet(d.id, j.token, key);
      setPinAsk(null); setBusy(false);
      share(d, j.token, role);
    } catch (e) { setBusy(false); setToast(e.code === "pin" ? "승인 비밀번호가 맞지 않아요" : "새 링크를 만들지 못했어요"); }
  };
  const remove = async (doc) => {
    if (!window.confirm(`"${doc.form.title || "품의서"}"를 삭제할까요? 대표에게 보낸 링크도 열리지 않게 돼요.`)) return;
    try { await apFetch("", { action: "delete", id: doc.id }); setViewId(null); reload(); setToast("삭제했어요"); } catch (e) { setToast("삭제하지 못했어요"); }
  };

  const Header = ({ title, onBack }) => (
    <div className="flex items-center gap-2 px-3" style={{ height: 54, borderBottom: `1px solid ${C.lineDark}`, flexShrink: 0, paddingTop: "env(safe-area-inset-top)" }}>
      <button onClick={onBack} className="flex items-center justify-center" style={{ width: 36, height: 36 }}><ChevronLeft size={22} color={C.onDark} /></button>
      <div style={{ flex: 1, fontSize: 15.5, fontWeight: 900, color: C.onDark }}>{title}</div>
    </div>
  );

  if (editing) return <ApprovalEditor data={data} docs={docs || []} init={editing} setToast={setToast}
    onCancel={() => setEditing(null)}
    onSaved={(doc) => { setEditing(null); reload(); setViewId(doc.id); }} />;

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 55, background: C.bg, display: "flex", flexDirection: "column", fontFamily: SANS }}>
      <Header title={view ? "품의서" : "품의서"} onBack={() => (view ? setViewId(null) : onClose())} />
      <div style={{ flex: 1, overflowY: "auto", padding: "14px 14px 40px", WebkitOverflowScrolling: "touch" }}>
        <div style={{ maxWidth: 760, margin: "0 auto" }}>
          {!view && (
            <>
              <Btn full onClick={() => setEditing({ id: null, form: newForm() })}>＋ 새 품의서 작성</Btn>
              <div style={{ fontSize: 11.5, color: C.onDarkSub, margin: "10px 2px 8px", lineHeight: 1.6 }}>작성하면서 담당 서명을 하고, 이사님·대표님께는 각자 링크를 보내 직접 서명을 받아요. 서명·승인·반려되면 이 앱으로 알림이 와요.</div>
              {docs === null && <div className="flex justify-center" style={{ padding: 30 }}><Loader2 className="animate-spin" size={20} color={C.aqua} /></div>}
              {docs && docs.length === 0 && <div style={{ textAlign: "center", color: C.onDarkSub, fontSize: 13, padding: "40px 10px" }}>작성한 품의서가 없어요.</div>}
              {(docs || []).map((d) => (
                <Tile key={d.id} onClick={() => setViewId(d.id)} style={{ padding: "12px 14px", marginBottom: 8 }}>
                  <div className="flex items-center justify-between gap-2">
                    <div style={{ fontSize: 14.5, fontWeight: 800, color: C.text, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{d.form.title || "(제목 없음)"}</div>
                    {apChip(d.status, d)}
                  </div>
                  <div className="flex items-center justify-between" style={{ marginTop: 4, fontSize: 12, color: C.sub }}>
                    <span>{d.form.docNo} · {d.form.writeDate}</span>
                    <span style={{ color: C.coral, fontWeight: 900 }}>{money(apCalc(d.form).total)}원</span>
                  </div>
                  {d.status !== "pending" && d.directive && <div style={{ marginTop: 6, fontSize: 12, color: C.text, background: C.tileSoft, padding: "5px 7px" }}>대표 지시: {d.directive}</div>}
                </Tile>
              ))}
            </>
          )}
          {view && (
            <>
              <div className="flex items-center justify-between" style={{ marginBottom: 8 }}>
                <div>{apChip(view.status, view)} <span style={{ fontSize: 11.5, color: C.onDarkSub, marginLeft: 6 }}>{view.decidedAt ? `${apShort(view.decidedAt)} 결재` : ""}</span></div>
              </div>
              {view.status !== "pending" && view.directive && (
                <div style={{ background: C.tile, padding: "10px 12px", marginBottom: 10, fontSize: 13, color: C.text, borderLeft: `3px solid ${view.status === "approved" ? "#047857" : "#B91C1C"}` }}>
                  <b>대표자 지시사항</b><br />{view.directive}
                </div>
              )}
              <ScaledHtml html={approvalHtml(view)} />
              <div className="grid grid-cols-2 gap-2" style={{ marginTop: 12 }}>
                {Array.isArray(view.signers)
                  ? (view.status === "pending" ? view.signers.filter((x) => x.key !== "author" && !x.sig).map((x) => (
                      <Btn key={x.key} full disabled={busy} onClick={() => sendLink(view, x.key, x.role)}>{x.role}님께 서명 요청 보내기</Btn>
                    )) : null)
                  : <Btn full disabled={busy} onClick={() => sendLink(view)}>카톡으로 보내기</Btn>}
                <Btn full kind="ghost" disabled={busy} onClick={() => apSavePdf(view, setToast)}>PDF 저장</Btn>
                <Btn full kind="ghost" disabled={busy} onClick={() => sendPdf(view)}>PDF 파일로 보내기</Btn>
                {view.status !== "approved"
                  ? <Btn full kind="ghost" disabled={busy} onClick={() => setEditing({ id: view.id, form: view.form, signers: view.signers })}>{view.status === "rejected" ? "수정해서 다시 올리기" : "수정"}</Btn>
                  : <Btn full kind="ghost" disabled>승인됨(수정 불가)</Btn>}
              </div>
              <div style={{ marginTop: 10 }}><Btn full kind="danger" onClick={() => remove(view)}>삭제</Btn></div>
            </>
          )}
        </div>
      </div>
      <Modal open={!!pinAsk} onClose={() => !busy && setPinAsk(null)}>
        {pinAsk && (
          <>
            <div style={{ fontSize: 17, fontWeight: 900, color: C.text }}>새 링크 만들기</div>
            <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4, lineHeight: 1.6 }}>이 기기에는 대표님께 보낼 링크가 저장돼 있지 않아요. 문서를 만들 때 정한 <b>승인 비밀번호</b>를 입력하면 새 링크를 만들어요. (예전 링크는 열리지 않게 돼요)</div>
            <div className="mt-3"><input type="password" inputMode="numeric" maxLength={8} value={pinAsk.pin} onChange={(e) => setPinAsk({ ...pinAsk, pin: e.target.value.replace(/\D/g, "") })} placeholder="승인 비밀번호(숫자 4~8자리)" style={inputStyle} /></div>
            <div className="mt-3"><Btn full disabled={busy || pinAsk.pin.length < 4} onClick={() => relink()}>{busy ? "만드는 중…" : "새 링크 만들고 보내기"}</Btn></div>
          </>
        )}
      </Modal>
    </div>
  );
}

// 품의서 작성 화면
function ApprovalEditor({ data, docs, init, onCancel, onSaved, setToast }) {
  useBackClose(true, onCancel);
  const [f, setF] = useState(init.form);
  const [pin, setPin] = useState("");
  const [usePin, setUsePin] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pickOpen, setPickOpen] = useState(false);
  const [picked, setPicked] = useState({});
  const isNew = !init.id;
  // 결재란 서명: 담당(작성자)은 여기서 직접 서명, 이사·대표는 각자 링크에서 서명
  const prevAuthorSig = (init.signers || []).find((x) => x.key === "author")?.sig || null;
  const [authorSig, setAuthorSig] = useState(null); // 이번에 새로 그린 서명(data URL)
  const [redraw, setRedraw] = useState(!prevAuthorSig);
  const [dirOn, setDirOn] = useState(init.signers ? init.signers.some((x) => x.key === "director") : true);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const setItem = (i, k, v) => setF((x) => ({ ...x, items: x.items.map((it, j) => (j === i ? { ...it, [k]: v } : it)) }));
  const c = apCalc(f);
  const lbl = { fontSize: 11.5, fontWeight: 800, color: C.sub };

  // 용품 요청(요청됨·승인됨)에서 품목을 불러와 채움 — 구매 정보(업체·단가)가 있으면 같이 가져옴
  const cands = useMemo(() => [...(data.supplyRequests || [])].filter((r) => r.status === "requested" || r.status === "approved").sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 60), [data.supplyRequests]);
  const applyPick = () => {
    const sel = cands.filter((r) => picked[r.id]);
    if (!sel.length) { setPickOpen(false); return; }
    setF((x) => {
      const existing = x.items.filter((it) => it.name.trim());
      const nk = (t) => (t || "").trim().toLowerCase().replace(/\s+/g, "");
      const cat = (r) => (data.supplyCatalog || []).find((c) => nk(c.itemName) === nk(r.itemName))?.vendors?.[0];
      const add = sel.map((r) => ({ name: r.itemName, qty: r.qty || 1, unit: unitOf(r.unit), price: r.unitPrice != null ? Number(r.unitPrice) : (cat(r)?.unitPrice != null ? Number(cat(r).unitPrice) : 0) }));
      const vendor = sel.find((r) => r.vendor)?.vendor || sel.map((r) => cat(r)?.vendor).find(Boolean) || "";
      const site = sel[0].siteName && sel[0].siteName !== "현장 미지정" ? sel[0].siteName : "";
      const d = new Date();
      return {
        ...x, items: [...existing, ...add],
        supplier: x.supplier || vendor,
        title: x.title || `${site ? site + " " : ""}물품 구매 결제 승인요청의 건.`,
        intro: x.intro || `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${site ? site + "에" : ""} 필요한 청소 물품을 구매하고자 아래와 같이 품의 합니다.`,
      };
    });
    setPicked({}); setPickOpen(false);
  };

  const save = async () => {
    if (!f.title.trim()) { setToast("제목을 입력해 주세요"); return; }
    if (!f.items.some((it) => it.name.trim())) { setToast("품목을 한 개 이상 입력해 주세요"); return; }
    if (!authorSig && !prevAuthorSig) { setToast("결재란 '담당' 서명을 해 주세요"); return; }
    if (redraw && !authorSig && !prevAuthorSig) { setToast("결재란 '담당' 서명을 해 주세요"); return; }
    if (isNew && usePin && !/^\d{4,8}$/.test(pin)) { setToast("대표님이 승인할 때 쓸 비밀번호(숫자 4~8자리)를 정해 주세요"); return; }
    setBusy(true);
    const form = { ...f, items: f.items.filter((it) => it.name.trim()).map((it) => ({ ...it, qty: Number(it.qty) || 0, price: Number(it.price) || 0 })) };
    try { localStorage.setItem("apLast", JSON.stringify({ dept: f.dept, authorRank: f.authorRank, authorName: f.authorName })); } catch (e) { /* 기억 못 해도 괜찮음 */ }
    try {
      let doc;
      if (isNew) {
        const j = await apFetch("", { action: "create", form, pin: usePin ? pin : "", noPin: !usePin, authorSig, directorOn: dirOn });
        apTokSet(j.id, j.token); if (j.tokens?.director) apTokSet(j.id, j.tokens.director, "director"); doc = j.doc;
      } else {
        const j = await apFetch("", { action: "update", id: init.id, form, ...(authorSig ? { authorSig } : {}), directorOn: dirOn }); doc = j.doc;
        if (j.tokens?.director) apTokSet(init.id, j.tokens.director, "director");
      }
      setToast(dirOn ? "저장했어요. 이사님·대표님께 각각 링크를 보내 서명을 받으세요" : "저장했어요. 대표님께 링크를 보내 서명을 받으세요");
      onSaved(doc);
    } catch (e) { setToast(e.code === "cannot update" ? "이미 승인된 문서는 수정할 수 없어요" : "저장하지 못했어요. 잠시 후 다시 시도해 주세요"); }
    setBusy(false);
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 56, background: C.bg, display: "flex", flexDirection: "column", fontFamily: SANS }}>
      <div className="flex items-center gap-2 px-3" style={{ height: 54, borderBottom: `1px solid ${C.lineDark}`, flexShrink: 0, paddingTop: "env(safe-area-inset-top)" }}>
        <button onClick={onCancel} className="flex items-center justify-center" style={{ width: 36, height: 36 }}><ChevronLeft size={22} color={C.onDark} /></button>
        <div style={{ flex: 1, fontSize: 15.5, fontWeight: 900, color: C.onDark }}>{isNew ? "품의서 작성" : "품의서 수정"}</div>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: "14px 14px 30px", WebkitOverflowScrolling: "touch" }}>
        <div style={{ maxWidth: 560, margin: "0 auto", background: C.tile, padding: 14 }}>
          <Btn full kind="ghost" onClick={() => setPickOpen(true)}>요청된 용품에서 불러오기</Btn>
          <div className="grid grid-cols-2 gap-2 mt-3">
            <Field label="문서번호"><input value={f.docNo} onChange={(e) => set("docNo", e.target.value)} placeholder="공란(필요하면 직접 기입)" style={inputStyle} /></Field>
            <Field label="부서"><input value={f.dept} onChange={(e) => set("dept", e.target.value)} placeholder="작성자의 부서" style={inputStyle} /></Field>
            <Field label="직급"><input value={f.authorRank} onChange={(e) => set("authorRank", e.target.value)} placeholder="작성자의 직급" style={inputStyle} /></Field>
            <Field label="기안자"><input value={f.authorName} onChange={(e) => set("authorName", e.target.value)} placeholder="작성자 성명" style={inputStyle} /></Field>
            <Field label="작성일자"><input type="date" value={f.writeDate} onChange={(e) => set("writeDate", e.target.value)} style={inputStyle} /></Field>
            <Field label="시행일자(구매 진행일)"><input type="date" value={f.execDate} onChange={(e) => set("execDate", e.target.value)} style={inputStyle} /></Field>
            <Field label="수신/참조"><input value={f.to} onChange={(e) => set("to", e.target.value)} style={inputStyle} /></Field>
            <Field label="협조부서(없으면 비움)"><input value={f.coop} onChange={(e) => set("coop", e.target.value)} style={inputStyle} /></Field>
          </div>
          <Field label="제목"><input value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="예: 메트라이프 생명보험 본사 물품구매 결제 승인요청의 건." style={inputStyle} /></Field>
          <Field label="품의 내용 첫 문장"><textarea value={f.intro} rows={3} onChange={(e) => set("intro", e.target.value)} placeholder="예: 2026년 11월 메트라이프 생명보험 본사(종로점)에 필요한 청소 물품을 구매하고자 아래와 같이 품의 합니다." style={{ ...inputStyle, resize: "vertical" }} /></Field>
          <Field label="1. 공급처"><input value={f.supplier} onChange={(e) => set("supplier", e.target.value)} placeholder="예: 제이엘그린환경" style={inputStyle} /></Field>

          <div style={{ ...lbl, margin: "8px 0 6px" }}>2. 공급품목</div>
          {f.items.map((it, i) => (
            <div key={i} style={{ background: C.tileSoft, padding: 8, marginBottom: 6 }}>
              <div className="flex gap-1.5">
                <input value={it.name} onChange={(e) => setItem(i, "name", e.target.value)} placeholder="품목 (예: 종량제봉투 100L)" style={{ ...inputStyle, flex: 1 }} />
                <button onClick={() => setF((x) => ({ ...x, items: x.items.length > 1 ? x.items.filter((_, j) => j !== i) : x.items }))} style={{ width: 38, flexShrink: 0 }}><X size={16} color={C.sub} /></button>
              </div>
              <div className="grid gap-1.5 mt-1.5" style={{ gridTemplateColumns: "1fr 1fr 1.4fr" }}>
                <input type="number" inputMode="numeric" value={it.qty} onChange={(e) => setItem(i, "qty", e.target.value)} placeholder="수량" style={inputStyle} />
                <input value={it.unit} onChange={(e) => setItem(i, "unit", e.target.value)} placeholder="단위(박스)" style={inputStyle} />
                <input type="number" inputMode="numeric" value={it.price || ""} onChange={(e) => setItem(i, "price", e.target.value)} placeholder="단가(원)" style={inputStyle} />
              </div>
              <div className="flex items-center justify-between" style={{ marginTop: 5 }}>
                <button type="button" onClick={() => setItem(i, "est", !it.est)}
                  style={{ fontSize: 12, fontWeight: 800, padding: "5px 10px", border: `1px solid ${it.est ? C.amber : C.line}`, background: it.est ? C.amber : C.tile, color: it.est ? "#fff" : C.sub }}>
                  {it.est ? "✔ 예상단가 (온라인 소매가 등)" : "☐ 예상단가로 표시"}
                </button>
                <div style={{ fontSize: 12, color: C.sub }}>금액 {money(Math.round((Number(it.qty) || 0) * (Number(it.price) || 0)))}원</div>
              </div>
            </div>
          ))}
          <Btn full kind="ghost" small onClick={() => setF((x) => ({ ...x, items: [...x.items, { name: "", qty: 1, unit: "", price: 0 }] }))}>＋ 품목 추가</Btn>
          <Toggle label="입력한 단가에 부가세가 이미 포함돼 있어요" desc="켜면 부가세를 따로 더하지 않아요" on={!!f.vatIncluded} onChange={(v) => set("vatIncluded", v)} />
          <div style={{ background: C.tileSoft, padding: "10px 12px", fontSize: 13, color: C.text, lineHeight: 1.8 }}>
            4. 대금 예정 금액<br />
            공급가 {money(c.supply)}원{!f.vatIncluded && <> · 부가세 {money(c.vat)}원</>}<br />
            <b style={{ color: C.coral }}>합계 {money(c.total)}원</b>
          </div>
          <div className="grid grid-cols-2 gap-2 mt-3">
            <Field label="3. 납품 예정 일자"><input type="date" value={f.deliverDate} onChange={(e) => set("deliverDate", e.target.value)} style={inputStyle} /></Field>
            <Field label="5. 대금 지급 일자"><input type="date" value={f.payDate} onChange={(e) => set("payDate", e.target.value)} style={inputStyle} /></Field>
          </div>
          <Field label="6. 대금 지급 방법"><input value={f.payMethod} onChange={(e) => set("payMethod", e.target.value)} placeholder="예: [00은행 000-000-0000] 예금주 - 제이엘그린환경" style={inputStyle} /></Field>
          <Field label="지급 방법 추가 설명(선택)"><input value={f.payNote} onChange={(e) => set("payNote", e.target.value)} placeholder="예: * 선결제 계좌이체 후 세금계산서 발행 업체 *" style={inputStyle} /></Field>
          <Field label="첨부"><input value={f.attachments} onChange={(e) => set("attachments", e.target.value)} placeholder="예: 사업자 등록증 사본 1부, 통장사본 1부, 견적서 1부" style={inputStyle} /></Field>
          <Field label="비고"><textarea value={f.remark} rows={2} onChange={(e) => set("remark", e.target.value)} style={{ ...inputStyle, resize: "vertical" }} /></Field>
          <div style={{ borderTop: `1px solid ${C.line}`, margin: "14px 0 10px", paddingTop: 12 }}>
            <div style={{ ...lbl, marginBottom: 6 }}>결재란 — 담당 서명 (작성하시는 분)</div>
            {!redraw && prevAuthorSig ? (
              <div className="flex items-center justify-between" style={{ background: C.tileSoft, padding: "8px 12px" }}>
                <img src={prevAuthorSig} alt="서명" style={{ maxHeight: 44, maxWidth: 160 }} />
                <button onClick={() => { setRedraw(true); setAuthorSig(null); }} style={{ fontSize: 12, fontWeight: 800, color: C.aquaDeep }}>다시 서명</button>
              </div>
            ) : (
              <SignaturePad onChange={setAuthorSig} />
            )}
            <Toggle label="이사님 결재도 받기" desc="켜면 담당 → 이사 → 대표 순서로 각자 직접 서명해요 (끄면 담당 → 대표)" on={dirOn} onChange={setDirOn} />
            <div style={{ fontSize: 11, color: C.sub, lineHeight: 1.5 }}>이사님·대표님은 보내 드린 링크를 열어 본인이 직접 서명해요. 앞 순서가 서명해야 다음 분이 서명할 수 있어요. 내용을 수정하면 서명이 처음부터 다시 진행돼요(담당 서명은 유지).</div>
          </div>
          {isNew && (
            <Field label="승인 비밀번호 (이사·대표 공통)">
              <div className="grid grid-cols-2 gap-1.5" style={{ marginBottom: 6 }}>
                {[[true, "비밀번호 사용"], [false, "사용 안 함"]].map(([v, l]) => (
                  <button key={String(v)} type="button" onClick={() => setUsePin(v)}
                    style={{ padding: "8px 0", fontSize: 12, fontWeight: 800, background: usePin === v ? C.aquaDeep : C.tile, color: usePin === v ? "#fff" : C.sub }}>{l}</button>
                ))}
              </div>
              {usePin ? (
                <>
                  <input type="password" inputMode="numeric" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} placeholder="숫자 4~8자리 — 정해서 대표님께 따로 알려 주세요" style={inputStyle} />
                  <div style={{ fontSize: 11, color: C.sub, marginTop: 4, lineHeight: 1.5 }}>링크를 받은 사람이 아무나 승인하지 못하도록, 대표님이 승인할 때 이 번호를 입력해요. 링크와 함께 보내지 말고 말씀이나 문자로 따로 알려 주세요.</div>
                </>
              ) : (
                <div style={{ fontSize: 11, color: C.coral, marginTop: 2, lineHeight: 1.5 }}>비밀번호 없이 링크만 열면 바로 승인·반려할 수 있어요. 링크가 다른 사람에게 전달되지 않게 대표님께만 보내 주세요.</div>
              )}
            </Field>
          )}
          <div className="mt-3"><Btn full disabled={busy} onClick={save}>{busy ? "저장 중…" : isNew ? "저장" : "수정해서 저장 (다시 승인 대기)"}</Btn></div>
        </div>
      </div>
      <Modal open={pickOpen} onClose={() => setPickOpen(false)} title="요청된 용품 불러오기">
        {cands.length === 0 && <div style={{ fontSize: 13, color: C.sub, padding: "10px 0" }}>불러올 용품 요청이 없어요.</div>}
        <div style={{ maxHeight: "calc(50vh / var(--dz, 1))", overflowY: "auto" }}>
          {cands.map((r) => (
            <button key={r.id} onClick={() => setPicked((p) => ({ ...p, [r.id]: !p[r.id] }))} className="flex items-center gap-2 w-full text-left"
              style={{ padding: "9px 4px", borderBottom: `1px solid ${C.line}`, background: picked[r.id] ? C.tileSoft : "transparent" }}>
              <span style={{ width: 20, height: 20, border: `2px solid ${picked[r.id] ? C.aquaDeep : C.line}`, background: picked[r.id] ? C.aquaDeep : "transparent", color: "#fff", fontSize: 13, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{picked[r.id] ? "✓" : ""}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "block", fontSize: 13.5, fontWeight: 800, color: C.text }}>{r.itemName} × {r.qty}{unitOf(r.unit)}</span>
                <span style={{ display: "block", fontSize: 11.5, color: C.sub }}>{r.siteName} · {r.workerName} · {r.date}{r.vendor ? ` · ${r.vendor}` : ""}{r.unitPrice != null ? ` · 단가 ${money(r.unitPrice)}원` : ""}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="mt-3"><Btn full onClick={applyPick}>선택한 품목 넣기</Btn></div>
      </Modal>
    </div>
  );
}

// 대표용 승인 화면 — 링크(/?approve=…)로 열림. 관리자 잠금 없이 이 문서 한 건만 보이고, 승인 비밀번호가 맞아야 결재됨
function CeoApprovalPage({ id, token }) {
  const [doc, setDoc] = useState(null);
  const [state, setState] = useState("loading"); // loading | ok | notfound
  const [directive, setDirective] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [sig, setSig] = useState(null);
  useEffect(() => { try { window.dispatchEvent(new Event("app-ready")); } catch (e) { /* 스플래시가 없으면 무시 */ } }, []);
  useEffect(() => {
    let alive = true;
    apFetch(`?action=doc&id=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}`)
      .then((j) => { if (alive) { setDoc(j.doc); setState("ok"); } })
      .catch(() => { if (alive) setState("notfound"); });
    return () => { alive = false; };
  }, [id, token]);
  const decide = async (decision) => {
    if (!(doc && doc.noPin) && !/^\d{4,8}$/.test(pin)) { setMsg("승인 비밀번호(숫자)를 입력해 주세요"); return; }
    if (decision === "approved" && Array.isArray(doc.signers) && !sig) { setMsg("아래 서명란에 직접 서명해 주세요"); return; }
    if (decision === "rejected" && !directive.trim() && !window.confirm("지시사항 없이 반려할까요?")) return;
    setBusy(true); setMsg("");
    try {
      const j = await apFetch("", { action: "decide", id, token, pin, decision, directive, ...(decision === "approved" && sig ? { sig } : {}) });
      setDoc({ ...j.doc, viewer: j.doc.viewer || doc.viewer });
    } catch (e) {
      setMsg(e.code === "pin" ? `비밀번호가 맞지 않아요${e.left != null ? ` (남은 횟수 ${e.left}회)` : ""}`
        : e.code === "locked" ? "비밀번호를 여러 번 틀려서 10분간 잠겼어요. 잠시 후 다시 시도해 주세요"
        : e.code === "done" ? "이미 처리된 문서예요"
        : e.code === "wait" ? `앞 순서(${e.role || "이전 결재자"})가 아직 서명하지 않았어요. 서명 후 다시 열어 주세요`
        : e.code === "sig" ? "서명이 필요해요. 서명란에 직접 서명해 주세요" : "처리하지 못했어요. 잠시 후 다시 시도해 주세요");
    }
    setBusy(false);
  };
  const toast = (m) => setMsg(m);
  return (
    <div style={{ minHeight: "calc(100vh / var(--dz, 1))", background: C.bg, fontFamily: SANS, padding: "16px 14px 40px" }}>
      <div style={{ maxWidth: 760, margin: "0 auto" }}>
        <div style={{ color: C.onDark, fontSize: 16, fontWeight: 900, marginBottom: 12 }}>품의서 {doc?.viewer ? `${doc.viewer.role} 서명` : "승인"}</div>
        {state === "loading" && <div className="flex justify-center" style={{ padding: 40 }}><Loader2 className="animate-spin" size={22} color={C.aqua} /></div>}
        {state === "notfound" && <div style={{ color: C.onDark, fontSize: 14, lineHeight: 1.7, background: C.bgSoft, padding: 18 }}>이 링크는 열 수 없어요. 링크가 잘못됐거나 새 링크로 바뀌었거나 문서가 삭제됐을 수 있어요.<br />작성한 담당자에게 새 링크를 요청해 주세요.</div>}
        {state === "ok" && doc && (
          <>
            <div style={{ marginBottom: 8 }}>{apChip(doc.status, doc)}</div>
            <ScaledHtml html={approvalHtml(doc)} />
            {doc.status === "pending" && doc.viewer && (doc.viewer.signed || doc.viewer.waiting) ? (
              <div style={{ background: C.tile, padding: 14, marginTop: 14, fontSize: 13.5, color: C.text, lineHeight: 1.7 }}>
                {doc.viewer.signed ? "서명을 완료했어요. 다음 결재자에게 전달돼요." : `앞 순서인 ${doc.viewer.waiting}님이 아직 서명하지 않았어요. ${doc.viewer.waiting}님이 서명하면 이 링크에서 서명할 수 있어요.`}
              </div>
            ) : doc.status === "pending" ? (
              <div style={{ background: C.tile, padding: 14, marginTop: 14 }}>
                <Field label={doc.viewer && doc.viewer.key !== "ceo" ? "의견 (선택)" : "대표자 지시사항 (선택)"}>
                  <textarea value={directive} rows={3} onChange={(e) => setDirective(e.target.value)} placeholder="전달할 지시사항이 있으면 적어 주세요" style={{ ...inputStyle, resize: "vertical" }} />
                </Field>
                {!doc.noPin && (
                  <Field label="승인 비밀번호">
                    <input type="password" inputMode="numeric" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} placeholder="담당자에게 받은 숫자" style={inputStyle} />
                  </Field>
                )}
                {Array.isArray(doc.signers) && (
                  <div className="mb-3">
                    {/* Field(label)로 감싸면 서명 중 손을 뗄 때 안쪽 '다시 서명' 버튼이 눌려 지워지므로 일반 div 사용 */}
                    <div className="mb-1.5"><Eyebrow>{`${doc.viewer ? doc.viewer.role : ""} 서명 (승인할 때 결재란에 들어가요)`}</Eyebrow></div>
                    <SignaturePad onChange={setSig} />
                  </div>
                )}
                {msg && <div style={{ color: C.coral, fontSize: 12.5, fontWeight: 800, marginBottom: 8 }}>{msg}</div>}
                <div className="grid grid-cols-2 gap-2">
                  <Btn full kind="danger" disabled={busy} onClick={() => decide("rejected")}>반려</Btn>
                  <Btn full disabled={busy} onClick={() => decide("approved")}>{busy ? "처리 중…" : "승인"}</Btn>
                </div>
              </div>
            ) : (
              <div style={{ background: C.tile, padding: 14, marginTop: 14, fontSize: 13.5, color: C.text, lineHeight: 1.7 }}>
                {doc.status === "approved" ? "모든 결재가 끝났어요." : "반려했어요."} 담당자에게 알림이 전달됐어요.
                <div className="mt-3"><Btn full kind="ghost" onClick={() => apSavePdf(doc, toast)}>PDF 저장</Btn></div>
                {msg && <div style={{ color: C.sub, fontSize: 12, marginTop: 6 }}>{msg}</div>}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/* ─────────────────────────  현장 사진 관리(관리자, 폴더 구조)  ───────────────────────── */
/* 관리자가 현장 검수 중 사진·영상을 직접 등록하는 모달 */
function AdminUploadModal({ open, onClose, form, setForm, sites, busy, onSubmit, onPickFiles, onRemovePhotoAt }) {
  return (
    <Modal open={open} onClose={() => !busy && onClose()}>
      <div style={{ fontSize: 20, fontWeight: 900, color: C.text }}>현장 {form.kind === "video" ? "영상" : "사진"} 등록</div>
      <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4, lineHeight: 1.5 }}>
        검수 중 촬영한 사진·영상을 등록하면, 그 현장 근무자·팀장 전체에게 보여요.
      </div>
      <div className="mt-4 flex flex-col gap-2.5">
        <Field label="유형">
          <div className="grid grid-cols-2 gap-1.5">
            {[["photo", "사진", Camera], ["video", "동영상", ImageIcon]].map(([k, l, Icon]) => (
              <button key={k} onClick={() => setForm((f) => ({ ...f, kind: k, file: null, preview: "", files: [], previews: [] }))}
                className="flex items-center justify-center gap-1.5"
                style={{ padding: "9px 0", fontSize: 12.5, fontWeight: 800, background: form.kind === k ? C.aquaDeep : C.tileSoft, color: form.kind === k ? "#fff" : C.sub }}>
                <Icon size={13} />{l}
              </button>
            ))}
          </div>
        </Field>
        <Field label="현장">
          <select value={form.siteId} onChange={(e) => setForm((f) => ({ ...f, siteId: e.target.value }))} style={inputStyle}>
            {sites.length === 0 && <option value="">등록된 현장이 없습니다</option>}
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="구분">
          <div className="grid grid-cols-2 gap-1.5">
            {["작업 전", "작업 후", "시설 훼손", "기타"].map((c) => (
              <button key={c} onClick={() => setForm((f) => ({ ...f, category: c }))}
                style={{ padding: "9px 0", fontSize: 12.5, fontWeight: 800, background: form.category === c ? C.aquaDeep : C.tileSoft, color: form.category === c ? "#fff" : C.sub }}>{c}</button>
            ))}
          </div>
        </Field>
        <Field label={form.kind === "video" ? "동영상" : `사진 (여러 장 가능, 최대 10장)${form.files?.length ? ` · ${form.files.length}장 선택됨` : ""}`}>
          {form.kind === "video" ? (
            form.preview ? (
              <div className="relative">
                <video src={form.preview} controls style={{ width: "100%", borderRadius: RADIUS_SM, display: "block", background: "#000" }} />
                <button onClick={() => setForm((f) => ({ ...f, file: null, preview: "" }))}
                  style={{ position: "absolute", top: 8, right: 8, background: "rgba(0,0,0,0.6)", borderRadius: 999, padding: 6 }}>
                  <X size={14} color="#fff" />
                </button>
              </div>
            ) : (
              <label style={{
                display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                border: `1.5px dashed ${C.line}`, borderRadius: RADIUS_SM, padding: "28px 0", cursor: "pointer", background: C.tileSoft,
              }}>
                <Camera size={22} color={C.sub} />
                <div style={{ fontSize: 12.5, color: C.sub, fontWeight: 700, marginTop: 8 }}>눌러서 영상 선택</div>
                <input type="file" accept="video/*" style={{ display: "none" }}
                  onChange={(e) => onPickFiles(e.target.files)} />
              </label>
            )
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {(form.previews || []).map((src, i) => (
                <div key={i} className="relative" style={{ aspectRatio: "1" }}>
                  <img src={src} style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: RADIUS_SM, display: "block" }} />
                  <button onClick={() => onRemovePhotoAt(i)}
                    style={{ position: "absolute", top: 4, right: 4, background: "rgba(0,0,0,0.6)", borderRadius: 999, padding: 4 }}>
                    <X size={11} color="#fff" />
                  </button>
                </div>
              ))}
              {(form.files || []).length < 10 && (
                <label style={{
                  aspectRatio: "1", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                  border: `1.5px dashed ${C.line}`, borderRadius: RADIUS_SM, cursor: "pointer", background: C.tileSoft,
                }}>
                  <Camera size={18} color={C.sub} />
                  <div style={{ fontSize: 10.5, color: C.sub, fontWeight: 700, marginTop: 4 }}>{(form.files || []).length > 0 ? "추가" : "선택"}</div>
                  <input type="file" accept="image/*" multiple style={{ display: "none" }}
                    onChange={(e) => { onPickFiles(e.target.files); e.target.value = ""; }} />
                </label>
              )}
            </div>
          )}
        </Field>
        <Field label="메모 (선택)">
          <textarea value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
            placeholder="예: 3층 창틀 파손 확인, 조치 요청" rows={2} style={{ ...inputStyle, resize: "none" }} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-2 mt-4">
        <Btn kind="ghost" full disabled={busy} onClick={onClose}>취소</Btn>
        <Btn full disabled={busy} onClick={onSubmit}>{busy ? "업로드 중…" : "등록하기"}</Btn>
      </div>
    </Modal>
  );
}

function PhotoAdminView({ data, update, setToast }) {
  const allReports = data.siteReports || [];
  const [monthFilter, setMonthFilter] = useState(null);
  const reports = monthFilter ? allReports.filter((r) => r.date.slice(0, 7) === monthFilter) : allReports;
  const availableMonths = [...new Set(allReports.map((r) => r.date.slice(0, 7)))].sort().reverse();
  const [siteId, setSiteId] = useState(null);
  const [workerId, setWorkerId] = useState(null);
  const [viewer, setViewer] = useState(null);
  // 사진을 열어보면 "확인함"으로 서버에 기록 → 빨간 표시가 사라지고, 다른 관리자 기기에서도 같이 사라짐
  const markSeen = (ids) => {
    const set = new Set(ids);
    if (set.size === 0) return;
    const at = new Date().toISOString();
    update((d) => ({ ...d, siteReports: (d.siteReports || []).map((r) => (set.has(r.id) && !r.adminSeenAt ? { ...r, adminSeenAt: at } : r)) }));
  };
  const openViewer = (r) => { setViewer(r); if (isPhotoUnseen(r, data)) markSeen([r.id]); };
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadForm, setUploadForm] = useState({ siteId: "", category: "작업 후", note: "", file: null, preview: "", files: [], previews: [], kind: "photo" });
  const [uploadBusy, setUploadBusy] = useState(false);

  const MonthChips = () => availableMonths.length > 1 ? (
    <div className="flex gap-1.5 mb-3 mt-3" style={{ overflowX: "auto" }}>
      <button onClick={() => setMonthFilter(null)}
        style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 800, padding: "5px 10px", background: monthFilter === null ? "#0369A1" : C.tileSoft, color: monthFilter === null ? "#fff" : C.sub }}>
        전체 기간
      </button>
      {availableMonths.map((ym) => (
        <button key={ym} onClick={() => setMonthFilter(ym)}
          style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 800, padding: "5px 10px", background: monthFilter === ym ? "#0369A1" : C.tileSoft, color: monthFilter === ym ? "#fff" : C.sub }}>
          {ymLabel(ym)}
        </button>
      ))}
    </div>
  ) : null;

  const catColor = { "시설 훼손": C.red, "작업 전": C.blue, "작업 후": C.aquaDeep, "기타": C.sub };

  const openUpload = (presetSiteId) => {
    setUploadForm({ siteId: presetSiteId || data.sites[0]?.id || "", category: "작업 후", note: "", file: null, preview: "", files: [], previews: [], kind: "photo" });
    setUploadOpen(true);
  };
  const pickUploadFiles = (fileList) => {
    const arr = Array.from(fileList || []).filter(Boolean);
    if (arr.length === 0) return;
    if (uploadForm.kind === "video") {
      const err = checkVideoSize(arr[0]);
      if (err) { setToast(err); return; }
      setUploadForm((p) => ({ ...p, file: arr[0], preview: URL.createObjectURL(arr[0]) }));
    } else {
      setUploadForm((p) => {
        const nextFiles = [...p.files, ...arr].slice(0, 10);
        const nextPreviews = nextFiles.map((f) => URL.createObjectURL(f));
        return { ...p, files: nextFiles, previews: nextPreviews };
      });
    }
  };
  const removeUploadPhotoAt = (idx) => {
    setUploadForm((p) => ({ ...p, files: p.files.filter((_, i) => i !== idx), previews: p.previews.filter((_, i) => i !== idx) }));
  };
  const submitAdminUpload = async () => {
    const hasMedia = uploadForm.kind === "video" ? !!uploadForm.file : uploadForm.files.length > 0;
    if (!hasMedia) { setToast(uploadForm.kind === "video" ? "영상을 먼저 선택해 주세요" : "사진을 먼저 선택해 주세요"); return; }
    const s = data.sites.find((x) => x.id === uploadForm.siteId);
    setUploadBusy(true);
    try {
      let mediaIds = [];
      if (uploadForm.kind === "video") {
        mediaIds = [await uploadVideo(uploadForm.file)];
      } else {
        for (const f of uploadForm.files) mediaIds.push(await uploadPhoto(f));
      }
      update((d) => ({
        ...d,
        siteReports: [...(d.siteReports || []), {
          id: uid(), date: dKey(new Date()), siteId: s?.id || null, siteName: s?.name || "현장 미지정",
          workerId: null, workerName: "관리자", authorRole: "admin",
          category: uploadForm.category, note: uploadForm.note.trim(),
          photoIds: mediaIds, photoId: mediaIds[0] || null, kind: uploadForm.kind,
          createdAt: new Date().toISOString(),
        }],
      }));
      setToast(mediaIds.length > 1 ? `사진 ${mediaIds.length}장을 등록했습니다` : uploadForm.kind === "video" ? "영상을 등록했습니다" : "사진을 등록했습니다");
      setUploadOpen(false);
    } catch (e) {
      setToast(e.message || "업로드에 실패했습니다 — 인터넷 연결을 확인해 주세요");
    } finally {
      setUploadBusy(false);
    }
  };

  if (reports.length === 0) {
    return (
      <div className="flex-1 p-4">
        <Btn full onClick={() => openUpload()}>
          <span className="flex items-center justify-center gap-2"><Camera size={15} /> 사진·영상 등록 (관리자)</span>
        </Btn>
        <MonthChips />
        <Tile style={{ marginTop: 10 }}><div style={{ color: C.sub, fontSize: 13 }}>{monthFilter ? "이 기간엔 등록된 사진이 없습니다." : "등록된 현장 사진이 없습니다."}</div></Tile>
        <AdminUploadModal open={uploadOpen} onClose={() => setUploadOpen(false)} form={uploadForm} setForm={setUploadForm}
          sites={data.sites} busy={uploadBusy} onSubmit={submitAdminUpload} onPickFiles={pickUploadFiles} onRemovePhotoAt={removeUploadPhotoAt} />
      </div>
    );
  }

  // 1단계: 현장 폴더 목록
  if (!siteId) {
    const bySite = {};
    reports.forEach((r) => { (bySite[r.siteId || "none"] ||= { name: r.siteName, items: [] }).items.push(r); });
    const entries = Object.entries(bySite).sort(([, a], [, b]) => {
      const aUn = a.items.filter((r) => isPhotoUnseen(r, data)).length > 0 ? 1 : 0;
      const bUn = b.items.filter((r) => isPhotoUnseen(r, data)).length > 0 ? 1 : 0;
      if (aUn !== bUn) return bUn - aUn;
      return b.items.length - a.items.length;
    });
    return (
      <div className="flex-1 overflow-y-auto p-4">
        <Btn full onClick={() => openUpload()}>
          <span className="flex items-center justify-center gap-2"><Camera size={15} /> 사진·영상 등록 (관리자)</span>
        </Btn>
        <div className="mt-4"><Eyebrow dark>현장별로 묶어서 보여드려요 · 미확인 있는 현장이 먼저 나와요</Eyebrow></div>
        <MonthChips />
        <div className="flex flex-col gap-0.5 mt-2" style={{ background: C.grout }}>
          {entries.map(([sid, g]) => {
            const unCnt = g.items.filter((r) => isPhotoUnseen(r, data)).length;
            return (
              <Tile key={sid} onClick={() => setSiteId(sid)} style={{ padding: "14px 16px" }}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Folder size={18} color={C.aquaDeep} />
                    <div style={{ fontSize: 14.5, fontWeight: 800, color: C.text }}>{g.name}</div>
                    {unCnt > 0 && <span style={{ fontSize: 10, fontWeight: 900, color: "#fff", background: C.red, padding: "1px 6px", whiteSpace: "nowrap" }}>미확인 {unCnt}</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span style={{ fontSize: 12, color: C.sub, fontWeight: 700 }}>{g.items.length}개</span>
                    <ChevronRight size={16} color={C.sub} />
                  </div>
                </div>
              </Tile>
            );
          })}
        </div>
        <AdminUploadModal open={uploadOpen} onClose={() => setUploadOpen(false)} form={uploadForm} setForm={setUploadForm}
          sites={data.sites} busy={uploadBusy} onSubmit={submitAdminUpload} onPickFiles={pickUploadFiles} onRemovePhotoAt={removeUploadPhotoAt} />
      </div>
    );
  }

  const siteItems = reports.filter((r) => (r.siteId || "none") === siteId);
  const siteName = siteItems[0]?.siteName || "현장";

  // 2단계: 근무자 폴더 목록
  if (!workerId) {
    const byWorker = {};
    siteItems.forEach((r) => { (byWorker[r.workerId || "none"] ||= { name: r.workerName, items: [] }).items.push(r); });
    return (
      <div className="flex-1 overflow-y-auto p-4">
        <button onClick={() => setSiteId(null)} className="flex items-center gap-1.5 mb-3" style={{ fontSize: 12.5, color: C.sub, fontWeight: 700 }}>
          <ArrowLeft size={14} /> 현장 목록
        </button>
        <div className="flex items-center gap-2 mb-3">
          <Folder size={18} color={C.aquaDeep} />
          <div style={{ fontSize: 17, fontWeight: 900, color: C.text }}>{siteName}</div>
        </div>
        <MonthChips />
        <div className="flex flex-col gap-0.5" style={{ background: C.grout }}>
          {Object.entries(byWorker).map(([wid, g]) => (
            <Tile key={wid} onClick={() => setWorkerId(wid)} style={{ padding: "14px 16px" }}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div style={{ fontSize: 14, fontWeight: 800, color: C.text }}>{g.name}</div>
                  {g.items.filter((r) => isPhotoUnseen(r, data)).length > 0 && (
                    <span style={{ fontSize: 10, fontWeight: 900, color: "#fff", background: C.red, padding: "1px 6px", whiteSpace: "nowrap" }}>미확인 {g.items.filter((r) => isPhotoUnseen(r, data)).length}</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span style={{ fontSize: 12, color: C.sub, fontWeight: 700 }}>{g.items.length}개</span>
                  <ChevronRight size={16} color={C.sub} />
                </div>
              </div>
            </Tile>
          ))}
        </div>
      </div>
    );
  }

  // 3단계: 실제 사진 목록
  const items = siteItems.filter((r) => (r.workerId || "none") === workerId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const workerName = items[0]?.workerName || "근무자";

  return (
    <div className="flex-1 overflow-y-auto p-4">
      <button onClick={() => setWorkerId(null)} className="flex items-center gap-1.5 mb-3" style={{ fontSize: 12.5, color: C.sub, fontWeight: 700 }}>
        <ArrowLeft size={14} /> {siteName}
      </button>
      <div style={{ fontSize: 17, fontWeight: 900, color: C.text, marginBottom: 4 }}>{workerName}</div>
      {items.some((r) => isPhotoUnseen(r, data)) && (
        <div className="mt-2"><Btn kind="ghost" small onClick={() => markSeen(items.filter((r) => isPhotoUnseen(r, data)).map((r) => r.id))}>미확인 {items.filter((r) => isPhotoUnseen(r, data)).length}건 모두 확인 처리</Btn></div>
      )}
      <MonthChips />

      <div className="grid grid-cols-2 gap-2">
        {items.map((r) => (
          <div key={r.id} onClick={() => openViewer(r)} className="pressable" style={{ cursor: "pointer" }}>
            <div style={{ position: "relative", borderRadius: RADIUS_SM, overflow: "hidden", boxShadow: SHADOW_SM, aspectRatio: "1", background: "#000" }}>
              {r.kind === "video" ? (
                <>
                  <video src={photoUrl(photoIdsOf(r)[0])} muted style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                  <div style={{
                    position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center",
                    background: "rgba(0,0,0,0.25)",
                  }}>
                    <div style={{ width: 34, height: 34, borderRadius: 999, background: "rgba(0,0,0,0.55)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <div style={{ width: 0, height: 0, borderTop: "7px solid transparent", borderBottom: "7px solid transparent", borderLeft: "11px solid #fff", marginLeft: 3 }} />
                    </div>
                  </div>
                </>
              ) : r.kind === "text" ? (
                <div style={{ width: "100%", height: "100%", background: C.tileSoft, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 10 }}>
                  <FileText size={22} color={C.sub} />
                  <div style={{ fontSize: 11, color: C.sub, marginTop: 6, textAlign: "center", lineHeight: 1.4, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical" }}>
                    {r.note || "내용"}
                  </div>
                </div>
              ) : (
                <img src={photoUrl(photoIdsOf(r)[0])} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
              )}
              {photoIdsOf(r).length > 1 && (
                <span style={{ position: "absolute", bottom: 6, right: 6, fontSize: 9.5, fontWeight: 900, color: "#fff", background: "rgba(0,0,0,0.6)", padding: "1px 6px", whiteSpace: "nowrap" }}>
                  {photoIdsOf(r).length}장
                </span>
              )}
              <span style={{
                position: "absolute", top: 6, left: 6, fontSize: 9.5, fontWeight: 800, color: "#fff",
                background: catColor[r.category] || C.sub, padding: "2px 6px",
              }}>{r.category}</span>
              {isPhotoUnseen(r, data) && (
                <span style={{ position: "absolute", top: 6, right: 6, display: "flex", alignItems: "center", gap: 3, fontSize: 9.5, fontWeight: 900, color: "#fff", background: C.red, padding: "2px 6px", whiteSpace: "nowrap" }}>
                  <span style={{ width: 6, height: 6, borderRadius: 999, background: "#fff" }} />NEW
                </span>
              )}
            </div>
            <div style={{ fontSize: 11, color: C.sub, marginTop: 4 }}>{r.date.slice(5).replace("-", "/")} {tstr(r.createdAt)}</div>
          </div>
        ))}
      </div>

      <Modal open={!!viewer} onClose={() => setViewer(null)}>
        {viewer && (
          <>
            {viewer.kind === "video" ? (
              <div className="relative">
                <video src={photoUrl(photoIdsOf(viewer)[0])} controls autoPlay style={{ width: "100%", borderRadius: RADIUS_SM, display: "block", background: "#000" }} />
                <a href={photoUrl(photoIdsOf(viewer)[0])} download={`${viewer.siteName}_${viewer.date}_영상.mp4`}
                  className="flex items-center gap-1" style={{ position: "absolute", top: 8, right: 8, background: "rgba(0,0,0,0.6)", color: "#fff", fontSize: 11, fontWeight: 800, padding: "5px 9px", borderRadius: 6 }}>
                  <Download size={12} /> 다운로드
                </a>
              </div>
            ) : viewer.kind === "text" ? null : (
              <div className="flex flex-col gap-2">
                {photoIdsOf(viewer).map((pid, i) => (
                  <div key={pid} className="relative">
                    <img src={photoUrl(pid)} style={{ width: "100%", borderRadius: RADIUS_SM, display: "block" }} />
                    <a href={photoUrl(pid)} download={`${viewer.siteName}_${viewer.date}_${i + 1}.jpg`}
                      className="flex items-center gap-1" style={{ position: "absolute", top: 8, right: 8, background: "rgba(0,0,0,0.6)", color: "#fff", fontSize: 11, fontWeight: 800, padding: "5px 9px", borderRadius: 6 }}>
                      <Download size={12} /> 다운로드
                    </a>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center gap-2 mt-3">
              <span style={{ fontSize: 11, fontWeight: 800, color: "#fff", background: catColor[viewer.category] || C.sub, padding: "3px 8px" }}>{viewer.category}</span>
              <span style={{ fontSize: 12.5, color: C.sub, fontWeight: 700 }}>{viewer.siteName} · {viewer.workerName} · {viewer.date}</span>
            </div>
            {viewer.note && <div style={{ fontSize: 13, color: C.text, marginTop: 8, lineHeight: 1.6 }}>{viewer.note}</div>}
            {photoIdsOf(viewer).length > 1 && (
              <div className="grid grid-cols-2 gap-2 mt-3">
                {photoIdsOf(viewer).map((pid, i) => (
                  <a key={pid} href={photoUrl(pid)} download={`${viewer.siteName}_${viewer.date}_${i + 1}.jpg`}
                    className="flex items-center justify-center gap-1" style={{ background: C.tileSoft, fontSize: 11.5, fontWeight: 800, color: C.text, padding: "7px 0" }}>
                    <Download size={12} /> {i + 1}번 사진
                  </a>
                ))}
              </div>
            )}
            <button onClick={() => {
              if (!window.confirm("이 사진/영상을 정말 삭제할까요?")) return;
              update((d) => ({ ...d, siteReports: (d.siteReports || []).filter((x) => x.id !== viewer.id) }));
              setViewer(null); setToast("삭제했습니다");
            }} className="flex items-center gap-1 mt-4" style={{ fontSize: 12.5, color: C.coral, fontWeight: 700 }}>
              <Trash2 size={14} /> 이 사진 삭제
            </button>
          </>
        )}
      </Modal>
    </div>
  );
}

/* ─────────────────────────  용품 요청 관리(관리자)  ───────────────────────── */
function SupplyAdminView({ data, update, setToast }) {
  const sites = data.sites || [];
  const [apOpen, setApOpen] = useState(() => !!(__approvalsLink && !__approvalsLink.used));
  const apList = useApprovalDocs(30000);
  const apPending = (apList.docs || []).filter((d) => d.status === "pending").length;
  const [filter, setFilter] = useState("all");
  const [siteFilter, setSiteFilter] = useState(null);
  const [monthFilter, setMonthFilter] = useState(null); // null = 전체 기간
  const list = [...(data.supplyRequests || [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  let bySite = filter === "all" ? list : list.filter((x) => x.status === filter);
  bySite = siteFilter ? bySite.filter((r) => r.siteId === siteFilter) : bySite;
  const shown = monthFilter ? bySite.filter((r) => r.date.slice(0, 7) === monthFilter) : bySite;
  const availableMonths = [...new Set(list.map((r) => r.date.slice(0, 7)))].sort().reverse();

  const siteChips = sortSitesByActivity(
    sites,
    (sid) => list.filter((r) => r.siteId === sid).length,
    (sid) => list.filter((r) => r.siteId === sid && r.status === "requested").length
  );

  const setStatus = (id, status) => {
    let info = null;
    update((d) => {
      const now = new Date().toISOString();
      const r = (d.supplyRequests || []).find((x) => x.id === id);
      let d1 = { ...d, supplyRequests: (d.supplyRequests || []).map((x) => (x.id === id ? { ...x, status, respondedAt: now, ...(status === "approved" ? { approvedAt: now } : {}), ...(status === "delivered" ? { deliveredAt: now, receiveStatus: null, receivedAt: null } : {}) } : x)) };
      // 전달 완료 → 본사 재고에서 빼고 현장 재고에 넣음(한 요청당 한 번만)
      if (status === "delivered" && r && !r.stockMoved) {
        const mv = moveStockOnDelivery(d1, r, now, { id: null, name: "관리자" });
        d1 = { ...mv.d, supplyRequests: mv.d.supplyRequests.map((x) => (x.id === id ? { ...x, stockMoved: true, stockMovedAt: now, moveInfo: mv.info } : x)) };
        info = mv.info;
      }
      return d1;
    });
    if (status === "delivered") notifyPush({ type: "supply", ids: [id] });
    if (info) {
      setToast(info.hq ? `본사 재고에 입고했어요 (${info.siteBefore} → ${info.siteAfter})`
        : info.hqMissing ? "⚠ 전달 완료 — 「본사」 재고에서 같은 품목을 못 찾아 본사 수량은 그대로예요 (현장에만 넣음)"
        : `전달 완료 — 본사 ${info.hqBefore}→${info.hqAfter}, 현장 ${info.siteBefore}→${info.siteAfter}${info.hqShort ? " (본사 재고가 모자라 0으로 맞췄어요)" : ""}`);
    } else setToast("상태를 변경했습니다");
  };
  const retryHQ = (id) => {
    let info = null;
    update((d) => {
      const r = (d.supplyRequests || []).find((x) => x.id === id);
      if (!r || !r.moveInfo?.hqMissing || r.moveInfo?.hq) return d;
      const now = new Date().toISOString();
      const mv = moveStockOnDelivery(d, r, now, { id: null, name: "관리자" }, { hqOnly: true });
      info = mv.info;
      if (mv.info.hqMissing) return d;
      const merged = { ...r.moveInfo, hqMissing: false, hqBefore: mv.info.hqBefore, hqAfter: mv.info.hqAfter, hqShort: mv.info.hqShort };
      return { ...mv.d, supplyRequests: mv.d.supplyRequests.map((x) => (x.id === id ? { ...x, moveInfo: merged } : x)) };
    });
    setToast(info && !info.hqMissing ? `본사 재고를 차감했어요 (${info.hqBefore} → ${info.hqAfter})` : "「본사」 재고에서 같은 품목을 아직 못 찾았어요. 품명을 본사 재고 이름과 맞춰 주세요");
  };
  const remove = (id) => update((d) => ({ ...d, supplyRequests: (d.supplyRequests || []).filter((x) => x.id !== id) }));

  const badge = (status) => {
    const map = {
      requested: [C.aqua, C.bg, "요청됨"],
      approved: [C.blue, "#fff", "승인됨"],
      delivered: [C.aquaDeep, "#fff", "전달완료"],
      declined: [C.lineDark, C.onDarkSub, "거절됨"],
    };
    const [bg, col, label] = map[status] || map.requested;
    return <span style={{ fontSize: 10.5, fontWeight: 800, color: col, background: bg, padding: "2px 7px", whiteSpace: "nowrap" }}>{label}</span>;
  };

  // 설정에 등록해둔 "자주 사는 품목" 카탈로그에서 이름이 일치하는 걸 찾아 자동으로 채워줌 (구매처가 여러 개면 첫번째를 기본으로, 나중에 다른 걸로 바꿀 수 있음)
  const catalog = data.supplyCatalog || [];
  const matchCatalog = (itemName) => {
    const norm = itemName.trim().toLowerCase();
    if (!norm) return null;
    const found = catalog.find((c) => c.itemName.trim().toLowerCase() === norm)
      || catalog.find((c) => norm.includes(c.itemName.trim().toLowerCase()) || c.itemName.trim().toLowerCase().includes(norm));
    // 목록에 같은 품목이 있어도 구매처·단가가 비어 있으면(이름만 등록된 경우) 이전 구매 내역으로 계속 찾음
    if (found && (found.vendors || []).some((v) => v.vendor || v.unitPrice != null)) return found;
    // 목록에 없어도, 이전에 같은 이름으로 구매 정보를 입력한 요청이 있으면 그 내용(최근 순)으로 자동 입력
    const nk = (t) => (t || "").trim().toLowerCase().replace(/\s+/g, "");
    // 이름 뒤에 메모를 덧붙여 쓴 경우("핸드타월(1박스반 남았습니다)")도 같은 품목으로 봄: 괄호 안 내용은 빼고 비교하고, 한쪽 이름이 다른 쪽에 포함돼도(3글자 이상) 연결
    const base = (t) => nk((t || "").replace(/\([^)]*\)|\[[^\]]*\]/g, ""));
    const nb = base(itemName);
    const sameItem = (t) => {
      if (nk(t) === nk(itemName)) return true;
      const b = base(t);
      return !!b && !!nb && (b === nb || (b.length >= 3 && nb.length >= 3 && (b.includes(nb) || nb.includes(b))));
    };
    const past = list.filter((x) => sameItem(x.itemName) && (x.vendor || x.unitPrice != null || x.totalPrice != null))
      .sort((a, b) => (b.purchasedAt || b.createdAt || "").localeCompare(a.purchasedAt || a.createdAt || ""));
    if (!past.length) return found || null;
    const vendors = [];
    past.forEach((x) => {
      const unitPrice = x.unitPrice != null ? Number(x.unitPrice)
        : (x.totalPrice != null && x.vatAmount == null ? Number((Number(x.totalPrice) / (Number(x.qty) || 1)).toFixed(4)) : null);
      const method = x.purchaseMethod || "online";
      if (!vendors.some((v) => v.vendor === (x.vendor || "") && v.method === method)) vendors.push({ vendor: x.vendor || "", method, unitPrice });
    });
    return { itemName, unit: past.map((x) => unitOf(x.unit)).find(Boolean) || unitOf(found?.unit) || "", vendors };
  };

  // 요청 내용 수정(관리자) — 근무자가 손으로 적은 품목명·수량·단위·현장을 재고 품목 이름에 맞게 고침
  const [reqEdit, setReqEdit] = useState(null); // { id, itemName, qty, unit, siteId, note }
  const openReqEdit = (r) => setReqEdit({ id: r.id, itemName: r.itemName || "", qty: String(r.qty ?? 1), unit: unitOf(r.unit), siteId: r.siteId || "", note: r.note || "" });
  const saveReqEdit = () => {
    const e = reqEdit;
    const name = e.itemName.trim();
    const qty = Number(e.qty);
    if (!name) { setToast("품목명을 입력해 주세요"); return; }
    if (!(qty > 0)) { setToast("수량을 1 이상으로 입력해 주세요"); return; }
    update((d) => ({
      ...d,
      supplyRequests: (d.supplyRequests || []).map((x) => {
        if (x.id !== e.id) return x;
        const site = (d.sites || []).find((st) => st.id === e.siteId);
        return { ...x, itemName: name, qty, unit: e.unit.trim(), note: e.note.trim(), siteId: site ? site.id : x.siteId, siteName: site ? site.name : x.siteName, editedAt: new Date().toISOString(), editedBy: "관리자" };
      }),
    }));
    setReqEdit(null);
    setToast("요청 내용을 수정했어요");
  };
  const reqEditItems = reqEdit ? (data.inventory || []).filter((x) => x.siteId === reqEdit.siteId).sort((a, b) => a.name.localeCompare(b.name, "ko")) : [];

  // 구매 정보(업체·구매방식·단가·구매가격) 입력 — 같이 요청한 묶음 전체를 한 모달에서, "+"로 자유롭게 추가하며 처리
  const [purchaseEdit, setPurchaseEdit] = useState(null); // { groupIds: [], rows: [{ id, itemName, vendor, method, unitPrice, totalPrice, catalogOptions }] }
  const openPurchaseEdit = (r) => {
    const groupIds = r.batchId ? list.filter((x) => x.batchId === r.batchId).map((x) => x.id) : [r.id];
    const groupItems = r.batchId ? list.filter((x) => x.batchId === r.batchId) : [r];
    setPurchaseEdit({
      groupIds,
      rows: groupItems.map((x) => {
        const m = matchCatalog(x.itemName);
        const catalogOptions = m?.vendors || [];
        // 이미 구매 정보가 있으면 그대로, 없으면 카탈로그 첫 구매처로 자동 채움
        if (x.vendor || x.unitPrice != null) {
          return {
            id: x.id, itemName: x.itemName, qty: String(x.qty || 1), unit: unitOf(x.unit) || unitOf(m?.unit) || "개",
            vendor: x.vendor || "", method: x.purchaseMethod || "online",
            // 예전에 구매가격(합계)만 입력해 둔 건은 그 금액을 부가세 별도 금액으로 보고 단가를 거꾸로 계산해 채움
            unitPrice: x.unitPrice != null ? String(x.unitPrice)
              : (x.totalPrice != null && x.vatAmount == null ? String(Number((Number(x.totalPrice) / (Number(x.qty) || 1)).toFixed(4))) : ""),
            totalPrice: x.totalPrice != null ? String(x.totalPrice) : "",
            catalogOptions,
          };
        }
        const opt = catalogOptions[0];
        const unitPrice = opt?.unitPrice != null ? opt.unitPrice : "";
        const totalPrice = unitPrice !== "" ? Math.round(unitPrice * (x.qty || 1)) : "";
        return {
          id: x.id, itemName: x.itemName, qty: String(x.qty || 1), unit: unitOf(x.unit) || unitOf(m?.unit) || "개",
          vendor: opt?.vendor || "", method: opt?.method || "online",
          unitPrice: unitPrice === "" ? "" : String(unitPrice), totalPrice: totalPrice === "" ? "" : String(totalPrice),
          matchedFromCatalog: !!opt, catalogOptions,
        };
      }),
    });
  };
  const addPurchaseRow = () => {
    setPurchaseEdit((f) => ({ ...f, rows: [...f.rows, { id: null, itemName: "", qty: "1", unit: "개", vendor: "", method: "online", unitPrice: "", totalPrice: "", catalogOptions: [] }] }));
  };
  const applyCatalogToRow = (i, itemName) => {
    const m = matchCatalog(itemName);
    const catalogOptions = m?.vendors || [];
    const opt = catalogOptions[0];
    const mUnit = unitOf(m?.unit);
    if (!opt) { setPurchaseEdit((f) => { const rows = [...f.rows]; rows[i] = { ...rows[i], itemName, catalogOptions, ...(mUnit ? { unit: mUnit } : {}) }; return { ...f, rows }; }); return; }
    setPurchaseEdit((f) => {
      const rows = [...f.rows];
      rows[i] = { ...rows[i], itemName, ...(mUnit ? { unit: mUnit } : {}), vendor: opt.vendor || "", method: opt.method || "online", unitPrice: opt.unitPrice != null ? String(opt.unitPrice) : "", matchedFromCatalog: true, catalogOptions };
      return { ...f, rows };
    });
  };
  const pickCatalogVendor = (i, opt) => {
    setPurchaseEdit((f) => {
      const rows = [...f.rows];
      const row = rows[i];
      const qty = Number(row.qty) || 1;
      const totalPrice = opt.unitPrice != null ? String(Math.round(opt.unitPrice * qty)) : row.totalPrice;
      rows[i] = { ...row, vendor: opt.vendor || "", method: opt.method || "online", unitPrice: opt.unitPrice != null ? String(opt.unitPrice) : "", totalPrice };
      return { ...f, rows };
    });
  };
  const removePurchaseRow = (i) => {
    setPurchaseEdit((f) => ({ ...f, rows: f.rows.filter((_, idx) => idx !== i) }));
  };
  const savePurchaseInfo = () => {
    const at = new Date().toISOString();
    const groupBatchId = purchaseEdit.rows.length > 1 ? (list.find((x) => x.id === purchaseEdit.groupIds[0])?.batchId || uid()) : null;
    update((d) => {
      let reqs = [...(d.supplyRequests || [])];
      purchaseEdit.rows.forEach((row) => {
        const unitPrice = row.unitPrice === "" ? null : Number(row.unitPrice);
        const qty = Number(row.qty) || 1;
        const vc = vatCalc(unitPrice, qty);
        // 단가가 있으면 공급가+부가세(10%)=합계로 계산, 단가 없이 예전에 입력된 합계만 있으면 그대로 유지
        const totalPrice = vc ? vc.total : (row.totalPrice === "" ? null : Number(row.totalPrice));
        const vatF = { supplyPrice: vc ? vc.supply : null, vatAmount: vc ? vc.vat : null };
        if (row.id) {
          // 기존 요청 항목 — 구매 정보(수량 포함)를 갱신
          reqs = reqs.map((x) => (x.id === row.id ? { ...x, itemName: row.itemName.trim() || x.itemName, qty, unit: unitOf(row.unit) || "개", vendor: row.vendor.trim(), purchaseMethod: row.method, unitPrice, totalPrice, ...vatF, purchasedAt: x.purchasedAt || at } : x));
        } else if (row.itemName.trim()) {
          // "+"로 새로 추가한 항목 — 요청 과정 없이 바로 구매·전달완료로 등록
          const base = reqs.find((x) => purchaseEdit.groupIds.includes(x.id));
          reqs.push({
            id: uid(), date: base?.date || dKey(new Date()), siteId: base?.siteId || null, siteName: base?.siteName || "현장 미지정",
            workerId: base?.workerId || null, workerName: base?.workerName || "관리자",
            itemName: row.itemName.trim(), qty, unit: unitOf(row.unit) || "개", note: "",
            status: "delivered", createdAt: at, respondedAt: at, batchId: groupBatchId,
            vendor: row.vendor.trim(), purchaseMethod: row.method, unitPrice, totalPrice, ...vatF, purchasedAt: at,
          });
        }
      });
      // 처음 입력한 상품 정보(구매처·구매방식·단가)를 상품 목록에 저장 — 같은 품목을 다시 요청하면 자동으로 채워짐.
      // 이미 있는 품목은 단가를 덮어쓰지 않고, 새로운 구매처일 때만 구매처를 추가함
      const nk = (t) => (t || "").trim().toLowerCase().replace(/\s+/g, "");
      const cat = [...(d.supplyCatalog || [])];
      purchaseEdit.rows.forEach((row) => {
        const name = row.itemName.trim(); const vendor = row.vendor.trim();
        const up = row.unitPrice === "" ? null : Number(row.unitPrice);
        if (!name || (!vendor && up == null)) return;
        const idx = cat.findIndex((c) => nk(c.itemName) === nk(name));
        const v = { vendor, method: row.method, unitPrice: up };
        if (idx < 0) cat.push({ id: uid(), itemName: name, unit: unitOf(row.unit) || "개", vendors: [v] });
        else if (!unitOf(cat[idx].unit) && unitOf(row.unit)) cat[idx] = { ...cat[idx], unit: unitOf(row.unit) };
        else if (vendor && !(cat[idx].vendors || []).some((x) => (x.vendor || "").trim() === vendor && x.method === row.method)) cat[idx] = { ...cat[idx], vendors: [...(cat[idx].vendors || []), v] };
        else if (up != null && (cat[idx].vendors || []).length === 1 && cat[idx].vendors[0].unitPrice == null) cat[idx] = { ...cat[idx], vendors: [{ ...cat[idx].vendors[0], unitPrice: up }] };
      });
      return { ...d, supplyRequests: reqs, supplyCatalog: cat };
    });
    setToast("구매 정보를 저장했습니다");
    setPurchaseEdit(null);
  };

  const totalSpent = shown.reduce((sum, r) => sum + (Number(r.totalPrice) || 0), 0);

  const downloadSupplyCsv = () => {
    const head = "날짜,현장,용품명,수량,단위,요청자,전달상태,요청일시,승인일시,전달완료일시,수령확인,수령확인일시,구매처,구매방식,단가(부가세별도),공급가액,부가세,구매가격(부가세포함),메모";
    const methodLabel = { online: "온라인", offline: "오프라인" };
    const statusLabel = { requested: "요청됨", approved: "승인됨", delivered: "전달완료", declined: "거절됨" };
    const lines = shown.map((r) => [
      r.date, r.siteName || "", r.itemName, r.qty, unitOf(r.unit), r.workerName || "",
      statusLabel[r.status] || r.status,
      dtStr(supplyTimes(r).requestedAt), dtStr(supplyTimes(r).approvedAt), dtStr(supplyTimes(r).deliveredAt),
      recvLabel(r), dtStr(supplyTimes(r).receivedAt),
      r.vendor || "", methodLabel[r.purchaseMethod] || "", r.unitPrice ?? "", r.supplyPrice ?? "", r.vatAmount ?? "", r.totalPrice ?? "",
      (r.note || "").replace(/,/g, " "),
    ].join(","));
    const csvText = "\uFEFF" + [head, ...lines].join("\n");
    const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const fname = `용품내역_${monthFilter || "전체기간"}${siteFilter ? "_" + (sites.find((s) => s.id === siteFilter)?.name || "") : ""}.csv`;
    a.href = url; a.download = fname;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setToast("엑셀 파일을 다운로드했습니다");
  };

  const [supplyPdfBusy, setSupplyPdfBusy] = useState(false);
  const downloadSupplyPdf = async () => {
    setSupplyPdfBusy(true);
    try {
      const methodLabel = { online: "온라인", offline: "오프라인" };
      const statusLabel = { requested: "요청됨", approved: "승인됨", delivered: "전달완료", declined: "거절됨" };
      const rowsHtml = shown.map((r) => `
        <tr>
          <td style="padding:6px 8px; border-bottom:1px solid #eee; font-size:11px;">${r.date}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #eee; font-size:11px;">${r.siteName || ""}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #eee; font-size:11px;">${r.itemName}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #eee; font-size:11px; text-align:center;">${r.qty}${unitOf(r.unit)}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #eee; font-size:11px;">${r.workerName || ""}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #eee; font-size:11px;">${statusLabel[r.status] || r.status}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #eee; font-size:10px; white-space:nowrap;">${dtStr(supplyTimes(r).requestedAt)}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #eee; font-size:10px; white-space:nowrap;">${dtStr(supplyTimes(r).approvedAt) || "—"}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #eee; font-size:10px; white-space:nowrap;">${dtStr(supplyTimes(r).deliveredAt) || "—"}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #eee; font-size:10px; white-space:nowrap;">${recvLabel(r) ? recvLabel(r) + "<br/>" + dtStr(supplyTimes(r).receivedAt) : "—"}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #eee; font-size:11px;">${r.vendor || "—"}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #eee; font-size:11px;">${r.purchaseMethod ? methodLabel[r.purchaseMethod] : "—"}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #eee; font-size:11px; text-align:right;">${r.unitPrice != null ? money(r.unitPrice) + "원" : "—"}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #eee; font-size:11px; text-align:right; font-weight:700;">${r.totalPrice != null ? money(r.totalPrice) + "원" : "—"}</td>
        </tr>`).join("");
      const html = `
        <div style="font-family:'Noto Sans CJK KR','Malgun Gothic',sans-serif; padding:24px; color:#1D232A;">
          <div style="font-size:20px; font-weight:900;">${data.settings.companyName || "용품 구매 내역"}</div>
          <div style="font-size:13px; color:#71767D; margin-top:4px;">
            ${monthFilter ? ymLabel(monthFilter) : "전체 기간"}${siteFilter ? " · " + (sites.find((s) => s.id === siteFilter)?.name || "") : ""}
          </div>
          <table style="width:100%; border-collapse:collapse; margin-top:16px;">
            <thead>
              <tr style="background:#F5F2ED;">
                <th style="padding:7px 8px; text-align:left; font-size:11px;">날짜</th>
                <th style="padding:7px 8px; text-align:left; font-size:11px;">현장</th>
                <th style="padding:7px 8px; text-align:left; font-size:11px;">용품명</th>
                <th style="padding:7px 8px; text-align:center; font-size:11px;">수량</th>
                <th style="padding:7px 8px; text-align:left; font-size:11px;">요청자</th>
                <th style="padding:7px 8px; text-align:left; font-size:11px;">상태</th>
                <th style="padding:7px 8px; text-align:left; font-size:11px;">요청일시</th>
                <th style="padding:7px 8px; text-align:left; font-size:11px;">승인일시</th>
                <th style="padding:7px 8px; text-align:left; font-size:11px;">전달일시</th>
                <th style="padding:7px 8px; text-align:left; font-size:11px;">수령확인</th>
                <th style="padding:7px 8px; text-align:left; font-size:11px;">구매처</th>
                <th style="padding:7px 8px; text-align:left; font-size:11px;">구매방식</th>
                <th style="padding:7px 8px; text-align:right; font-size:11px;">단가(VAT별도)</th>
                <th style="padding:7px 8px; text-align:right; font-size:11px;">구매가격(VAT포함)</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <div style="margin-top:14px; text-align:right; font-size:14px; font-weight:900;">
            총 구매금액 합계: ${money(totalSpent)}원
          </div>
        </div>`;
      await downloadHtmlAsPdf(html, `용품내역_${monthFilter || "전체기간"}.pdf`, 1300);
      setToast("PDF를 다운로드했습니다");
    } catch (e) {
      setToast("PDF 생성에 실패했습니다");
    } finally {
      setSupplyPdfBusy(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4">
      <button onClick={() => setApOpen(true)} className="w-full flex items-center justify-center gap-1.5 mb-3"
        style={{ background: C.tile, border: `1.5px solid ${C.aquaDeep}`, padding: "11px 0", color: C.text, fontSize: 13, fontWeight: 900 }}>
        <FileText size={15} /> 품의서 (구매 전 대표 승인)
        {apPending > 0 && <span style={{ fontSize: 11, fontWeight: 900, color: "#B45309", background: "#FEF3C7", padding: "1px 7px" }}>승인 대기 {apPending}</span>}
      </button>
      {apOpen && <ApprovalAdmin data={data} onClose={() => { setApOpen(false); apList.reload(); }} setToast={setToast} />}
      <div className="flex gap-1.5 mb-2" style={{ overflowX: "auto" }}>
        {[["all", "전체"], ["requested", "요청"], ["approved", "승인"], ["delivered", "전달완료"], ["declined", "거절"]].map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)}
            style={{ fontSize: 12, fontWeight: 800, padding: "6px 11px", flexShrink: 0, background: filter === k ? C.aquaDeep : C.tileSoft, color: filter === k ? "#fff" : C.sub }}>{l}</button>
        ))}
      </div>
      <div className="flex gap-1.5 mb-2" style={{ overflowX: "auto" }}>
        <button onClick={() => setSiteFilter(null)}
          style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 800, padding: "5px 10px", background: siteFilter === null ? C.text : C.tileSoft, color: siteFilter === null ? "#fff" : C.sub }}>
          전체 현장
        </button>
        {siteChips.map((s) => {
          const cnt = list.filter((r) => r.siteId === s.id).length;
          const unCnt = list.filter((r) => r.siteId === s.id && r.status === "requested").length;
          if (cnt === 0) return null;
          return (
            <button key={s.id} onClick={() => setSiteFilter(s.id)}
              className="flex items-center gap-1" style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 800, padding: "5px 10px", background: siteFilter === s.id ? C.text : C.tileSoft, color: siteFilter === s.id ? "#fff" : C.sub }}>
              {unCnt > 0 && <span style={{ width: 6, height: 6, borderRadius: 999, background: C.red }} />}
              {s.name} ({cnt})
            </button>
          );
        })}
      </div>
      {availableMonths.length > 1 && (
        <div className="flex gap-1.5 mb-3" style={{ overflowX: "auto" }}>
          <button onClick={() => setMonthFilter(null)}
            style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 800, padding: "5px 10px", background: monthFilter === null ? "#0369A1" : C.tileSoft, color: monthFilter === null ? "#fff" : C.sub }}>
            전체 기간
          </button>
          {availableMonths.map((ym) => (
            <button key={ym} onClick={() => setMonthFilter(ym)}
              style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 800, padding: "5px 10px", background: monthFilter === ym ? "#0369A1" : C.tileSoft, color: monthFilter === ym ? "#fff" : C.sub }}>
              {ymLabel(ym)}
            </button>
          ))}
        </div>
      )}

      {shown.length > 0 && (
        <div className="grid grid-cols-2 gap-2 mb-3">
          <Btn kind="ghost" small full onClick={downloadSupplyCsv}>
            <span className="flex items-center justify-center gap-1.5"><FileText size={13} /> 엑셀 다운로드</span>
          </Btn>
          <Btn kind="ghost" small full disabled={supplyPdfBusy} onClick={downloadSupplyPdf}>
            <span className="flex items-center justify-center gap-1.5"><Printer size={13} /> {supplyPdfBusy ? "생성 중…" : "PDF 다운로드"}</span>
          </Btn>
        </div>
      )}
      {totalSpent > 0 && (
        <div className="flex items-center justify-between gap-2 mb-3" style={{ background: C.tileSoft, padding: "9px 13px" }}>
          <span style={{ fontSize: 12, color: C.sub, fontWeight: 700, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>지금 목록 기준 구매금액 합계</span>
          <span style={{ fontSize: 13, fontWeight: 900, color: C.coral, whiteSpace: "nowrap", flexShrink: 0 }}>{money(totalSpent)}원</span>
        </div>
      )}

      {shown.length === 0 && <div style={{ color: C.sub, fontSize: 13, padding: "20px 4px" }}>용품 요청 내역이 없습니다.</div>}

      <div className="flex flex-col gap-0.5" style={{ background: C.grout }}>
        {shown.map((r) => {
          const batchMates = r.batchId ? list.filter((x) => x.batchId === r.batchId) : [];
          return (
          <Tile key={r.id} style={{ padding: "13px 14px", borderLeft: r.batchId ? `3px solid ${C.aqua}` : "none" }}>
            <div className="flex items-start justify-between gap-2">
              <div style={{ minWidth: 0 }}>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <div style={{ fontSize: 15, fontWeight: 900, color: C.text }}>{r.itemName} <span style={{ color: C.coral }}>×{r.qty}{unitOf(r.unit)}</span></div>
                  {r.batchId && batchMates.length > 1 && (
                    <span style={{ fontSize: 9, fontWeight: 900, color: "#fff", background: C.aqua, padding: "1px 5px", whiteSpace: "nowrap" }}>
                      함께 요청 {batchMates.length}종
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3, fontWeight: 700 }}>
                  {r.siteName} · {r.workerName}
                </div>
                {(() => { const t = supplyTimes(r); return (
                  <div style={{ fontSize: 11.5, color: C.sub, marginTop: 3, fontFamily: MONO, fontVariantNumeric: "tabular-nums", lineHeight: 1.6 }}>
                    <div>{dtStr(t.requestedAt)} 요청</div>
                    {t.approvedAt && r.status !== "declined" && <div style={{ color: C.blue }}>{dtStr(t.approvedAt)} 승인</div>}
                    {r.status === "declined" && r.respondedAt && <div>{dtStr(r.respondedAt)} 거절</div>}
                    {t.deliveredAt && r.status === "delivered" && <div style={{ color: C.aquaDeep }}>{dtStr(t.deliveredAt)} 전달완료</div>}
                    {r.moveInfo && (
                      <div style={{ color: C.aquaDeep, fontFamily: SANS }}>
                        📦 재고 이동: {r.moveInfo.hq ? `본사 ${r.moveInfo.siteBefore}→${r.moveInfo.siteAfter}` : `${r.moveInfo.hqMissing ? "본사 품목 없음" : `본사 ${r.moveInfo.hqBefore}→${r.moveInfo.hqAfter}`} · 현장 ${r.moveInfo.siteBefore}→${r.moveInfo.siteAfter}`}
                      </div>
                    )}
                    {r.moveInfo?.hqMissing && !r.moveInfo?.hq && (
                      <button onClick={() => retryHQ(r.id)} style={{ fontFamily: SANS, fontSize: 11.5, fontWeight: 800, color: "#fff", background: C.coral, padding: "4px 9px", marginTop: 3 }}>
                        본사 재고에서 다시 차감
                      </button>
                    )}
                    {r.status === "delivered" && !r.receiveStatus && <div style={{ color: C.sub }}>수령 확인 대기 중</div>}
                    {r.receiveStatus === "ok" && <div style={{ color: C.aquaDeep, fontWeight: 800 }}>✓ {dtStr(t.receivedAt)} 수령 확인 ({r.receivedByName || r.workerName})</div>}
                    {r.receiveStatus === "missing" && <div style={{ color: C.red, fontWeight: 800 }}>⚠ {dtStr(t.receivedAt)} 미수령/불일치 표시 ({r.receivedByName || r.workerName})</div>}
                  </div>
                ); })()}
                {r.batchId && batchMates.length > 1 && (
                  <div style={{ fontSize: 11, color: C.sub, marginTop: 3 }}>
                    같이 요청한 다른 품목: {batchMates.filter((x) => x.id !== r.id).map((x) => `${x.itemName}×${x.qty}${unitOf(x.unit)}`).join(", ")}
                  </div>
                )}
                {r.note && <div style={{ fontSize: 12, color: C.sub, marginTop: 4 }}>{r.note}</div>}
                {(r.vendor || r.totalPrice != null) && (
                  <div style={{ fontSize: 11.5, color: C.text, marginTop: 5, background: C.tileSoft, padding: "5px 8px" }}>
                    {r.vendor && <>구매처: {r.vendor} · </>}
                    {r.purchaseMethod && <>{r.purchaseMethod === "online" ? "온라인" : "오프라인"} · </>}
                    {r.unitPrice != null && <>단가 {money(r.unitPrice)}원(부가세 별도) · </>}
                    {r.vatAmount != null && <>부가세 {money(r.vatAmount)}원 · </>}
                    {r.totalPrice != null && <span style={{ fontWeight: 800, color: C.coral }}>구매가격 {money(r.totalPrice)}원{r.vatAmount != null ? " (부가세 포함)" : ""}</span>}
                  </div>
                )}
              </div>
              {badge(r.status)}
            </div>
            <div className="flex gap-2 mt-3" style={{ flexWrap: "wrap" }}>
              {r.status === "requested" && (
                <>
                  <Btn kind="ghost" small onClick={() => setStatus(r.id, "declined")}>거절</Btn>
                  <Btn small onClick={() => setStatus(r.id, "approved")}>승인</Btn>
                </>
              )}
              {r.status === "approved" && <Btn small onClick={() => setStatus(r.id, "delivered")}>전달 완료 처리</Btn>}
              <Btn kind="ghost" small onClick={() => openReqEdit(r)}>요청 수정</Btn>
              <Btn kind="ghost" small onClick={() => openPurchaseEdit(r)}>구매 정보 입력</Btn>
              <button onClick={() => { if (window.confirm("이 요청을 정말 삭제할까요?\n삭제하면 용품 통계(사용량·금액)에서도 빠져요.")) remove(r.id); }} className="ml-auto flex items-center gap-1" style={{ fontSize: 12, color: C.sub, fontWeight: 700, flexShrink: 0 }}>
                <Trash2 size={13} /> 삭제
              </button>
            </div>
          </Tile>
          );
        })}
      </div>

      <Modal open={!!reqEdit} onClose={() => setReqEdit(null)}>
        {reqEdit && (
          <>
            <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>요청 내용 수정</div>
            <div style={{ fontSize: 12, color: C.sub, margin: "4px 0 10px", lineHeight: 1.5 }}>근무자가 적은 이름을 재고 품목 이름과 똑같이 맞춰 두면, 스캔 재고·통계·자동 요청과 정확히 연결돼요.</div>
            <Field label="현장">
              <select value={reqEdit.siteId} onChange={(e) => setReqEdit((f) => ({ ...f, siteId: e.target.value }))} style={inputStyle}>
                {!(data.sites || []).some((st) => st.id === reqEdit.siteId) && <option value={reqEdit.siteId}>(현재 현장 유지)</option>}
                {(data.sites || []).map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
              </select>
            </Field>
            <Field label="품목명">
              <input value={reqEdit.itemName} onChange={(e) => setReqEdit((f) => ({ ...f, itemName: e.target.value }))} style={inputStyle} />
              {reqEditItems.length > 0 && (
                <div style={{ marginTop: 6 }}>
                  <div style={{ fontSize: 11, color: C.sub, marginBottom: 4 }}>이 현장 재고 품목에서 고르기</div>
                  <div className="flex flex-wrap gap-1.5" style={{ maxHeight: 96, overflowY: "auto" }}>
                    {reqEditItems.map((it) => (
                      <button key={it.id} type="button" onClick={() => setReqEdit((f) => ({ ...f, itemName: it.name, unit: f.unit || unitOf(it.unit) }))}
                        style={{ fontSize: 12, padding: "5px 9px", fontWeight: 700, background: reqEdit.itemName === it.name ? C.aquaDeep : C.tileSoft, color: reqEdit.itemName === it.name ? "#fff" : C.text }}>{it.name}</button>
                    ))}
                  </div>
                </div>
              )}
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="수량"><input type="number" inputMode="numeric" min="1" value={reqEdit.qty} onChange={(e) => setReqEdit((f) => ({ ...f, qty: e.target.value }))} style={inputStyle} /></Field>
              <Field label="단위"><UnitPicker value={reqEdit.unit} onChange={(v) => setReqEdit((f) => ({ ...f, unit: v }))} /></Field>
            </div>
            <Field label="메모 (선택)"><input value={reqEdit.note} onChange={(e) => setReqEdit((f) => ({ ...f, note: e.target.value }))} style={inputStyle} /></Field>
            <div className="grid grid-cols-2 gap-2 mt-2">
              <Btn kind="ghost" full onClick={() => setReqEdit(null)}>취소</Btn>
              <Btn full onClick={saveReqEdit}>저장</Btn>
            </div>
          </>
        )}
      </Modal>

      <Modal open={!!purchaseEdit} onClose={() => setPurchaseEdit(null)}>
        {purchaseEdit && (
          <>
            <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>구매 정보 입력</div>
            <div style={{ fontSize: 12, color: C.sub, marginTop: 3, marginBottom: 14 }}>
              같이 요청한 품목들이 자동으로 다 나와요. 설정에 등록해둔 품목이면 업체·단가가 자동으로 채워져요(직접 수정 가능). 요청과 무관하게 더 구매한 게 있으면 "+ 항목 추가"로 같이 넣을 수 있어요.
            </div>
            <div className="flex flex-col gap-3">
              {purchaseEdit.rows.map((row, i) => (
                <div key={i} style={{ background: C.tileSoft, padding: 12 }}>
                  <div className="flex items-center justify-end mb-1">
                    {purchaseEdit.rows.length > 1 && (
                      <button onClick={() => removePurchaseRow(i)}><X size={16} color={C.sub} /></button>
                    )}
                  </div>

                  {/* ① 구매 방식 */}
                  <Field label="① 구매 방식">
                    <div className="grid grid-cols-2 gap-1.5">
                      {[["online", "온라인"], ["offline", "오프라인"]].map(([k, l]) => (
                        <button key={k} onClick={() => {
                          const rows = [...purchaseEdit.rows]; rows[i] = { ...row, method: k };
                          setPurchaseEdit((f) => ({ ...f, rows }));
                        }}
                          style={{ padding: "8px 0", fontSize: 12, fontWeight: 800, background: row.method === k ? C.aquaDeep : C.tile, color: row.method === k ? "#fff" : C.sub }}>{l}</button>
                      ))}
                    </div>
                  </Field>

                  {/* ② 구매처 */}
                  {row.catalogOptions && row.catalogOptions.length > 1 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {row.catalogOptions.map((opt, oi) => {
                        const active = row.vendor === opt.vendor && row.method === opt.method;
                        return (
                          <button key={oi} onClick={() => pickCatalogVendor(i, opt)}
                            style={{ fontSize: 11, fontWeight: 700, padding: "5px 9px", background: active ? "#0369A1" : C.tile, color: active ? "#fff" : C.sub, whiteSpace: "nowrap" }}>
                            {opt.vendor} ({opt.method === "offline" ? "오프" : "온라인"})
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div className="mt-2">
                    <Field label="② 구매처 (업체명)">
                      <input value={row.vendor} onChange={(e) => {
                        const rows = [...purchaseEdit.rows]; rows[i] = { ...row, vendor: e.target.value };
                        setPurchaseEdit((f) => ({ ...f, rows }));
                      }} placeholder="예: 쿠팡, 다이소 강남점" style={{ ...inputStyle, background: C.tile }} />
                    </Field>
                  </div>

                  {/* ③ 제품명 */}
                  <div className="mt-2">
                    <Field label="③ 제품명">
                      <input value={row.itemName}
                        onChange={(e) => {
                          const rows = [...purchaseEdit.rows]; rows[i] = { ...row, itemName: e.target.value };
                          setPurchaseEdit((f) => ({ ...f, rows }));
                        }}
                        onBlur={(e) => applyCatalogToRow(i, e.target.value)}
                        placeholder="품목명" style={{ ...inputStyle, background: C.tile }} />
                    </Field>
                    {row.matchedFromCatalog && (
                      <span style={{ fontSize: 9, fontWeight: 800, color: "#fff", background: "#0369A1", padding: "1px 5px", whiteSpace: "nowrap", display: "inline-block", marginTop: 4 }}>등록된 정보로 자동 입력됨</span>
                    )}
                    {!row.matchedFromCatalog && !row.vendor && row.unitPrice === "" && (
                      <div style={{ fontSize: 10.5, color: C.sub, marginTop: 4 }}>같은 이름의 이전 구매 내역을 찾지 못했어요 · 화면 버전 v5</div>
                    )}
                  </div>

                  {/* ④ 수량 */}
                  <div className="mt-2">
                    <Field label="④ 수량 · 단위">
                     <div className="flex items-center gap-2" style={{ flexWrap: "wrap" }}>
                      <input type="number" min="1" value={row.qty} onChange={(e) => {
                        const qty = e.target.value;
                        const rows = [...purchaseEdit.rows];
                        rows[i] = { ...row, qty };
                        setPurchaseEdit((f) => ({ ...f, rows }));
                      }} style={{ ...inputStyle, background: C.tile, flex: 1, minWidth: 0 }} />
                      <UnitPicker value={row.unit} onChange={(u) => {
                        const rows = [...purchaseEdit.rows]; rows[i] = { ...row, unit: u };
                        setPurchaseEdit((f) => ({ ...f, rows }));
                      }} style={{ background: C.tile, width: 96, flex: "0 0 96px" }} />
                     </div>
                    </Field>
                  </div>

                  {/* ⑤ 단가(부가세 별도) → 자동 계산 */}
                  <div className="mt-2">
                    <Field label="⑤ 단가 (원, 부가세 별도)">
                      <input type="number" value={row.unitPrice} onChange={(e) => {
                        const rows = [...purchaseEdit.rows]; rows[i] = { ...row, unitPrice: e.target.value };
                        setPurchaseEdit((f) => ({ ...f, rows }));
                      }} placeholder="개당 가격 (부가세 빼고)" style={{ ...inputStyle, background: C.tile }} />
                    </Field>
                    {(() => {
                      const c = vatCalc(row.unitPrice, row.qty);
                      if (!c) return row.totalPrice !== "" ? <div style={{ fontSize: 11, color: C.sub, marginTop: 5 }}>기존에 입력된 구매가격 {money(Number(row.totalPrice))}원 (부가세 미적용) · 단가를 입력하면 부가세 포함으로 다시 계산돼요</div> : null;
                      return (
                        <div style={{ fontSize: 12, marginTop: 6, background: C.tile, padding: "7px 9px", lineHeight: 1.7 }}>
                          <div className="flex justify-between"><span style={{ color: C.sub }}>공급가액 (단가×수량)</span><span style={{ fontWeight: 700 }}>{money(c.supply)}원</span></div>
                          <div className="flex justify-between"><span style={{ color: C.sub }}>부가세 (10%)</span><span style={{ fontWeight: 700 }}>{money(c.vat)}원</span></div>
                          <div className="flex justify-between" style={{ borderTop: `1px solid ${C.line}`, marginTop: 2, paddingTop: 2 }}><span style={{ fontWeight: 800 }}>합계 (부가세 포함)</span><span style={{ fontWeight: 900, color: C.coral }}>{money(c.total)}원</span></div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              ))}
              <button onClick={addPurchaseRow} className="flex items-center justify-center gap-1.5"
                style={{ padding: "10px 0", fontSize: 12.5, fontWeight: 800, color: C.aquaDeep, border: `1.5px dashed ${C.line}` }}>
                <Plus size={14} /> 항목 추가
              </button>
              <div style={{ fontSize: 11, color: C.sub }}>단가(부가세 별도)를 입력하면 수량을 곱하고 부가세 10%를 더해 합계를 자동 계산해요. 처음 입력한 구매 정보는 저장돼서, 같은 품목을 다시 요청하면 구매처·단가가 자동으로 채워져요.</div>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-4">
              <Btn kind="ghost" full onClick={() => setPurchaseEdit(null)}>취소</Btn>
              <Btn full onClick={savePurchaseInfo}>저장</Btn>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}

/* 재고 추이(주/월별) 계산용 헬퍼 — 품목 하나짜리 로그를 넣으면 품목별 추이, 한 현장의 모든
   품목 로그를 다 넣으면 "현장 전체 합계" 추이가 나옴(둘 다 같은 함수로 처리). */
function invBucketKey(dateIso, granularity) {
  const d = new Date(dateIso);
  if (granularity === "month") return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const dow = (d.getDay() + 6) % 7; // 0=월요일
  const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow);
  return dKey(mon);
}
function invPeriodEnd(key, granularity) {
  if (granularity === "month") {
    const [y, m] = key.split("-").map(Number);
    return new Date(y, m, 0, 23, 59, 59, 999); // m이 1-based이므로 day 0 = 그 달의 마지막날
  }
  const d = parseKey(key);
  d.setDate(d.getDate() + 6); d.setHours(23, 59, 59, 999);
  return d;
}
function invIsCurrentMonthPeriod(key, granularity) {
  const end = invPeriodEnd(key, granularity);
  const now = new Date();
  return end.getFullYear() === now.getFullYear() && end.getMonth() === now.getMonth();
}
function invPeriodLabel(key, granularity) {
  if (granularity === "month") { const [y, m] = key.split("-"); return `${y.slice(2)}.${m}`; }
  return `${key.slice(5).replace("-", "/")}~`;
}
// logEntries: [{itemId, qty, at}], periodsCount: 몇 구간을 보여줄지(끝은 항상 "이번 주/이번 달")
function buildInvTrend(logEntries, granularity, periodsCount) {
  const now = new Date();
  const periods = [];
  for (let i = periodsCount - 1; i >= 0; i--) {
    const d = new Date(now);
    if (granularity === "month") d.setMonth(d.getMonth() - i);
    else d.setDate(d.getDate() - i * 7);
    const key = invBucketKey(d.toISOString(), granularity);
    if (!periods.some((p) => p.key === key)) periods.push({ key, label: invPeriodLabel(key, granularity) });
  }
  const sorted = [...logEntries].sort((a, b) => a.at.localeCompare(b.at));
  const lastByItem = {};
  let idx = 0;
  const series = periods.map(({ key, label }) => {
    const endTime = invPeriodEnd(key, granularity).getTime();
    while (idx < sorted.length && new Date(sorted[idx].at).getTime() <= endTime) {
      lastByItem[sorted[idx].itemId] = sorted[idx].qty;
      idx++;
    }
    const value = Object.values(lastByItem).reduce((s, v) => s + v, 0);
    return { key, label, value };
  });
  return series;
}

// 재고 추이 막대그래프 + 표. peak(최고치) 막대는 색을 다르게 표시해서 "가장 높았을 때"가 한눈에 보이게 함.
function InvTrendChart({ series, granularity, peakValue, emptyText }) {
  const max = Math.max(1, ...series.map((s) => s.value));
  const hasAny = series.some((s) => s.value > 0);
  if (!hasAny) {
    return <div style={{ fontSize: 12.5, color: C.sub, textAlign: "center", padding: "18px 0" }}>{emptyText || "표시할 기록이 아직 없어요."}</div>;
  }
  // 그래프에서 강조하는 "최고"는 위 요약 배지(buildInvMonthSummary, 실제 기록 시각 기준)의 최고치
  // 숫자를 그대로 받아써서 맞춘다 — 주/월 단위 막대는 구간 끝 시점의 스냅샷이라, 그 안에서 따로
  // 최고 막대를 다시 계산하면 배지의 정확한 최고치와 다른 막대가 강조되어 숫자가 어긋나 보일 수 있다.
  // (예: 이번 달 초 31개였다가 그 주 안에 곧바로 줄어든 경우, 주간 막대는 그 주의 끝 시점 값만 보여주므로
  // 31이라는 막대가 아예 없을 수 있다 — 그럴 땐 억지로 다른 막대를 "최고"라고 강조하지 않는다.)
  const isPeakPeriod = (s) => peakValue > 0 && s.value === peakValue && invIsCurrentMonthPeriod(s.key, granularity);
  return (
    <>
      <div className="flex items-end gap-1" style={{ height: 110, overflowX: "auto", paddingTop: 18 }}>
        {series.map((s) => {
          const h = Math.max(2, Math.round((s.value / max) * 88));
          const isPeak = isPeakPeriod(s);
          return (
            <div key={s.key} className="flex flex-col items-center" style={{ flex: "1 0 22px", minWidth: 22 }}>
              <div style={{ fontSize: 9.5, fontWeight: 800, color: isPeak ? C.coral : C.sub, marginBottom: 2, fontFamily: MONO }}>{s.value}</div>
              <div style={{ width: "100%", maxWidth: 18, height: h, background: isPeak ? C.coral : C.aquaDeep, opacity: isPeak ? 1 : 0.55, borderRadius: 2 }} />
            </div>
          );
        })}
      </div>
      <div className="flex gap-1" style={{ overflowX: "auto", marginTop: 2 }}>
        {series.map((s) => (
          <div key={s.key} style={{ flex: "1 0 22px", minWidth: 22, fontSize: 8.5, color: C.sub, textAlign: "center", whiteSpace: "nowrap" }}>{s.label}</div>
        ))}
      </div>
      <div className="flex flex-col gap-1 mt-3" style={{ maxHeight: 160, overflowY: "auto" }}>
        {[...series].reverse().map((s) => (
          <div key={s.key} className="flex items-center justify-between" style={{ fontSize: 12, padding: "4px 2px", borderBottom: `1px solid ${C.line}` }}>
            <span style={{ color: C.sub }}>{s.label}</span>
            <span style={{ fontWeight: 800, color: isPeakPeriod(s) ? C.coral : C.text, fontFamily: MONO }}>{s.value}{isPeakPeriod(s) ? " · 이번 달 최고" : ""}</span>
          </div>
        ))}
      </div>
    </>
  );
}

// "이번 달 최고치 대비 얼마나 줄었는지"를 계산함 — 지난달·지지난달까지 거슬러 올라간 오래된 최고치와
// 비교하면 의미가 옅어지므로, 매달 1일이 되면 기준(최고치)이 새로 시작되도록 이번 달 기록만으로 계산함.
// (월초에는 아직 이번 달 안에 기록이 없을 수 있으니, 그 경우 지난달에서 이월된 마지막 수량을 "월초 값"으로 씀)
function buildInvMonthSummary(logEntries) {
  if (logEntries.length === 0) return null;
  // 품목이 여러 개 섞여 있어도(현장 전체 합계) 매 이벤트 시점의 "합계"를 추적해야
  // 정확한 최고치가 나온다 — 품목별 qty를 그대로 비교하면 서로 다른 품목의 수치가
  // 뒤섞여 의미 없는 최고치가 나올 수 있다.
  const sorted = [...logEntries].sort((a, b) => a.at.localeCompare(b.at));
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  const lastByItem = {};
  let carry = null;
  const monthPoints = [];
  sorted.forEach((e) => {
    lastByItem[e.itemId] = e.qty;
    const total = Object.values(lastByItem).reduce((s, v) => s + v, 0);
    if (new Date(e.at) < monthStart) carry = total;
    else monthPoints.push({ total, at: e.at });
  });
  const values = [...(carry != null ? [{ total: carry, at: null }] : []), ...monthPoints];
  if (values.length === 0) return null;
  const peak = Math.max(...values.map((v) => v.total));
  const peakEntry = values.find((v) => v.total === peak);
  const peakLabel = peakEntry.at ? peakEntry.at.slice(5, 10).replace("-", "/") : "월초";
  const latest = values[values.length - 1].total;
  const drop = peak - latest;
  const dropPct = peak > 0 ? Math.round((drop / peak) * 100) : 0;
  return { peak, peakLabel, latest, drop, dropPct };
}

/* ─────────────────────────  재고 변동 공통 처리 + 바코드 스캔 화면  ─────────────────────────
   - applyStock: 재고 수량 변경 1건을 "재고 + 변동 기록(누가/언제/전→후) + 부족 시 자동 용품요청"까지 한 번에 처리.
     스캔·±버튼·수량 수정이 전부 이 함수를 거치므로 기록 형식이 항상 같음.
   - 자동 요청: 품목별 최소수량(minQty) 이하가 되면 관리자에게 용품 요청이 자동으로 올라감(중복 방지 포함). */
const normName = (s) => String(s || "").toLowerCase().replace(/\s+/g, "");
const numOrNull = (v) => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const LAST_SCAN_WHO_KEY = "dcn:scanWho";
// 본사 재고 자리 — 현장 목록에 등록된 「본사」 현장을 그대로 씀(이름이 '본사' 또는 '본사창고'). 구매한 물건은 항상 본사를 거쳐 현장으로 지급됨.
// 현장 목록에서 「본사」를 항상 맨 뒤(맨 오른쪽 탭)로 보냄
const hqLast = (list, d) => { const h = hqIdOf(d); return h ? [...list.filter((s) => s.id !== h), ...list.filter((s) => s.id === h)] : list; };
const hqIdOf = (d) => {
  const L = (d.sites || []).map((s) => ({ id: s.id, n: String(s.name || "").replace(/\s+/g, "") }));
  return (L.find((x) => ["본사", "본사창고"].includes(x.n)) || L.find((x) => x.n.includes("본사")))?.id || null;
};
const invSiteName = (d, id) => (d.sites || []).find((x) => x.id === id)?.name || "현장 미지정";
const kstLabel = (iso) => { const t = new Date(iso); return Number.isNaN(t.getTime()) ? String(iso || "").slice(0, 16) : `${dKey(t)} ${pad(t.getHours())}:${pad(t.getMinutes())}`; };

function autoRequestFor(d, item, who, logId, now) {
  const min = numOrNull(item.minQty);
  if (min == null || (Number(item.qty) || 0) > min) return { req: null, low: false, dup: false };
  const key = normName(item.name);
  const same = (d.supplyRequests || []).filter((r) => r.siteId === item.siteId && normName(r.itemName) === key);
  const recentMs = 14 * 24 * 3600 * 1000;
  const open = same.some((r) => {
    if (r.status === "requested" || r.status === "approved") return true;
    // 전달완료됐지만 아직 재고에 입고 처리가 안 된 경우(14일 이내)도 "진행 중"으로 봄 → 같은 걸 또 요청하지 않음
    if (r.status === "delivered") {
      const since = r.deliveredAt || r.respondedAt || r.createdAt || "";
      if (since && Date.now() - new Date(since).getTime() > recentMs) return false;
      return !(d.inventoryLog || []).some((l) => l.itemId === item.id && (l.delta || 0) > 0 && (l.at || "") >= since);
    }
    return false;
  });
  if (open) return { req: null, low: true, dup: true };
  const last = [...same].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))[0];
  const rq = Number(item.reorderQty) > 0 ? Number(item.reorderQty) : (last ? Number(last.qty) || 1 : 1);
  const unit = unitOf(item.unit) || (last && unitOf(last.unit)) || "개";
  return {
    low: true, dup: false,
    req: {
      id: uid(), date: dKey(new Date()), siteId: item.siteId, siteName: invSiteName(d, item.siteId),
      workerId: null, workerName: "자동 요청(재고 부족)",
      itemName: item.name, qty: rq, unit,
      note: `재고 ${item.qty}${unit} · 최소 ${min}${unit} 이하${who?.name ? ` (${who.name} 출고)` : ""}`,
      status: "requested", createdAt: now, respondedAt: null, batchId: null,
      auto: true, autoItemId: item.id, autoLogId: logId,
    },
  };
}

// 반환: { d: 새 데이터, res: { item, before, after, changed, logId, req, low, dup } | null }
function applyStock(d, { itemId, delta, setQty, kind, source, barcode, who, noAuto }) {
  const list = d.inventory || [];
  const prev = list.find((x) => x.id === itemId);
  if (!prev) return { d, res: null };
  const before = Number(prev.qty) || 0;
  const after = setQty != null ? Math.max(0, Number(setQty) || 0) : Math.max(0, before + delta);
  if (after === before) return { d, res: { item: prev, before, after, changed: false } };
  const now = new Date().toISOString();
  const item = { ...prev, qty: after, updatedAt: now };
  const logId = uid();
  let supplyRequests = d.supplyRequests || [];
  let ar = { req: null, low: false, dup: false };
  if (after < before && !noAuto) {
    ar = autoRequestFor(d, item, who, logId, now);
    if (ar.req) supplyRequests = [...supplyRequests, ar.req];
  }
  const entry = {
    id: logId, itemId, siteId: item.siteId, itemName: item.name, qty: after, at: now,
    delta: after - before, before, kind: kind || (after > before ? "in" : "out"), source: source || "manual",
    barcode: barcode || null, workerId: who?.id || null, workerName: who?.name || "",
    ...(ar.req ? { autoReqId: ar.req.id } : {}),
  };
  return {
    d: { ...d, inventory: list.map((x) => (x.id === itemId ? item : x)), inventoryLog: [...(d.inventoryLog || []), entry], supplyRequests },
    res: { item, before, after, changed: true, logId, req: ar.req, low: ar.low, dup: ar.dup },
  };
}

// 용품 요청을 '전달 완료'로 처리할 때 재고 이동: 본사 재고 −N, 현장 재고 +N (이름이 같은 품목끼리).
// - 본사 구매 요청(siteId=본사)이 전달완료되면 본사 재고 +N(구매품 입고)
// - 본사에 같은 이름 품목이 없으면 현장에만 입고하고 info.hqMissing 으로 알려 줌
// - 현장에 그 품목이 없으면 새로 만들어서 입고
function moveStockOnDelivery(d, r, now, who, opts = {}) {
  const key = normName(r.itemName);
  const qty = Number(r.qty) || 0;
  const info = { hq: false, hqMissing: false, hqShort: false, hqBefore: null, hqAfter: null, siteBefore: null, siteAfter: null, created: false };
  if (!(qty > 0)) return { d, info };
  let cur = d;
  // 이름이 완전히 같은 품목을 먼저 찾고, 없으면 한쪽 이름이 다른 쪽에 포함되는 품목이 딱 하나일 때 그걸 같은 품목으로 봄(예: '락스' ↔ '락스 400ml')
  const findItem = (sid) => {
    const list = (cur.inventory || []).filter((x) => x.siteId === sid);
    const exact = list.find((x) => normName(x.name) === key);
    if (exact) return exact;
    const near = list.filter((x) => { const n = normName(x.name); return n && key && (n.includes(key) || key.includes(n)); });
    return near.length === 1 ? near[0] : null;
  };
  const addTo = (sid, kind) => {
    let it = findItem(sid);
    if (!it) {
      it = { id: uid(), siteId: sid, name: r.itemName, qty: 0, unit: unitOf(r.unit), note: "", updatedAt: now, minQty: null, reorderQty: null };
      cur = { ...cur, inventory: [...(cur.inventory || []), it] };
      info.created = true;
    }
    const out = applyStock(cur, { itemId: it.id, delta: qty, kind, source: "transfer", who });
    cur = out.d;
    return out.res;
  };
  const HQ = hqIdOf(d);
  if (HQ && r.siteId === HQ) {
    const res = addTo(HQ, "in");
    info.hq = true; info.siteBefore = res.before; info.siteAfter = res.after;
    return { d: cur, info };
  }
  const hq = HQ ? findItem(HQ) : null;
  if (opts.hqOnly) {
    // 이미 현장엔 들어간 건 — 본사 쪽만 다시 차감(본사 품목을 못 찾아서 빠지지 않았던 건을 바로잡는 용도)
    if (!hq) { info.hqMissing = true; return { d: cur, info }; }
    const out = applyStock(cur, { itemId: hq.id, delta: -qty, kind: "transfer-out", source: "transfer", who });
    info.hqBefore = out.res.before; info.hqAfter = out.res.after; info.hqShort = out.res.before < qty;
    return { d: out.d, info };
  }
  if (hq) {
    const out = applyStock(cur, { itemId: hq.id, delta: -qty, kind: "transfer-out", source: "transfer", who });
    cur = out.d;
    info.hqBefore = out.res.before; info.hqAfter = out.res.after; info.hqShort = out.res.before < qty;
  } else info.hqMissing = true;
  const res = addTo(r.siteId, "transfer-in");
  info.siteBefore = res.before; info.siteAfter = res.after;
  return { d: cur, info };
}

// 한 현장의 재고 전부를 본사 창고로 옮김: 현장 수량은 '지급'(본사로 반환) 기록을 남기고 0으로, 본사 같은 이름 품목에 합산(없으면 새로 만듦).
// 옮긴 뒤 그 현장의 품목 행은 지움(변동 기록은 그대로 남음). 자동 요청은 만들지 않음.
function moveSiteStockToHQ(d, siteId, who) {
  const HQ = hqIdOf(d);
  if (!HQ || HQ === siteId) return { d, moved: 0, merged: 0, total: 0, noHQ: !HQ };
  const now = new Date().toISOString();
  let cur = d;
  const src = (d.inventory || []).filter((x) => x.siteId === siteId);
  let moved = 0, merged = 0, total = 0;
  for (const it of src) {
    const qty = Number(it.qty) || 0;
    const key = normName(it.name);
    let hq = (cur.inventory || []).find((x) => x.siteId === HQ && normName(x.name) === key);
    if (!hq) {
      hq = { id: uid(), siteId: HQ, name: it.name, qty: 0, unit: it.unit || "", note: it.note || "", updatedAt: now, minQty: it.minQty ?? null, reorderQty: it.reorderQty ?? null };
      cur = { ...cur, inventory: [...(cur.inventory || []), hq] };
    } else merged++;
    if (qty > 0) {
      cur = applyStock(cur, { itemId: it.id, delta: -qty, kind: "transfer-out", source: "transfer", who, noAuto: true }).d;
      cur = applyStock(cur, { itemId: hq.id, delta: qty, kind: "transfer-in", source: "transfer", who, noAuto: true }).d;
    }
    moved++; total += qty;
  }
  cur = { ...cur, inventory: (cur.inventory || []).filter((x) => x.siteId !== siteId) };
  return { d: cur, moved, merged, total };
}

// 이 바코드가 이 현장의 어떤 품목인지 찾기(바코드 → 품목이름 → 현장 품목). 현장마다 따로 연결해 둔 게 있으면 그걸 우선.
function resolveScan(d, siteId, code) {
  const m = (d.barcodeMap || {})[code];
  if (!m) return { m: null, item: null };
  const inv = (d.inventory || []).filter((x) => x.siteId === siteId);
  const linked = m.siteItems?.[siteId] && inv.find((x) => x.id === m.siteItems[siteId]);
  const item = linked || inv.find((x) => normName(x.name) === normName(m.name)) || null;
  return { m, item };
}

const H5Q_SRCS = [
  "https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js",
  "https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js",
];
let h5qPromise = null;
function loadH5Q() {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  if (window.Html5Qrcode) return Promise.resolve();
  if (h5qPromise) return h5qPromise;
  const tryLoad = (i) => new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = H5Q_SRCS[i];
    s.onload = () => (window.Html5Qrcode ? res() : rej(new Error("load")));
    s.onerror = () => rej(new Error("load"));
    document.head.appendChild(s);
  });
  h5qPromise = tryLoad(0).catch(() => tryLoad(1)).catch((e) => { h5qPromise = null; throw e; });
  return h5qPromise;
}
function scanBeep() {
  try { if (navigator.vibrate) navigator.vibrate(80); } catch (e) {}
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    const c = new AC(); const o = c.createOscillator(); const g = c.createGain();
    o.connect(g); g.connect(c.destination); o.frequency.value = 1000; g.gain.value = 0.08; o.start();
    setTimeout(() => { try { o.stop(); c.close(); } catch (e) {} }, 90);
  } catch (e) {}
}

function StockScanScreen({ data, update, setToast, onClose, siteIds, who: whoProp, initialSiteId, canCreate }) {
  useBackClose(true, onClose);
  const sites = hqLast(siteIds ? (data.sites || []).filter((s) => siteIds.includes(s.id)) : (data.sites || []), data);
  const [siteId, setSiteId] = useState(sites.some((s) => s.id === initialSiteId) ? initialSiteId : sites[0]?.id || null);
  const [dir, setDir] = useState("out");
  const [mode, setMode] = useState("auto"); // auto: 찍을 때마다 1개 / ask: 찍고 수량 입력
  const [whoName, setWhoName] = useState(() => { try { return localStorage.getItem(LAST_SCAN_WHO_KEY) || ""; } catch (e) { return ""; } });
  const [whoDraft, setWhoDraft] = useState("");
  const [changingWho, setChangingWho] = useState(false);
  const who = whoProp || (whoName && !changingWho ? { id: null, name: whoName } : null);

  const [res, setRes] = useState(null);       // 화면 위쪽에 계속 보이는 마지막 결과
  const [sheet, setSheet] = useState(null);   // 바코드 연결/등록/수량입력 등 추가 입력이 필요할 때
  const [recent, setRecent] = useState([]);   // 이번에 한 작업(되돌리기 가능)
  const [flashKey, setFlashKey] = useState(0);
  const [camState, setCamState] = useState("off"); // off | loading | on
  const [torchOk, setTorchOk] = useState(false);
  const [zoomCfg, setZoomCfg] = useState(null);
  const [manual, setManual] = useState("");
  const [search, setSearch] = useState("");
  const [fNew, setFNew] = useState({ name: "", unit: "", qty: "0", min: "", reorder: "" });
  const [mult, setMult] = useState("1");
  const [qtyIn, setQtyIn] = useState("");

  const scannerRef = useRef(null);
  const torchRef = useRef(false);
  const lastRef = useRef({ code: "", seen: 0 });
  const stRef = useRef({});
  stRef.current = { data, dir, mode, siteId, who, sheet, canCreate };
  const onCodeRef = useRef(null);

  const siteName = (id) => sites.find((s) => s.id === id)?.name || "";

  const stopCam = async () => {
    const sc = scannerRef.current;
    scannerRef.current = null;
    try { if (sc) { await sc.stop(); sc.clear(); } } catch (e) {}
    setCamState("off"); setTorchOk(false); setZoomCfg(null);
  };
  useEffect(() => () => { const sc = scannerRef.current; scannerRef.current = null; try { if (sc) sc.stop().then(() => sc.clear()).catch(() => {}); } catch (e) {} }, []);

  const startCam = async () => {
    if (camState !== "off") return;
    setCamState("loading");
    try {
      await loadH5Q();
    } catch (e) {
      setCamState("off");
      setToast("스캔 라이브러리를 불러오지 못했어요 — 인터넷을 확인하거나 아래 '숫자 직접 입력'을 쓰세요");
      return;
    }
    try {
      const F = window.Html5QrcodeSupportedFormats;
      const sc = new window.Html5Qrcode("dc-reader", {
        formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128, F.CODE_39, F.ITF, F.QR_CODE],
        experimentalFeatures: { useBarCodeDetectorIfSupported: true },
        verbose: false,
      });
      scannerRef.current = sc;
      await sc.start(
        { facingMode: "environment" },
        { fps: 15, qrbox: (w, h) => ({ width: Math.floor(w * 0.9), height: Math.floor(Math.min(h, w) * 0.45) }) },
        (text) => onCodeRef.current && onCodeRef.current(String(text), "camera"),
        () => {}
      );
      setCamState("on");
      try { await sc.applyVideoConstraints({ width: { ideal: 1920 }, height: { ideal: 1080 }, advanced: [{ focusMode: "continuous" }] }); } catch (e) {}
      try { const tf = sc.getRunningTrackCameraCapabilities().torchFeature(); if (tf && tf.isSupported()) setTorchOk(true); } catch (e) {}
      try {
        const zf = sc.getRunningTrackCameraCapabilities().zoomFeature();
        if (zf && zf.isSupported()) {
          const min = zf.min(); const max = Math.min(zf.max(), min * 4 > zf.max() ? zf.max() : min * 4);
          setZoomCfg({ min, max, step: zf.step() || 0.1, value: zf.value() || min, apply: (v) => { try { zf.apply(v); } catch (e) {} } });
        }
      } catch (e) {}
    } catch (e) {
      scannerRef.current = null; setCamState("off");
      setToast("카메라를 켜지 못했어요 — 폰 설정에서 카메라 허용을 확인해 주세요");
    }
  };
  const toggleTorch = async () => {
    try { const tf = scannerRef.current.getRunningTrackCameraCapabilities().torchFeature(); torchRef.current = !torchRef.current; await tf.apply(torchRef.current); } catch (e) { setToast("이 폰은 플래시를 지원하지 않아요"); }
  };

  // 한 건 적용(출고/입고 n개). 결과 카드에 "전 → 후"와 자동 요청 여부를 보여줌
  const doApply = (code, item, n, source, multOv) => {
    const s = stRef.current;
    if (!s.who) return;
    const m = (s.data.barcodeMap || {})[code];
    const total = Math.max(1, Math.round(n * (multOv > 0 ? multOv : Number(m?.mult) > 0 ? Number(m.mult) : 1)));
    const sign = s.dir === "out" ? -1 : 1;
    let out = null;
    update((d) => { const r = applyStock(d, { itemId: item.id, delta: sign * total, kind: s.dir, source, barcode: code, who: s.who }); out = r.res; return r.d; });
    if (!out) { setToast("품목을 찾을 수 없어요"); return; }
    const unit = unitOf(item.unit);
    const recv = null; // 전달 완료 시 재고가 자동으로 이동하므로, 입고 스캔에서 수령 확인을 따로 묻지 않음(이중 입고 방지)
    const now = new Date();
    setRes({
      kind: "done", code, name: item.name, unit, dir: s.dir, n: total, before: out.before, after: out.after, changed: out.changed,
      short: out.changed && s.dir === "out" && out.before < total, logId: out.logId, req: out.req, low: out.low, dup: out.dup,
      min: numOrNull(item.minQty), recv, at: now, siteName: siteName(item.siteId), undone: false, source,
    });
    if (out.changed) setRecent((r) => [{ logId: out.logId, name: item.name, dir: s.dir, delta: out.after - out.before, after: out.after, at: now, undone: false, auto: !!out.req }, ...r].slice(0, 20));
  };

  const undo = (logId) => {
    const s = stRef.current;
    let info = { ok: false, cancelled: false, approved: false };
    update((d) => {
      const lg = (d.inventoryLog || []).find((l) => l.id === logId);
      if (!lg || lg.undone || !lg.delta) return d;
      const it = (d.inventory || []).find((x) => x.id === lg.itemId);
      if (!it) return d;
      const cur = Number(it.qty) || 0;
      const after = Math.max(0, cur - lg.delta);
      const now = new Date().toISOString();
      let reqs = d.supplyRequests || [];
      info = { ok: true, cancelled: false, approved: false };
      if (lg.autoReqId) {
        const rq = reqs.find((r) => r.id === lg.autoReqId);
        if (rq && rq.status === "requested") { reqs = reqs.filter((r) => r.id !== rq.id); info.cancelled = true; }
        else if (rq) info.approved = true;
      }
      const entry = {
        id: uid(), itemId: it.id, siteId: it.siteId, itemName: it.name, qty: after, at: now, delta: after - cur, before: cur,
        kind: "undo", source: "scan", barcode: lg.barcode || null, workerId: s.who?.id || null, workerName: s.who?.name || "", undoOf: logId,
      };
      return {
        ...d,
        inventory: (d.inventory || []).map((x) => (x.id === it.id ? { ...x, qty: after, updatedAt: now } : x)),
        inventoryLog: [...(d.inventoryLog || []).map((l) => (l.id === logId ? { ...l, undone: true } : l)), entry],
        supplyRequests: reqs,
      };
    });
    if (info.ok) {
      setRecent((r) => r.map((x) => (x.logId === logId ? { ...x, undone: true } : x)));
      setRes((r) => (r && r.logId === logId ? { ...r, undone: true } : r));
      setToast(info.cancelled ? "되돌렸어요 (자동 요청도 취소했어요)" : info.approved ? "되돌렸어요 — 자동 요청은 이미 처리 중이라 관리자가 확인해 주세요" : "되돌렸어요");
    }
  };

  const confirmRecv = (reqId) => {
    const s = stRef.current;
    update((d) => ({
      ...d,
      supplyRequests: (d.supplyRequests || []).map((x) => (x.id === reqId && !x.receiveStatus ? { ...x, receiveStatus: "ok", receivedAt: new Date().toISOString(), receivedByName: s.who?.name || "" } : x)),
    }));
    setRes((r) => (r ? { ...r, recv: null, recvDone: true } : r));
    setToast("수령 확인도 같이 처리했어요");
  };

  // 바코드 한 개를 읽었을 때(카메라/직접 입력 공통)
  const onCode = (code, how) => {
    const s = stRef.current;
    const now = Date.now();
    if (how === "camera" && code === lastRef.current.code && now - lastRef.current.seen < 900) { lastRef.current.seen = now; return; }
    lastRef.current = { code, seen: now };
    if (s.sheet) return; // 입력창이 떠 있는 동안엔 새로 읽힌 걸 무시
    if (!s.who) return;
    scanBeep(); setFlashKey((k) => k + 1);
    const { m, item } = resolveScan(s.data, s.siteId, code);
    if (!m) { setRes({ kind: "unknown", code }); setSearch(""); setMult("1"); setSheet({ type: "register", code }); return; }
    if (!item) { setRes({ kind: "nosite", code, name: m.name }); setFNew({ name: m.name, unit: m.unit || "", qty: "0", min: "", reorder: "" }); setSheet({ type: "addsite", code }); return; }
    if (s.mode === "ask") { setQtyIn(""); setRes({ kind: "ask", code, name: item.name, dir: s.dir, curQty: Number(item.qty) || 0, unit: unitOf(item.unit) }); setSheet({ type: "qty", code, itemId: item.id }); return; }
    doApply(code, item, 1, how === "camera" ? "scan" : "scan-manual");
  };

  onCodeRef.current = onCode;

  const commitQty = (n) => {
    const v = parseInt(n, 10);
    if (!(v > 0)) { setToast("수량을 1 이상으로 입력해 주세요"); return; }
    const sh = stRef.current.sheet;
    const item = (stRef.current.data.inventory || []).find((x) => x.id === sh?.itemId);
    setSheet(null);
    if (item) doApply(sh.code, item, v, "scan");
  };

  const regBarcode = (code, name, extra = {}) => {
    const s = stRef.current;
    const mu = Math.max(1, parseInt(mult, 10) || 1);
    update((d) => {
      const map = { ...(d.barcodeMap || {}) };
      const cur = map[code];
      map[code] = {
        ...(cur || {}), name: cur?.name || name, mult: cur?.mult || mu, unit: cur?.unit || extra.unit || "",
        siteItems: { ...(cur?.siteItems || {}), ...(extra.itemId ? { [s.siteId]: extra.itemId } : {}) },
        createdAt: cur?.createdAt || new Date().toISOString(), createdBy: cur?.createdBy || s.who?.name || "",
      };
      return { ...d, barcodeMap: map };
    });
  };

  // 이 현장의 기존 품목을 골라 바코드 연결 → 방금 찍은 것도 1건으로 반영
  const linkExisting = (it) => {
    const code = sheet.code;
    regBarcode(code, it.name, { itemId: it.id, unit: it.unit });
    setSheet(null);
    setToast(`'${it.name}'에 바코드를 연결했어요 — 다음부터는 찍으면 바로 반영돼요`);
    const m = Math.max(1, parseInt(mult, 10) || 1);
    const s = stRef.current;
    if (s.mode === "ask") { setQtyIn(""); setRes({ kind: "ask", code, name: it.name, dir: s.dir, curQty: Number(it.qty) || 0, unit: unitOf(it.unit) }); setSheet({ type: "qty", code, itemId: it.id }); return; }
    doApply(code, it, 1, "scan", m); // 방금 연결한 배수를 직접 넘김(화면 갱신 전이라도 정확히)
  };

  // 새 품목 만들기(관리자) 또는 다른 현장에서 쓰던 품목을 이 현장에 추가 — 수량은 "지금 있는 수량"을 직접 입력
  const createItem = (code) => {
    const name = fNew.name.trim();
    if (!name) { setToast("품목명을 입력해 주세요"); return; }
    const qty = Math.max(0, parseInt(fNew.qty, 10) || 0);
    const s = stRef.current;
    const now = new Date().toISOString();
    const itemId = uid();
    update((d) => {
      const item = { id: itemId, siteId: s.siteId, name, qty, unit: fNew.unit.trim(), note: "", updatedAt: now, minQty: numOrNull(fNew.min), reorderQty: numOrNull(fNew.reorder) };
      return {
        ...d, inventory: [...(d.inventory || []), item],
        inventoryLog: [...(d.inventoryLog || []), { id: uid(), itemId, siteId: s.siteId, itemName: name, qty, at: now, delta: null, before: null, kind: "new", source: "scan", barcode: code, workerId: s.who?.id || null, workerName: s.who?.name || "" }],
      };
    });
    regBarcode(code, name, { itemId, unit: fNew.unit.trim() });
    setSheet(null);
    setRes({ kind: "created", code, name, qty, unit: fNew.unit.trim() });
    setToast("등록했어요 — 다음부터는 찍으면 바로 반영돼요");
  };

  const siteItems = (data.inventory || []).filter((x) => x.siteId === siteId).sort((a, b) => a.name.localeCompare(b.name, "ko"));
  const filteredItems = siteItems.filter((x) => !search.trim() || normName(x.name).includes(normName(search)));
  const nameSuggest = useMemo(() => {
    const q = normName(fNew.name);
    if (!q) return [];
    const set = new Map();
    (data.inventory || []).forEach((x) => { if (normName(x.name).includes(q) && normName(x.name) !== q) set.set(normName(x.name), x.name); });
    (data.supplyCatalog || []).forEach((x) => { if (x.name && normName(x.name).includes(q) && normName(x.name) !== q) set.set(normName(x.name), x.name); });
    return [...set.values()].slice(0, 5);
  }, [fNew.name, data.inventory, data.supplyCatalog]);

  const saveWho = (name) => {
    const n = String(name || "").trim();
    if (!n) return;
    try { localStorage.setItem(LAST_SCAN_WHO_KEY, n); } catch (e) {}
    setWhoName(n); setChangingWho(false); setWhoDraft("");
  };

  const dirColor = dir === "out" ? "#FF3B30" : "#2F6FEB";
  const hhmm = (dt) => `${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  const segBtn = (on, color) => ({ flex: 1, padding: "10px 4px", fontSize: 12.5, fontWeight: 800, background: on ? (color || C.aqua) : C.bgSoft, color: on ? (color ? "#fff" : C.bg) : C.onDarkSub, border: `1px solid ${on ? (color || C.aqua) : C.lineDark}` });
  const darkInput = { width: "100%", padding: 12, fontSize: 15, background: C.bg, color: C.onDark, border: `1px solid ${C.lineDark}`, outline: "none", borderRadius: 0 };

  return (
    <div className="fixed inset-0" style={{ zIndex: 60, background: C.bg, color: C.onDark, overflowY: "auto", fontFamily: SANS }}>
      <style>{`@keyframes dcFlash{0%{opacity:1}70%{opacity:1}100%{opacity:0}} #dc-reader video{max-height:calc(44vh / var(--dz, 1));object-fit:cover}`}</style>
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "12px 14px 80px" }}>
        <div className="flex items-center justify-between" style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 17, fontWeight: 900 }}>📷 재고 스캔 (출고·입고)</div>
          <button onClick={() => { stopCam(); onClose(); }} style={{ color: C.onDarkSub, fontSize: 13, fontWeight: 800, padding: "6px 4px" }}>닫기</button>
        </div>

        {!who ? (
          <div style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}`, padding: 14 }}>
            <div style={{ fontSize: 15, fontWeight: 900 }}>누구세요?</div>
            <div style={{ fontSize: 12, color: C.onDarkSub, margin: "4px 0 10px", lineHeight: 1.5 }}>누가 꺼내고 넣었는지 기록에 남겨요. 한 번만 고르면 이 폰에 기억돼요.</div>
            <div className="flex flex-wrap gap-1.5" style={{ marginBottom: 10 }}>
              {[...(data.workers || []).filter((w) => !w.retired && !w.resigned).map((w) => w.name), "관리자"].map((n) => (
                <button key={n} onClick={() => saveWho(n)} style={{ padding: "9px 13px", fontSize: 13.5, fontWeight: 800, background: C.bg, color: C.onDark, border: `1px solid ${C.lineDark}` }}>{n}</button>
              ))}
            </div>
            <div className="flex gap-2">
              <input value={whoDraft} onChange={(e) => setWhoDraft(e.target.value)} placeholder="목록에 없으면 이름 입력" style={{ ...darkInput, flex: 1 }} />
              <button onClick={() => saveWho(whoDraft)} style={{ padding: "0 16px", fontWeight: 900, background: C.aqua, color: C.bg }}>확인</button>
            </div>
          </div>
        ) : sites.length === 0 ? (
          <div style={{ color: C.onDarkSub, fontSize: 13 }}>스캔할 수 있는 현장이 없어요.</div>
        ) : (
          <>
            {/* 결과 카드 — 화면 위에 고정되어 스크롤 없이 바로 확인 */}
            <div style={{ position: "sticky", top: 0, zIndex: 5, marginBottom: 8 }}>
              <div style={{ background: res && res.kind === "done" && !res.undone ? "#3a2326" : C.bgSoft, border: `1px solid ${C.lineDark}`, borderLeft: `6px solid ${res ? (res.kind === "done" ? dirColor : res.kind === "created" ? "#4ADE80" : C.aqua) : C.lineDark}`, padding: "10px 13px", minHeight: 64 }}>
                {!res && <div style={{ fontSize: 14, fontWeight: 800, color: C.onDarkSub }}>바코드를 카메라에 비춰 주세요<div style={{ fontSize: 12, fontWeight: 600, marginTop: 2 }}>{siteName(siteId)} · {dir === "out" ? "출고(−)" : "입고(+)"} · {who.name}</div></div>}
                {res && res.kind === "done" && (
                  <>
                    <div style={{ fontSize: 12, color: C.onDarkSub, fontWeight: 700 }}>{res.siteName} · {res.dir === "out" ? "출고" : "입고"} · {who.name} · {hhmm(res.at)}</div>
                    <div style={{ fontSize: 21, fontWeight: 900, color: res.undone ? C.onDarkSub : res.dir === "out" ? "#FF6B5E" : "#7FB0FF", textDecoration: res.undone ? "line-through" : "none", wordBreak: "break-all" }}>
                      {res.name} {res.changed ? `${res.dir === "out" ? "−" : "+"}${Math.abs(res.after - res.before)}` : "변동 없음"}
                    </div>
                    <div style={{ fontSize: 13.5, fontWeight: 800, marginTop: 2 }}>
                      재고 {res.before} → <span style={{ fontSize: 17 }}>{res.after}{res.unit}</span>
                      {res.undone && <span style={{ color: C.onDarkSub, fontWeight: 700 }}> (되돌림)</span>}
                    </div>
                    {res.short && <div style={{ fontSize: 12, color: C.amber, marginTop: 3 }}>⚠ 재고보다 많이 꺼내서 0으로 맞췄어요</div>}
                    {!res.undone && res.req && <div style={{ fontSize: 12.5, color: C.amber, fontWeight: 800, marginTop: 4 }}>⚠ 최소 수량({res.min}) 이하 → 관리자에게 용품 {res.req.qty}{res.req.unit} 자동 요청했어요</div>}
                    {!res.undone && !res.req && res.low && res.dup && <div style={{ fontSize: 12, color: C.amber, marginTop: 4 }}>⚠ 재고 부족 — 이미 요청이 진행 중이라 새로 요청하진 않았어요</div>}
                    {res.changed && !res.undone && (
                      <button onClick={() => undo(res.logId)} style={{ marginTop: 6, padding: "6px 12px", fontSize: 12, fontWeight: 800, background: C.bg, color: C.onDark, border: `1px solid ${C.lineDark}` }}>↩ 되돌리기</button>
                    )}
                    {!res.undone && res.recv && (
                      <div style={{ marginTop: 8, padding: "9px 10px", background: C.bg, border: `1px solid ${C.aqua}` }}>
                        <div style={{ fontSize: 12.5, fontWeight: 800 }}>📦 전달완료된 요청({(res.recv.createdAt || "").slice(5, 10)}, {res.recv.qty}{res.recv.unit || ""})이 있어요. 이 입고가 그 물건인가요?</div>
                        <div className="flex gap-2" style={{ marginTop: 6 }}>
                          <button onClick={() => confirmRecv(res.recv.id)} style={{ flex: 1, padding: "8px 0", fontSize: 12.5, fontWeight: 900, background: C.aqua, color: C.bg }}>네, 수령 확인도 처리</button>
                          <button onClick={() => setRes((r) => ({ ...r, recv: null }))} style={{ flex: 1, padding: "8px 0", fontSize: 12.5, fontWeight: 800, background: C.bgSoft, color: C.onDark, border: `1px solid ${C.lineDark}` }}>아니요</button>
                        </div>
                      </div>
                    )}
                    {res.recvDone && <div style={{ fontSize: 12, color: "#4ADE80", marginTop: 4 }}>✔ 수령 확인 완료</div>}
                  </>
                )}
                {res && res.kind === "ask" && (
                  <>
                    <div style={{ fontSize: 12, color: C.onDarkSub, fontWeight: 700 }}>{res.dir === "out" ? "출고(−)" : "입고(+)"} · 지금 재고 {res.curQty}{res.unit}</div>
                    <div style={{ fontSize: 20, fontWeight: 900, color: C.aqua }}>{res.name}</div>
                    <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>몇 개요?</div>
                    <div className="flex gap-1.5">
                      {[1, 2, 5, 10].map((n) => <button key={n} onClick={() => commitQty(n)} style={{ flex: 1, padding: "11px 0", fontSize: 14, fontWeight: 900, background: C.bg, color: C.onDark, border: `1px solid ${C.lineDark}` }}>{n}개</button>)}
                    </div>
                    <div className="flex gap-1.5" style={{ marginTop: 6 }}>
                      <input type="number" inputMode="numeric" min="1" value={qtyIn} onChange={(e) => setQtyIn(e.target.value)} placeholder="직접 입력" style={{ ...darkInput, flex: 1.2, textAlign: "center", padding: 10 }} />
                      <button onClick={() => commitQty(qtyIn)} style={{ flex: 1, fontWeight: 900, background: C.aqua, color: C.bg }}>확인</button>
                      <button onClick={() => { setSheet(null); setRes(null); }} style={{ flex: 1, fontWeight: 800, background: C.bg, color: C.onDark, border: `1px solid ${C.lineDark}` }}>취소</button>
                    </div>
                  </>
                )}
                {res && res.kind === "unknown" && <div style={{ fontSize: 14, fontWeight: 800 }}>처음 보는 바코드예요<div style={{ fontSize: 12, color: C.onDarkSub, marginTop: 2, wordBreak: "break-all" }}>{res.code} — 아래에서 어떤 품목인지 골라 주세요</div></div>}
                {res && res.kind === "nosite" && <div style={{ fontSize: 14, fontWeight: 800 }}>‘{res.name}’은(는) 이 현장 재고에 없어요<div style={{ fontSize: 12, color: C.onDarkSub, marginTop: 2 }}>아래에서 이 현장에 추가하거나, 이 현장의 다른 품목에 연결할 수 있어요</div></div>}
                {res && res.kind === "created" && <div style={{ fontSize: 14, fontWeight: 800 }}>✔ ‘{res.name}’ 등록 완료 (재고 {res.qty}{res.unit})<div style={{ fontSize: 12, color: C.onDarkSub, marginTop: 2 }}>다음부터 이 바코드를 찍으면 바로 반영돼요</div></div>}
              </div>
            </div>

            <div className="flex gap-1.5" style={{ marginBottom: 6 }}>
              <select value={siteId || ""} onChange={(e) => setSiteId(e.target.value)} style={{ ...darkInput, padding: 10, fontSize: 14, fontWeight: 800 }}>
                {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="flex gap-1.5" style={{ marginBottom: 6 }}>
              <button onClick={() => setDir("out")} style={segBtn(dir === "out", "#FF3B30")}>출고 (−)</button>
              <button onClick={() => setDir("in")} style={segBtn(dir === "in", "#2F6FEB")}>입고 (+)</button>
            </div>
            <div className="flex gap-1.5" style={{ marginBottom: 8 }}>
              <button onClick={() => { setMode("auto"); if (sheet?.type === "qty") { setSheet(null); setRes(null); } }} style={segBtn(mode === "auto")}>찍을 때마다 1개씩</button>
              <button onClick={() => setMode("ask")} style={segBtn(mode === "ask")}>찍고 수량 입력</button>
            </div>

            {camState === "off" && (
              <button onClick={startCam} style={{ width: "100%", padding: "14px 0", fontSize: 15, fontWeight: 900, background: C.aqua, color: C.bg, marginBottom: 8 }}>📷 카메라 시작</button>
            )}
            {camState === "loading" && <div style={{ textAlign: "center", padding: 14, fontSize: 13, color: C.onDarkSub }}>카메라 준비 중…</div>}
            <div style={{ position: "relative", marginBottom: 8, display: camState === "off" ? "none" : "block" }}>
              <div id="dc-reader" style={{ width: "100%", background: "#000", maxHeight: "calc(44vh / var(--dz, 1))", overflow: "hidden" }} />
              {flashKey > 0 && (
                <div key={flashKey} style={{ position: "absolute", inset: 0, pointerEvents: "none", border: "5px solid #FF3B30", background: "rgba(255,59,48,.22)", display: "flex", alignItems: "flex-start", justifyContent: "center", animation: "dcFlash 1.4s ease-out forwards", opacity: 0 }}>
                  <span style={{ marginTop: 10, background: "#FF3B30", color: "#fff", fontWeight: 900, fontSize: 14, padding: "5px 14px" }}>✔ 인식됨</span>
                </div>
              )}
            </div>
            {zoomCfg && camState === "on" && (
              <div style={{ margin: "4px 0 8px" }}>
                <div style={{ fontSize: 12, color: C.onDarkSub, marginBottom: 2 }}>🔍 확대 (작거나 휘어진 바코드는 조금 확대하면 잘 읽혀요)</div>
                <input type="range" min={zoomCfg.min} max={zoomCfg.max} step={zoomCfg.step} defaultValue={zoomCfg.value} onChange={(e) => zoomCfg.apply(parseFloat(e.target.value))} style={{ width: "100%" }} />
              </div>
            )}
            {camState === "on" && (
              <div className="flex gap-2" style={{ marginBottom: 8 }}>
                {torchOk && <button onClick={toggleTorch} style={{ flex: 1, padding: "11px 0", fontSize: 13, fontWeight: 800, background: C.bgSoft, color: C.onDark, border: `1px solid ${C.lineDark}` }}>🔦 플래시</button>}
                <button onClick={stopCam} style={{ flex: 1, padding: "11px 0", fontSize: 13, fontWeight: 800, background: C.bgSoft, color: C.onDark, border: `1px solid ${C.lineDark}` }}>⏹ 카메라 끄기</button>
              </div>
            )}

            <div style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}`, padding: "12px 13px", marginBottom: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 6 }}>이번에 한 작업</div>
              {recent.length === 0 ? <div style={{ fontSize: 12.5, color: C.onDarkSub }}>아직 없어요</div> : recent.map((r) => (
                <div key={r.logId} className="flex items-center justify-between gap-2" style={{ fontSize: 12.5, padding: "6px 0", borderTop: `1px solid ${C.lineDark}`, opacity: r.undone ? 0.5 : 1 }}>
                  <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{hhmm(r.at)} {r.name}</span>
                  <span className="flex items-center gap-2" style={{ flexShrink: 0 }}>
                    <b style={{ color: r.delta < 0 ? "#FF6B5E" : "#7FB0FF" }}>{r.delta > 0 ? `+${r.delta}` : r.delta}</b>
                    <span style={{ color: C.onDarkSub }}>→ {r.after}</span>
                    {r.undone ? <span style={{ color: C.onDarkSub, fontSize: 11 }}>되돌림</span> : <button onClick={() => undo(r.logId)} style={{ fontSize: 11, padding: "3px 8px", background: C.bg, color: C.onDark, border: `1px solid ${C.lineDark}` }}>되돌리기</button>}
                  </span>
                </div>
              ))}
            </div>

            <div style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}`, padding: "12px 13px", marginBottom: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 6 }}>안 읽힐 때: 바코드 숫자 직접 입력</div>
              <input value={manual} onChange={(e) => setManual(e.target.value)} inputMode="numeric" placeholder="바코드 아래 숫자 (예: 8801234567890)" style={{ ...darkInput, marginBottom: 8 }} />
              <button onClick={() => { const v = manual.replace(/\D/g, ""); if (v.length < 6) { setToast("숫자를 정확히 입력해 주세요"); return; } setManual(""); lastRef.current = { code: "", seen: 0 }; onCode(v, "manual"); }}
                style={{ width: "100%", padding: "11px 0", fontSize: 13, fontWeight: 800, background: C.bg, color: C.onDark, border: `1px solid ${C.lineDark}` }}>입력한 번호로 처리하기</button>
            </div>
            <div style={{ fontSize: 11.5, color: C.onDarkSub, lineHeight: 1.6 }}>
              바코드가 없거나 휘어서 잘 안 읽히는 품목은 ‘재고 관리’ 화면의 +/− 버튼으로 직접 조정하세요. 모든 변동은 누가·언제·몇 개인지 기록에 남아요.
            </div>
          </>
        )}
      </div>

      {/* 추가 입력(연결/등록) 시트 */}
      {sheet && (sheet.type === "register" || sheet.type === "addsite") && who && (
        <div style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 70, background: C.tile, color: C.text, maxHeight: "calc(78vh / var(--dz, 1))", overflowY: "auto", borderTop: `4px solid ${C.aqua}`, boxShadow: "0 -10px 30px rgba(0,0,0,.4)" }}>
          <div style={{ maxWidth: 560, margin: "0 auto", padding: "14px 14px 22px" }}>
            {sheet.type === "register" ? (
              <>
                <div style={{ fontSize: 15, fontWeight: 900 }}>이 바코드는 어떤 품목인가요?</div>
                <div style={{ fontSize: 11.5, color: C.sub, margin: "3px 0 8px", wordBreak: "break-all" }}>{sheet.code} · {siteName(siteId)}의 품목에서 골라 연결해요 (이름이 같게 유지돼요)</div>
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="품목 검색" style={{ ...inputStyle, marginBottom: 8 }} />
                <div style={{ maxHeight: 230, overflowY: "auto" }} className="flex flex-col gap-1.5">
                  {filteredItems.length === 0 && <div style={{ fontSize: 12.5, color: C.sub, padding: "8px 0" }}>이 현장에 등록된 품목이 없어요.</div>}
                  {filteredItems.map((it) => (
                    <button key={it.id} onClick={() => linkExisting(it)} className="flex items-center justify-between" style={{ padding: "11px 12px", background: C.tileSoft, textAlign: "left" }}>
                      <span style={{ fontSize: 14, fontWeight: 800 }}>{it.name}</span>
                      <span style={{ fontSize: 12, color: C.sub }}>재고 {it.qty ?? 0}{unitOf(it.unit)}</span>
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2" style={{ marginTop: 8 }}>
                  <span style={{ fontSize: 12, color: C.sub }}>박스처럼 한 번 찍으면 여러 개일 때:</span>
                  <input type="number" inputMode="numeric" min="1" value={mult} onChange={(e) => setMult(e.target.value)} style={{ ...inputStyle, width: 64, padding: "7px 8px", textAlign: "center" }} />
                  <span style={{ fontSize: 12, color: C.sub }}>개씩</span>
                </div>
                {canCreate ? (
                  <button onClick={() => { setFNew({ name: "", unit: "", qty: "0", min: "", reorder: "" }); setSheet({ type: "addsite", code: sheet.code, fresh: true }); }} style={{ width: "100%", marginTop: 10, padding: "11px 0", fontSize: 13, fontWeight: 800, color: C.aquaDeep, border: `1px dashed ${C.aquaDeep}` }}>+ 목록에 없는 새 품목으로 등록</button>
                ) : (
                  <div style={{ fontSize: 11.5, color: C.sub, marginTop: 10, lineHeight: 1.5 }}>목록에 없는 새 품목은 관리자가 먼저 재고에 추가해야 해요.</div>
                )}
              </>
            ) : (
              <>
                <div style={{ fontSize: 15, fontWeight: 900 }}>{sheet.fresh ? "새 품목 등록" : `‘${fNew.name}’을(를) 이 현장에 추가`}</div>
                <div style={{ fontSize: 11.5, color: C.sub, margin: "3px 0 10px", wordBreak: "break-all" }}>{sheet.code} · {siteName(siteId)}</div>
                <Field label="품목명">
                  <input value={fNew.name} onChange={(e) => setFNew((f) => ({ ...f, name: e.target.value }))} placeholder="예: 유한락스 400ml" style={inputStyle} />
                  {nameSuggest.length > 0 && sheet.fresh && (
                    <div className="flex flex-wrap gap-1.5" style={{ marginTop: 6 }}>
                      {nameSuggest.map((n) => <button key={n} onClick={() => setFNew((f) => ({ ...f, name: n }))} style={{ fontSize: 11.5, padding: "4px 9px", background: C.tileSoft, color: C.text, fontWeight: 700 }}>{n}</button>)}
                    </div>
                  )}
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="지금 있는 수량"><input type="number" inputMode="numeric" value={fNew.qty} onChange={(e) => setFNew((f) => ({ ...f, qty: e.target.value }))} style={inputStyle} /></Field>
                  <Field label="단위 (선택)"><input value={fNew.unit} onChange={(e) => setFNew((f) => ({ ...f, unit: e.target.value }))} placeholder="개, 박스…" style={inputStyle} /></Field>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="최소 수량 (선택)"><input type="number" inputMode="numeric" value={fNew.min} onChange={(e) => setFNew((f) => ({ ...f, min: e.target.value }))} placeholder="이하면 자동 요청" style={inputStyle} /></Field>
                  <Field label="부족 시 요청 수량"><input type="number" inputMode="numeric" value={fNew.reorder} onChange={(e) => setFNew((f) => ({ ...f, reorder: e.target.value }))} placeholder="예: 10" style={inputStyle} /></Field>
                </div>
                <div style={{ fontSize: 11.5, color: C.sub, marginBottom: 8 }}>등록만 하고, 이번에 찍은 건 수량에 따로 더하지 않아요(위 ‘지금 있는 수량’이 기준).</div>
                <Btn full onClick={() => createItem(sheet.code)}>등록하고 연결</Btn>
                {!sheet.fresh && (
                  <button onClick={() => { setSearch(""); setMult("1"); setSheet({ type: "register", code: sheet.code }); }} style={{ width: "100%", marginTop: 8, padding: "10px 0", fontSize: 12.5, fontWeight: 800, color: C.aquaDeep }}>이 현장의 다른 품목에 연결하기</button>
                )}
              </>
            )}
            <div style={{ marginTop: 8 }}><Btn kind="ghost" full onClick={() => { setSheet(null); setRes(null); }}>취소</Btn></div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────  현장별 재고 관리(관리자 · 팀장 공용)  ─────────────────────────
   siteIds를 주면(팀장용) 그 현장들로만 제한해서 보여주고 다운로드도 그 범위로만 나감.
   안 주면(관리자용, 기존 그대로) 전체 현장을 다 보여줌 — 기존 동작 변화 없음. */
function InventoryAdminView({ data, update, setToast, siteIds, readOnlyNaming, who, canCreate }) {
  const actor = who || { id: null, name: "관리자" };
  const [scanOpen, setScanOpen] = useState(false);
  // 관리자(siteIds 없음)는 모든 현장(본사 포함), 팀장·근무자는 자기 현장만.
  const sites = hqLast(siteIds ? (data.sites || []).filter((s) => siteIds.includes(s.id)) : (data.sites || []), data);
  const inventory = siteIds ? (data.inventory || []).filter((x) => siteIds.includes(x.siteId)) : (data.inventory || []);
  const [siteId, setSiteId] = useState((sites.find((s) => s.id !== hqIdOf(data)) || sites[0])?.id || null);
  const items = inventory.filter((x) => x.siteId === siteId).sort((a, b) => a.name.localeCompare(b.name, "ko"));

  // 재고 추이(주/월별로 얼마나 줄었는지) — "현재 재고" 목록과 별개 화면으로 토글해서 봄
  const [invView, setInvView] = useState("list"); // "list" | "trend"
  const [trendGran, setTrendGran] = useState("week"); // "week" | "month"
  const [trendItemId, setTrendItemId] = useState(null);
  const trendPeriods = trendGran === "week" ? 12 : 12;
  const siteLog = (data.inventoryLog || []).filter((l) => l.siteId === siteId);
  const totalTrend = useMemo(() => buildInvTrend(siteLog, trendGran, trendPeriods), [siteLog, trendGran, trendPeriods]);
  const effectiveTrendItemId = trendItemId && items.some((it) => it.id === trendItemId) ? trendItemId : items[0]?.id || null;
  const itemLog = siteLog.filter((l) => l.itemId === effectiveTrendItemId);
  const itemTrend = useMemo(
    () => buildInvTrend(itemLog, trendGran, trendPeriods),
    [itemLog, trendGran, trendPeriods]
  );
  // 요약 배지("최고 N개 → 현재 M개")는 그래프에 보이는 지난 몇 주/몇 달치가 아니라, 항상 "이번 달"
  // 기록만으로 계산함 — 매달 1일이 되면 비교 기준이 새로 시작되게 하기 위함.
  const totalMonthSummary = useMemo(() => buildInvMonthSummary(siteLog), [siteLog]);
  const itemMonthSummary = useMemo(() => buildInvMonthSummary(itemLog), [itemLog]);
  // 개별 입고·사용 내역(날짜별로 정확히 몇 개가 늘고 줄었는지) — 그래프 아래에 그대로 보여줌
  const itemHistory = useMemo(() => {
    const sorted = [...itemLog].sort((a, b) => a.at.localeCompare(b.at));
    return sorted.map((e, i) => ({ ...e, delta: e.delta != null ? e.delta : e.kind === "new" ? null : i === 0 ? null : e.qty - sorted[i - 1].qty })).reverse();
  }, [itemLog]);

  const [edit, setEdit] = useState(null); // { id, name, qty, unit, note } | null
  const openAdd = () => setEdit({ id: null, name: "", qty: "1", unit: "", note: "", minQty: "", reorderQty: "" });
  const openEdit = (it) => setEdit({ id: it.id, name: it.name, qty: String(it.qty ?? 0), unit: it.unit || "", note: it.note || "", minQty: it.minQty != null ? String(it.minQty) : "", reorderQty: it.reorderQty != null ? String(it.reorderQty) : "" });

  const saveItem = () => {
    if (readOnlyNaming && !edit.id) return; // 팀장은 새 품목을 만들 수 없음(버튼 자체가 안 보이지만 한 번 더 막아둠)
    if (!siteId) { setToast("먼저 현장을 선택해 주세요"); return; }
    if (!edit.name.trim()) { setToast("품목명을 입력해 주세요"); return; }
    const qty = Number(edit.qty);
    if (Number.isNaN(qty)) { setToast("수량을 숫자로 입력해 주세요"); return; }
    const now = new Date().toISOString();
    const minQty = numOrNull(edit.minQty); const reorderQty = numOrNull(edit.reorderQty);
    update((d) => {
      const list = d.inventory || [];
      if (edit.id) {
        // 팀장 화면(readOnlyNaming)에서는 수량 외엔 절대 바뀌지 않음(품목 구조는 관리자만)
        const prev = list.find((x) => x.id === edit.id);
        if (!prev) return d;
        const structured = readOnlyNaming ? {} : { name: edit.name.trim(), unit: edit.unit.trim(), note: edit.note.trim(), minQty, reorderQty };
        const d1 = { ...d, inventory: list.map((x) => (x.id === edit.id ? { ...x, ...structured, updatedAt: now } : x)) };
        // 수량이 실제로 바뀐 경우만 변동 기록(누가·전→후)에 남기고, 최소수량 이하면 자동 요청까지 처리
        if ((Number(prev.qty) || 0) !== qty) return applyStock(d1, { itemId: edit.id, setQty: qty, kind: "set", source: "edit", who: actor }).d;
        return d1;
      }
      const newItem = { id: uid(), siteId, name: edit.name.trim(), qty, unit: edit.unit.trim(), note: edit.note.trim(), updatedAt: now, minQty, reorderQty };
      return {
        ...d,
        inventory: [...list, newItem],
        inventoryLog: [...(d.inventoryLog || []), { id: uid(), itemId: newItem.id, siteId: newItem.siteId, itemName: newItem.name, qty: newItem.qty, at: now, delta: null, before: null, kind: "new", source: "manual", barcode: null, workerId: actor.id || null, workerName: actor.name }],
      };
    });
    setToast(edit.id ? (readOnlyNaming ? "수량을 수정했습니다" : "품목을 수정했습니다") : "품목을 추가했습니다");
    setEdit(null);
  };
  const removeItem = () => {
    if (!edit?.id || readOnlyNaming) return; // 팀장은 삭제 불가 — 품목 구조는 관리자만 관리
    const targetId = edit.id;
    update((d) => ({ ...d, inventory: (d.inventory || []).filter((x) => x.id !== targetId) }));
    setToast("품목을 삭제했습니다");
    setEdit(null);
  };
  const bump = (it, delta) => {
    update((d) => applyStock(d, { itemId: it.id, delta, kind: delta > 0 ? "in" : "out", source: "manual", who: actor }).d);
  };
  const moveAllToHQ = () => {
    const name = sites.find((x) => x.id === siteId)?.name || "";
    const totalQty = items.reduce((a, it) => a + (Number(it.qty) || 0), 0);
    if (!window.confirm(`'${name}'에 등록된 재고 ${items.length}종(수량 합계 ${totalQty})을 본사로 옮길까요?\n\n· 본사에 같은 이름 품목이 있으면 수량이 합쳐지고, 없으면 새로 만들어요.\n· 이 현장의 재고 목록에서는 지워져요. (변동 기록은 남아요)`)) return;
    let out = null;
    update((d) => { const r = moveSiteStockToHQ(d, siteId, actor); out = r; return r.d; });
    if (out?.noHQ) setToast("현장 목록에 「본사」 현장이 없어요. 먼저 「본사」 현장을 추가해 주세요");
    else if (out) setToast(`본사로 옮겼어요 — ${out.moved}종 (본사에 합친 ${out.merged}종)`);
  };

  // 다운로드는 "현재 보고 있는 현장"이 아니라 등록된 모든 현장의 재고를 한 번에 묶어서 내보냄(현장별로 묶어서 정리된 보고서 형태)
  const allByDateSite = [...inventory].sort((a, b) => {
    const sa = sites.find((s) => s.id === a.siteId)?.name || "";
    const sb = sites.find((s) => s.id === b.siteId)?.name || "";
    return sa.localeCompare(sb, "ko") || a.name.localeCompare(b.name, "ko");
  });
  const downloadCsv = () => {
    const head = "현장,품목,수량,단위,메모,최근 수정";
    const lines = allByDateSite.map((x) => {
      const siteName = sites.find((s) => s.id === x.siteId)?.name || "미지정";
      const updated = x.updatedAt ? `${x.updatedAt.slice(0, 10)} ${x.updatedAt.slice(11, 16)}` : "";
      return [siteName, x.name, x.qty ?? 0, x.unit || "", (x.note || "").replace(/,/g, " "), updated].join(",");
    });
    const csvText = "﻿" + [head, ...lines].join("\n");
    const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `현장별재고_${dKey(new Date())}.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setToast("엑셀 파일을 다운로드했습니다");
  };
  // 재고 추이(현재 보고 있는 현장의 "합계" + 품목별)를 주/월 단위 표로 내보냄
  const downloadTrendCsv = () => {
    const siteName = sites.find((s) => s.id === siteId)?.name || "미지정";
    const head = "현장,구분,기간,수량";
    const lines = [];
    totalTrend.forEach((s) => lines.push([siteName, "합계", s.label, s.value].join(",")));
    items.forEach((it) => {
      const series = buildInvTrend(siteLog.filter((l) => l.itemId === it.id), trendGran, trendPeriods);
      series.forEach((s) => lines.push([siteName, it.name, s.label, s.value].join(",")));
    });
    const csvText = "﻿" + [head, ...lines].join("\n");
    const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `재고추이_${siteName}_${trendGran === "week" ? "주간" : "월간"}_${dKey(new Date())}.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setToast("추이 엑셀 파일을 다운로드했습니다");
  };
  const [pdfBusy, setPdfBusy] = useState(false);
  const downloadPdf = async () => {
    setPdfBusy(true);
    try {
      const bySite = {};
      allByDateSite.forEach((x) => {
        const siteName = sites.find((s) => s.id === x.siteId)?.name || "미지정";
        (bySite[siteName] = bySite[siteName] || []).push(x);
      });
      const sections = Object.entries(bySite).map(([siteName, list]) => `
        <div style="margin-top:18px;">
          <div style="font-size:15px; font-weight:800; padding:6px 0; border-bottom:2px solid #222;">${siteName}</div>
          <table style="width:100%; border-collapse:collapse; margin-top:4px;">
            <tr style="font-size:11px; color:#666; text-align:left;">
              <th style="padding:5px 4px; border-bottom:1px solid #ddd;">품목</th>
              <th style="padding:5px 4px; border-bottom:1px solid #ddd; text-align:right;">수량</th>
              <th style="padding:5px 4px; border-bottom:1px solid #ddd;">단위</th>
              <th style="padding:5px 4px; border-bottom:1px solid #ddd;">메모</th>
            </tr>
            ${list.map((x) => `
              <tr style="font-size:12px;">
                <td style="padding:5px 4px; border-bottom:1px solid #eee;">${x.name}</td>
                <td style="padding:5px 4px; border-bottom:1px solid #eee; text-align:right; font-weight:700;">${x.qty ?? 0}</td>
                <td style="padding:5px 4px; border-bottom:1px solid #eee; color:#666;">${x.unit || ""}</td>
                <td style="padding:5px 4px; border-bottom:1px solid #eee; color:#666;">${x.note || ""}</td>
              </tr>`).join("")}
          </table>
        </div>`).join("");
      const html = `
        <div style="font-family:sans-serif; color:#111; padding:20px;">
          <div style="font-size:19px; font-weight:900;">현장별 재고 현황</div>
          <div style="font-size:12px; color:#666; margin-top:2px;">${dKey(new Date())} 기준</div>
          ${sections || `<div style="margin-top:16px; color:#999; font-size:13px;">등록된 재고가 없습니다.</div>`}
        </div>`;
      await downloadHtmlAsPdf(html, `현장별재고_${dKey(new Date())}.pdf`, 800);
      setToast("PDF를 다운로드했습니다");
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div style={{ fontSize: 13, color: C.sub, fontWeight: 700 }}>현장을 고른 뒤 품목·수량을 직접 관리하세요.</div>
        {invView === "list" ? (
          <div className="flex gap-1.5" style={{ flexShrink: 0 }}>
            <button onClick={downloadCsv} className="flex items-center gap-1" style={{ fontSize: 11.5, fontWeight: 800, color: C.text, background: C.tileSoft, padding: "6px 10px" }}>
              <Download size={12} /> 엑셀
            </button>
            <button onClick={downloadPdf} disabled={pdfBusy} className="flex items-center gap-1" style={{ fontSize: 11.5, fontWeight: 800, color: C.text, background: C.tileSoft, padding: "6px 10px" }}>
              {pdfBusy ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />} PDF
            </button>
          </div>
        ) : (
          <button onClick={downloadTrendCsv} className="flex items-center gap-1" style={{ fontSize: 11.5, fontWeight: 800, color: C.text, background: C.tileSoft, padding: "6px 10px", flexShrink: 0 }}>
            <Download size={12} /> 추이 엑셀
          </button>
        )}
      </div>

      {sites.length === 0 ? (
        <Tile><div style={{ color: C.sub, fontSize: 13 }}>등록된 현장이 없습니다 — 먼저 설정에서 현장을 추가해 주세요.</div></Tile>
      ) : (
        <>
          <div className="flex gap-1.5 mb-3" style={{ overflowX: "auto" }}>
            {sites.map((s) => {
              const cnt = inventory.filter((x) => x.siteId === s.id).length;
              return (
                <button key={s.id} onClick={() => setSiteId(s.id)}
                  style={{ flexShrink: 0, fontSize: 12, fontWeight: 800, padding: "6px 11px", background: siteId === s.id ? C.text : C.tileSoft, color: siteId === s.id ? "#fff" : C.sub, whiteSpace: "nowrap" }}>
                  {s.name}{cnt > 0 ? ` (${cnt})` : ""}
                </button>
              );
            })}
          </div>

          <div className="flex gap-0.5 mb-3" style={{ background: C.grout }}>
            {[["list", "현재 재고"], ["trend", "재고 추이"]].map(([k, l]) => (
              <button key={k} onClick={() => setInvView(k)} className="flex-1"
                style={{ fontSize: 12.5, fontWeight: 800, padding: "8px 0", background: invView === k ? C.tile : "transparent", color: invView === k ? C.text : C.sub }}>
                {l}
              </button>
            ))}
          </div>

          {invView === "list" ? (
            <>
              <button onClick={() => setScanOpen(true)} className="w-full flex items-center justify-center gap-1.5 mb-3" style={{ background: C.bg, color: C.onDark, padding: "12px 0", fontSize: 13.5, fontWeight: 900 }}>
                <Camera size={15} /> 바코드로 출고·입고
              </button>
              {!readOnlyNaming && (
                <button onClick={openAdd} className="flex items-center gap-1.5 mb-3" style={{ fontSize: 12.5, fontWeight: 800, color: C.aquaDeep }}>
                  <Plus size={14} /> 품목 추가
                </button>
              )}
              {!siteIds && !readOnlyNaming && hqIdOf(data) && siteId !== hqIdOf(data) && items.length > 0 && (
                <button onClick={moveAllToHQ} className="flex items-center gap-1.5 mb-3" style={{ fontSize: 12, fontWeight: 800, color: C.coral }}>
                  📦 이 현장 재고 전부 본사로 이동
                </button>
              )}

              {items.length === 0 ? (
                <Tile><div style={{ color: C.sub, fontSize: 13 }}>이 현장에 등록된 재고가 없습니다.</div></Tile>
              ) : (
                <div className="flex flex-col gap-2">
                  {items.map((it) => (
                    <Tile key={it.id} style={{ padding: "11px 13px" }}>
                      <div className="flex items-center justify-between gap-2">
                        <button onClick={() => openEdit(it)} className="flex-1 text-left" style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13.5, fontWeight: 800, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.name}</div>
                          {it.note && <div style={{ fontSize: 11, color: C.sub, marginTop: 2 }}>{it.note}</div>}
                          {numOrNull(it.minQty) != null && (
                            <div style={{ fontSize: 11, marginTop: 2, fontWeight: 700, color: (Number(it.qty) || 0) <= numOrNull(it.minQty) ? C.red : C.sub }}>
                              {(Number(it.qty) || 0) <= numOrNull(it.minQty) ? "⚠ 부족 · " : ""}최소 {it.minQty}{unitOf(it.unit)}{Number(it.reorderQty) > 0 ? ` · 요청 ${it.reorderQty}${unitOf(it.unit)}` : ""}
                            </div>
                          )}
                        </button>
                        <div className="flex items-center gap-1.5" style={{ flexShrink: 0 }}>
                          <button onClick={() => bump(it, -1)} className="flex items-center justify-center" style={{ width: 26, height: 26, background: C.tileSoft, color: C.text }}><Minus size={13} /></button>
                          <span style={{ fontSize: 15, fontWeight: 900, color: C.text, minWidth: 34, textAlign: "center", fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>{it.qty ?? 0}</span>
                          <button onClick={() => bump(it, 1)} className="flex items-center justify-center" style={{ width: 26, height: 26, background: C.tileSoft, color: C.text }}><Plus size={13} /></button>
                          {it.unit && <span style={{ fontSize: 11.5, color: C.sub, marginLeft: 2 }}>{it.unit}</span>}
                          <button onClick={() => openEdit(it)} style={{ marginLeft: 4 }}><Pencil size={13} color={C.sub} /></button>
                        </div>
                      </div>
                    </Tile>
                  ))}
                </div>
              )}
            </>
          ) : items.length === 0 ? (
            <Tile><div style={{ color: C.sub, fontSize: 13 }}>이 현장에 등록된 재고가 없어서 추이를 볼 수 없어요.</div></Tile>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 mb-3">
                <div style={{ fontSize: 11.5, color: C.sub }}>
                  이 기능을 켠 시점부터 쌓인 기록만 보여요 — 그 이전 과거 수치는 알 수 없어요.
                </div>
                <div className="flex gap-0.5" style={{ background: C.grout, flexShrink: 0 }}>
                  {[["week", "주간"], ["month", "월간"]].map(([k, l]) => (
                    <button key={k} onClick={() => setTrendGran(k)}
                      style={{ fontSize: 11.5, fontWeight: 800, padding: "5px 10px", background: trendGran === k ? C.tile : "transparent", color: trendGran === k ? C.text : C.sub }}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>

              <Tile style={{ padding: "12px 13px" }}>
                <div className="flex items-center justify-between">
                  <div style={{ fontSize: 13.5, fontWeight: 800, color: C.text }}>{sites.find((s) => s.id === siteId)?.name} · 전체 합계</div>
                  {totalMonthSummary && totalMonthSummary.peak > 0 && (
                    <div style={{ fontSize: 11, color: C.sub, textAlign: "right" }}>
                      이번 달 최고 <b style={{ color: C.coral }}>{totalMonthSummary.peak}</b>({totalMonthSummary.peakLabel}) → 현재 <b style={{ color: C.text }}>{totalMonthSummary.latest}</b>
                      {totalMonthSummary.drop > 0 && <span> · <b style={{ color: C.red }}>−{totalMonthSummary.drop}개 (−{totalMonthSummary.dropPct}%)</b></span>}
                    </div>
                  )}
                </div>
                <div className="mt-2">
                  <InvTrendChart series={totalTrend} granularity={trendGran} peakValue={totalMonthSummary?.peak} />
                </div>
              </Tile>

              <div className="flex items-center gap-1.5 mt-3 mb-2" style={{ overflowX: "auto" }}>
                {items.map((it) => (
                  <button key={it.id} onClick={() => setTrendItemId(it.id)}
                    style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 800, padding: "5px 10px", background: effectiveTrendItemId === it.id ? C.text : C.tileSoft, color: effectiveTrendItemId === it.id ? "#fff" : C.sub, whiteSpace: "nowrap" }}>
                    {it.name}
                  </button>
                ))}
              </div>

              <Tile style={{ padding: "12px 13px" }}>
                <div className="flex items-center justify-between">
                  <div style={{ fontSize: 13.5, fontWeight: 800, color: C.text }}>{items.find((it) => it.id === effectiveTrendItemId)?.name}</div>
                  {itemMonthSummary && itemMonthSummary.peak > 0 && (
                    <div style={{ fontSize: 11, color: C.sub, textAlign: "right" }}>
                      이번 달 최고 <b style={{ color: C.coral }}>{itemMonthSummary.peak}</b>({itemMonthSummary.peakLabel}) → 현재 <b style={{ color: C.text }}>{itemMonthSummary.latest}</b>
                      {itemMonthSummary.drop > 0 && <span> · <b style={{ color: C.red }}>−{itemMonthSummary.drop}개 (−{itemMonthSummary.dropPct}%)</b></span>}
                    </div>
                  )}
                </div>
                <div className="mt-2">
                  <InvTrendChart series={itemTrend} granularity={trendGran} peakValue={itemMonthSummary?.peak} />
                </div>
              </Tile>

              {/* 이 품목의 입고·사용 내역을 실제 날짜·변동량 그대로 보여줌(그래프는 주/월 단위로 뭉친 값이라,
                  "언제 몇 개가 들어오고 나갔는지"는 이 목록에서 정확히 확인 가능) */}
              <div style={{ fontSize: 12.5, fontWeight: 800, color: C.sub, marginTop: 14, marginBottom: 6 }}>변동 내역</div>
              <Tile style={{ padding: "4px 13px" }}>
                {itemHistory.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: C.sub, textAlign: "center", padding: "14px 0" }}>기록이 없어요.</div>
                ) : (
                  <div className="flex flex-col" style={{ maxHeight: 220, overflowY: "auto" }}>
                    {itemHistory.map((h) => (
                      <div key={h.id} className="flex items-center justify-between" style={{ fontSize: 12, padding: "8px 0", borderBottom: `1px solid ${C.line}` }}>
                        <span style={{ color: C.sub, fontFamily: MONO, minWidth: 0 }}>
                          {kstLabel(h.at)}
                          {(h.workerName || h.kind) && <span style={{ display: "block", fontSize: 10.5, fontFamily: SANS }}>{h.workerName || ""}{h.workerName ? " · " : ""}{({ out: "출고", in: "입고", set: "수량 수정", new: "등록", undo: "되돌림", "transfer-out": "현장으로 지급", "transfer-in": "본사에서 지급받음" })[h.kind] || ""}{h.source === "scan" || h.source === "scan-manual" ? " (스캔)" : ""}{h.undone ? " · 취소됨" : ""}</span>}
                        </span>
                        <span className="flex items-center gap-2">
                          {h.delta == null ? (
                            <span style={{ fontSize: 10.5, fontWeight: 800, color: C.sub }}>등록</span>
                          ) : (
                            <span style={{ fontSize: 12, fontWeight: 800, color: h.delta > 0 ? C.blue : h.delta < 0 ? C.red : C.sub, fontFamily: MONO }}>
                              {h.delta > 0 ? `+${h.delta}` : h.delta}
                            </span>
                          )}
                          <span style={{ fontWeight: 900, color: C.text, fontFamily: MONO, minWidth: 28, textAlign: "right" }}>{h.qty}개</span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </Tile>
            </>
          )}
        </>
      )}

      <Modal open={!!edit} onClose={() => setEdit(null)}>
        {edit && (
          <>
            <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>
              {readOnlyNaming ? "수량 수정" : edit.id ? "품목 수정" : "품목 추가"}
            </div>
            <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4, marginBottom: 14 }}>{sites.find((s) => s.id === siteId)?.name}</div>
            {readOnlyNaming ? (
              // 팀장은 품목명·단위·메모(현장별로 다르게 관리될 수 있는 정보)는 못 바꾸고,
              // 수량만 조정할 수 있음 — 품목 구조 자체는 관리자만 관리
              <div className="flex flex-col gap-3">
                <div>
                  <div style={{ fontSize: 12, color: C.sub, fontWeight: 700, marginBottom: 4 }}>품목명</div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: C.text }}>{edit.name}{edit.unit ? ` (${edit.unit})` : ""}</div>
                  {edit.note && <div style={{ fontSize: 12, color: C.sub, marginTop: 2 }}>{edit.note}</div>}
                </div>
                <Field label="수량">
                  <input type="number" value={edit.qty} onChange={(e) => setEdit((f) => ({ ...f, qty: e.target.value }))} style={inputStyle} />
                </Field>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <Field label="품목명">
                  <input value={edit.name} onChange={(e) => setEdit((f) => ({ ...f, name: e.target.value }))} placeholder="예: 청소용 세제" style={inputStyle} />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="수량">
                    <input type="number" value={edit.qty} onChange={(e) => setEdit((f) => ({ ...f, qty: e.target.value }))} style={inputStyle} />
                  </Field>
                  <Field label="단위 (선택)">
                    <input value={edit.unit} onChange={(e) => setEdit((f) => ({ ...f, unit: e.target.value }))} placeholder="예: 개, 박스, 리터" style={inputStyle} />
                  </Field>
                </div>
                <Field label="메모 (선택)">
                  <input value={edit.note} onChange={(e) => setEdit((f) => ({ ...f, note: e.target.value }))} placeholder="예: 보관 위치, 브랜드 등" style={inputStyle} />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="최소 수량 (선택)">
                    <input type="number" inputMode="numeric" value={edit.minQty} onChange={(e) => setEdit((f) => ({ ...f, minQty: e.target.value }))} placeholder="이하면 자동 요청" style={inputStyle} />
                  </Field>
                  <Field label="부족 시 요청 수량">
                    <input type="number" inputMode="numeric" value={edit.reorderQty} onChange={(e) => setEdit((f) => ({ ...f, reorderQty: e.target.value }))} placeholder="예: 10" style={inputStyle} />
                  </Field>
                </div>
                {edit.id && (() => {
                  const codes = Object.entries(data.barcodeMap || {}).filter(([, m]) => m.siteItems?.[siteId] === edit.id || normName(m.name) === normName(edit.name));
                  return (
                    <div>
                      <div style={{ fontSize: 12, color: C.sub, fontWeight: 700, marginBottom: 4 }}>연결된 바코드 {codes.length}개</div>
                      {codes.length === 0 ? <div style={{ fontSize: 11.5, color: C.sub }}>스캔 화면에서 이 바코드를 처음 찍을 때 이 품목을 골라 연결해요.</div> : codes.map(([code, m]) => (
                        <div key={code} className="flex items-center justify-between" style={{ fontSize: 12, padding: "4px 0" }}>
                          <span style={{ fontFamily: MONO, wordBreak: "break-all" }}>{code}{m.mult > 1 ? ` (×${m.mult})` : ""}</span>
                          <button onClick={() => update((d) => { const mp = { ...(d.barcodeMap || {}) }; delete mp[code]; return { ...d, barcodeMap: mp }; })} style={{ fontSize: 11, color: C.red, fontWeight: 800 }}>연결 해제</button>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            )}
            {edit.id && !readOnlyNaming && (
              <div className="mt-4">
                <Btn kind="danger" full onClick={removeItem}><span className="flex items-center justify-center gap-1.5"><Trash2 size={14} /> 삭제</span></Btn>
              </div>
            )}
            <div className="flex gap-2 mt-3">
              <Btn kind="ghost" full onClick={() => setEdit(null)}>취소</Btn>
              <Btn full onClick={saveItem}>저장</Btn>
            </div>
          </>
        )}
      </Modal>
      {scanOpen && <StockScanScreen data={data} update={update} setToast={setToast} onClose={() => setScanOpen(false)} siteIds={siteIds} who={who} initialSiteId={siteId} canCreate={canCreate} />}
    </div>
  );
}

/* ─────────────────────────  근무 양도 관리(관리자)  ───────────────────────── */
function TransferAdminView({ data, update, setToast }) {
  const sites = data.sites || [];
  const [filter, setFilter] = useState("all");
  const [siteFilter, setSiteFilter] = useState(null);
  const [monthFilter, setMonthFilter] = useState(null);
  const [assignPick, setAssignPick] = useState(null); // 지정 중인 transfer id
  const transfers = [...(data.transfers || [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const byStatus = filter === "all" ? transfers : filter === "needAction" ? transfers.filter((t) => t.status === "pending") : transfers.filter((t) => t.status === filter);
  let shown = siteFilter ? byStatus.filter((t) => t.siteId === siteFilter) : byStatus;
  shown = monthFilter ? shown.filter((t) => t.date.slice(0, 7) === monthFilter) : shown;
  const availableMonths = [...new Set(transfers.map((t) => t.date.slice(0, 7)))].sort().reverse();

  const siteChips = sortSitesByActivity(
    sites,
    (sid) => transfers.filter((t) => t.siteId === sid).length,
    (sid) => transfers.filter((t) => t.siteId === sid && t.status === "pending").length
  );

  const assignWorker = (id, w) => {
    update((d) => ({
      ...d,
      transfers: (d.transfers || []).map((t) => (t.id === id
        ? { ...t, status: "assigned", assignedWorkerId: w.id, assignedWorkerName: w.name, respondedAt: null }
        : t)),
    }));
    setToast(`${w.name}님에게 알림을 보냈습니다 — 본인 승인을 기다려요`);
    setAssignPick(null);
  };
  const approveDirect = (id) => {
    // 미등록 인원(예: 관리자 본인, 외부인)은 앱 계정이 없으니 관리자가 바로 확정
    update((d) => ({ ...d, transfers: (d.transfers || []).map((t) => (t.id === id ? { ...t, status: "approved", respondedAt: new Date().toISOString() } : t)) }));
    setToast("승인 처리했습니다 (미등록 인원 — 출근 기록은 수기로 등록해 주세요)");
  };
  const unassign = (id) => {
    update((d) => ({ ...d, transfers: (d.transfers || []).map((t) => (t.id === id ? { ...t, status: "pending", assignedWorkerId: null, assignedWorkerName: null } : t)) }));
    setToast("지정을 취소했습니다");
  };
  const setStatus = (id, status) => {
    update((d) => ({ ...d, transfers: (d.transfers || []).map((t) => (t.id === id ? { ...t, status, respondedAt: new Date().toISOString() } : t)) }));
    setToast(status === "declined" ? "거절 처리했습니다" : "삭제했습니다");
  };
  const remove = (id) => update((d) => ({ ...d, transfers: (d.transfers || []).filter((t) => t.id !== id) }));

  // "승인 완료"인데도 계속 "아직 출근 전"으로 보이는 문제 대응:
  // 승인이 근무 이후에 났거나, 관리자가 캘린더에서 직접 기록을 넣은 경우 등에는 clock-in 시점에
  // 자동 연결이 안 되고 넘어갈 수 있음 — 그래서 여기서 해당 날짜·현장·근무자의 실제 근무 기록을
  // 다시 한 번 찾아보고, 명확히 하나만 짚이면 "출근 완료로 확정" 버튼을 보여줌(바로 반영은 안 하고
  // 관리자가 확인 후 눌러야 반영되게 함 — 잘못 짚였을 때 관리자가 직접 고칠 수 있어야 하니까).
  const recordById = (id) => (data.records || []).find((r) => r.id === id) || null;
  const matchRecordForTransfer = (t) => {
    if (!t.toWorkerId) return null;
    const recs = data.records || [];
    const candidates = recs.filter((r) =>
      r.workerId === t.toWorkerId && r.date === t.date && !r.transferId &&
      (!t.siteId || !r.siteId || r.siteId === t.siteId)
    );
    return candidates.length === 1 ? candidates[0] : null;
  };
  const [linkPickerFor, setLinkPickerFor] = useState(null); // 직접 연결 모달을 띄울 transfer id
  // 양도로 반영된(연결된) 근무 기록의 출퇴근 시간·지급 금액을 관리자가 바로 고치는 창
  const [recEdit, setRecEdit] = useState(null); // { recId, workerName, date, siteName, inT, outT, amount, hadFlat }
  const openRecEdit = (t, r) => setRecEdit({
    recId: r.id, workerName: t.toWorkerName, date: r.date, siteName: t.siteName,
    inT: r.clockIn ? tstr(r.clockIn) : "", outT: r.clockOut ? tstr(r.clockOut) : "",
    amount: r.flatPay != null ? String(r.flatPay) : "", hadFlat: r.flatPay != null,
  });
  const saveRecEdit = () => {
    if (!recEdit.inT) { setToast("출근 시간을 입력해 주세요"); return; }
    const mk = (hhmm) => { if (!hhmm) return null; const [h, mi] = hhmm.split(":").map(Number); const dd = parseKey(recEdit.date); dd.setHours(h, mi, 0, 0); return dd.toISOString(); };
    const inIso = mk(recEdit.inT), outIso = mk(recEdit.outT);
    if (outIso && outIso <= inIso) { setToast("퇴근 시간이 출근 시간보다 늦어야 해요"); return; }
    const amt = recEdit.amount.trim();
    if (amt !== "" && !(Number(amt) >= 0)) { setToast("금액은 숫자로 입력해 주세요"); return; }
    update((d) => ({
      ...d,
      records: d.records.map((r) => (r.id !== recEdit.recId ? r : {
        ...r, clockIn: inIso, clockOut: outIso,
        // 금액을 적으면 그 금액을 그대로 지급(자동 계산 대신), 비우면 다시 자동 계산
        ...(amt !== "" ? { flatPay: Number(amt), oneOffStatus: "approved" } : { flatPay: null }),
        editedByAdminAt: new Date().toISOString(),
      })),
    }));
    setRecEdit(null);
    setToast("근무 기록을 수정했습니다");
  };
  const linkRecord = (transferId, recordId) => {
    update((d) => {
      const t = (d.transfers || []).find((x) => x.id === transferId);
      return {
        ...d,
        transfers: (d.transfers || []).map((x) => (x.id === transferId ? { ...x, fulfilledRecordId: recordId } : x)),
        records: (d.records || []).map((r) => (r.id === recordId
          ? { ...r, transferId, coverForId: r.coverForId ?? (t?.fromWorkerId ?? null), coverForName: r.coverForName || t?.fromWorkerName || null }
          : r)),
      };
    });
    setToast("출근 완료로 연결했습니다");
    setLinkPickerFor(null);
  };
  const unlinkRecord = (transferId) => {
    update((d) => {
      const t = (d.transfers || []).find((x) => x.id === transferId);
      const recId = t?.fulfilledRecordId;
      return {
        ...d,
        transfers: (d.transfers || []).map((x) => (x.id === transferId ? { ...x, fulfilledRecordId: null } : x)),
        records: (d.records || []).map((r) => (r.id === recId ? { ...r, transferId: null } : r)),
      };
    });
    setToast("연결을 해제했습니다");
  };

  // 이미 쌓여 있는, 자동으로 명확하게 짚이는 건들을 한 번에 다 확정 — 하나씩 들어가서 누를 필요 없게
  const autoLinkable = (data.transfers || []).filter((t) => t.status === "approved" && !t.fulfilledRecordId && matchRecordForTransfer(t));
  const linkAllAuto = () => {
    update((d) => {
      const links = (d.transfers || [])
        .filter((t) => t.status === "approved" && !t.fulfilledRecordId)
        .map((t) => ({ t, r: matchRecordForTransfer(t) }))
        .filter((x) => x.r);
      if (links.length === 0) return d;
      const tMap = new Map(links.map(({ t, r }) => [t.id, r.id]));
      const rMap = new Map(links.map(({ t, r }) => [r.id, t]));
      return {
        ...d,
        transfers: d.transfers.map((x) => (tMap.has(x.id) ? { ...x, fulfilledRecordId: tMap.get(x.id) } : x)),
        records: d.records.map((r) => {
          const t = rMap.get(r.id);
          if (!t) return r;
          return { ...r, transferId: t.id, coverForId: r.coverForId ?? (t.fromWorkerId ?? null), coverForName: r.coverForName || t.fromWorkerName || null };
        }),
      };
    });
    setToast(`${autoLinkable.length}건을 출근 완료로 확정했습니다`);
  };

  const badge = (status) => {
    const map = {
      pending: [C.aqua, C.bg, "관리자 확인 대기"],
      assigned: [ST.pending, "#fff", "본인 승인 대기"],
      approved: [ST.complete, "#fff", "승인 완료"],
      declined: [C.lineDark, C.onDarkSub, "거절됨"],
      cancelled: [C.lineDark, C.onDarkSub, "취소됨"],
    };
    const [bg, col, label] = map[status] || map.pending;
    return <span style={{ fontSize: 10.5, fontWeight: 800, color: col, background: bg, padding: "2px 7px", flexShrink: 0 }}>{label}</span>;
  };

  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className="flex gap-1.5 mb-2" style={{ overflowX: "auto" }}>
        {[["all", "전체"], ["pending", "확인 필요"], ["assigned", "승인 대기"], ["approved", "완료"], ["declined", "거절"]].map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)}
            style={{ fontSize: 12, fontWeight: 800, padding: "6px 11px", flexShrink: 0, background: filter === k ? C.aquaDeep : C.tileSoft, color: filter === k ? "#fff" : C.sub }}>{l}</button>
        ))}
      </div>
      <div className="flex gap-1.5 mb-3" style={{ overflowX: "auto" }}>
        <button onClick={() => setSiteFilter(null)}
          style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 800, padding: "5px 10px", background: siteFilter === null ? C.text : C.tileSoft, color: siteFilter === null ? "#fff" : C.sub }}>
          전체 현장
        </button>
        {siteChips.map((s) => {
          const cnt = transfers.filter((t) => t.siteId === s.id).length;
          const unCnt = transfers.filter((t) => t.siteId === s.id && t.status === "pending").length;
          if (cnt === 0) return null;
          return (
            <button key={s.id} onClick={() => setSiteFilter(s.id)}
              className="flex items-center gap-1" style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 800, padding: "5px 10px", background: siteFilter === s.id ? C.text : C.tileSoft, color: siteFilter === s.id ? "#fff" : C.sub }}>
              {unCnt > 0 && <span style={{ width: 6, height: 6, borderRadius: 999, background: C.red }} />}
              {s.name} ({cnt})
            </button>
          );
        })}
      </div>
      {availableMonths.length > 1 && (
        <div className="flex gap-1.5 mb-3" style={{ overflowX: "auto" }}>
          <button onClick={() => setMonthFilter(null)}
            style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 800, padding: "5px 10px", background: monthFilter === null ? "#0369A1" : C.tileSoft, color: monthFilter === null ? "#fff" : C.sub }}>
            전체 기간
          </button>
          {availableMonths.map((ym) => (
            <button key={ym} onClick={() => setMonthFilter(ym)}
              style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 800, padding: "5px 10px", background: monthFilter === ym ? "#0369A1" : C.tileSoft, color: monthFilter === ym ? "#fff" : C.sub }}>
              {ymLabel(ym)}
            </button>
          ))}
        </div>
      )}

      {autoLinkable.length > 0 && (
        <div className="flex items-center justify-between gap-2 mb-3" style={{ background: "#EAF2FB", border: `1px solid ${C.blue}`, padding: "10px 12px" }}>
          <div style={{ fontSize: 12.5, color: C.text, fontWeight: 700 }}>
            "출근 전"으로 보이지만 실제 근무 기록이 있는 건 {autoLinkable.length}건 — 자동으로 찾았어요.
          </div>
          <Btn small onClick={linkAllAuto}>모두 확정</Btn>
        </div>
      )}

      {shown.length === 0 && <div style={{ color: C.sub, fontSize: 13, padding: "20px 4px" }}>양도 요청 내역이 없습니다.</div>}

      <div className="flex flex-col gap-0.5" style={{ background: C.grout }}>
        {shown.map((t) => {
          const siteWorkers = (data.workers || []).filter((w) => {
            const wSites = w.siteIds || (w.siteId ? [w.siteId] : []);
            return !t.siteId || wSites.includes(t.siteId);
          });
          return (
            <Tile key={t.id} style={{ padding: "13px 14px" }}>
              <div className="flex items-start justify-between gap-2">
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: C.text }}>
                    {t.date.slice(5).replace("-", "/")} · {t.siteName}
                  </div>
                  <div className="flex items-center gap-1.5 mt-1 flex-wrap" style={{ fontSize: 12.5, color: C.sub, fontWeight: 700 }}>
                    {t.fromWorkerName} <ArrowRight size={12} /> "{t.toWorkerName}"님 요청
                  </div>
                  {t.assignedWorkerName && (
                    <div className="flex items-center gap-1.5 mt-1" style={{ fontSize: 12.5, color: C.blue, fontWeight: 800 }}>
                      <ShieldCheck size={12} /> {t.assignedWorkerName}님으로 지정함
                    </div>
                  )}
                  {t.message && <div style={{ fontSize: 12, color: C.sub, marginTop: 4 }}>"{t.message}"</div>}
                  {t.status === "approved" && (() => {
                    const matchedRecord = t.fulfilledRecordId ? recordById(t.fulfilledRecordId) : null;
                    const autoMatch = !matchedRecord ? matchRecordForTransfer(t) : null;
                    const effective = matchedRecord || autoMatch;
                    return (
                      <>
                        <div style={{ fontSize: 11.5, color: effective ? C.blue : C.amber, marginTop: 4, fontWeight: 700 }}>
                          {effective
                            ? `출근 완료 · 근무 기록에 반영됨 (${tstr(effective.clockIn)}${effective.clockOut ? "–" + tstr(effective.clockOut) : ""})`
                            : t.toWorkerId
                              ? `${t.toWorkerName}님 승인 완료 · 아직 출근 전`
                              : "승인됨 · 미등록 인원이라 출근 기록은 수기로 등록해 주세요"}
                        </div>
                        {t.toWorkerId && (
                          <div className="flex gap-2 mt-2 flex-wrap">
                            {autoMatch && !matchedRecord && (
                              <Btn small onClick={() => linkRecord(t.id, autoMatch.id)}>출근 완료로 확정</Btn>
                            )}
                            <Btn kind="ghost" small onClick={() => setLinkPickerFor(t.id)}>
                              {matchedRecord ? "연결된 기록 변경" : autoMatch ? "다른 기록 선택" : "근무 기록 직접 연결"}
                            </Btn>
                            {effective && (
                              <Btn kind="ghost" small onClick={() => openRecEdit(t, effective)}>시간·금액 수정</Btn>
                            )}
                            {matchedRecord && (
                              <Btn kind="ghost" small onClick={() => unlinkRecord(t.id)}>연결 해제</Btn>
                            )}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
                {badge(t.status)}
              </div>

              {t.status === "pending" && (
                <div className="mt-3">
                  {assignPick === t.id ? (
                    <div className="flex flex-col gap-1.5">
                      <div style={{ fontSize: 11.5, color: C.sub, fontWeight: 700, marginBottom: 2 }}>등록된 근무자 중에서 지정하세요</div>
                      <div className="flex flex-wrap gap-1.5">
                        {siteWorkers.length === 0 && <div style={{ fontSize: 12, color: C.sub }}>이 현장에 등록된 근무자가 없어요.</div>}
                        {siteWorkers.map((w) => (
                          <button key={w.id} onClick={() => assignWorker(t.id, w)}
                            style={{ fontSize: 12, fontWeight: 800, padding: "6px 10px", background: C.tileSoft, color: C.text }}>
                            {w.name}
                          </button>
                        ))}
                      </div>
                      <div className="flex gap-2 mt-1.5">
                        <Btn kind="ghost" small onClick={() => setAssignPick(null)}>취소</Btn>
                        <Btn kind="ghost" small onClick={() => approveDirect(t.id)}>등록 안 된 사람(예: 관리자) — 바로 승인</Btn>
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <Btn kind="ghost" small onClick={() => setStatus(t.id, "declined")}>거절</Btn>
                      <Btn small onClick={() => setAssignPick(t.id)}>근무자 지정하기</Btn>
                    </div>
                  )}
                </div>
              )}
              {t.status === "assigned" && (
                <div className="flex gap-2 mt-3">
                  <Btn kind="ghost" small onClick={() => unassign(t.id)}>지정 취소</Btn>
                </div>
              )}

              <div className="flex justify-end mt-2">
                <button onClick={() => { if (window.confirm("이 양도 요청을 정말 삭제할까요?")) remove(t.id); }} className="flex items-center gap-1" style={{ fontSize: 12, color: C.sub, fontWeight: 700 }}>
                  <Trash2 size={13} /> 삭제
                </button>
              </div>
            </Tile>
          );
        })}
      </div>

      {/* 양도 반영 근무 기록 수정 (시간·금액) */}
      <Modal open={!!recEdit} onClose={() => setRecEdit(null)}>
        {recEdit && (
          <>
            <div style={{ fontSize: 18, fontWeight: 900, color: C.text }}>근무 시간·금액 수정</div>
            <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4, marginBottom: 12 }}>
              {recEdit.workerName}님 · {recEdit.date.slice(5).replace("-", "/")} · {recEdit.siteName}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="출근 시간">
                <input type="time" value={recEdit.inT} onChange={(e) => setRecEdit((f) => ({ ...f, inT: e.target.value }))} style={inputStyle} />
              </Field>
              <Field label="퇴근 시간">
                <input type="time" value={recEdit.outT} onChange={(e) => setRecEdit((f) => ({ ...f, outT: e.target.value }))} style={inputStyle} />
              </Field>
            </div>
            <Field label="지급 금액 직접 입력 (원)">
              <input type="number" inputMode="numeric" value={recEdit.amount} placeholder="비워두면 자동 계산"
                onChange={(e) => setRecEdit((f) => ({ ...f, amount: e.target.value }))} style={inputStyle} />
            </Field>
            <div style={{ fontSize: 11.5, color: C.sub, marginTop: 6, lineHeight: 1.6 }}>
              금액을 적으면 시간과 상관없이 그 금액이 그대로 정산에 반영돼요. 비워두면 입력한 시간 기준으로 자동 계산돼요.
            </div>
            <div className="grid grid-cols-2 gap-2 mt-4">
              <Btn kind="ghost" full onClick={() => setRecEdit(null)}>취소</Btn>
              <Btn full onClick={saveRecEdit}>저장</Btn>
            </div>
          </>
        )}
      </Modal>

      {/* 근무 기록 직접 연결 — 자동으로 못 짚었거나(기록이 여러 건이거나 없음), 잘못 짚인 경우를 관리자가 직접 고를 수 있게 함 */}
      {(() => {
        const t = linkPickerFor ? transfers.find((x) => x.id === linkPickerFor) : null;
        if (!t) return null;
        const candidates = (data.records || [])
          .filter((r) => r.workerId === t.toWorkerId && (!r.transferId || r.transferId === t.id))
          .sort((a, b) => (a.date === t.date ? -1 : b.date === t.date ? 1 : 0) || b.date.localeCompare(a.date))
          .slice(0, 30);
        return (
          <Modal open={!!linkPickerFor} onClose={() => setLinkPickerFor(null)}>
            <div style={{ fontSize: 18, fontWeight: 900, color: C.text }}>근무 기록 연결하기</div>
            <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4, marginBottom: 12 }}>
              {t.toWorkerName}님의 근무 기록 중에서 {t.date.slice(5).replace("-", "/")} {t.siteName} 대신근무에 해당하는 기록을 골라주세요.
            </div>
            <div className="flex flex-col gap-1.5" style={{ maxHeight: 360, overflowY: "auto" }}>
              {candidates.length === 0 && <div style={{ fontSize: 13, color: C.sub, padding: "10px 2px" }}>이 근무자의 근무 기록을 찾을 수 없어요.</div>}
              {candidates.map((r) => (
                <button key={r.id} onClick={() => linkRecord(t.id, r.id)}
                  className="flex items-center justify-between gap-2" style={{ padding: "10px 12px", background: r.date === t.date ? "#EAF2FB" : C.tileSoft, textAlign: "left" }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 800, color: C.text }}>
                      {r.date.slice(5).replace("-", "/")} · {r.site || "현장 미지정"}
                    </div>
                    <div style={{ fontSize: 11.5, color: C.sub, marginTop: 2 }}>
                      {tstr(r.clockIn)}{r.clockOut ? `–${tstr(r.clockOut)}` : " · 근무 중"}{r.transferId === t.id ? " · 이미 이 양도에 연결됨" : r.transferId ? " · 다른 양도에 연결됨" : ""}
                    </div>
                  </div>
                  {r.transferId === t.id && <Check size={16} color={C.blue} />}
                </button>
              ))}
            </div>
            <div className="mt-3">
              <Btn kind="ghost" full onClick={() => setLinkPickerFor(null)}>닫기</Btn>
            </div>
          </Modal>
        );
      })()}
    </div>
  );
}

/* ─────────────────────────  공지사항 관리(관리자)  ───────────────────────── */
function NoticeAdminView({ data, update, setToast }) {
  const { workers, sites } = data;
  const [edit, setEdit] = useState(null);
  const [viewer, setViewer] = useState(null);
  const [siteFilter, setSiteFilter] = useState(null); // null = 전체, 아니면 siteId
  const [monthFilter, setMonthFilter] = useState(null); // null = 전체, 아니면 "YYYY-MM"
  const notices = [...(data.notices || [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const today = dKey(new Date());

  const noticeMatchesSite = (n, siteId) => {
    if (n.audience === "all") return true;
    if (n.audience === "site") return (n.siteIds || []).includes(siteId);
    if (n.audience === "custom") return (n.workerIds || []).some((wid) => {
      const w = workers.find((x) => x.id === wid);
      const wSites = w?.siteIds || (w?.siteId ? [w.siteId] : []);
      return wSites.includes(siteId);
    });
    return false;
  };
  let shown = siteFilter ? notices.filter((n) => noticeMatchesSite(n, siteFilter)) : notices;
  shown = monthFilter ? shown.filter((n) => n.createdAt.slice(0, 7) === monthFilter) : shown;
  // 목록에 있는 공지들이 실제로 어느 달에 작성됐는지 모아서, 월 선택 칩으로 보여줌 (최신순)
  const availableMonths = [...new Set(notices.map((n) => n.createdAt.slice(0, 7)))].sort().reverse();

  const openNew = () => setEdit({
    id: null, title: "", message: "", audience: "all", workerIds: [],
    mode: "range", targetDate: today, leadDays: 7, includeTarget: true,
    startDate: today, endDate: today, active: true,
    files: [], previews: [], videoFile: null, videoPreview: "", kind: "none", photoIds: [],
  });

  const [noticeSaveBusy, setNoticeSaveBusy] = useState(false);
  const pickNoticeFiles = (fileList) => {
    const arr = Array.from(fileList || []).filter(Boolean);
    if (arr.length === 0) return;
    setEdit((f) => {
      const nextFiles = [...(f.files || []), ...arr].slice(0, 6);
      const nextPreviews = nextFiles.map((x) => URL.createObjectURL(x));
      return { ...f, files: nextFiles, previews: nextPreviews, kind: "photo" };
    });
  };
  const removeNoticePhotoAt = (idx) => {
    setEdit((f) => {
      const nextFiles = f.files.filter((_, i) => i !== idx);
      const nextPreviews = f.previews.filter((_, i) => i !== idx);
      return { ...f, files: nextFiles, previews: nextPreviews };
    });
  };
  const pickNoticeVideo = (file) => {
    if (!file) return;
    const err = checkVideoSize(file);
    if (err) { setToast(err); return; }
    setEdit((f) => ({ ...f, videoFile: file, videoPreview: URL.createObjectURL(file), kind: "video" }));
  };

  const saveNotice = async () => {
    if (!edit.title.trim()) { setToast("제목을 입력해 주세요"); return; }
    if (edit.audience === "site" && (edit.siteIds || []).length === 0) { setToast("현장을 한 곳 이상 선택해 주세요"); return; }
    let startDate = edit.startDate, endDate = edit.endDate;
    if (edit.mode === "target") {
      const t = parseKey(edit.targetDate);
      const s = new Date(t); s.setDate(s.getDate() - Number(edit.leadDays || 0));
      const e = new Date(t); if (!edit.includeTarget) e.setDate(e.getDate() - 1);
      startDate = dKey(s); endDate = dKey(e);
    }
    if (startDate > endDate) { setToast("종료일이 시작일보다 빨라요"); return; }
    setNoticeSaveBusy(true);
    let photoIds = edit.photoIds || [];
    let kind = edit.kind === "none" ? null : edit.kind;
    try {
      if (edit.kind === "video" && edit.videoFile) {
        photoIds = [await uploadVideo(edit.videoFile)];
      } else if (edit.kind === "photo" && (edit.files || []).length > 0) {
        photoIds = [];
        for (const f of edit.files) photoIds.push(await uploadPhoto(f));
      }
    } catch (e) {
      setNoticeSaveBusy(false);
      setToast("사진·영상 업로드에 실패했어요 — 인터넷 연결을 확인해 주세요");
      return;
    }
    const siteIds = edit.audience === "site" ? (edit.siteIds || []) : [];
    const siteName = siteIds.map((id) => sites.find((s) => s.id === id)?.name).filter(Boolean).join("·");
    const n = {
      id: edit.id || uid(), title: edit.title.trim(), message: edit.message.trim(),
      audience: edit.audience, workerIds: edit.audience === "custom" ? edit.workerIds : [],
      siteIds, siteName,
      startDate, endDate, active: edit.active,
      photoIds, kind,
      createdAt: edit.id ? edit.createdAt : new Date().toISOString(),
      createdBy: edit.id ? (edit.createdBy || "admin") : "admin", createdByName: edit.id ? (edit.createdByName || "관리자") : "관리자",
    };
    update((d) => ({ ...d, notices: edit.id ? (d.notices || []).map((x) => (x.id === n.id ? n : x)) : [...(d.notices || []), n] }));
    if (!edit.id) notifyPush({ type: "notice", id: n.id });
    setNoticeSaveBusy(false);
    setEdit(null); setToast("공지를 저장했습니다");
  };
  const removeNotice = (id) => { update((d) => ({ ...d, notices: (d.notices || []).filter((x) => x.id !== id) })); setEdit(null); setToast("삭제했습니다"); };
  const toggleActive = (id) => update((d) => ({ ...d, notices: (d.notices || []).map((x) => (x.id === id ? { ...x, active: !x.active } : x)) }));

  return (
    <div className="flex-1 overflow-y-auto p-4">
      <Btn full onClick={openNew}>
        <span className="flex items-center justify-center gap-2"><Plus size={15} /> 새 공지 작성</span>
      </Btn>

      <div className="flex gap-1.5 mt-3" style={{ overflowX: "auto" }}>
        <button onClick={() => setSiteFilter(null)}
          style={{ flexShrink: 0, fontSize: 12, fontWeight: 800, padding: "6px 11px", background: siteFilter === null ? C.aquaDeep : C.tileSoft, color: siteFilter === null ? "#fff" : C.sub }}>
          전체
        </button>
        {sortSitesByActivity(
          sites,
          (sid) => notices.filter((n) => noticeMatchesSite(n, sid)).length,
          (sid) => {
            const lastSeenNotices = localStorage.getItem("cleanwork:lastSeenNotices") || "";
            return notices.filter((n) => noticeMatchesSite(n, sid) && n.createdBy && n.createdBy !== "admin" && n.createdAt > lastSeenNotices).length;
          }
        ).map((s) => {
          const cnt = notices.filter((n) => noticeMatchesSite(n, s.id)).length;
          const lastSeenNotices = localStorage.getItem("cleanwork:lastSeenNotices") || "";
          const unCnt = notices.filter((n) => noticeMatchesSite(n, s.id) && n.createdBy && n.createdBy !== "admin" && n.createdAt > lastSeenNotices).length;
          if (cnt === 0) return null;
          return (
            <button key={s.id} onClick={() => setSiteFilter(s.id)}
              className="flex items-center gap-1" style={{ flexShrink: 0, fontSize: 12, fontWeight: 800, padding: "6px 11px", background: siteFilter === s.id ? C.aquaDeep : C.tileSoft, color: siteFilter === s.id ? "#fff" : C.sub }}>
              {unCnt > 0 && <span style={{ width: 6, height: 6, borderRadius: 999, background: C.red }} />}
              {s.name} ({cnt})
            </button>
          );
        })}
      </div>

      {availableMonths.length > 1 && (
        <div className="flex gap-1.5 mt-2" style={{ overflowX: "auto" }}>
          <button onClick={() => setMonthFilter(null)}
            style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 800, padding: "5px 10px", background: monthFilter === null ? C.text : C.tileSoft, color: monthFilter === null ? "#fff" : C.sub }}>
            전체 기간
          </button>
          {availableMonths.map((ym) => (
            <button key={ym} onClick={() => setMonthFilter(ym)}
              style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 800, padding: "5px 10px", background: monthFilter === ym ? C.text : C.tileSoft, color: monthFilter === ym ? "#fff" : C.sub }}>
              {ymLabel(ym)}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-0.5 mt-3" style={{ background: C.grout }}>
        {shown.length === 0 && <Tile><div style={{ color: C.sub, fontSize: 13 }}>{siteFilter || monthFilter ? "조건에 맞는 공지가 없습니다." : "등록된 공지가 없습니다."}</div></Tile>}
        {shown.map((n) => {
          const live = n.active && today >= n.startDate && today <= n.endDate;
          return (
            <Tile key={n.id} onClick={() => setViewer(n)} style={{ padding: "13px 14px" }}>
              <div className="flex items-start justify-between gap-2">
                <div style={{ minWidth: 0 }}>
                  <div className="flex items-center gap-1.5">
                    <span style={{ fontWeight: 800, fontSize: 14.5, color: C.text }}>{n.title}</span>
                    {live && <span style={{ fontSize: 9.5, fontWeight: 800, color: "#fff", background: C.blue, padding: "1px 5px" }}>노출 중</span>}
                    {!n.active && <span style={{ fontSize: 9.5, fontWeight: 800, color: C.sub, border: `1px solid ${C.line}`, padding: "1px 5px", whiteSpace: "nowrap" }}>꺼짐</span>}
                  </div>
                  <div className="flex items-center gap-1 mt-1">
                    <span style={{
                      fontSize: 9.5, fontWeight: 900, padding: "1px 5px",
                      color: n.createdBy === "admin" || !n.createdBy ? C.sub : "#7A4E07",
                      background: n.createdBy === "admin" || !n.createdBy ? "transparent" : C.amber,
                      border: n.createdBy === "admin" || !n.createdBy ? `1px solid ${C.line}` : "none",
                    }}>
                      {n.createdBy === "admin" || !n.createdBy ? "관리자 작성" : `팀장 · ${n.createdByName || "?"}`}
                    </span>
                  </div>
                  {n.message && <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4, lineHeight: 1.5 }}>{n.message}</div>}
                  <div style={{ fontSize: 13, color: C.sub, marginTop: 5, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>
                    {n.startDate.slice(5)} ~ {n.endDate.slice(5)} · {n.audience === "all" ? "전체 근무자" : n.audience === "site" ? `${n.siteName || "소속 현장"} 근무자` : `${(n.workerIds || []).length}명 지정`}
                    {(n.readBy || []).length > 0 && <span style={{ color: "#3B6D11" }}> · 확인 {n.readBy.length}명</span>}
                  </div>
                </div>
                <Pencil size={14} color={C.sub} style={{ flexShrink: 0 }} />
              </div>
            </Tile>
          );
        })}
      </div>

      <Modal open={!!edit} onClose={() => setEdit(null)}>
        {edit && (
          <>
            <div style={{ fontSize: 20, fontWeight: 900, color: C.text }}>{edit.id ? "공지 수정" : "새 공지 작성"}</div>
            <div className="mt-4 flex flex-col gap-2.5">
              <Field label="제목"><input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} placeholder="예: 이번 주 급여일 안내" style={inputStyle} /></Field>
              <Field label="내용 (선택)">
                <textarea value={edit.message} onChange={(e) => setEdit({ ...edit, message: e.target.value })} rows={3} style={{ ...inputStyle, resize: "none" }} />
              </Field>

              <Field label="사진·영상 첨부 (선택)">
                <div className="grid grid-cols-2 gap-1.5 mb-2">
                  {[["photo", "사진"], ["video", "동영상"]].map(([k, l]) => (
                    <button key={k} onClick={() => setEdit((f) => ({ ...f, kind: f.kind === k ? "none" : k, files: [], previews: [], videoFile: null, videoPreview: "" }))}
                      style={{ padding: "8px 0", fontSize: 12, fontWeight: 800, background: edit.kind === k ? C.aquaDeep : C.tileSoft, color: edit.kind === k ? "#fff" : C.sub }}>{l}</button>
                  ))}
                </div>
                {edit.kind === "photo" && (
                  <div className="grid grid-cols-3 gap-2">
                    {(edit.previews || []).map((src, i) => (
                      <div key={i} className="relative" style={{ aspectRatio: "1" }}>
                        <img src={src} style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: RADIUS_SM, display: "block" }} />
                        <button onClick={() => removeNoticePhotoAt(i)} style={{ position: "absolute", top: 4, right: 4, background: "rgba(0,0,0,0.6)", borderRadius: 999, padding: 4 }}><X size={11} color="#fff" /></button>
                      </div>
                    ))}
                    {(edit.previews || []).length === 0 && edit.photoIds?.length > 0 && edit.photoIds.map((pid) => (
                      <img key={pid} src={photoUrl(pid)} style={{ width: "100%", aspectRatio: "1", objectFit: "cover", borderRadius: RADIUS_SM }} />
                    ))}
                    {(edit.files || []).length < 6 && (
                      <label style={{ aspectRatio: "1", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", border: `1.5px dashed ${C.line}`, borderRadius: RADIUS_SM, cursor: "pointer", background: C.tileSoft }}>
                        <Camera size={18} color={C.sub} />
                        <div style={{ fontSize: 10.5, color: C.sub, fontWeight: 700, marginTop: 4 }}>선택</div>
                        <input type="file" accept="image/*" multiple style={{ display: "none" }} onChange={(e) => { pickNoticeFiles(e.target.files); e.target.value = ""; }} />
                      </label>
                    )}
                  </div>
                )}
                {edit.kind === "video" && (
                  edit.videoPreview ? (
                    <div className="relative">
                      <video src={edit.videoPreview} controls style={{ width: "100%", borderRadius: RADIUS_SM, background: "#000" }} />
                      <button onClick={() => setEdit((f) => ({ ...f, videoFile: null, videoPreview: "" }))} style={{ position: "absolute", top: 8, right: 8, background: "rgba(0,0,0,0.6)", borderRadius: 999, padding: 6 }}><X size={14} color="#fff" /></button>
                    </div>
                  ) : edit.photoIds?.length > 0 && !edit.videoFile ? (
                    <video src={photoUrl(edit.photoIds[0])} controls style={{ width: "100%", borderRadius: RADIUS_SM, background: "#000" }} />
                  ) : (
                    <label style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", border: `1.5px dashed ${C.line}`, borderRadius: RADIUS_SM, padding: "22px 0", cursor: "pointer", background: C.tileSoft }}>
                      <Camera size={20} color={C.sub} />
                      <div style={{ fontSize: 11.5, color: C.sub, fontWeight: 700, marginTop: 6 }}>눌러서 영상 선택 (최대 500MB)</div>
                      <input type="file" accept="video/*" style={{ display: "none" }} onChange={(e) => pickNoticeVideo(e.target.files?.[0])} />
                    </label>
                  )
                )}
              </Field>

              <Field label="받는 사람">
                <div className="grid grid-cols-3 gap-1.5">
                  {[["all", "전체 근무자"], ["site", "현장 선택"], ["custom", "선택한 사람만"]].map(([k, l]) => (
                    <button key={k} onClick={() => setEdit({ ...edit, audience: k })}
                      style={{ padding: "9px 0", fontSize: 12, fontWeight: 800, background: edit.audience === k ? C.aquaDeep : C.tileSoft, color: edit.audience === k ? "#fff" : C.sub }}>{l}</button>
                  ))}
                </div>
                {edit.audience === "site" && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {sites.map((s) => {
                      const on = (edit.siteIds || []).includes(s.id);
                      return (
                        <button key={s.id} onClick={() => {
                          const cur = edit.siteIds || [];
                          setEdit({ ...edit, siteIds: on ? cur.filter((x) => x !== s.id) : [...cur, s.id] });
                        }} style={{ padding: "6px 10px", fontSize: 12, fontWeight: 800, background: on ? C.aquaDeep : C.tileSoft, color: on ? "#fff" : C.sub }}>
                          {s.name}
                        </button>
                      );
                    })}
                    {sites.length === 0 && <div style={{ fontSize: 12, color: C.sub }}>등록된 현장이 없습니다.</div>}
                  </div>
                )}
                {edit.audience === "custom" && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {workers.map((w) => {
                      const on = (edit.workerIds || []).includes(w.id);
                      return (
                        <button key={w.id} onClick={() => {
                          const cur = edit.workerIds || [];
                          setEdit({ ...edit, workerIds: on ? cur.filter((x) => x !== w.id) : [...cur, w.id] });
                        }} style={{ padding: "6px 10px", fontSize: 12, fontWeight: 800, background: on ? C.aquaDeep : C.tileSoft, color: on ? "#fff" : C.sub }}>
                          {w.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </Field>

              <Field label="노출 기간">
                <div className="grid grid-cols-2 gap-1.5 mb-2">
                  {[["target", "기준일로부터 며칠 전"], ["range", "직접 기간 지정"]].map(([k, l]) => (
                    <button key={k} onClick={() => setEdit({ ...edit, mode: k })}
                      style={{ padding: "8px 0", fontSize: 12, fontWeight: 800, background: edit.mode === k ? C.aquaDeep : C.tileSoft, color: edit.mode === k ? "#fff" : C.sub }}>{l}</button>
                  ))}
                </div>
                {edit.mode === "target" ? (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="기준일"><input type="date" value={edit.targetDate} onChange={(e) => setEdit({ ...edit, targetDate: e.target.value })} style={inputStyle} /></Field>
                      <Field label="며칠 전부터"><input type="number" min="0" value={edit.leadDays} onChange={(e) => setEdit({ ...edit, leadDays: e.target.value })} style={inputStyle} /></Field>
                    </div>
                    <label className="flex items-center gap-2 mt-2" style={{ fontSize: 12.5, color: C.sub }}>
                      <input type="checkbox" checked={edit.includeTarget} onChange={(e) => setEdit({ ...edit, includeTarget: e.target.checked })} />
                      기준일 당일도 포함 (끄면 "전날까지"만)
                    </label>
                  </>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="시작일"><input type="date" value={edit.startDate} onChange={(e) => setEdit({ ...edit, startDate: e.target.value })} style={inputStyle} /></Field>
                    <Field label="종료일"><input type="date" value={edit.endDate} onChange={(e) => setEdit({ ...edit, endDate: e.target.value })} style={inputStyle} /></Field>
                  </div>
                )}
                <div style={{ fontSize: 11.5, color: C.sub, marginTop: 6, lineHeight: 1.5 }}>
                  이 기간 동안 근무자가 앱을 열 때마다 하루 한 번씩 공지가 화면에 떠요.
                </div>
              </Field>

              <label className="flex items-center gap-2" style={{ fontSize: 13, color: C.text, fontWeight: 700 }}>
                <input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} />
                활성화 (끄면 기간 안이어도 안 보임)
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2 mt-4">
              <Btn kind="ghost" full disabled={noticeSaveBusy} onClick={() => setEdit(null)}>취소</Btn>
              <Btn full disabled={noticeSaveBusy} onClick={saveNotice}>{noticeSaveBusy ? "저장 중…" : "저장"}</Btn>
            </div>
            {edit.id && (
              <button onClick={() => { if (window.confirm(`"${edit.title}" 공지를 정말 삭제할까요?\n삭제하면 되돌릴 수 없어요.`)) removeNotice(edit.id); }} className="w-full mt-2" style={{ fontSize: 12.5, color: C.coral, fontWeight: 700, textAlign: "center", padding: "8px 0" }}>
                이 공지 삭제
              </button>
            )}
          </>
        )}
      </Modal>

      <Modal open={!!viewer} onClose={() => setViewer(null)}>
        {viewer && (() => {
          const isAdminWritten = !viewer.createdBy || viewer.createdBy === "admin";
          const audienceLabel = viewer.audience === "all" ? "전체 근무자"
            : viewer.audience === "site" ? `${viewer.siteName || "소속 현장"} 근무자`
            : `${(viewer.workerIds || []).length}명 지정 (${(viewer.workerIds || []).map((id) => workers.find((w) => w.id === id)?.name).filter(Boolean).join("·")})`;
          return (
            <>
              <div className="flex items-center gap-1.5">
                <span style={{
                  fontSize: 9.5, fontWeight: 900, padding: "2px 6px",
                  color: isAdminWritten ? C.sub : "#7A4E07",
                  background: isAdminWritten ? "transparent" : C.amber,
                  border: isAdminWritten ? `1px solid ${C.line}` : "none",
                }}>
                  {isAdminWritten ? "관리자 작성" : "팀장 작성"}
                </span>
                {!isAdminWritten && <span style={{ fontSize: 12.5, color: C.sub, fontWeight: 700 }}>{viewer.createdByName}</span>}
                {(viewer.active && today >= viewer.startDate && today <= viewer.endDate) && (
                  <span style={{ fontSize: 9.5, fontWeight: 800, color: "#fff", background: C.blue, padding: "2px 6px" }}>노출 중</span>
                )}
              </div>
              <div style={{ fontSize: 20, fontWeight: 900, color: C.text, marginTop: 10 }}>{viewer.title}</div>
              {viewer.message && <div style={{ fontSize: 14, color: C.text, marginTop: 10, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{viewer.message}</div>}
              {viewer.kind === "video" && viewer.photoIds?.length > 0 && (
                <video src={photoUrl(viewer.photoIds[0])} controls style={{ width: "100%", borderRadius: RADIUS_SM, marginTop: 12, background: "#000" }} />
              )}
              {viewer.kind === "photo" && viewer.photoIds?.length > 0 && (
                <div className="flex flex-col gap-2 mt-3">
                  {viewer.photoIds.map((pid) => (
                    <img key={pid} src={photoUrl(pid)} style={{ width: "100%", borderRadius: RADIUS_SM, display: "block" }} />
                  ))}
                </div>
              )}
              <div style={{ fontSize: 12.5, color: C.sub, marginTop: 14, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>
                노출 기간 {viewer.startDate} ~ {viewer.endDate}
              </div>
              <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4 }}>
                대상: {audienceLabel}
              </div>

              {(() => {
                const targetIds = viewer.audience === "all" ? workers.map((w) => w.id)
                  : viewer.audience === "site" ? workers.filter((w) => (w.siteIds || (w.siteId ? [w.siteId] : [])).some((id) => (viewer.siteIds || []).includes(id))).map((w) => w.id)
                  : (viewer.workerIds || []);
                const readBy = viewer.readBy || [];
                const readIds = readBy.map((r) => r.workerId);
                const unread = workers.filter((w) => targetIds.includes(w.id) && !readIds.includes(w.id));
                return (
                  <div className="mt-4" style={{ background: C.tileSoft, padding: 12 }}>
                    <Eyebrow>확인 현황 · {readBy.length}/{targetIds.length}명</Eyebrow>
                    {readBy.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {[...readBy].sort((a, b) => a.readAt.localeCompare(b.readAt)).map((r) => (
                          <span key={r.workerId} style={{ fontSize: 11, fontWeight: 700, color: "#3B6D11", background: "#EAF3DE", padding: "3px 8px" }}>
                            ✓ {r.workerName}
                          </span>
                        ))}
                      </div>
                    )}
                    {unread.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {unread.map((w) => (
                          <span key={w.id} style={{ fontSize: 11, fontWeight: 700, color: C.sub, background: C.tile, border: `1px solid ${C.line}`, padding: "3px 8px" }}>
                            {w.name}
                          </span>
                        ))}
                      </div>
                    )}
                    {targetIds.length === 0 && <div style={{ fontSize: 12, color: C.sub, marginTop: 4 }}>대상 근무자가 없어요.</div>}
                  </div>
                );
              })()}
              {/* 관리자는 팀장이 작성한 공지든 본인이 작성한 공지든 똑같이 수정·삭제할 수 있음 —
                  작성자 정보(createdBy/createdByName)는 saveNotice에서 그대로 보존되므로 "팀장 작성" 표시는 유지됨 */}
              <div className="grid grid-cols-2 gap-2 mt-4">
                <Btn kind="ghost" full onClick={() => { toggleActive(viewer.id); setViewer(null); }}>{viewer.active ? "끄기" : "다시 켜기"}</Btn>
                <Btn full onClick={() => {
                  setEdit({ ...viewer, mode: "range", leadDays: 7, targetDate: viewer.endDate, includeTarget: true, workerIds: viewer.workerIds || [], files: [], previews: [], videoFile: null, videoPreview: "", kind: viewer.kind || "none", photoIds: viewer.photoIds || [] });
                  setViewer(null);
                }}>수정하기</Btn>
              </div>
              <button onClick={() => { if (window.confirm(`"${viewer.title}" 공지를 정말 삭제할까요?\n삭제하면 되돌릴 수 없어요.`)) { removeNotice(viewer.id); setViewer(null); } }}
                className="w-full mt-2" style={{ fontSize: 12.5, color: C.coral, fontWeight: 700, textAlign: "center", padding: "8px 0" }}>
                이 공지 삭제
              </button>
            </>
          );
        })()}
      </Modal>
    </div>
  );
}


/* ─────────────────────────  근무 기록  ───────────────────────── */
function RecordsView({ data, update, saveConfirmed, dev, setToast }) {
  const { workers, sites, records, settings, transfers } = data;
  const [mode, setMode] = useState("month");
  const [anchor, setAnchor] = useState(new Date());
  const [detail, setDetail] = useState(null);
  const [statusListPopup, setStatusListPopup] = useState(null); // { label, color, rows } - 여러 명일 때 목록 팝업
  const [slip, setSlip] = useState(null);   // { workerId, ym }
  const [book, setBook] = useState(null);   // ym
  const [q, setQ] = useState("");
  const [statDetail, setStatDetail] = useState(null); // "times" | "pay" | "ot" | "short" | "outside" | "cover" | "pendingOneOff"
  const [reviewRec, setReviewRec] = useState(null);
  const [reviewForm, setReviewForm] = useState({ siteName: "", inT: "", outT: "", amount: "" });
  const [reviewBusy, setReviewBusy] = useState(false);
  const openReview = (r) => {
    setReviewForm({ siteName: r.site || "", inT: tstr(r.clockIn), outT: r.clockOut ? tstr(r.clockOut) : "", amount: String(r.flatPay ?? "") });
    setReviewRec(r);
  };
  const saveAndApproveOneOff = async () => {
    if (!reviewForm.siteName.trim()) { setToast("현장(장소)을 입력해 주세요"); return; }
    setReviewBusy(true);
    const mk = (t) => { const [h, mi] = t.split(":").map(Number); const d = parseKey(reviewRec.date); d.setHours(h, mi, 0, 0); return d.toISOString(); };
    const ok = await saveConfirmed((d) => ({
      ...d,
      records: d.records.map((r) => (r.id === reviewRec.id ? {
        ...r, site: reviewForm.siteName.trim(),
        clockIn: mk(reviewForm.inT), clockOut: mk(reviewForm.outT),
        flatPay: Number(reviewForm.amount) || 0, oneOffStatus: "approved",
      } : r)),
    }));
    setReviewBusy(false);
    if (!ok) return;
    setToast("승인했습니다 — 정산에 반영됐어요");
    setReviewRec(null);
  };
  const rejectOneOff = async () => {
    setReviewBusy(true);
    const targetId = reviewRec.id;
    const ok = await saveConfirmed((d) => ({ ...d, records: d.records.filter((r) => r.id !== targetId) }));
    setReviewBusy(false);
    if (!ok) return;
    setToast("거절하고 삭제했습니다");
    setReviewRec(null);
  };
  const pendingOneOffs = records.filter((r) => r.flatPay != null && r.oneOffStatus === "pending");
  const [flagEdit, setFlagEdit] = useState(null); // 현장 밖 퇴근 기록 처리용
  const saveFlagEdit = () => {
    if (!flagEdit.inT || !flagEdit.outT) { setToast("출근·퇴근 시간을 입력해 주세요"); return; }
    const mk = (t) => { const d = parseKey(flagEdit.date); const [h, mi] = t.split(":").map(Number); d.setHours(h, mi, 0, 0); return d.toISOString(); };
    update((d) => ({
      ...d,
      records: d.records.map((r) => (r.id === flagEdit.id ? { ...r, clockIn: mk(flagEdit.inT), clockOut: mk(flagEdit.outT), outFlag: false } : r)),
    }));
    setToast("확인 처리했습니다 — 현장 밖 표시가 해제됐어요");
    setFlagEdit(null);
  };
  const [siteBrowse, setSiteBrowse] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);
  const [boardDate, setBoardDate] = useState(dKey(new Date()));

  const [coverOpen, setCoverOpen] = useState(false);
  const [coverForm, setCoverForm] = useState({ siteId: "", offWorkerIds: [], totalAmount: "200000", participants: [{ workerId: "", pure: false, weight: 1 }] });
  const openCover = () => {
    setCoverForm({ siteId: sites[0]?.id || "", offWorkerIds: [], totalAmount: "200000", participants: [{ workerId: "", pure: false, weight: 1 }, { workerId: "", pure: false, weight: 1 }] });
    setCoverOpen(true);
  };
  // 휴무자를 선택하면 그 사람들의 평소 1일 급여 합계를 총액으로 자동 제안
  const suggestedTotal = coverForm.offWorkerIds.reduce((sum, wid) => {
    const w = workers.find((x) => x.id === wid);
    if (!w) return sum;
    if (settings.payMode === "shift") return sum + (w.shiftPay ?? settings.shiftPay);
    return sum + (w.wage ?? settings.wage) * (w.stdHours ?? settings.stdHours);
  }, 0);
  const toggleOffWorker = (wid) => {
    const cur = coverForm.offWorkerIds;
    const next = cur.includes(wid) ? cur.filter((id) => id !== wid) : [...cur, wid];
    const nextTotal = next.reduce((sum, id) => {
      const w = workers.find((x) => x.id === id);
      if (!w) return sum;
      if (settings.payMode === "shift") return sum + (w.shiftPay ?? settings.shiftPay);
      return sum + (w.wage ?? settings.wage) * (w.stdHours ?? settings.stdHours);
    }, 0);
    setCoverForm((f) => ({ ...f, offWorkerIds: next, totalAmount: String(nextTotal) }));
  };
  // 인원수 균등 분배가 기본. 단, "기본근무+대체근무"로 확인된 사람이 섞여있으면
  // 그 사람은 초과 근무시간 비율만큼만 가중치를 둬서 더 공평하게 나눔
  // (순수 대체근무 = 가중치 1, 기본+대체 = 초과시간/본인기준시간 비율)
  const coverValidParts = coverForm.participants.filter((p) => p.workerId);
  const coverWeights = coverValidParts.map((p) => (p.pure ? 1 : Math.max(0.1, Number(p.weight) || 1)));
  const coverWeightSum = coverWeights.reduce((a, b) => a + b, 0);
  const coverShares = coverValidParts.map((_, i) => {
    if (coverValidParts.length === 0 || coverWeightSum === 0) return 0;
    return Math.round((coverWeights[i] / coverWeightSum) * (Number(coverForm.totalAmount) || 0));
  });
  // 반올림 오차는 마지막 사람에게 몰아서 합계를 정확히 맞춤
  if (coverShares.length > 0) {
    const diff = (Number(coverForm.totalAmount) || 0) - coverShares.reduce((a, b) => a + b, 0);
    coverShares[coverShares.length - 1] += diff;
  }

  // 근무자들이 이미 "확인"해준 답변을 자동으로 불러오기
  const autoFillFromConfirmed = () => {
    if (!coverForm.siteId) { setToast("먼저 현장을 선택해 주세요"); return; }
    const matches = (data.transfers || []).filter((t) =>
      t.date === boardDate && t.siteId === coverForm.siteId && t.coverType && t.assignedWorkerId
    );
    if (matches.length === 0) { setToast("이 현장·날짜에 근무자가 확인해준 내역이 아직 없어요"); return; }
    setCoverForm((f) => ({
      ...f,
      offWorkerIds: [...new Set(matches.map((t) => t.fromWorkerId))],
      participants: matches.map((t) => ({
        workerId: t.assignedWorkerId, pure: t.coverType === "pure",
        weight: t.coverType === "mixed" && t.baseHours ? (t.excessHours / t.baseHours) : 1,
      })),
    }));
    setToast(`${matches.length}명의 확인 내역을 불러왔어요 — 금액만 확인하고 반영하세요`);
  };

  const submitCover = () => {
    if (coverValidParts.length === 0) { setToast("대신 근무한 사람을 선택해 주세요"); return; }
    const site = sites.find((s) => s.id === coverForm.siteId);
    if (!site) { setToast("현장을 선택해 주세요"); return; }
    const offNames = coverForm.offWorkerIds.map((id) => workers.find((w) => w.id === id)?.name).filter(Boolean).join("·");
    const noteBase = offNames ? `${offNames}님 휴무 대체 근무분` : "휴무 대체 근무분";

    // "덮어쓰기(순수 대체근무만)"를 고른 사람이 있으면, 지금 사라질 기존 금액을 보여주고 한 번 더 확인받음 (실수 방지)
    const overwriteTargets = [];
    coverValidParts.forEach((p) => {
      if (!p.pure) return;
      const existing = data.records.find((r) => r.workerId === p.workerId && r.date === boardDate && r.flatPay == null && r.clockOut);
      if (existing) {
        const w = workers.find((x) => x.id === p.workerId);
        overwriteTargets.push({ name: w?.name || "?", amount: calcPay(existing, w, settings).pay });
      }
    });
    if (overwriteTargets.length > 0) {
      const msg = overwriteTargets.map((t) => `${t.name}님의 기존 ${money(t.amount)}원`).join(", ");
      if (!window.confirm(`⚠ "순수 대체근무만"으로 체크된 사람 중 ${msg}이(가) 이 배분액으로 완전히 대체돼요.\n\n원래 정상 근무분도 같이 남기고 싶으면 취소한 뒤 체크를 해제해 주세요.\n\n정말 이대로 진행할까요?`)) return;
    }

    const mkTime = () => { const d = parseKey(boardDate); d.setHours(9, 0, 0, 0); const out = new Date(d.getTime() + 3600000); return { in: d.toISOString(), out: out.toISOString() }; };
    let overwrittenCount = 0;
    let chainedCount = 0;
    update((d) => {
      let recs = [...d.records];
      coverValidParts.forEach((p, i) => {
        if (p.pure) {
          // 순수 대체근무만 한 경우 — 그날 이미 자동 계산된 정상 출퇴근 기록이 있으면
          // 새로 더하지 않고 그 기록의 금액을 배분액으로 덮어써서 이중 계산을 막음
          const existingIdx = recs.findIndex((r) => r.workerId === p.workerId && r.date === boardDate && r.flatPay == null);
          if (existingIdx >= 0) {
            overwrittenCount++;
            // 만약 이 기록이 아직 퇴근 처리가 안 된 상태(clockOut 없음)라면, 그대로 두면 "근무 중"으로
            // 처리되어 고정금액(flatPay)을 넣어도 지급액이 계속 0원으로 나옴 — 그래서 퇴근시각이
            // 없으면 출근시각+1시간으로 강제로 채워서, 계산이 정상적으로 되게 함(실제 시간은 의미 없고
            // flatPay가 그대로 지급액이 되므로 문제없음).
            const forcedOut = recs[existingIdx].clockOut || new Date(new Date(recs[existingIdx].clockIn).getTime() + 3600000).toISOString();
            recs[existingIdx] = {
              ...recs[existingIdx],
              clockOut: forcedOut,
              flatPay: coverShares[i], oneOffStatus: "approved", isExtra: true,
              note: (recs[existingIdx].note ? recs[existingIdx].note + " · " : "") + `${noteBase}(정상 계산 대신 이 금액으로 확정)`,
            };
            return;
          }
        }
        // 순수 대체가 아니거나(본인 정규 근무 + 추가), 아직 출퇴근 기록이 없는 경우엔 별도로 추가
        // 그날 같은 현장에서 이미 기본 근무(출퇴근)를 한 사람이면 그 퇴근 시각 바로 뒤로 이어 붙임.
        // 길이는 근무자가 확인해 준 초과 시간(excessHours)이 있으면 그 시간, 없으면 1시간(금액은 flatPay가 정하므로 시간은 표시용)
        const sameDay = recs.filter((r) => r.workerId === p.workerId && r.date === boardDate && r.clockOut && (r.siteId ? r.siteId === site.id : r.site === site.name));
        const tr = (d.transfers || []).find((x) => x.date === boardDate && x.siteId === site.id && x.assignedWorkerId === p.workerId && Number(x.excessHours) > 0);
        const baseEnd = sameDay.length ? Math.max(...sameDay.map((r) => new Date(r.clockOut).getTime())) : null;
        const durMs = Math.max(0.25, Number(tr?.excessHours) || 1) * 3600000;
        const chained = baseEnd != null && !Number.isNaN(baseEnd);
        if (chained) chainedCount++;
        const t = chained ? { in: new Date(baseEnd).toISOString(), out: new Date(baseEnd + durMs).toISOString() } : mkTime();
        recs.push({
          id: uid(), workerId: p.workerId, date: boardDate, site: site.name, siteId: site.id,
          clockIn: t.in, clockOut: t.out,
          flatPay: coverShares[i], oneOffStatus: "approved",
          breakMinutes: null, note: chained ? `${noteBase} (기본 근무 퇴근 시각 뒤로 연결)` : noteBase, manual: true, isExtra: true,
          inLoc: null, outLoc: null, inDist: null, outDist: null, outFlag: false,
        });
      });
      return { ...d, records: recs };
    });
    setToast((overwrittenCount > 0
      ? `등록했습니다 (${overwrittenCount}명은 이중 계산 방지를 위해 기존 출퇴근 금액을 배분액으로 바꿨어요)`
      : "등록했습니다") + (chainedCount > 0 ? ` · ${chainedCount}명은 기본 근무 퇴근 시각 뒤로 이어서 추가했어요` : ""));
    setCoverOpen(false);
  };

  const boardRows = useMemo(() => {
    if (!boardOpen) return [];
    return workers.map((w) => {
      const recs = records.filter((r) => r.workerId === w.id && r.date === boardDate);
      let status = "absent";
      if (recs.length > 0) status = recs.some((r) => !r.clockOut) ? "incomplete" : "complete";
      let offInfo = null;
      let closureLabel = null;
      let closureSiteName = null;
      if (status === "absent") {
        const info = closureInfoFor(boardDate, w.siteIds || (w.siteId ? [w.siteId] : []), data.closurePeriods, sites);
        if (info) { closureLabel = info.label; closureSiteName = info.siteName; status = "closure"; }
      }
      if (status === "absent") {
        const matches = (transfers || []).filter((x) => x.fromWorkerId === w.id && x.date === boardDate && x.status === "approved");
        if (matches.length > 0) {
          status = matches[0].noRequest ? "offNoRequest" : "offRequested";
          const subNames = matches.map((t) => t.assignedWorkerName).filter(Boolean);
          offInfo = { ...matches[0], assignedWorkerNames: subNames };
        }
      }
      const siteNames = [...new Set(recs.map((r) => r.site).filter(Boolean))];
      // 그날 하루 기준 추가시간/부족시간 — 시급제는 하루 전체 합산, 타임제는 레코드별로 이미 계산됨
      const dayAgg = recs.length > 0 && recs.every((r) => r.clockOut) ? aggregate(recs, w, settings) : null;
      return { w, recs, status, siteNames, offInfo, closureLabel, closureSiteName, dayAgg };
    }).sort((a, b) => {
      const order = { incomplete: 0, offNoRequest: 1, complete: 2, offRequested: 3, closure: 4, absent: 5 };
      return order[a.status] - order[b.status] || a.w.name.localeCompare(b.w.name);
    });
  }, [boardOpen, boardDate, workers, records, transfers, data.closurePeriods, settings]);

  const [markOffFor, setMarkOffFor] = useState(null); // { workerId, workerName }
  const [markOffSubs, setMarkOffSubs] = useState([""]); // 대신 근무한 사람 workerId 목록
  const [markOffReason, setMarkOffReason] = useState("");
  const openMarkOff = (w) => {
    setMarkOffSubs([""]);
    setMarkOffReason("");
    setMarkOffFor(w);
  };
  const submitMarkOff = () => {
    const site = sites.find((s) => s.id === (markOffFor.siteId || markOffFor.siteIds?.[0]));
    const validSubIds = markOffSubs.filter(Boolean);
    const at = new Date().toISOString();
    // 순수 기록용 — 실제 급여는 절대 자동 생성하지 않음.
    // 대신 근무한 사람이 같은 현장 정규 근무자라면, 본인이 출근~퇴근을 평소보다 길게 눌러서
    // 늘어난 시간만큼 기존 "연장근무" 계산으로 자동 반영되는 게 맞음.
    // 완전히 다른 사람이 대신 왔거나 별도 금액을 얹어주고 싶다면, 캘린더의 "일회성 근무 추가"를 따로 쓰면 됨.
    update((d) => ({
      ...d,
      transfers: [
        ...(d.transfers || []),
        ...(validSubIds.length > 0
          ? validSubIds.map((subId) => {
              const sub = workers.find((x) => x.id === subId);
              return {
                id: uid(), date: boardDate, siteId: site?.id || null, siteName: site?.name || "현장 미지정",
                fromWorkerId: markOffFor.id, fromWorkerName: markOffFor.name,
                toWorkerId: sub?.id || null, toWorkerName: sub?.name || "",
                toRegistered: true, assignedWorkerId: sub?.id || null, assignedWorkerName: sub?.name || null,
                startTime: null, endTime: null, message: markOffReason.trim(),
                status: "approved", noRequest: true,
                createdAt: at, respondedAt: at, fulfilledRecordId: null,
              };
            })
          : [{
              id: uid(), date: boardDate, siteId: site?.id || null, siteName: site?.name || "현장 미지정",
              fromWorkerId: markOffFor.id, fromWorkerName: markOffFor.name,
              toWorkerId: null, toWorkerName: "", toRegistered: false,
              assignedWorkerId: null, assignedWorkerName: null,
              startTime: null, endTime: null, message: markOffReason.trim(),
              status: "approved", noRequest: true,
              createdAt: at, respondedAt: at, fulfilledRecordId: null,
            }]),
      ],
    }));
    setToast(validSubIds.length > 0
      ? `휴무로 기록했습니다. ${validSubIds.length}명이 대신 근무했다는 것도 함께 남았어요 — 그 사람들 급여는 본인 출퇴근(연장근무 포함)이나 별도 "일회성 근무"로 직접 반영해 주세요.`
      : "휴무로 처리했습니다");
    setMarkOffFor(null);
  };

  const [s, e] = rangeOf(mode, anchor);
  const sk = dKey(s), ek = dKey(e);
  const inRangeAll = useMemo(() => records.filter((r) => r.date >= sk && r.date <= ek), [records, sk, ek]);

  const qNorm = q.trim().toLowerCase();
  const inRange = useMemo(() => {
    if (!qNorm) return inRangeAll;
    return inRangeAll.filter((r) => {
      const w = workers.find((x) => x.id === r.workerId);
      const name = (w?.name || "").toLowerCase();
      const site = (r.site || "").toLowerCase();
      return name.includes(qNorm) || site.includes(qNorm);
    });
  }, [inRangeAll, qNorm, workers]);

  const rows = useMemo(() => workers
    .filter((w) => !qNorm || w.name.toLowerCase().includes(qNorm) || inRange.some((r) => r.workerId === w.id))
    .map((w) => {
      const rs = inRange.filter((r) => r.workerId === w.id);
      return { w, ...aggregate(rs, w, settings) };
    })
    .filter((r) => !qNorm || r.times > 0 || r.days > 0 || workers.find((w) => w.id === r.w.id)?.name.toLowerCase().includes(qNorm))
    .sort((a, b) => b.net - a.net), [workers, inRange, settings, qNorm]);

  const isShiftMode = settings.payMode === "shift";
  const tot = rows.reduce((a, r) => {
    // "지급 합계"는 타임제/시급제 근무자만의 순수 계산값으로 유지함 — 정규직을 섞으면(개인 시급이 없어서
    // 회사 기본 시급으로 엉뚱하게 계산된 값이 섞여) 숫자가 틀려짐. 그래서 정규직은 아예 빼고,
    // 대신근무·일회성처럼 "정규직" 몫을 별도(fixedCount·fixedPay)로 완전히 분리해서 집계함.
    if (r.w.fixedSalary) {
      return {
        ...a,
        fixedCount: a.fixedCount + 1,
        fixedPay: a.fixedPay + (mode === "month" ? Number(r.w.fixedMonthlyPay) || 0 : 0),
        coverCount: a.coverCount + (r.coverCount || 0), coverMin: a.coverMin + (r.coverMin || 0), coverPay: a.coverPay + (r.coverPay || 0),
        oneOffCount: a.oneOffCount + (r.oneOffCount || 0), oneOffMin: a.oneOffMin + (r.oneOffMin || 0), oneOffPay: a.oneOffPay + (r.oneOffPay || 0),
      };
    }
    return {
      ...a,
      net: a.net + r.net, pay: a.pay + r.pay, days: a.days + r.days, times: a.times + r.times,
      blocks: a.blocks + r.blocks, otMin: a.otMin + r.otMin, shortMin: a.shortMin + r.shortMin, flags: a.flags + r.flags,
      coverCount: a.coverCount + (r.coverCount || 0), coverMin: a.coverMin + (r.coverMin || 0), coverPay: a.coverPay + (r.coverPay || 0),
      oneOffCount: a.oneOffCount + (r.oneOffCount || 0), oneOffMin: a.oneOffMin + (r.oneOffMin || 0), oneOffPay: a.oneOffPay + (r.oneOffPay || 0),
    };
  }, { net: 0, pay: 0, days: 0, times: 0, blocks: 0, otMin: 0, shortMin: 0, flags: 0, coverCount: 0, coverMin: 0, coverPay: 0, oneOffCount: 0, oneOffMin: 0, oneOffPay: 0, fixedCount: 0, fixedPay: 0 });
  const maxNet = Math.max(1, ...rows.map((r) => r.net || 0));

  const downloadCsv = () => {
    const head = isShiftMode
      ? "이름,날짜,요일,현장,출근,퇴근,근무(분),기준(분),증감(분),추가인정,기본급,추가수당,금액,현장밖퇴근,비고"
      : "이름,날짜,요일,현장,출근,퇴근,휴게(분),근무시간,시급,금액,현장밖퇴근,비고";
    const lines = inRange.slice().sort((a, b) => a.date.localeCompare(b.date)).map((r) => {
      const w = workers.find((x) => x.id === r.workerId);
      const p = calcPay(r, w, settings);
      const d = parseKey(r.date);
      const common = [w?.name || "?", r.date, WD[d.getDay()], r.site || "", tstr(r.clockIn), r.clockOut ? tstr(r.clockOut) : ""];
      const tail = [r.outFlag ? "Y" : "", (r.note || "").replace(/,/g, " ")];
      return isShiftMode
        ? [...common, Math.round(p.net * 60), Math.round((p.target || 0) * 60), p.diffMin ?? "", p.blocks ?? 0,
           Math.round(p.base || 0), Math.round(p.otPay || 0), Math.round(p.pay || 0), ...tail].join(",")
        : [...common, Math.round((p.brk || 0) * 60), (p.net || 0).toFixed(2), w?.wage ?? settings.wage,
           Math.round(p.pay || 0), ...tail].join(",");
    });
    const csvText = "\uFEFF" + [head, ...lines].join("\n"); // BOM 포함 — 엑셀에서 한글 안 깨지게
    const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const fname = `근무기록_${labelOf(mode, anchor).replace(/\s/g, "")}${q.trim() ? `_${q.trim()}` : ""}.csv`;
    a.href = url; a.download = fname;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setToast("엑셀 파일을 다운로드했습니다");
  };

  const [pdfBusy, setPdfBusy] = useState(false);
  const downloadPayrollPdf = async () => {
    setPdfBusy(true);
    try {
      const company = settings.companyName || "";
      const rowsHtml = rows.map(({ w, net, days, times, pay, blocks, coverPay, oneOffPay, coverMin, oneOffMin }) => {
        // "지급액"은 정상근무(pay)뿐 아니라 대신근무·일회성(coverPay/oneOffPay)까지 다 합친 실제 총액이어야
        // 급여대장이 "실제로 줄 돈"을 정확히 보여줌 — 이걸 빠뜨리면 대신근무한 사람의 급여가 누락됨.
        const actualPay = w.fixedSalary ? (w.fixedMonthlyPay || 0) : pay + (coverPay || 0) + (oneOffPay || 0);
        const extraNote = (coverMin || oneOffMin) ? ` <span style="font-size:9.5px; color:#71767D;">(대신·일회성 포함)</span>` : "";
        return `
        <tr>
          <td style="padding:8px 6px; border-bottom:1px solid #E5E1DA; font-weight:800;">${w.name}${w.fixedSalary ? ' <span style="font-size:10px; color:#71767D;">(월급제)</span>' : ""}</td>
          <td style="padding:8px 6px; border-bottom:1px solid #E5E1DA; text-align:right;">${isShiftMode ? `${times + (blocks || 0)}타임` : `${days}일`}</td>
          <td style="padding:8px 6px; border-bottom:1px solid #E5E1DA; text-align:right;">${hmc(net + (coverMin || 0) / 60 + (oneOffMin || 0) / 60)}</td>
          <td style="padding:8px 6px; border-bottom:1px solid #E5E1DA; text-align:right;">${blocks || "—"}</td>
          <td style="padding:8px 6px; border-bottom:1px solid #E5E1DA; text-align:right; font-weight:900; color:#D8503F;">${money(actualPay)}원${extraNote}</td>
        </tr>`;
      }).join("");
      const grandTotalPay = tot.pay + (tot.coverPay || 0) + (tot.oneOffPay || 0) + (tot.fixedPay || 0);
      const grandTotalNet = tot.net + (tot.coverMin || 0) / 60 + (tot.oneOffMin || 0) / 60;
      const html = `
        <div style="font-family:'Noto Sans CJK KR','Noto Sans KR',sans-serif; padding:40px; color:#1D232A;">
          ${company ? `<div style="font-size:15px; font-weight:800;">${company}</div>` : ""}
          <div style="font-size:24px; font-weight:900; margin-top:6px;">${labelOf(mode, anchor)} 급여대장${q.trim() ? ` · "${q.trim()}" 검색결과` : ""}</div>
          <div style="font-size:12px; color:#71767D; margin-top:4px;">발행일 ${dKey(new Date())}</div>
          <table style="width:100%; border-collapse:collapse; margin-top:20px; font-size:13px;">
            <thead>
              <tr style="border-bottom:2px solid #1D232A;">
                <th style="padding:8px 6px; text-align:left;">이름</th>
                <th style="padding:8px 6px; text-align:right;">${isShiftMode ? "타임" : "일수"}</th>
                <th style="padding:8px 6px; text-align:right;">근무시간</th>
                <th style="padding:8px 6px; text-align:right;">추가</th>
                <th style="padding:8px 6px; text-align:right;">지급액</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
            <tfoot>
              <tr style="border-top:2px solid #1D232A;">
                <td style="padding:10px 6px; font-weight:900;">합계 (${rows.length}명)</td>
                <td style="padding:10px 6px; text-align:right; font-weight:900;">${isShiftMode ? `${tot.times + tot.blocks}타임` : `${tot.days}일`}</td>
                <td style="padding:10px 6px; text-align:right; font-weight:900;">${hmc(grandTotalNet)}</td>
                <td style="padding:10px 6px; text-align:right; font-weight:900;">${tot.blocks || "—"}</td>
                <td style="padding:10px 6px; text-align:right; font-weight:900; color:#D8503F;">${money(grandTotalPay)}원</td>
              </tr>
            </tfoot>
          </table>
        </div>`;
      const fname = `급여대장_${labelOf(mode, anchor).replace(/\s/g, "")}${q.trim() ? `_${q.trim()}` : ""}.pdf`;
      await downloadHtmlAsPdf(html, fname);
      setToast("PDF를 다운로드했습니다");
    } catch (e) {
      setToast("PDF 생성에 실패했어요");
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className="pb-6">
      <div className="px-4 pt-5 pb-4">
        <div className="flex items-center justify-between">
          <button onClick={() => setAnchor(shift(mode, anchor, -1))} className="p-2" style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}` }}>
            <ChevronLeft size={18} color={C.onDark} />
          </button>
          <div style={{ color: C.onDark, fontSize: 20, fontWeight: 900 }}>{labelOf(mode, anchor)}</div>
          <button onClick={() => setAnchor(shift(mode, anchor, 1))} className="p-2" style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}` }}>
            <ChevronRight size={18} color={C.onDark} />
          </button>
        </div>
        <div className="grid grid-cols-4 gap-0.5 mt-3" style={{ background: C.grout }}>
          {[["day", "일"], ["week", "주"], ["month", "월"], ["year", "년"]].map(([k, l]) => (
            <button key={k} onClick={() => setMode(k)} className="py-2.5"
              style={{ background: mode === k ? C.onDark : C.bgSoft, color: mode === k ? C.bg : C.onDarkSub, fontSize: 13.5, fontWeight: 800 }}>{l}</button>
          ))}
        </div>
      </div>

      <div className="mx-4 grid grid-cols-3 gap-0.5" style={{ background: C.grout }}>
        <button onClick={() => setStatDetail("times")} className="pressable text-left">
          <Tile style={{ padding: 12, minWidth: 0 }}>
            <Eyebrow>{isShiftMode ? "총 타임" : "총 근무시간"}</Eyebrow>
            <div className="mt-1" style={{ whiteSpace: "nowrap" }}><Num size={16}>{isShiftMode ? `${tot.times}회` : hmc(tot.net)}</Num></div>
          </Tile>
        </button>
        <button onClick={() => setStatDetail("times")} className="pressable text-left">
          <Tile style={{ padding: 12, minWidth: 0 }}>
            <Eyebrow>{isShiftMode ? "총 근무시간" : "총 근무일수"}</Eyebrow>
            <div className="mt-1" style={{ whiteSpace: "nowrap" }}><Num size={16}>{isShiftMode ? hmc(tot.net) : `${tot.days}일`}</Num></div>
          </Tile>
        </button>
        <button onClick={() => setStatDetail("pay")} className="pressable text-left">
          <Tile style={{ padding: 12, minWidth: 0 }}>
            <Eyebrow>지급 합계</Eyebrow>
            <div className="mt-1" style={{ whiteSpace: "nowrap" }}><Num size={13} weight={900} color={C.coral}>{money(tot.pay)}원</Num></div>
          </Tile>
        </button>
      </div>
      <div className="mx-4 mt-0.5 grid grid-cols-2 gap-0.5" style={{ background: C.grout }}>
        <button onClick={() => setStatDetail("ot")} className="pressable text-left">
          <Tile soft style={{ padding: 12, minWidth: 0 }}>
            <Eyebrow>{isShiftMode ? `추가 인정 (${tot.blocks}회)` : "추가근무"}</Eyebrow>
            <div className="mt-1" style={{ whiteSpace: "nowrap" }}><Num size={16} color={C.blue}>+{minStr(tot.otMin)}</Num></div>
          </Tile>
        </button>
        <button onClick={() => setStatDetail("short")} className="pressable text-left">
          <Tile soft style={{ padding: 12, minWidth: 0 }}>
            <Eyebrow>부족시간 누계</Eyebrow>
            <div className="mt-1" style={{ whiteSpace: "nowrap" }}><Num size={16} color={tot.shortMin > 0 ? C.red : C.sub}>−{minStr(tot.shortMin)}</Num></div>
          </Tile>
        </button>
      </div>
      {tot.coverCount > 0 && (
        <button onClick={() => setStatDetail("cover")} className="pressable w-full text-left">
          <div className="mx-4 mt-0.5" style={{ background: C.tile, padding: "12px 13px" }}>
            <div className="flex items-center justify-between">
              <Eyebrow>대신 근무 (정상 근무시간·지급합계와 별도 집계)</Eyebrow>
              <ChevronRight size={14} color={C.sub} />
            </div>
            <div className="flex items-center justify-between gap-2 mt-1" style={{ minWidth: 0 }}>
              <Num size={13} color={C.text} weight={700}>{tot.coverCount}회 · {minStr(tot.coverMin)}</Num>
              <span style={{ fontSize: 16, fontWeight: 900, color: C.coral, whiteSpace: "nowrap", flexShrink: 0 }}>{money(tot.coverPay)}원</span>
            </div>
          </div>
        </button>
      )}
      {tot.oneOffCount > 0 && (
        <button onClick={() => setStatDetail("oneOff")} className="pressable w-full text-left">
          <div className="mx-4 mt-0.5" style={{ background: C.tile, padding: "12px 13px" }}>
            <div className="flex items-center justify-between">
              <Eyebrow>일회성 현장 근무 (정상 근무시간·지급합계와 별도 집계)</Eyebrow>
              <ChevronRight size={14} color={C.sub} />
            </div>
            <div className="flex items-center justify-between gap-2 mt-1" style={{ minWidth: 0 }}>
              <Num size={13} color={C.text} weight={700}>{tot.oneOffCount}회 · {minStr(tot.oneOffMin)}</Num>
              <span style={{ fontSize: 16, fontWeight: 900, color: C.coral, whiteSpace: "nowrap", flexShrink: 0 }}>{money(tot.oneOffPay)}원</span>
            </div>
          </div>
        </button>
      )}
      {tot.fixedCount > 0 && mode === "month" && (
        <button onClick={() => setStatDetail("fixed")} className="pressable w-full text-left">
          <div className="mx-4 mt-0.5" style={{ background: C.tile, padding: "12px 13px" }}>
            <div className="flex items-center justify-between">
              <Eyebrow>정규직 월급 (타임제 지급합계와 별도 집계)</Eyebrow>
              <ChevronRight size={14} color={C.sub} />
            </div>
            <div className="flex items-center justify-between gap-2 mt-1" style={{ minWidth: 0 }}>
              <Num size={15} color={C.text}>{tot.fixedCount}명</Num>
              <span style={{ fontSize: 14, fontWeight: 900, color: C.coral, whiteSpace: "nowrap", flexShrink: 0 }}>{money(tot.fixedPay)}원</span>
            </div>
          </div>
        </button>
      )}
      {(tot.coverCount > 0 || tot.oneOffCount > 0 || tot.fixedCount > 0) && (
        <div className="mx-4 mt-0.5" style={{ background: C.text, padding: "12px 13px" }}>
          <div className="flex items-center justify-between gap-2" style={{ minWidth: 0 }}>
            <Eyebrow dark>실제 총 지급액 (지급합계 + 대신근무 + 일회성 + 정규직)</Eyebrow>
          </div>
          <div className="mt-1" style={{ whiteSpace: "nowrap" }}>
            <Num size={17} weight={900} color="#fff">{money(tot.pay + (tot.coverPay || 0) + (tot.oneOffPay || 0) + (tot.fixedPay || 0))}원</Num>
          </div>
        </div>
      )}
      {pendingOneOffs.length > 0 && (
        <button onClick={() => setStatDetail("pendingOneOff")} className="pressable w-full text-left">
          <div className="mx-4 mt-0.5 flex items-center gap-2" style={{ background: "#FDF2F8", padding: "10px 13px" }}>
            <Bell size={15} color={ST.pending} />
            <span style={{ fontSize: 12.5, fontWeight: 700, color: C.text }}>승인 대기 중인 근무 요청 {pendingOneOffs.length}건</span>
            <ChevronRight size={14} color={C.sub} style={{ marginLeft: "auto" }} />
          </div>
        </button>
      )}
      {tot.flags > 0 && (
        <button onClick={() => setStatDetail("outside")} className="pressable w-full text-left">
          <div className="mx-4 mt-0.5 flex items-center gap-2" style={{ background: "#FFF4E0", padding: "10px 13px" }}>
            <ShieldAlert size={15} color={C.amber} />
            <span style={{ fontSize: 12.5, fontWeight: 700, color: C.text }}>현장 밖에서 퇴근한 기록 {tot.flags}건</span>
            <ChevronRight size={14} color={C.sub} style={{ marginLeft: "auto" }} />
          </div>
        </button>
      )}

      {/* 통계 상세보기 */}
      <Modal open={!!statDetail} onClose={() => setStatDetail(null)}>
        {statDetail && (() => {
          const titles = { times: isShiftMode ? "타임·근무시간 상세" : "근무시간 상세", pay: "지급 합계 상세", ot: "추가 인정 상세", short: "부족시간 상세", outside: "현장 밖 퇴근 기록", cover: "대신 근무 상세", oneOff: "일회성 현장 근무 상세", fixed: "정규직 월급 상세" };
          return (
            <>
              <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>{titles[statDetail]}</div>
              <div style={{ fontSize: 12, color: C.sub, marginTop: 3, marginBottom: 12 }}>{labelOf(mode, anchor)} 기준</div>

              {statDetail === "pendingOneOff" ? (
                <div className="flex flex-col gap-2" style={{ maxHeight: 420, overflowY: "auto" }}>
                  {pendingOneOffs.sort((a, b) => b.date.localeCompare(a.date)).map((r) => {
                    const w = workers.find((x) => x.id === r.workerId);
                    return (
                      <button key={r.id} onClick={() => { setStatDetail(null); openReview(r); }}
                        className="pressable text-left w-full" style={{ background: "#FDF2F8", padding: 10 }}>
                        <div className="flex items-center justify-between">
                          <span style={{ fontSize: 13.5, fontWeight: 800, color: C.text }}>{w?.name || "알 수 없음"}</span>
                          <span style={{ fontSize: 12, color: C.sub, fontFamily: MONO }}>{r.date}</span>
                        </div>
                        <div className="flex items-center justify-between mt-1">
                          <span style={{ fontSize: 12, color: C.sub }}>{r.site || "현장 미지정"} · {tstr(r.clockIn)} → {r.clockOut ? tstr(r.clockOut) : "?"}</span>
                          <span style={{ fontSize: 13, fontWeight: 900, color: ST.pending }}>{money(r.flatPay)}원</span>
                        </div>
                      </button>
                    );
                  })}
                  {pendingOneOffs.length === 0 && <div style={{ fontSize: 13, color: C.sub, textAlign: "center", padding: "20px 0" }}>승인 대기 중인 요청이 없어요.</div>}
                </div>
              ) : statDetail === "outside" ? (
                <div className="flex flex-col gap-2" style={{ maxHeight: 420, overflowY: "auto" }}>
                  {inRange.filter((r) => r.outFlag).sort((a, b) => b.date.localeCompare(a.date)).map((r) => {
                    const w = workers.find((x) => x.id === r.workerId);
                    return (
                      <button key={r.id} onClick={() => setFlagEdit({ ...r, workerName: w?.name || "알 수 없음", inT: tstr(r.clockIn), outT: r.clockOut ? tstr(r.clockOut) : "" })}
                        className="pressable text-left w-full" style={{ background: C.tileSoft, padding: 10 }}>
                        <div className="flex items-center justify-between">
                          <span style={{ fontSize: 13.5, fontWeight: 800, color: C.text }}>{w?.name || "알 수 없음"}</span>
                          <span style={{ fontSize: 12, color: C.sub, fontFamily: MONO }}>{r.date}</span>
                        </div>
                        <div className="flex items-center justify-between mt-1">
                          <span style={{ fontSize: 12, color: C.sub }}>{r.site || "현장 미지정"} · {tstr(r.clockIn)} → {r.clockOut ? tstr(r.clockOut) : "근무 중"}</span>
                          <ChevronRight size={14} color={C.sub} />
                        </div>
                      </button>
                    );
                  })}
                  {tot.flags === 0 && <div style={{ fontSize: 13, color: C.sub, textAlign: "center", padding: "20px 0" }}>해당 기록이 없어요.</div>}
                </div>
              ) : statDetail === "cover" ? (
                <div className="flex flex-col gap-2" style={{ maxHeight: 420, overflowY: "auto" }}>
                  {inRange.filter((r) => r.isExtra || !!r.coverForName).sort((a, b) => b.date.localeCompare(a.date)).map((r) => {
                    const w = workers.find((x) => x.id === r.workerId);
                    const p = calcPay(r, w, settings);
                    const amt = r.flatPay != null ? r.flatPay : p.pay;
                    return (
                      <button key={r.id} onClick={() => { setStatDetail(null); setDetail(r.workerId); }}
                        className="pressable text-left w-full" style={{ background: C.tileSoft, padding: 10 }}>
                        <div className="flex items-center justify-between">
                          <span style={{ fontSize: 13.5, fontWeight: 800, color: C.text }}>{w?.name || "알 수 없음"}</span>
                          <span style={{ fontSize: 12, color: C.sub, fontFamily: MONO }}>{r.date}</span>
                        </div>
                        <div className="flex items-center justify-between mt-1">
                          <span style={{ fontSize: 12, color: C.sub }}>{r.site || "현장 미지정"}{r.coverForName ? ` · ${r.coverForName}님 대신` : ""}</span>
                          <span style={{ fontSize: 14, fontWeight: 900, color: C.coral }}>{money(amt)}원</span>
                        </div>
                      </button>
                    );
                  })}
                  {tot.coverCount === 0 && <div style={{ fontSize: 13, color: C.sub, textAlign: "center", padding: "20px 0" }}>해당 기록이 없어요.</div>}
                </div>
              ) : statDetail === "oneOff" ? (
                <div className="flex flex-col gap-2" style={{ maxHeight: 420, overflowY: "auto" }}>
                  {inRange.filter((r) => !r.isExtra && !r.coverForName && r.flatPay != null).sort((a, b) => b.date.localeCompare(a.date)).map((r) => {
                    const w = workers.find((x) => x.id === r.workerId);
                    return (
                      <button key={r.id} onClick={() => { setStatDetail(null); setDetail(r.workerId); }}
                        className="pressable text-left w-full" style={{ background: C.tileSoft, padding: 10 }}>
                        <div className="flex items-center justify-between">
                          <span style={{ fontSize: 13.5, fontWeight: 800, color: C.text }}>{w?.name || "알 수 없음"}</span>
                          <span style={{ fontSize: 12, color: C.sub, fontFamily: MONO }}>{r.date}</span>
                        </div>
                        <div className="flex items-center justify-between mt-1">
                          <span style={{ fontSize: 12, color: C.sub }}>{r.site || "현장 미지정"}</span>
                          <span style={{ fontSize: 14, fontWeight: 900, color: C.coral }}>{money(r.flatPay)}원</span>
                        </div>
                      </button>
                    );
                  })}
                  {tot.oneOffCount === 0 && <div style={{ fontSize: 13, color: C.sub, textAlign: "center", padding: "20px 0" }}>해당 기록이 없어요.</div>}
                </div>
              ) : statDetail === "fixed" ? (
                <div className="flex flex-col gap-0.5" style={{ background: C.grout, maxHeight: 420, overflowY: "auto" }}>
                  {rows.filter((r) => r.w.fixedSalary).sort((a, b) => (Number(b.w.fixedMonthlyPay) || 0) - (Number(a.w.fixedMonthlyPay) || 0)).map((r) => (
                    <Tile key={r.w.id} onClick={() => { setStatDetail(null); setDetail(r.w.id); }} style={{ padding: "11px 13px" }}>
                      <div className="flex items-center justify-between">
                        <span style={{ fontSize: 13.5, fontWeight: 800, color: C.text }}>{r.w.name}</span>
                        <span style={{ fontSize: 13.5, fontWeight: 800, color: C.coral }}>{money(r.w.fixedMonthlyPay || 0)}원</span>
                      </div>
                    </Tile>
                  ))}
                  {rows.filter((r) => r.w.fixedSalary).length === 0 && (
                    <Tile><div style={{ fontSize: 13, color: C.sub, textAlign: "center", padding: "8px 0" }}>해당 근무자가 없어요.</div></Tile>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-0.5" style={{ background: C.grout, maxHeight: 420, overflowY: "auto" }}>
                  {rows
                    .filter((r) => !r.w.fixedSalary) // 정규직은 위의 "정규직 월급"으로 따로 다뤄서, 여기(타임제 지급합계 등)엔 안 섞음
                    .filter((r) => statDetail === "ot" ? r.blocks > 0 : statDetail === "short" ? r.shortMin > 0 : true)
                    .sort((a, b) => statDetail === "pay" ? b.pay - a.pay : statDetail === "ot" ? b.otMin - a.otMin : statDetail === "short" ? b.shortMin - a.shortMin : b.net - a.net)
                    .map((r) => (
                      <Tile key={r.w.id} onClick={() => { setStatDetail(null); setDetail(r.w.id); }} style={{ padding: "11px 13px" }}>
                        <div className="flex items-center justify-between">
                          <span style={{ fontSize: 13.5, fontWeight: 800, color: C.text }}>{r.w.name}</span>
                          <span style={{ fontSize: 13.5, fontWeight: 800, color: statDetail === "pay" ? C.coral : statDetail === "ot" ? C.blue : statDetail === "short" ? C.red : C.text }}>
                            {statDetail === "pay" ? `${money(r.pay)}원`
                              : statDetail === "ot" ? `+${minStr(r.otMin)} (${r.blocks}회)`
                              : statDetail === "short" ? `−${minStr(r.shortMin)}`
                              : isShiftMode ? `${r.times + r.blocks}회 · ${hmc(r.net)}` : hmc(r.net)}
                          </span>
                        </div>
                      </Tile>
                    ))}
                  {rows.filter((r) => !r.w.fixedSalary).filter((r) => statDetail === "ot" ? r.blocks > 0 : statDetail === "short" ? r.shortMin > 0 : true).length === 0 && (
                    <Tile><div style={{ fontSize: 13, color: C.sub, textAlign: "center", padding: "8px 0" }}>해당 근무자가 없어요.</div></Tile>
                  )}
                </div>
              )}
            </>
          );
        })()}
      </Modal>

      {/* 현장 밖 퇴근 기록 처리 */}
      <Modal open={!!flagEdit} onClose={() => setFlagEdit(null)}>
        {flagEdit && (
          <>
            <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>현장 밖 퇴근 기록 처리</div>
            <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4 }}>
              {flagEdit.workerName} · {flagEdit.date} · {flagEdit.site || "현장 미지정"}
            </div>
            <div style={{ fontSize: 11.5, color: C.amber, marginTop: 8, lineHeight: 1.5, background: "#FFF4E0", padding: 10 }}>
              이 근무자는 현장 반경 밖에서 출근 또는 퇴근 버튼을 눌렀어요. 실제 시간을 확인하고 필요하면 수정한 뒤, 아래에서 확인 처리해 주세요.
            </div>
            <div className="grid grid-cols-2 gap-2 mt-3">
              <Field label="출근 시간">
                <input type="time" value={flagEdit.inT} onChange={(e) => setFlagEdit((f) => ({ ...f, inT: e.target.value }))} style={inputStyle} />
              </Field>
              <Field label="퇴근 시간">
                <input type="time" value={flagEdit.outT} onChange={(e) => setFlagEdit((f) => ({ ...f, outT: e.target.value }))} style={inputStyle} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-4">
              <Btn kind="ghost" full onClick={() => setFlagEdit(null)}>나중에</Btn>
              <Btn full onClick={saveFlagEdit}>확인 처리하기</Btn>
            </div>
            <button onClick={() => { setStatDetail(null); setFlagEdit(null); setDetail(workers.find((w) => w.name === flagEdit.workerName)?.id); }}
              className="w-full mt-3" style={{ fontSize: 12, color: C.sub, fontWeight: 700, textAlign: "center" }}>
              이 근무자의 전체 기록 보러가기
            </button>
          </>
        )}
      </Modal>

      {/* 일회성 근무 승인 요청 검토(수정 가능) */}
      <Modal open={!!reviewRec} onClose={() => setReviewRec(null)}>
        {reviewRec && (
          <>
            <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>근무 요청 검토</div>
            <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4 }}>
              {workers.find((w) => w.id === reviewRec.workerId)?.name || "알 수 없음"} · {reviewRec.date}
            </div>
            <div style={{ fontSize: 11.5, color: "#9D174D", marginTop: 8, lineHeight: 1.5, background: "#FDF2F8", padding: 10 }}>
              근무자가 신청한 내용이에요. 필요하면 아래 내용을 수정한 뒤 승인해 주세요.
            </div>
            <div className="mt-3 flex flex-col gap-2.5">
              <Field label="현장(장소)">
                <input value={reviewForm.siteName} onChange={(e) => setReviewForm((f) => ({ ...f, siteName: e.target.value }))} style={inputStyle} />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="출근 시간">
                  <input type="time" value={reviewForm.inT} onChange={(e) => setReviewForm((f) => ({ ...f, inT: e.target.value }))} style={inputStyle} />
                </Field>
                <Field label="퇴근 시간">
                  <input type="time" value={reviewForm.outT} onChange={(e) => setReviewForm((f) => ({ ...f, outT: e.target.value }))} style={inputStyle} />
                </Field>
              </div>
              <Field label="지급액 (원)">
                <input type="number" value={reviewForm.amount} onChange={(e) => setReviewForm((f) => ({ ...f, amount: e.target.value }))} style={inputStyle} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-4">
              <Btn kind="danger" full disabled={reviewBusy} onClick={rejectOneOff}>거절(삭제)</Btn>
              <Btn full disabled={reviewBusy} onClick={saveAndApproveOneOff}>{reviewBusy ? "처리 중…" : "승인하기"}</Btn>
            </div>
          </>
        )}
      </Modal>

      <div className="px-4 mt-5">
        <button onClick={() => setBoardOpen((v) => !v)} className="w-full flex items-center justify-center gap-2 mb-3"
          style={{
            padding: "11px 0", fontSize: 13, fontWeight: 800, borderRadius: RADIUS_SM,
            background: boardOpen ? C.aquaDeep : C.bgSoft, color: boardOpen ? "#fff" : C.onDark, border: `1px solid ${C.lineDark}`,
          }}>
          <CalendarDays size={15} /> {boardOpen ? "출근 현황판 닫기" : "오늘 출근 현황판 보기"}
        </button>

        {boardOpen ? (
          <>
            <button onClick={openCover} className="w-full flex items-center justify-center gap-1.5 mb-3"
              style={{ padding: "9px 0", fontSize: 12, fontWeight: 800, background: "#EEF2FF", border: "1px solid #C7D2FE", color: "#4338CA" }}>
              <SlidersHorizontal size={13} /> 휴무자 몫, 대신 근무자들끼리 균등하게 나누기
            </button>

            <div className="flex items-center justify-between mb-3">
              <button onClick={() => setBoardDate(dKey(new Date(parseKey(boardDate).getTime() - 86400000)))} className="p-2" style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}` }}>
                <ChevronLeft size={16} color={C.onDark} />
              </button>
              <div className="flex items-center gap-2">
                <input type="date" value={boardDate} onChange={(e) => setBoardDate(e.target.value)}
                  style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}`, color: C.onDark, padding: "8px 10px", fontSize: 13.5, borderRadius: RADIUS_SM }} />
                {boardDate !== dKey(new Date()) && (
                  <button onClick={() => setBoardDate(dKey(new Date()))} style={{ fontSize: 11.5, color: C.aqua, fontWeight: 800 }}>오늘로</button>
                )}
              </div>
              <button onClick={() => setBoardDate(dKey(new Date(parseKey(boardDate).getTime() + 86400000)))} className="p-2" style={{ background: C.bgSoft, border: `1px solid ${C.lineDark}` }}>
                <ChevronRight size={16} color={C.onDark} />
              </button>
            </div>

            <div className="grid gap-1.5 mb-3" style={{ gridTemplateColumns: `repeat(${boardRows.some((r) => r.status === "closure") ? 5 : 4}, 1fr)` }}>
              {[
                ["complete", "정상 완료", ST.complete, boardRows.filter((r) => r.status === "complete")],
                ["incomplete", "퇴근 안 함", ST.incomplete, boardRows.filter((r) => r.status === "incomplete")],
                ["off", "휴무", ST.offRequested, boardRows.filter((r) => r.status === "offRequested" || r.status === "offNoRequest")],
                ...(boardRows.some((r) => r.status === "closure") ? [["closure", "휴무기간", "#0369A1", boardRows.filter((r) => r.status === "closure")]] : []),
                ["absent", "결근/미출근", ST.absent, boardRows.filter((r) => r.status === "absent")],
              ].map(([k, l, col, rows]) => (
                <button key={k} onClick={() => {
                  if (rows.length === 0) return;
                  if (rows.length === 1) { setDetail(rows[0].w.id); return; }
                  setStatusListPopup({ label: l, color: col, rows });
                }} style={{ background: C.tile, padding: "10px 6px", borderRadius: RADIUS_SM, boxShadow: SHADOW_SM, textAlign: "center" }}>
                  <div style={{ fontSize: 17, fontWeight: 900, color: col }}>{rows.length}</div>
                  <div style={{ fontSize: 9.5, color: C.sub, fontWeight: 700, marginTop: 2 }}>{l}</div>
                </button>
              ))}
            </div>

            {boardRows.length === 0 && <Tile><div style={{ color: C.sub, fontSize: 13 }}>등록된 근무자가 없습니다.</div></Tile>}
            <div className="flex flex-col gap-0.5" style={{ background: C.grout }}>
              {boardRows.map(({ w, recs, status, siteNames, offInfo, closureLabel, closureSiteName, dayAgg }) => {
                const recStatus = (r) => (!r.clockOut ? "incomplete" : "complete");
                const statusInfo = {
                  complete: { color: ST.complete, label: "정상 완료" },
                  incomplete: { color: ST.incomplete, label: "퇴근 안 함" },
                  offRequested: { color: ST.offRequested, label: "휴무(양도 요청됨)" },
                  offNoRequest: { color: ST.offNoRequest, label: "휴무(요청 없음 · 사후등록)" },
                  closure: { color: "#0369A1", label: "휴무 기간" },
                  absent: { color: ST.absent, label: "결근/미출근" },
                };
                return (
                  <Tile key={w.id} style={{ padding: "12px 14px" }}>
                    <div onClick={() => setDetail(w.id)} className="flex items-center gap-2.5 flex-wrap" style={{ marginBottom: (recs.length > 0 || status.startsWith("off")) ? 8 : 0, cursor: "pointer", rowGap: 4 }}>
                      <div style={{ width: 9, height: 9, borderRadius: 999, background: statusInfo[status].color, flexShrink: 0 }} />
                      <span style={{ fontSize: 14.5, fontWeight: 800, color: C.text }}>{w.name}</span>
                      {w.isTeamLead && <span style={{ fontSize: 9, fontWeight: 900, color: "#7A4E07", background: C.amber, padding: "1px 4px", whiteSpace: "nowrap" }}>팀장</span>}
                      {recs.length > 1 && <span style={{ fontSize: 10.5, color: C.sub, fontWeight: 700 }}>· {recs.length}건</span>}
                    </div>

                    {status.startsWith("off") ? (
                      <div style={{ marginLeft: 17 }}>
                        <div style={{ fontSize: 12, fontWeight: 800, color: statusInfo[status].color }}>{statusInfo[status].label}</div>
                        {offInfo?.assignedWorkerNames?.length > 0 && (
                          <div style={{ fontSize: 11.5, color: C.sub, marginTop: 2 }}>{offInfo.assignedWorkerNames.join("·")}님이 대신 근무</div>
                        )}
                      </div>
                    ) : status === "closure" ? (
                      <div style={{ marginLeft: 17 }}>
                        <div style={{ fontSize: 12, fontWeight: 800, color: statusInfo[status].color }}>🏫 {closureSiteName ? `${closureSiteName} · ` : ""}{closureLabel} 기간</div>
                        <div style={{ fontSize: 11.5, color: C.sub, marginTop: 2 }}>이 기간엔 원래 쉬는 날이라 결근으로 잡히지 않아요.</div>
                      </div>
                    ) : recs.length === 0 ? (
                      <div style={{ marginLeft: 17 }}>
                        <div style={{ fontSize: 12, color: C.sub }}>
                          배정 현장: {(w.siteIds || []).map((id) => sites.find((s) => s.id === id)?.name).filter(Boolean).join("·") || "미지정"} — 이날 기록 없음
                        </div>
                        <button onClick={(e) => { e.stopPropagation(); openMarkOff(w); }}
                          className="flex items-center gap-1 mt-2" style={{ fontSize: 11.5, fontWeight: 800, color: "#8B5CF6" }}>
                          <ShieldCheck size={12} /> 휴무로 처리하기 (사전 요청 없었음)
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-1.5" style={{ marginLeft: 17 }}>
                        {recs.map((r) => {
                          const st = recStatus(r);
                          const p = r.clockOut ? calcPay(r, w, settings) : null;
                          const shortish = p && p.shortMin >= (settings.shortThreshold || 0);
                          const isCoverRow = r.isExtra || !!r.coverForName;
                          const suppressOtBadge = w.fixedSalary && !isCoverRow; // 정규직 본인 근무는 이 배지 대신 "오늘 전체 기준"으로 표시
                          return (
                            <div key={r.id} className="flex items-start justify-between flex-wrap" style={{ rowGap: 4 }}>
                              <div className="flex items-center gap-1.5 flex-wrap" style={{ flex: 1, minWidth: 120 }}>
                                <div style={{ width: 6, height: 6, borderRadius: 999, background: statusInfo[st].color, flexShrink: 0 }} />
                                <span style={{ fontSize: 12.5, color: C.text, fontWeight: 700 }}>{r.site || "현장 미지정"}</span>
                                {r.flatPay != null ? (
                                  <span style={{ fontSize: 9, fontWeight: 900, color: "#fff", background: r.oneOffStatus === "pending" ? ST.pending : ((r.isExtra || r.coverForName) ? ST.cover : ST.extra), padding: "1px 4px", whiteSpace: "nowrap", flexShrink: 0 }}>{r.oneOffStatus === "pending" ? "승인대기" : (r.isExtra || r.coverForName) ? "대신 근무" : "일회성 현장 근무"}</span>
                                ) : r.coverForName ? (
                                  <span style={{ fontSize: 9, fontWeight: 900, color: "#fff", background: ST.cover, padding: "1px 4px", whiteSpace: "nowrap", flexShrink: 0 }}>대신 근무</span>
                                ) : null}
                                {isShiftMode && !suppressOtBadge && p && p.blocks > 0 && (
                                  <span style={{ fontSize: 9, fontWeight: 900, color: "#fff", background: C.blue, padding: "1px 4px", whiteSpace: "nowrap", flexShrink: 0 }}>추가 {minStr(p.otMin)}</span>
                                )}
                                {isShiftMode && !suppressOtBadge && p && p.blocks === 0 && shortish && (
                                  <span style={{ fontSize: 9, fontWeight: 900, color: "#fff", background: C.red, padding: "1px 4px", whiteSpace: "nowrap", flexShrink: 0 }}>부족 {minStr(p.shortMin)}</span>
                                )}
                                {r.outFlag && (
                                  <button onClick={(e) => { e.stopPropagation(); setFlagEdit({ ...r, workerName: w.name, inT: tstr(r.clockIn), outT: r.clockOut ? tstr(r.clockOut) : "" }); }}
                                    style={{ fontSize: 9, fontWeight: 900, color: "#fff", background: ST.outside, padding: "1px 4px", whiteSpace: "nowrap", flexShrink: 0 }}>
                                    현장 밖 퇴근
                                  </button>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5" style={{ flexShrink: 0 }}>
                                <span style={{ fontSize: 11.5, fontWeight: 800, color: statusInfo[st].color }}>{statusInfo[st].label}</span>
                                <span style={{ fontSize: 11, color: C.sub, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>
                                  {tstr(r.clockIn)}{r.clockOut ? `–${tstr(r.clockOut)}` : "–"}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                        {(!isShiftMode || w.fixedSalary) && dayAgg && (dayAgg.otMin > 0 || dayAgg.shortMin > 0) && (
                          <div className="flex items-center gap-1.5 flex-wrap" style={{ paddingTop: 2 }}>
                            <span style={{ fontSize: 10.5, color: C.sub, fontWeight: 700 }}>오늘 전체 기준</span>
                            {dayAgg.otMin > 0 && <span style={{ fontSize: 9, fontWeight: 900, color: "#fff", background: C.blue, padding: "1px 4px", whiteSpace: "nowrap" }}>추가 {minStr(dayAgg.otMin)}</span>}
                            {dayAgg.shortMin > 0 && <span style={{ fontSize: 9, fontWeight: 900, color: "#fff", background: C.red, padding: "1px 4px", whiteSpace: "nowrap" }}>부족 {minStr(dayAgg.shortMin)}</span>}
                          </div>
                        )}
                      </div>
                    )}
                  </Tile>
                );
              })}
            </div>
          </>
        ) : (
        <>
        <div className="flex items-center gap-2 mb-3">
          <Search size={15} color={C.onDarkSub} style={{ flexShrink: 0 }} />
          <input value={q} onChange={(e) => { setQ(e.target.value); setSiteBrowse(false); }} placeholder="이름 또는 현장 검색"
            style={{ flex: 1, background: C.bgSoft, border: `1px solid ${C.lineDark}`, color: C.onDark, padding: "9px 11px", fontSize: 13.5, borderRadius: RADIUS_SM }} />
          {q && <button onClick={() => setQ("")}><X size={16} color={C.onDarkSub} /></button>}
          {!q && (
            <button onClick={() => setSiteBrowse((v) => !v)} className="flex items-center gap-1" title="현장별로 보기"
              style={{
                flexShrink: 0, padding: "9px 10px", fontSize: 12, fontWeight: 800, borderRadius: RADIUS_SM,
                background: siteBrowse ? C.aquaDeep : C.bgSoft, color: siteBrowse ? "#fff" : C.onDarkSub, border: `1px solid ${C.lineDark}`,
              }}>
              <Folder size={13} /> 현장별
            </button>
          )}
        </div>

        {siteBrowse && !q ? (
          <>
            <Eyebrow dark>현장별로 묶어서 보여드려요 · 눌러서 열기</Eyebrow>
            <div className="flex flex-col gap-0.5 mt-2" style={{ background: C.grout }}>
              {sites.map((site) => {
                const cnt = inRangeAll.filter((r) => r.siteId === site.id).length;
                return (
                  <Tile key={site.id} onClick={() => { setQ(site.name); setSiteBrowse(false); }} style={{ padding: "14px 16px" }}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <Folder size={18} color={C.aquaDeep} />
                        <div style={{ fontSize: 14.5, fontWeight: 800, color: C.text }}>{site.name}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span style={{ fontSize: 12, color: C.sub, fontWeight: 700 }}>{cnt}건</span>
                        <ChevronRight size={16} color={C.sub} />
                      </div>
                    </div>
                  </Tile>
                );
              })}
              {sites.length === 0 && <Tile><div style={{ color: C.sub, fontSize: 13 }}>등록된 현장이 없습니다.</div></Tile>}
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between mb-2">
              <Eyebrow dark>{q ? `"${q}" 검색 결과 · ${rows.length}명` : "이름별 · 눌러서 상세 보기"}</Eyebrow>
              <div className="flex items-center gap-3">
                <button onClick={downloadPayrollPdf} disabled={pdfBusy} className="flex items-center gap-1" style={{ color: C.aqua, fontSize: 11.5, fontWeight: 700, opacity: pdfBusy ? 0.5 : 1 }}>
                  <Receipt size={12} /> {pdfBusy ? "생성 중…" : "급여대장(PDF)"}
                </button>
                <button onClick={downloadCsv} className="flex items-center gap-1" style={{ color: C.onDarkSub, fontSize: 11.5, fontWeight: 700 }}>
                  <FileText size={12} /> 엑셀 다운로드
                </button>
              </div>
            </div>
            {rows.length === 0 && (
              <Tile><div style={{ color: C.sub, fontSize: 13.5 }}>{q ? "검색 결과가 없습니다." : "등록된 근무자가 없습니다. 설정에서 근무자를 추가하세요."}</div></Tile>
            )}
            <div className="flex flex-col gap-0.5" style={{ background: C.grout }}>
              {rows.map(({ w, net, days, times, pay, blocks, otMin, shortMin, flags, coverCount, coverMin, coverPay, oneOffCount, oneOffMin, oneOffPay }) => (
                <Tile key={w.id} onClick={() => setDetail(w.id)} style={{ padding: "13px 14px" }}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5" style={{ minWidth: 0 }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span style={{ fontWeight: 800, fontSize: 15.5, color: C.text }}>{w.name}</span>
                      {w.isTeamLead && <span style={{ fontSize: 9, fontWeight: 900, color: "#7A4E07", background: C.amber, padding: "1px 4px" }}>팀장{(w.leaderSiteIds || []).length ? ` · ${w.leaderSiteIds.map((id) => sites.find((s) => s.id === id)?.name).filter(Boolean).join("·")}` : ""}</span>}
                      {records.some((r) => r.workerId === w.id && r.flatPay != null && r.oneOffStatus === "pending") && (
                        <span style={{ fontSize: 9, fontWeight: 900, color: "#fff", background: ST.pending, padding: "1px 4px", whiteSpace: "nowrap" }}>승인 대기</span>
                      )}
                      {coverCount > 0 && <span style={{ fontSize: 9, fontWeight: 900, color: "#fff", background: ST.cover, padding: "1px 4px", whiteSpace: "nowrap" }}>대신 근무 {coverCount}</span>}
                      {oneOffCount > 0 && <span style={{ fontSize: 9, fontWeight: 900, color: "#fff", background: ST.extra, padding: "1px 4px", whiteSpace: "nowrap" }}>일회성 현장 근무{oneOffCount}</span>}
                      {flags > 0 && <ShieldAlert size={13} color={ST.outside} />}
                    </div>
                    <div style={{ color: C.sub, fontSize: 11.5, marginTop: 1 }}>
                      {isShiftMode ? `${times}타임 · ${days}일` : `${days}일 근무`}
                    </div>
                  </div>
                </div>
                <div className="text-right" style={{ flexShrink: 0 }}>
                  <Num size={13} color={C.text} weight={700}>{hmc(net + (coverMin || 0) / 60 + (oneOffMin || 0) / 60)}</Num>
                  <div style={{ marginTop: 1 }}>
                    {w.fixedSalary
                      ? <Num size={17} color={C.coral} weight={900}>{money(w.fixedMonthlyPay || 0)}원</Num>
                      : <Num size={17} color={C.coral} weight={900}>{money(pay + (coverPay || 0) + (oneOffPay || 0))}원</Num>}
                  </div>
                </div>
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <div style={{ flex: 1, minWidth: 0, height: 5, background: C.line, overflow: "hidden" }}>
                  <div style={{ width: `${Math.min(100, Math.max(0, ((net || 0) / maxNet) * 100))}%`, height: "100%", background: C.aquaDeep }} />
                </div>
                {blocks > 0 && !w.fixedSalary && <span style={{ fontSize: 11.5, fontWeight: 800, color: C.blue, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>추가 {blocks}회</span>}
                {shortMin > 0 && <span style={{ fontSize: 11.5, fontWeight: 800, color: C.red, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>−{minStr(shortMin)}</span>}
              </div>
              {coverCount > 0 && (
                <div className="mt-1.5" style={{ fontSize: 11, color: C.text, fontWeight: 700, background: C.tileSoft, padding: "4px 8px" }}>
                  (위 총액 중 대신 근무 {coverCount}회 · {minStr(coverMin)} · <span style={{ color: C.coral, fontWeight: 800 }}>{money(coverPay)}원</span> 포함)
                </div>
              )}
              {oneOffCount > 0 && (
                <div className="mt-1.5" style={{ fontSize: 11, color: C.text, fontWeight: 700, background: C.tileSoft, padding: "4px 8px" }}>
                  (위 총액 중 일회성 현장 근무 {oneOffCount}회 · {minStr(oneOffMin)} · <span style={{ color: C.coral, fontWeight: 800 }}>{money(oneOffPay)}원</span> 포함)
                </div>
              )}
            </Tile>
          ))}
            </div>
          </>
        )}
        </>
        )}
      </div>

      <Modal open={coverOpen} onClose={() => setCoverOpen(false)}>
        <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>휴무자 몫 나눠서 정산</div>
        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4, lineHeight: 1.5 }}>
          {boardDate} — 휴무한 사람들 몫의 총액을, 대신 근무한 사람들끼리 인원수대로 균등하게 나눠서 각자 급여에 반영해요.
        </div>
        <div className="mt-4 flex flex-col gap-2.5">
          <Field label="현장">
            <select value={coverForm.siteId} onChange={(e) => setCoverForm((f) => ({ ...f, siteId: e.target.value }))} style={inputStyle}>
              {sites.length === 0 && <option value="">등록된 현장이 없습니다</option>}
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>

          <Field label="휴무자 선택 (누가 쉬었는지)">
            <div className="flex flex-wrap gap-1.5">
              {workers.length === 0 && <div style={{ fontSize: 12.5, color: C.sub }}>등록된 근무자가 없습니다.</div>}
              {workers.map((w) => {
                const on = coverForm.offWorkerIds.includes(w.id);
                return (
                  <button key={w.id} onClick={() => toggleOffWorker(w.id)}
                    style={{ padding: "7px 11px", fontSize: 12.5, fontWeight: 800, background: on ? C.red : C.tileSoft, color: on ? "#fff" : C.sub }}>
                    {w.name}
                  </button>
                );
              })}
            </div>
            {coverForm.offWorkerIds.length > 0 && (
              <div style={{ fontSize: 11.5, color: C.sub, marginTop: 6 }}>
                선택한 {coverForm.offWorkerIds.length}명 기준 평소 1일 급여 합계({money(suggestedTotal)}원)를 아래 총액에 자동으로 넣어드렸어요. 필요하면 직접 수정하세요.
              </div>
            )}
          </Field>

          <Field label="휴무자 몫 총액 (원)">
            <input type="number" value={coverForm.totalAmount} onChange={(e) => setCoverForm((f) => ({ ...f, totalAmount: e.target.value }))} style={inputStyle} />
          </Field>

          <div>
            <div className="flex items-center justify-between">
              <Eyebrow>대신 근무한 사람들</Eyebrow>
              <button onClick={autoFillFromConfirmed} className="flex items-center gap-1" style={{ fontSize: 11.5, fontWeight: 800, color: "#8B5CF6" }}>
                <ShieldCheck size={12} /> 근무자 확인 내역으로 자동 채우기
              </button>
            </div>
            <div className="flex flex-col gap-2 mt-2">
              {coverForm.participants.map((p, i) => {
                const validIdx = coverValidParts.findIndex((v) => v === p);
                return (
                  <div key={i} style={{ background: C.tileSoft, padding: 10 }}>
                    <div className="flex items-center gap-2">
                      <select value={p.workerId} onChange={(e) => {
                        const next = [...coverForm.participants]; next[i] = { ...p, workerId: e.target.value };
                        setCoverForm((f) => ({ ...f, participants: next }));
                      }} style={{ ...inputStyle, flex: 2, background: C.tile }}>
                        <option value="">근무자 선택</option>
                        {workers.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                      </select>
                      <div style={{ flex: 1, fontSize: 12.5, fontWeight: 800, color: C.coral, textAlign: "right" }}>
                        {p.workerId && validIdx >= 0 ? `${money(coverShares[validIdx] || 0)}원` : ""}
                      </div>
                      {coverForm.participants.length > 1 && (
                        <button onClick={() => setCoverForm((f) => ({ ...f, participants: f.participants.filter((_, idx) => idx !== i) }))}>
                          <X size={16} color={C.sub} />
                        </button>
                      )}
                    </div>
                    {p.workerId && (
                      <>
                        <label className="flex items-start gap-2 mt-2" style={{ cursor: "pointer" }}>
                          <input type="checkbox" checked={p.pure} style={{ marginTop: 2 }}
                            onChange={(e) => {
                              const next = [...coverForm.participants]; next[i] = { ...p, pure: e.target.checked };
                              setCoverForm((f) => ({ ...f, participants: next }));
                            }} />
                          <span style={{ fontSize: 11.5, color: C.sub, lineHeight: 1.5 }}>
                            이날 <b style={{ color: C.text }}>순수하게 대체근무만</b> 했어요 (본인 정규 근무는 없었음)
                            <br />
                            <b style={{ color: p.pure ? C.red : C.sub }}>
                              {p.pure ? "⚠ 체크함: 이미 출퇴근 찍힌 금액이 이 배분액으로 통째로 바뀌어요 (기존 금액은 사라져요)" : "기본값: 본인 정규 근무 금액은 그대로 두고, 이 배분액이 추가로 더해져요"}
                            </b>
                          </span>
                        </label>
                        {!p.pure && (
                          <div className="flex items-center gap-2 mt-2">
                            <span style={{ fontSize: 11, color: C.sub, flexShrink: 0 }}>가중치(초과시간 비율)</span>
                            <input type="number" step="0.1" value={p.weight ?? 1}
                              onChange={(e) => {
                                const next = [...coverForm.participants]; next[i] = { ...p, weight: e.target.value };
                                setCoverForm((f) => ({ ...f, participants: next }));
                              }} style={{ ...inputStyle, flex: 1, padding: "6px 8px", fontSize: 12 }} />
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
            <button onClick={() => setCoverForm((f) => ({ ...f, participants: [...f.participants, { workerId: "", pure: false, weight: 1 }] }))}
              className="flex items-center gap-1 mt-2" style={{ fontSize: 12, fontWeight: 800, color: C.aquaDeep }}>
              <Plus size={13} /> 사람 추가
            </button>
            <div className="flex items-center justify-between gap-2 mt-3 pt-3" style={{ borderTop: `1px solid ${C.line}` }}>
              <span style={{ fontSize: 12.5, color: C.sub, fontWeight: 700, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{coverValidParts.length}명이 균등하게 나눔 · 배분 합계</span>
              <span style={{ fontSize: 13, fontWeight: 900, color: C.text, whiteSpace: "nowrap", flexShrink: 0 }}>{money(coverShares.reduce((a, b) => a + b, 0))}원</span>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 mt-4">
          <Btn kind="ghost" full onClick={() => setCoverOpen(false)}>취소</Btn>
          <Btn full onClick={submitCover}>각자 급여에 반영하기</Btn>
        </div>
      </Modal>

      <Modal open={!!markOffFor} onClose={() => setMarkOffFor(null)}>
        {markOffFor && (
          <>
            <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>휴무로 처리하기</div>
            <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4, lineHeight: 1.5 }}>
              {boardDate} · <b style={{ color: C.text }}>{markOffFor.name}</b>님 — 미리 양도 요청을 못 했던 상황(갑작스러운 사정)이라, 관리자가 사후에 "휴무"로 정식 기록만 남겨요.
            </div>
            <div style={{ fontSize: 11.5, color: C.sub, marginTop: 8, lineHeight: 1.6, background: C.tileSoft, padding: 10 }}>
              여기선 <b>기록만</b> 남기고, 급여는 자동으로 생기지 않아요.
              대신 근무한 사람이 <b>같은 현장 정규 근무자</b>라면, 본인이 평소보다 늦게 퇴근 버튼을 누르면 늘어난 시간만큼 기존 "연장근무"로 자동 계산돼요.
              완전히 다른 사람이 왔거나 별도 금액을 주고 싶으면, 근무자 캘린더의 "일회성 근무 추가"를 따로 써주세요.
            </div>
            <div className="mt-4">
              <Eyebrow>휴무 사유 (선택)</Eyebrow>
              <textarea value={markOffReason} onChange={(e) => setMarkOffReason(e.target.value)}
                placeholder="예: 몸살로 인한 갑작스러운 결근" rows={2} className="mt-1.5" style={{ ...inputStyle, resize: "none" }} />
            </div>
            <div className="mt-4">
              <Eyebrow>대신 근무한 사람 (기록용 · 있으면 추가, 없으면 비워두세요)</Eyebrow>
              <div className="flex flex-col gap-2 mt-2">
                {markOffSubs.map((subId, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <select value={subId} onChange={(e) => {
                      const next = [...markOffSubs]; next[i] = e.target.value;
                      setMarkOffSubs(next);
                    }} style={{ ...inputStyle, flex: 1 }}>
                      <option value="">선택 안 함</option>
                      {workers.filter((w) => w.id !== markOffFor.id).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                    </select>
                    {markOffSubs.length > 1 && (
                      <button onClick={() => setMarkOffSubs(markOffSubs.filter((_, idx) => idx !== i))}>
                        <X size={16} color={C.sub} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <button onClick={() => setMarkOffSubs([...markOffSubs, ""])}
                className="flex items-center gap-1 mt-2" style={{ fontSize: 12, fontWeight: 800, color: C.aquaDeep }}>
                <Plus size={13} /> 대신 근무한 사람 추가
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-4">
              <Btn kind="ghost" full onClick={() => setMarkOffFor(null)}>취소</Btn>
              <Btn full onClick={submitMarkOff}>휴무 처리하기</Btn>
            </div>
          </>
        )}
      </Modal>

      {/* 출근현황판 - 상태별 여러 명 목록 팝업 */}
      <Modal open={!!statusListPopup} onClose={() => setStatusListPopup(null)}>
        {statusListPopup && (
          <>
            <div className="flex items-center gap-2">
              <div style={{ width: 10, height: 10, borderRadius: 999, background: statusListPopup.color }} />
              <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>{statusListPopup.label} ({statusListPopup.rows.length}명)</div>
            </div>
            <div className="flex flex-col gap-1.5 mt-4">
              {statusListPopup.rows.map(({ w, siteNames }) => (
                <button key={w.id} onClick={() => { setStatusListPopup(null); setDetail(w.id); }}
                  className="flex items-center justify-between pressable" style={{ background: C.tileSoft, padding: "12px 14px" }}>
                  <div style={{ minWidth: 0, textAlign: "left" }}>
                    <div style={{ fontSize: 14.5, fontWeight: 800, color: C.text }}>{w.name}</div>
                    {siteNames && siteNames.length > 0 && <div style={{ fontSize: 11.5, color: C.sub, marginTop: 2 }}>{siteNames.join(", ")}</div>}
                  </div>
                  <ChevronRight size={16} color={C.sub} style={{ flexShrink: 0 }} />
                </button>
              ))}
            </div>
          </>
        )}
      </Modal>

      {detail && (
        <WorkerDetail data={data} update={update} saveConfirmed={saveConfirmed} canBadge={(data.workers.find((w) => w.id === detail)?.name || "").trim() === "관리자"} workerId={detail} mode={mode} anchor={anchor}
          onClose={() => setDetail(null)} setToast={setToast}
          onPayslip={() => setSlip({ workerId: detail, ym: dKey(s).slice(0, 7) })} />
      )}
      {slip && <PayslipView key={`${slip.workerId}:${slip.ym}`} data={data} update={update} {...slip} onClose={() => setSlip(null)} setToast={setToast} />}
      {book && <PayrollBook key={book} data={data} ym={book} onClose={() => setBook(null)} setToast={setToast}
        onOpenSlip={(wid) => { setBook(null); setSlip({ workerId: wid, ym: book }); }} />}
    </div>
  );
}

/* ─────────────────────────  개인 상세  ───────────────────────── */
function WorkerDetail({ data, update, saveConfirmed, canBadge, workerId, mode, anchor, onClose, setToast, onPayslip }) {
  useBackClose(true, onClose);
  const { records, settings } = data;
  const worker = data.workers.find((w) => w.id === workerId);
  const [edit, setEdit] = useState(null);
  const [calOpen, setCalOpen] = useState(false);
  const [s, e] = rangeOf(mode, anchor);
  const sk = dKey(s), ek = dKey(e);

  const recs = useMemo(
    () => records.filter((r) => r.workerId === workerId && r.date >= sk && r.date <= ek)
      .sort((a, b) => b.date.localeCompare(a.date) || b.clockIn.localeCompare(a.clockIn)),
    [records, workerId, sk, ek]
  );
  const agg = aggregate(recs, worker, settings);
  const [wdStatDetail, setWdStatDetail] = useState(null); // "cover" | "oneOff"
  // 근무자가 아직 "대신근무만/본인근무+대신근무 혼합"을 확인 안 한 대신근무 기록 — 관리자가 여기서 직접 확정 가능
  const pendingCoverConfirms = useMemo(() => {
    // flatPay(관리자가 결근자 몫 나누기 등으로 이미 고정 금액을 확정해준 방식)는 애초에 시간 기반으로
    // "본인몫/초과분"을 나눌 필요가 없는 레코드라 이 확인 대상에서 제외함 — 포함시키면, 실제 근무시간이
    // 짧은 더미 시간(고정금액 등록용)이 "본인 몫"으로 잘못 흡수되어 확정된 금액이 통째로 사라질 수 있음.
    return recs.filter((r) => (r.isExtra || !!r.coverForName) && r.clockOut && !r.capBase && r.flatPay == null).map((r) => {
      const t = r.transferId ? (data.transfers || []).find((x) => x.id === r.transferId) : null;
      return { r, t };
    }).filter(({ t }) => !t || !t.coverType); // 이미 "순수 대신근무"로 확정된 건 굳이 다시 안 물어봄
  }, [recs, data.transfers]);
  const answerCoverConfirmAdmin = (r, t, mixed) => {
    update((d) => ({
      ...d,
      records: mixed ? d.records.map((x) => (x.id === r.id ? { ...x, capBase: true } : x)) : d.records,
      transfers: t ? (d.transfers || []).map((x) => (x.id === t.id ? { ...x, coverType: mixed ? "mixed" : "pure", confirmedAt: new Date().toISOString() } : x)) : d.transfers,
    }));
    setToast("확정했어요");
  };
  const dayList = Object.entries(agg.byDate).sort((a, b) => a[0].localeCompare(b[0]));
  const maxDay = Math.max(agg.sh, ...dayList.map((d) => d[1].net), 1);
  const offDays = (data.transfers || [])
    .filter((t) => t.fromWorkerId === workerId && t.status === "approved" && t.date >= sk && t.date <= ek)
    .sort((a, b) => a.date.localeCompare(b.date));

  // 고정 수당(팀장수당·주유수당 등)은 "월" 단위 개념이라 월별 조회일 때만 반영
  const allowances = mode === "month" ? (worker?.allowances || []).filter((a) => Number(a.amount) > 0) : [];
  const allowanceTotal = allowances.reduce((sum, a) => sum + Number(a.amount || 0), 0);
  const isFixed = !!worker?.fixedSalary;
  // 정규직(월급 고정)은 "월" 단위로 정해진 금액이라, 일/주 단위 조회에서는 지급액을 굳이 쪼개서 보여주지 않음
  // (그 기간의 근무 시간 자체는 그대로 보여줌 — 얼마나 일했는지 확인 용도).
  const totalPay = isFixed
    ? (mode === "month" ? Number(worker.fixedMonthlyPay || 0) + (agg.coverPay || 0) + (agg.oneOffPay || 0) + allowanceTotal : null)
    : agg.pay + (agg.coverPay || 0) + (agg.oneOffPay || 0) + allowanceTotal;

  const [exportBusy, setExportBusy] = useState(false);
  // 한 기록의 "실제 지급액"(본인근무+대신근무 혼합이면 합산값)을 정확히 계산 — CSV/PDF 다운로드에서
  // p.pay(calcPay 기본값, 혼합이면 본인 몫만)를 그대로 쓰면 대신근무 몫이 빠지므로 반드시 이걸 써야 함.
  const recordActualPay2 = (r, p) => {
    if (p.open) return 0;
    if (p.pending) return 0;
    if (r.capBase && r.flatPay == null && settings.payMode === "shift") {
      const rpc = resolvePay(worker, r.siteId, settings);
      const ownHoursC = rpc.shiftHours;
      const extraHoursC = Math.max(0, p.net - ownHoursC);
      const ownNetC = Math.min(p.net, ownHoursC);
      const hMultC = p.holiday ? (settings.holidayMultiplier || 1.5) : 1;
      const ownPayC = Math.round(ownNetC / rpc.shiftHours) * rpc.shiftPay * hMultC;
      const extraPayC = Math.round(extraHoursC / settings.shiftHours) * settings.shiftPay * hMultC;
      return ownPayC + extraPayC;
    }
    if ((r.isExtra || r.coverForName) && r.flatPay == null && settings.payMode === "shift") {
      // 순수 대신근무(혼합 확인 전 포함)는 otThreshold 기반 calcPay.pay가 아니라
      // "세션 전체 ÷ 표준 1타임" 반올림 타임 수 × 표준단가로 계산(위 aggregate()와 동일 원칙)
      const hMultU = p.holiday ? (settings.holidayMultiplier || 1.5) : 1;
      return Math.round(p.net / settings.shiftHours) * settings.shiftPay * hMultU;
    }
    return p.pay;
  };
  const downloadWorkerCsv = () => {
    const head = agg.shift
      ? "이름,날짜,요일,현장,출근,퇴근,근무(분),추가,금액"
      : "이름,날짜,요일,현장,출근,퇴근,근무시간,금액";
    const lines = recs.map((r) => {
      const p = calcPay(r, worker, settings);
      const d = parseKey(r.date);
      const common = [worker.name, r.date, WD[d.getDay()], r.site || "", tstr(r.clockIn), r.clockOut ? tstr(r.clockOut) : ""];
      return agg.shift
        ? [...common, Math.round(p.net * 60), p.blocks || 0, Math.round(recordActualPay2(r, p))].join(",")
        : [...common, (p.net || 0).toFixed(2), Math.round(recordActualPay2(r, p))].join(",");
    });
    const csvText = "\uFEFF" + [head, ...lines].join("\n");
    const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `${worker.name}_${labelOf(mode, anchor).replace(/\s/g, "")}.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setToast("엑셀 파일을 다운로드했습니다");
  };
  const downloadWorkerPdf = async () => {
    setExportBusy(true);
    try {
      const rowsHtml = recs.map((r) => {
        const p = calcPay(r, worker, settings);
        const d = parseKey(r.date);
        return `<tr>
          <td style="padding:7px 6px; border-bottom:1px solid #E5E1DA;">${r.date.slice(5)}(${WD[d.getDay()]})</td>
          <td style="padding:7px 6px; border-bottom:1px solid #E5E1DA;">${r.site || ""}</td>
          <td style="padding:7px 6px; border-bottom:1px solid #E5E1DA; text-align:right;">${tstr(r.clockIn)}–${r.clockOut ? tstr(r.clockOut) : "—"}</td>
          <td style="padding:7px 6px; border-bottom:1px solid #E5E1DA; text-align:right;">${p.open ? "—" : hmc(p.net)}</td>
          <td style="padding:7px 6px; border-bottom:1px solid #E5E1DA; text-align:right; font-weight:900; color:#D8503F;">${p.open ? "—" : `${money(recordActualPay2(r, p))}원`}</td>
        </tr>`;
      }).join("");
      const html = `
        <div style="font-family:'Noto Sans CJK KR','Noto Sans KR',sans-serif; padding:40px; color:#1D232A;">
          <div style="font-size:22px; font-weight:900;">${worker.name} · ${labelOf(mode, anchor)} 근무 기록</div>
          <div style="font-size:12px; color:#71767D; margin-top:4px;">발행일 ${dKey(new Date())}</div>
          <div style="display:flex; gap:24px; margin-top:16px; font-size:13px;">
            <div>총 근무시간 <b>${hmc(agg.net + (agg.coverMin || 0) / 60 + (agg.oneOffMin || 0) / 60)}</b></div>
            <div>지급 합계 <b style="color:#D8503F;">${money(totalPay)}원</b></div>
          </div>
          ${allowances.length > 0 ? `
          <div style="margin-top:8px; font-size:12.5px; color:#71767D;">
            ${allowances.map((a) => `${a.label} +${money(a.amount)}원`).join(" · ")}
          </div>` : ""}
          <table style="width:100%; border-collapse:collapse; margin-top:16px; font-size:12.5px;">
            <thead><tr style="border-bottom:2px solid #1D232A;">
              <th style="padding:7px 6px; text-align:left;">날짜</th>
              <th style="padding:7px 6px; text-align:left;">현장</th>
              <th style="padding:7px 6px; text-align:right;">출퇴근</th>
              <th style="padding:7px 6px; text-align:right;">근무</th>
              <th style="padding:7px 6px; text-align:right;">금액</th>
            </tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>`;
      await downloadHtmlAsPdf(html, `${worker.name}_${labelOf(mode, anchor).replace(/\s/g, "")}.pdf`);
      setToast("PDF를 다운로드했습니다");
    } catch (e) {
      setToast("PDF 생성에 실패했어요");
    } finally {
      setExportBusy(false);
    }
  };

  const addManual = () => setEdit({
    id: null, workerId, date: dKey(new Date()),
    siteId: worker.siteId || data.sites[0]?.id || "", inT: "09:00", outT: "18:00", breakMinutes: "", note: "", isFlat: false, siteName: "", flatPay: "", manual: true,
    isExtra: false, coverForName: "", capBase: false,
  });
  const openEdit = (r) => setEdit({
    id: r.id, workerId, date: r.date, siteId: r.siteId || "",
    inT: tstr(r.clockIn), outT: r.clockOut ? tstr(r.clockOut) : "",
    breakMinutes: r.breakMinutes == null ? "" : String(r.breakMinutes), note: r.note || "",
    isFlat: r.flatPay != null, siteName: r.site || "", flatPay: r.flatPay != null ? String(r.flatPay) : "",
    manual: !!r.manual,
    isExtra: !!r.isExtra || !!r.coverForName, coverForName: r.coverForName || "", capBase: !!r.capBase, // '대신 근무' 뱃지(대상자 이름 없이도 켤 수 있음)
  });
  const [editBusy, setEditBusy] = useState(false);
  const saveEdit = async () => {
    if (edit.isFlat && String(edit.flatPay ?? "").trim() !== "" && !(Number(edit.flatPay) >= 0)) { setToast("금액은 숫자로 입력해 주세요"); return; }
    setEditBusy(true);
    const mk = (t) => { if (!t) return null; const [h, m] = t.split(":").map(Number); const d = parseKey(edit.date); d.setHours(h, m, 0, 0); return d.toISOString(); };
    const site = data.sites.find((x) => x.id === edit.siteId);
    const newId = edit.id || uid(); // 저장 재시도 시에도 같은 id를 쓰도록 미리 한 번만 생성
    // '대신 근무' 뱃지를 끄면 대상자·혼합 확정도 함께 지움 / 켜면 대상자 이름은 선택 사항
    const coverFields = {
      isExtra: !!edit.isExtra,
      coverForName: edit.isExtra ? (edit.coverForName.trim() || null) : null,
      capBase: edit.isExtra ? !!edit.capBase : false,
      editedByAdminAt: new Date().toISOString(),
    };
    const ok = await saveConfirmed((d) => {
      // 금액을 직접 입력해도 목록에서 고른 현장은 유지함(목록에 없을 때만 직접 쓴 이름 사용)
      const base = edit.isFlat ? {
        workerId, date: edit.date,
        ...(edit.siteId ? { site: site?.name || "현장 미지정", siteId: site?.id || null } : { site: edit.siteName.trim() || "현장 미지정", siteId: null }),
        clockIn: mk(edit.inT), clockOut: mk(edit.outT),
        flatPay: Number(edit.flatPay) || 0, note: edit.note, ...coverFields,
      } : {
        workerId, date: edit.date, site: site?.name || "현장 미지정", siteId: site?.id || null,
        clockIn: mk(edit.inT), clockOut: mk(edit.outT),
        flatPay: null, // 시간 기준 자동 계산으로 되돌리면 예전에 직접 넣은 금액을 지움
        breakMinutes: edit.breakMinutes === "" ? null : Number(edit.breakMinutes), note: edit.note, ...coverFields,
      };
      return {
        ...d,
        records: edit.id
          ? d.records.map((r) => (r.id === edit.id ? { ...r, ...base, manual: !!edit.manual } : r))
          : [...d.records, { id: newId, ...base, inLoc: null, outLoc: null, inDist: null, outDist: null, outFlag: false, manual: !!edit.manual }],
      };
    });
    setEditBusy(false);
    if (!ok) return; // 저장 실패 시 입력창을 그대로 열어둬서 다시 시도할 수 있게 함
    setEdit(null); setToast("기록을 저장했습니다");
  };
  const removeRec = async () => {
    setEditBusy(true);
    const targetId = edit.id;
    const ok = await saveConfirmed((d) => ({ ...d, records: d.records.filter((r) => r.id !== targetId) }));
    setEditBusy(false);
    if (!ok) return;
    setEdit(null); setToast("기록을 삭제했습니다");
  };

  const scrollRef = useRef(null);
  useScrollTop(scrollRef, [workerId, mode, anchor]);

  return (
    <div ref={scrollRef} className="absolute inset-0 z-40 overflow-y-auto" style={{ background: C.bg }}>
      <div className="sticky top-0" style={{ background: C.bg, borderBottom: `1px solid ${C.lineDark}` }}>
        <div className="flex items-center gap-3 px-4 pt-3.5 pb-2">
          <button onClick={onClose} style={{ flexShrink: 0 }}><ArrowLeft size={20} color={C.onDark} /></button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span style={{ color: C.onDark, fontSize: 18, fontWeight: 900, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{worker.name}</span>
              {worker.isTeamLead && <span style={{ fontSize: 9.5, fontWeight: 900, color: "#7A4E07", background: C.amber, padding: "1px 5px", whiteSpace: "nowrap", flexShrink: 0 }}>팀장{(worker.leaderSiteIds || []).length ? ` · ${worker.leaderSiteIds.map((id) => data.sites.find((s) => s.id === id)?.name).filter(Boolean).join("·")}` : ""}</span>}
            </div>
            <div style={{ color: C.onDarkSub, fontSize: 11.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {labelOf(mode, anchor)} · {worker.fixedSalary ? fixedSalaryLine(worker) : agg.shift ? `1타임 ${agg.sh}시간 / ${money(worker.shiftPay ?? settings.shiftPay)}원` : `시급 ${money(agg.wage)}원 · 1일 ${agg.std}시간`}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 px-4 pb-3" style={{ overflowX: "auto" }}>
          <button onClick={() => setCalOpen(true)} className="flex items-center justify-center" title="출퇴근 캘린더"
            style={{ border: `1px solid ${C.lineDark}`, color: C.aqua, width: 38, height: 36, flexShrink: 0 }}>
            <CalendarDays size={16} />
          </button>
          <button onClick={addManual} className="flex items-center justify-center" title="기록 직접 추가"
            style={{ border: `1px solid ${C.lineDark}`, color: C.aqua, width: 38, height: 36, flexShrink: 0 }}>
            <Plus size={16} />
          </button>
          <button onClick={downloadWorkerCsv} className="flex items-center justify-center" title="엑셀 다운로드"
            style={{ border: `1px solid ${C.lineDark}`, color: C.onDarkSub, width: 38, height: 36, flexShrink: 0 }}>
            <FileText size={15} />
          </button>
          <button onClick={downloadWorkerPdf} disabled={exportBusy} className="flex items-center justify-center" title="PDF 다운로드"
            style={{ border: `1px solid ${C.lineDark}`, color: C.onDarkSub, width: 38, height: 36, flexShrink: 0, opacity: exportBusy ? 0.5 : 1 }}>
            <Printer size={15} />
          </button>
          <button onClick={onPayslip} className="flex items-center gap-1 px-2.5 py-2"
            style={{ background: C.aquaDeep, color: "#fff", fontSize: 12, fontWeight: 800, height: 36, flexShrink: 0 }}>
            <Receipt size={13} /> 정산서
          </button>
        </div>
      </div>

      <div className="p-4">
        <div className="grid grid-cols-2 gap-0.5" style={{ background: C.grout }}>
          <Tile style={{ padding: 15, minWidth: 0 }}>
            <Eyebrow>{isFixed ? "총 근무일수" : agg.shift ? "총 타임 수" : "총 근무시간"}</Eyebrow>
            <div className="mt-1.5" style={{ whiteSpace: "nowrap" }}><Num size={18}>{isFixed ? agg.days : agg.shift ? agg.times + agg.blocks : hmc(agg.net)}{(isFixed || agg.shift) && <span style={{ fontSize: 14 }}>{isFixed ? "일" : "회"}</span>}</Num></div>
            <div style={{ color: C.sub, fontSize: 11.5, marginTop: 2 }}>
              {isFixed ? hmc(agg.net) + " 근무" : agg.shift ? (agg.blocks > 0 ? `기본 ${agg.times}회 + 추가인정 ${agg.blocks}회` : `${agg.days}일 출근`) : hm(agg.net)}
            </div>
          </Tile>
          <Tile style={{ padding: 15, minWidth: 0 }}>
            <Eyebrow>{isFixed || agg.shift ? "실제 근무시간" : "총 근무일수"}</Eyebrow>
            <div className="mt-1.5" style={{ whiteSpace: "nowrap" }}><Num size={18}>{isFixed || agg.shift ? hmc(agg.net) : agg.days}{!(isFixed || agg.shift) && <span style={{ fontSize: 14 }}>일</span>}</Num></div>
            <div style={{ color: C.sub, fontSize: 11.5, marginTop: 2 }}>
              {isFixed ? (agg.days ? `1일 평균 ${minStr((agg.net / agg.days) * 60)}` : "기록 없음") : (agg.times + agg.blocks) ? `1타임 평균 ${minStr((agg.net / (agg.times + agg.blocks)) * 60)}` : "기록 없음"}
            </div>
          </Tile>
          <Tile soft style={{ padding: 15, minWidth: 0 }}>
            <Eyebrow>{isFixed ? "추가근무" : agg.shift ? `추가 인정 ${agg.blocks}회 (총 타임 수에 포함됨)` : "추가근무"}</Eyebrow>
            <div className="mt-1.5" style={{ whiteSpace: "nowrap" }}><Num size={16} weight={800} color={C.blue}>+{minStr(agg.otMin)}</Num></div>
            {agg.shift && !isFixed && <div style={{ color: C.sub, fontSize: 11, marginTop: 3, whiteSpace: "nowrap" }}>{money(agg.otPay)}원</div>}
          </Tile>
          <Tile soft style={{ padding: 15, minWidth: 0 }}>
            <Eyebrow>부족시간 누계</Eyebrow>
            <div className="mt-1.5" style={{ whiteSpace: "nowrap" }}><Num size={16} weight={800} color={agg.shortMin > 0 ? C.red : C.sub}>−{minStr(agg.shortMin)}</Num></div>
            {agg.shift && <div style={{ color: C.sub, fontSize: 11, marginTop: 3 }}>지급액에 반영 안 함</div>}
          </Tile>
        </div>

        {/* 기본 지급 (타임제 지급액 또는 정규직 기본급+식대 등) */}
        {isFixed ? (
          (worker.fixedSalaryItems && worker.fixedSalaryItems.length > 0 ? worker.fixedSalaryItems : [{ id: "base", label: "기본급", amount: worker.fixedMonthlyPay || 0 }]).map((it) => (
            <div key={it.id} className="mt-0.5" style={{ background: C.tile, padding: "12px 13px", borderRadius: RADIUS_SM, boxShadow: SHADOW_SM }}>
              <div className="flex items-center justify-between gap-2" style={{ minWidth: 0 }}>
                <Eyebrow>{it.label}{mode !== "month" ? " (월 단위로만 지급)" : ""}</Eyebrow>
                <span style={{ fontSize: 14, fontWeight: 900, color: C.coral, whiteSpace: "nowrap", flexShrink: 0 }}>{mode === "month" ? `${money(it.amount)}원` : "—"}</span>
              </div>
            </div>
          ))
        ) : (
          <div className="mt-0.5" style={{ background: C.tile, padding: "12px 13px", borderRadius: RADIUS_SM, boxShadow: SHADOW_SM }}>
            <div className="flex items-center justify-between gap-2" style={{ minWidth: 0 }}>
              <Eyebrow>{agg.shift ? "타임제 지급액" : "시급제 지급액"}</Eyebrow>
              <span style={{ fontSize: 14, fontWeight: 900, color: C.coral, whiteSpace: "nowrap", flexShrink: 0 }}>{money(agg.pay)}원</span>
            </div>
            <div style={{ fontSize: 11, color: C.sub, marginTop: 3 }}>
              {agg.shift
                ? `타임 ${agg.times}회 × ${money(worker.shiftPay ?? settings.shiftPay)}원${agg.blocks ? ` + 추가 ${agg.blocks}회 × ${money(settings.otPay)}원` : ""}`
                : `${agg.net.toFixed(2)}시간 × ${money(agg.wage)}원${settings.otPremium && agg.ot > 0.01 ? " (연장 1.5배 포함)" : ""}`}
            </div>
          </div>
        )}

        {agg.coverCount > 0 && (
          <button onClick={() => setWdStatDetail("cover")} className="pressable w-full text-left mt-0.5">
            <div style={{ background: C.tile, padding: "12px 13px", borderRadius: RADIUS_SM, boxShadow: SHADOW_SM }}>
              <div className="flex items-center justify-between">
                <Eyebrow>대신 근무 (상세 보기)</Eyebrow>
                <ChevronRight size={14} color={C.sub} />
              </div>
              <div className="flex items-center justify-between gap-2 mt-1" style={{ minWidth: 0 }}>
                <Num size={13} color={C.text} weight={700}>{agg.coverCount}회 · {minStr(agg.coverMin)}</Num>
                <span style={{ fontSize: 16, fontWeight: 900, color: C.coral, whiteSpace: "nowrap", flexShrink: 0 }}>{money(agg.coverPay)}원</span>
              </div>
            </div>
          </button>
        )}
        {pendingCoverConfirms.length > 0 && (
          <div className="mt-2" style={{ background: "#FFFBEB", border: "1px solid #FDE68A", padding: 13, borderRadius: RADIUS_SM }}>
            <div style={{ fontSize: 12.5, fontWeight: 800, color: "#92400E" }}>⚠ 근무 유형 확인이 필요한 대신근무 {pendingCoverConfirms.length}건</div>
            <div style={{ fontSize: 11, color: "#92400E", marginTop: 3, marginBottom: 8, lineHeight: 1.5 }}>
              근무자가 아직 확인 전이에요. 관리자가 직접 확정하면 위 대신근무 금액에 바로 반영돼요.
            </div>
            <div className="flex flex-col gap-2">
              {pendingCoverConfirms.map(({ r, t }) => (
                <div key={r.id} style={{ background: "#fff", padding: 10, borderRadius: RADIUS_SM }}>
                  <div style={{ fontSize: 12.5, fontWeight: 800, color: C.text }}>{r.date} · {tstr(r.clockIn)}–{tstr(r.clockOut)}</div>
                  <div style={{ fontSize: 11, color: C.sub, marginTop: 2, marginBottom: 6 }}>{r.site || "현장 미지정"}{r.coverForName ? ` · ${r.coverForName}님 대신` : ""}</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button onClick={() => answerCoverConfirmAdmin(r, t, false)} className="pressable" style={{ fontSize: 11.5, fontWeight: 800, color: C.text, background: C.tileSoft, padding: "7px 0", borderRadius: RADIUS_SM }}>대신근무만 했어요</button>
                    <button onClick={() => answerCoverConfirmAdmin(r, t, true)} className="pressable" style={{ fontSize: 11.5, fontWeight: 800, color: "#fff", background: C.blue, padding: "7px 0", borderRadius: RADIUS_SM }}>본인근무+대신근무</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        {agg.oneOffCount > 0 && (
          <button onClick={() => setWdStatDetail("oneOff")} className="pressable w-full text-left mt-0.5">
            <div style={{ background: C.tile, padding: "12px 13px", borderRadius: RADIUS_SM, boxShadow: SHADOW_SM }}>
              <div className="flex items-center justify-between">
                <Eyebrow>일회성 현장 근무 (상세 보기)</Eyebrow>
                <ChevronRight size={14} color={C.sub} />
              </div>
              <div className="flex items-center justify-between gap-2 mt-1" style={{ minWidth: 0 }}>
                <Num size={13} color={C.text} weight={700}>{agg.oneOffCount}회 · {minStr(agg.oneOffMin)}</Num>
                <span style={{ fontSize: 16, fontWeight: 900, color: C.coral, whiteSpace: "nowrap", flexShrink: 0 }}>{money(agg.oneOffPay)}원</span>
              </div>
            </div>
          </button>
        )}

        <Modal open={!!wdStatDetail} onClose={() => setWdStatDetail(null)}>
          <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>{wdStatDetail === "cover" ? "대신 근무 상세" : "일회성 현장 근무 상세"}</div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 3, marginBottom: 12 }}>{labelOf(mode, anchor)} 기준 · {worker.name}</div>
          <div className="flex flex-col gap-2" style={{ maxHeight: 420, overflowY: "auto" }}>
            {recs.filter((r) => wdStatDetail === "cover" ? (r.isExtra || !!r.coverForName) : (!r.isExtra && !r.coverForName && r.flatPay != null))
              .sort((a, b) => b.date.localeCompare(a.date)).map((r) => {
                const q = calcPay(r, worker, settings);
                let displayNet = q.net, displayPay = q.pay;
                if (wdStatDetail === "cover" && !q.open && r.capBase && r.flatPay == null) {
                  // "기본근무+대체근무 혼합"으로 확정된 기록만 분리 계산 — 대신근무 몫(초과분)만 보여줌
                  const rpx = resolvePay(worker, r.siteId, settings);
                  const ownHoursX = agg.shift ? rpx.shiftHours : agg.std;
                  const extraHoursX = Math.max(0, q.net - ownHoursX);
                  const hMultX = q.holiday ? (settings.holidayMultiplier || 1.5) : 1;
                  displayNet = extraHoursX;
                  displayPay = agg.shift
                    ? Math.round(extraHoursX / settings.shiftHours) * settings.shiftPay * hMultX
                    : extraHoursX * rpx.wage * hMultX;
                } else if (wdStatDetail === "cover" && !q.open && !r.capBase && r.flatPay == null && agg.shift) {
                  // 확정 전 · 순수 대신근무는 세션 전체가 대신근무 — otThreshold 기반 q.pay가 아니라
                  // "세션 전체 ÷ 표준 1타임" 반올림 타임 수 × 표준단가로 계산(위 aggregate()와 동일 원칙)
                  const hMultU = q.holiday ? (settings.holidayMultiplier || 1.5) : 1;
                  displayPay = Math.round(q.net / settings.shiftHours) * settings.shiftPay * hMultU;
                }
                return (
                  <div key={r.id} style={{ background: C.tileSoft, padding: 10 }}>
                    <div className="flex items-center justify-between">
                      <span style={{ fontSize: 13, fontWeight: 800, color: C.text }}>{r.date}{!q.open && ` · ${hmc(displayNet)}`}</span>
                      <span style={{ fontSize: 14, fontWeight: 900, color: q.pending ? "#8B5CF6" : C.coral }}>
                        {q.open ? "진행중" : q.pending ? "승인 대기" : `${money(displayPay)}원`}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: C.sub, marginTop: 2 }}>{r.site || "현장 미지정"}{r.coverForName ? ` · ${r.coverForName}님 대신` : ""}</div>
                    {q.pending && <div style={{ fontSize: 11, color: "#8B5CF6", marginTop: 2 }}>관리자 승인 전이라 아직 지급액에 반영 안 됐어요. 원래 {money(r.flatPay)}원으로 등록돼 있어요.</div>}
                  </div>
                );
              })}
          </div>
        </Modal>

        {/* 고정 수당(팀장수당·주유수당 등) — 각각 개별 카드로, 월 단위 조회일 때만 */}
        {mode === "month" && !isFixed && allowances.map((a) => (
          <div key={a.id} className="mt-0.5" style={{ background: C.tile, padding: "12px 13px", borderRadius: RADIUS_SM, boxShadow: SHADOW_SM }}>
            <div className="flex items-center justify-between gap-2" style={{ minWidth: 0 }}>
              <Eyebrow>{a.label}</Eyebrow>
              <span style={{ fontSize: 14, fontWeight: 900, color: C.coral, whiteSpace: "nowrap", flexShrink: 0 }}>{money(a.amount)}원</span>
            </div>
          </div>
        ))}
        {mode !== "month" && (worker?.allowances || []).some((a) => Number(a.amount) > 0) && (
          <div style={{ fontSize: 11.5, color: C.sub, marginTop: 6, marginBottom: 2, lineHeight: 1.5 }}>
            이 근무자는 고정 수당이 등록돼 있어요. 월별 보기로 전환하면 여기에 함께 표시·계산돼요.
          </div>
        )}

        {/* 지급해야 할 금액 — 위의 모든 항목을 합친 순수 총액 */}
        {isFixed && mode !== "month" ? (
          (agg.coverCount > 0 || agg.oneOffCount > 0) && (
            <div className="mt-2" style={{ background: C.tile, padding: 14, borderRadius: RADIUS, boxShadow: SHADOW_SM }}>
              <Eyebrow>정규직은 월급이 고정이라, 이 기간의 금액은 따로 안 나뉘어요</Eyebrow>
              <div className="mt-1.5" style={{ fontSize: 13, color: C.sub }}>대신근무·일회성 근무로 추가된 금액만 위에 별도로 계산돼요. 전체 지급액은 "월" 단위로 조회해 주세요.</div>
            </div>
          )
        ) : (
        <div className="mt-2" style={{
          background: `linear-gradient(155deg, ${C.coral} 0%, #E85A4D 100%)`,
          padding: 18, borderRadius: RADIUS, boxShadow: `0 8px 20px ${C.coral}4D, 0 2px 6px rgba(0,0,0,0.15)`,
        }}>
          <div style={{ color: "rgba(255,255,255,0.75)", fontSize: 10.5, letterSpacing: "0.14em", fontWeight: 700 }}>지급해야 할 금액 (위 항목 전부 합산)</div>
          <div className="mt-1.5" style={{ overflowWrap: "break-word", wordBreak: "break-all" }}><Num size={26} color="#fff" weight={900}>{money(totalPay)}<span style={{ fontSize: 15 }}> 원</span></Num></div>
        </div>
        )}

        {dayList.length > 1 && (
          <div className="mt-4" style={{ border: `1px solid ${C.lineDark}`, padding: 13 }}>
            <Eyebrow dark>{isFixed ? `일자별 근무시간` : agg.shift ? `일자별 근무시간 · 타임당 ${agg.sh}시간 기준` : `일자별 근무시간 · 기준선 ${agg.std}시간`}</Eyebrow>
            {isFixed ? (() => {
              // 정규직은 매일 거의 같은 시간을 일해서, 보통 막대그래프로는 전부 비슷비슷해 눈에 안 들어옴.
              // 그래서 "기준시간과의 차이(분)"만 위(초과)/아래(부족)로 튀어나오게 그리고,
              // 색·기준선·숫자를 전부 화면에 직접 써서, 해석 없이 바로 읽히게 만듦.
              const diffs = dayList.map(([d, v]) => [d, Math.round((v.net - agg.std) * 60)]);
              const maxAbs = Math.max(10, ...diffs.map(([, m]) => Math.abs(m)));
              return (
                <div className="mt-2.5">
                  <div className="flex items-center flex-wrap gap-x-3 gap-y-1" style={{ fontSize: 10, color: C.onDarkSub }}>
                    <span className="flex items-center gap-1"><span style={{ width: 8, height: 8, borderRadius: 2, background: C.blue, display: "inline-block" }} />기준보다 더 근무</span>
                    <span className="flex items-center gap-1"><span style={{ width: 8, height: 8, borderRadius: 2, background: C.red, display: "inline-block" }} />기준보다 덜 근무</span>
                  </div>
                  <div style={{ fontSize: 10, color: C.onDarkSub, marginTop: 3 }}>
                    가운데 선 = 계약 기준 (1일 {agg.std.toFixed(1)}시간) · 선 위는 초과, 선 아래는 부족
                  </div>
                  <div style={{ overflowX: "auto" }}>
                    <div className="flex items-stretch gap-1" style={{ height: 108, minWidth: diffs.length * 32 }}>
                      {diffs.map(([d, m]) => (
                        <div key={d} className="flex flex-col items-center" style={{ flex: 1, height: "100%", minWidth: 30 }}>
                          <div style={{ height: 20, display: "flex", alignItems: "flex-end", overflow: "visible" }}>
                            {m > 0 ? <span style={{ fontSize: 8.5, fontWeight: 900, color: C.blue, whiteSpace: "nowrap" }}>+{minStr(m)}</span>
                              : m === 0 ? <span style={{ fontSize: 8.5, fontWeight: 700, color: C.onDarkSub, whiteSpace: "nowrap" }}>정확</span> : null}
                          </div>
                          <div style={{ flex: 1, position: "relative", width: "100%" }}>
                            <div style={{ position: "absolute", top: "50%", left: 0, right: 0, height: 1, background: "rgba(255,255,255,0.3)" }} />
                            {m >= 0 ? (
                              <div style={{ position: "absolute", bottom: "50%", left: "18%", right: "18%", height: `${Math.min(24, (m / maxAbs) * 24)}px`, background: C.blue, minHeight: m > 0 ? 2 : 0, borderRadius: "2px 2px 0 0" }} />
                            ) : (
                              <div style={{ position: "absolute", top: "50%", left: "18%", right: "18%", height: `${Math.min(24, (-m / maxAbs) * 24)}px`, background: C.red, borderRadius: "0 0 2px 2px" }} />
                            )}
                          </div>
                          <div style={{ height: 20, display: "flex", alignItems: "flex-start", overflow: "visible" }}>
                            {m < 0 && <span style={{ fontSize: 8.5, fontWeight: 900, color: C.red, whiteSpace: "nowrap" }}>−{minStr(-m)}</span>}
                          </div>
                          <div style={{ fontSize: 9, color: C.onDarkSub, marginTop: 3, whiteSpace: "nowrap" }}>{d.slice(5)}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                  {diffs.length > 10 && <div style={{ fontSize: 9.5, color: C.onDarkSub, marginTop: 3 }}>← 좌우로 밀어서 전체를 볼 수 있어요</div>}
                </div>
              );
            })() : (
            <div className="mt-2.5">
              <div className="flex items-center flex-wrap gap-x-3 gap-y-1" style={{ fontSize: 10, color: C.onDarkSub }}>
                <span className="flex items-center gap-1"><span style={{ width: 8, height: 8, borderRadius: 2, background: C.aqua, display: "inline-block" }} />기준 이상 근무</span>
                <span className="flex items-center gap-1"><span style={{ width: 8, height: 8, borderRadius: 2, background: C.red, display: "inline-block" }} />기준 미달</span>
              </div>
              <div style={{ fontSize: 10, color: C.onDarkSub, marginTop: 3 }}>
                {agg.shift ? `기준선 = 타임당 ${agg.sh}시간 × 그날 타임 수` : `기준선 = 1일 ${agg.std}시간`} · 막대가 높을수록 그날 실제 근무시간이 많은 거예요
              </div>
              <div style={{ overflowX: "auto" }}>
                <div className="flex items-stretch gap-1" style={{ height: agg.shift ? 108 : 96, minWidth: dayList.length * 32 }}>
                  {dayList.map(([d, v]) => (
                    <div key={d} style={{ flex: 1, height: "100%", minWidth: 30 }} className="flex flex-col items-center">
                      <div style={{ height: 14, display: "flex", alignItems: "flex-end" }}>
                        <span style={{ fontSize: 8.5, fontWeight: 900, color: v.net >= v.target ? C.aqua : C.red, whiteSpace: "nowrap" }}>{hmc(v.net)}</span>
                      </div>
                      <div style={{ flex: 1, width: "100%", display: "flex", alignItems: "flex-end" }}>
                        <div style={{ width: "100%", height: `${Math.min(100, (v.net / maxDay) * 100)}%`, background: v.net >= v.target ? C.aqua : C.red, minHeight: 2, borderRadius: "2px 2px 0 0" }} />
                      </div>
                      {agg.shift && <div style={{ fontSize: 8, color: C.onDarkSub, marginTop: 2, whiteSpace: "nowrap" }}>{v.times}타임</div>}
                      <div style={{ fontSize: 8.5, color: C.onDarkSub, marginTop: 2, whiteSpace: "nowrap" }}>{d.slice(5)}</div>
                    </div>
                  ))}
                </div>
              </div>
              {dayList.length > 10 && <div style={{ fontSize: 9.5, color: C.onDarkSub, marginTop: 3 }}>← 좌우로 밀어서 전체를 볼 수 있어요</div>}
            </div>
            )}
          </div>
        )}

        {offDays.length > 0 && (
          <div className="mt-4">
            <Eyebrow dark>이 기간 중 양도한 휴무 ({offDays.length}일)</Eyebrow>
            <div className="flex flex-col gap-0.5 mt-1.5" style={{ background: C.grout }}>
              {offDays.map((t) => {
                const d = parseKey(t.date);
                const partial = !!t.startTime;
                return (
                  <Tile key={t.id} soft style={{ padding: "10px 14px" }}>
                    <div className="flex items-center justify-between">
                      <div style={{ fontSize: 13, fontWeight: 800, color: C.text }}>
                        {t.date.slice(5).replace("-", "/")} ({WD[d.getDay()]}) · {t.siteName}{partial ? ` · ${t.startTime}–${t.endTime}` : ""}
                      </div>
                      <span style={{ fontSize: 10.5, fontWeight: 800, color: "#fff", background: t.noRequest ? ST.offNoRequest : C.blue, padding: "2px 6px" }}>
                        {partial ? "부분 양도" : t.noRequest ? "휴무 · 사후등록" : "휴무 · 양도"}
                      </span>
                    </div>
                    {t.toWorkerName && (
                      <div style={{ fontSize: 12, color: C.sub, marginTop: 3 }}>
                        {t.toWorkerName}님이 {partial ? "그 시간대만 " : ""}대신 근무{t.fulfilledRecordId ? " (완료)" : " (예정)"}
                      </div>
                    )}
                    {t.message && (
                      <div style={{ fontSize: 12, color: C.text, marginTop: 4, background: C.tile, padding: "5px 8px" }}>
                        사유: {t.message}
                      </div>
                    )}
                  </Tile>
                );
              })}
            </div>
          </div>
        )}

        <div className="mt-4 mb-1"><Eyebrow dark>일별 상세 · 눌러서 수정</Eyebrow></div>
        <div className="flex flex-col gap-0.5" style={{ background: C.grout }}>
          {recs.length === 0 && <Tile><div style={{ color: C.sub, fontSize: 13 }}>이 기간에 기록이 없습니다.</div></Tile>}
          {recs.map((r) => {
            const p = calcPay(r, worker, settings);
            const d = parseKey(r.date);
            const shortish = agg.shift && !p.open && p.shortMin >= settings.shortThreshold;
            return (
              <Tile key={r.id} onClick={() => openEdit(r)} style={{ padding: "12px 14px" }}>
                <div className="flex items-start justify-between gap-3">
                  <div style={{ minWidth: 0 }}>
                    <div className="flex items-center gap-1.5">
                      <Num size={14.5}>{r.date.slice(5).replace("-", ".")}</Num>
                      <span style={{ fontSize: 11.5, color: d.getDay() === 0 ? C.coral : C.sub, fontWeight: 700 }}>({WD[d.getDay()]})</span>
                      {r.manual && <span style={{ fontSize: 9.5, fontWeight: 800, color: C.sub, border: `1px solid ${C.line}`, padding: "1px 4px", whiteSpace: "nowrap" }}>수기</span>}
                      {p.holiday && <span style={{ fontSize: 9.5, fontWeight: 800, color: "#fff", background: C.coral, padding: "1px 4px" }}>공휴일 ×{settings.holidayMultiplier ?? 1.5}</span>}
                      {r.flatPay != null && (
                        <span style={{ fontSize: 9.5, fontWeight: 800, color: "#fff", background: p.pending ? ST.pending : ((r.isExtra || r.coverForName) ? ST.cover : ST.extra), padding: "1px 4px" }}>
                          {p.pending ? "승인대기" : (r.isExtra || r.coverForName) ? "대신 근무" : "일회성 현장 근무"}
                        </span>
                      )}
                      {r.coverForName && <span style={{ fontSize: 9.5, fontWeight: 800, color: "#fff", background: ST.cover, padding: "1px 4px" }}>{r.coverForName}님 대신{r.coverStart ? ` (${r.coverStart}–${r.coverEnd})` : ""}</span>}
                      {r.outFlag && <span style={{ fontSize: 9.5, fontWeight: 800, color: ST.outside, border: `1px solid ${ST.outside}`, padding: "1px 4px" }}>현장 밖 퇴근</span>}
                    </div>
                    <div style={{ marginTop: 4, fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: 13, color: C.text, fontWeight: 700 }}>
                      {tstr(r.clockIn)} – {r.clockOut ? tstr(r.clockOut) : "근무 중"}
                      {p.brk > 0 && <span style={{ color: C.sub, fontWeight: 600 }}> · 휴게 {Math.round(p.brk * 60)}분</span>}
                    </div>
                    <div className="flex items-center gap-1 mt-1" style={{ color: C.sub, fontSize: 13, fontFamily: MONO, fontVariantNumeric: "tabular-nums", minWidth: 0 }}>
                      <Building2 size={11} style={{ flexShrink: 0 }} />
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.site || "현장 미지정"}</span>
                      {r.inDist != null && <><Crosshair size={11} style={{ marginLeft: 4, flexShrink: 0 }} />{dist(r.inDist)}</>}
                    </div>
                    {r.note && <div style={{ marginTop: 5, fontSize: 12, color: C.text, background: C.tileSoft, padding: "5px 7px" }}>{r.note}</div>}
                  </div>
                  <div className="text-right" style={{ flexShrink: 0 }}>
                    {r.flatPay != null ? (
                      <>
                        <div style={{ fontSize: 13, color: C.text, fontWeight: 700 }}>{(r.isExtra || r.coverForName) ? "대신 근무 1회" : "일회성 근무 1회"}</div>
                        <div style={{ marginTop: 4 }}>
                          <Num size={17} color={p.pending ? "#8B5CF6" : C.coral} weight={900}>{money(r.flatPay)}원</Num>
                        </div>
                        {p.pending && <div style={{ fontSize: 9.5, color: "#8B5CF6", fontWeight: 700, marginTop: 2 }}>승인 전(정산 미반영)</div>}
                      </>
                    ) : r.coverForName ? (
                      (() => {
                        // "본인근무+대신근무 혼합" 확정된 날은 calcPay 기본값(본인 몫만)이 아니라
                        // 본인 몫+대신근무 몫을 합친 실제 총액을 보여줘야 함(집계판과 동일한 계산)
                        let displayPay2 = p.pay, mixedLabel = `대신 근무 · ${hmc(p.net)}`;
                        if (r.capBase && r.flatPay == null && !p.open && agg.shift) {
                          const rpd = resolvePay(worker, r.siteId, settings);
                          const ownHoursD = rpd.shiftHours;
                          const extraHoursD = Math.max(0, p.net - ownHoursD);
                          const ownNetD = Math.min(p.net, ownHoursD);
                          const hMultD = p.holiday ? (settings.holidayMultiplier || 1.5) : 1;
                          const ownPayD = Math.round(ownNetD / rpd.shiftHours) * rpd.shiftPay * hMultD;
                          const extraPayD = Math.round(extraHoursD / settings.shiftHours) * settings.shiftPay * hMultD;
                          displayPay2 = ownPayD + extraPayD;
                          mixedLabel = `본인+대신 · ${hmc(p.net)}`;
                        }
                        return (
                          <>
                            <div style={{ fontSize: 13, color: C.text, fontWeight: 700 }}>{mixedLabel}</div>
                            <div style={{ marginTop: 4 }}>
                              <Num size={17} color={C.coral} weight={900}>{money(displayPay2)}원</Num>
                            </div>
                          </>
                        );
                      })()
                    ) : (
                      <>
                        <Num size={13} color={C.text} weight={700}>{p.open ? "—" : hmc(p.net)}</Num>
                        {!p.open && worker.fixedSalary && (
                          <div style={{ marginTop: 3 }}>
                            {(() => {
                              const std = fixedStdHoursOf(worker);
                              const diffMin = Math.round((p.net - std) * 60);
                              if (diffMin > 0) return <span style={{ fontSize: 10, fontWeight: 800, color: "#fff", background: C.blue, padding: "2px 5px" }}>추가 {minStr(diffMin)}</span>;
                              if (diffMin < 0) return <span style={{ fontSize: 10, fontWeight: 800, color: "#fff", background: C.red, padding: "2px 5px" }}>부족 −{minStr(-diffMin)}</span>;
                              return <span style={{ fontSize: 10, fontWeight: 800, color: C.sub, border: `1px solid ${C.line}`, padding: "1px 5px" }}>정확</span>;
                            })()}
                          </div>
                        )}
                        {!p.open && !worker.fixedSalary && agg.shift && (
                          <>
                            <div style={{ marginTop: 3 }}>
                              {p.blocks > 0 ? (
                                <span style={{ fontSize: 10, fontWeight: 800, color: "#fff", background: C.blue, padding: "2px 5px" }}>추가 {otLabel(p.otMin)}</span>
                              ) : shortish ? (
                                <span style={{ fontSize: 10, fontWeight: 800, color: "#fff", background: C.red, padding: "2px 5px" }}>부족 −{minStr(p.shortMin)}</span>
                              ) : (
                                <span style={{ fontSize: 10, fontWeight: 800, color: C.sub, border: `1px solid ${C.line}`, padding: "1px 5px" }}>
                                  {p.diffMin === 0 ? "정확" : p.diffMin > 0 ? `+${minStr(p.diffMin)}` : `−${minStr(p.shortMin)}`}
                                </span>
                              )}
                            </div>
                            <div style={{ marginTop: 4 }}><Num size={17} color={C.coral} weight={900}>{money(p.pay)}원</Num></div>
                          </>
                        )}
                        {!p.open && !worker.fixedSalary && !agg.shift && (
                          <div style={{ marginTop: 4 }}><Num size={17} color={C.coral} weight={900}>{money(p.pay)}원</Num></div>
                        )}
                      </>
                    )}
                    <Pencil size={12} color={C.line} style={{ marginLeft: "auto", marginTop: 6 }} />
                  </div>
                </div>
              </Tile>
            );
          })}
        </div>
      </div>

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "기록 수정" : "기록 직접 추가"}>
        {edit && (
          <>
            <Field label="날짜"><input type="date" value={edit.date} onChange={(ev) => setEdit({ ...edit, date: ev.target.value })} style={inputStyle} /></Field>
            <Field label="지급 방식">
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => setEdit({ ...edit, isFlat: false })} className="pressable" style={{ fontSize: 12.5, fontWeight: 800, padding: "9px 0", borderRadius: RADIUS_SM, color: !edit.isFlat ? "#fff" : C.text, background: !edit.isFlat ? C.blue : C.tile }}>시간으로 자동 계산</button>
                <button onClick={() => setEdit({ ...edit, isFlat: true })} className="pressable" style={{ fontSize: 12.5, fontWeight: 800, padding: "9px 0", borderRadius: RADIUS_SM, color: edit.isFlat ? "#fff" : C.text, background: edit.isFlat ? C.blue : C.tile }}>금액 직접 입력</button>
              </div>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="출근"><input type="time" value={edit.inT} onChange={(ev) => setEdit({ ...edit, inT: ev.target.value })} style={inputStyle} /></Field>
              <Field label="퇴근"><input type="time" value={edit.outT} onChange={(ev) => setEdit({ ...edit, outT: ev.target.value })} style={inputStyle} /></Field>
            </div>
            <Field label={edit.isFlat ? "현장 (목록에서 고르거나, 없으면 아래에 직접 입력)" : "현장"}>
              <select value={edit.siteId} onChange={(ev) => setEdit({ ...edit, siteId: ev.target.value })} style={inputStyle}>
                <option value="">{edit.isFlat ? "목록에 없음 (직접 입력)" : "현장 미지정"}</option>
                {data.sites.map((s2) => <option key={s2.id} value={s2.id}>{s2.name}</option>)}
              </select>
            </Field>
            {edit.isFlat && !edit.siteId && (
              <Field label="현장 이름 (직접 입력)">
                <input value={edit.siteName} onChange={(ev) => setEdit({ ...edit, siteName: ev.target.value })} placeholder="예: 강남현장" style={inputStyle} />
              </Field>
            )}
            {edit.isFlat ? (
              <Field label="지급 금액 (원) — 입력한 금액이 시간과 상관없이 그대로 정산돼요">
                <input type="number" inputMode="numeric" value={edit.flatPay} onChange={(ev) => setEdit({ ...edit, flatPay: ev.target.value })} style={inputStyle} />
              </Field>
            ) : (
              <Field label="휴게시간 (분) · 비우면 자동 계산">
                <input type="number" inputMode="numeric" placeholder="자동" value={edit.breakMinutes} onChange={(ev) => setEdit({ ...edit, breakMinutes: ev.target.value })} style={inputStyle} />
              </Field>
            )}
            <Toggle label="'대신 근무' 뱃지 표시 (끄면 일반 근무로 바뀌어요)" on={!!edit.isExtra}
              onChange={(v) => setEdit({ ...edit, isExtra: v, ...(v ? {} : { coverForName: "", capBase: false }) })} />
            {edit.isExtra && (
              <Field label="대신 근무 대상자 (선택 — 모르면 비워두세요)">
                <input value={edit.coverForName} onChange={(ev) => setEdit({ ...edit, coverForName: ev.target.value })} placeholder="예: 홍길동 (결근자 이름)" style={inputStyle} />
              </Field>
            )}
            {edit.isExtra && !edit.isFlat && (
              <Toggle label="본인근무+대신근무 혼합으로 확정 (본인 몫은 정상 지급, 초과분만 대신근무로 계산)"
                on={!!edit.capBase} onChange={(v) => setEdit({ ...edit, capBase: v })} />
            )}
            {canBadge && <Toggle label="'수기' 뱃지 표시" on={!!edit.manual} onChange={(v) => setEdit({ ...edit, manual: v })} />}
            <Field label="비고">
              <textarea value={edit.note} placeholder="추가 작업, 지각 사유, 위치 오류로 인한 수기 입력 등" onChange={(ev) => setEdit({ ...edit, note: ev.target.value })} style={{ ...inputStyle, height: 74 }} />
            </Field>
            <div className="grid grid-cols-2 gap-2 mt-1">
              {edit.id ? <Btn kind="danger" full disabled={editBusy} onClick={removeRec}><span className="flex items-center justify-center gap-1.5"><Trash2 size={14} /> {editBusy ? "처리 중…" : "삭제"}</span></Btn>
                : <Btn kind="ghost" full disabled={editBusy} onClick={() => setEdit(null)}>취소</Btn>}
              <Btn full disabled={editBusy} onClick={saveEdit}>{editBusy ? "저장 중…" : "저장"}</Btn>
            </div>
          </>
        )}
      </Modal>

      {calOpen && (
        <AttendanceCalendar data={data} workerId={workerId} onClose={() => setCalOpen(false)} update={update} saveConfirmed={saveConfirmed} canAdd isAdmin canBadge={canBadge} setToast={setToast} />
      )}
    </div>
  );
}

/* ─────────────────────────  정산서 공용  ───────────────────────── */
const PRINT_CSS = `@media print {
  body * { visibility: hidden !important; }
  #paper, #paper * { visibility: visible !important; }
  #paper { position: absolute !important; left: 0 !important; top: 0 !important; width: 100% !important; padding: 0 !important; }
  .no-print { display: none !important; }
}`;

/* ─────────────────────────  출퇴근 캘린더 (근무자·관리자 공용)  ───────────────────────── */
function AttendanceCalendar({ data, update, saveConfirmed, workerId, onClose, canAdd, isAdmin, canBadge, setToast }) {
  useBackClose(true, onClose);
  const worker = data.workers.find((w) => w.id === workerId);
  const settings = data.settings;
  const [anchor, setAnchor] = useState(new Date());
  const [selDate, setSelDate] = useState(null);
  const [oneOffOpen, setOneOffOpen] = useState(false);
  const [oneOffForm, setOneOffForm] = useState({ siteName: "", inT: "09:00", outT: "18:00", amount: "150000" });

  // 한 기록의 "실제 지급액"(화면에 표시되는 금액과 항상 동일하게)을 계산하는 공용 함수.
  // 승인대기(pending)면 0원 취급(아직 확정 아님), "본인근무+대신근무 혼합" 확정된 날은 본인 몫+대신근무 몫을
  // 합친 금액, 그 외엔 calcPay 기본값 — 이렇게 한 곳에서 계산해야 "이날 합계"가 개별 항목들과 항상 맞음.
  const recordActualPay = (r, p) => {
    if (p.open) return 0;
    if (p.pending) return 0; // 승인 전이라 아직 확정된 금액이 아님(개별 카드에도 "0원"이 아니라 예정 금액을 보여주지만, 합계엔 반영 안 함)
    if (r.capBase && r.flatPay == null && settings.payMode === "shift") {
      const rpc = resolvePay(worker, r.siteId, settings);
      const ownHoursC = rpc.shiftHours;
      const extraHoursC = Math.max(0, p.net - ownHoursC);
      const ownNetC = Math.min(p.net, ownHoursC);
      const hMultC = p.holiday ? (settings.holidayMultiplier || 1.5) : 1;
      const ownPayC = Math.round(ownNetC / rpc.shiftHours) * rpc.shiftPay * hMultC;
      const extraPayC = Math.round(extraHoursC / settings.shiftHours) * settings.shiftPay * hMultC;
      return ownPayC + extraPayC;
    }
    if ((r.isExtra || r.coverForName) && r.flatPay == null && settings.payMode === "shift") {
      const hMultU = p.holiday ? (settings.holidayMultiplier || 1.5) : 1;
      return Math.round(p.net / settings.shiftHours) * settings.shiftPay * hMultU;
    }
    return p.pay;
  };

  const y = anchor.getFullYear(), m = anchor.getMonth();
  const monthKey = `${y}-${pad(m + 1)}`;
  const first = new Date(y, m, 1);
  const startWeekday = first.getDay();
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const todayKey = dKey(new Date());

  const monthRecs = useMemo(
    () => data.records.filter((r) => r.workerId === workerId && r.date.slice(0, 7) === monthKey),
    [data.records, workerId, monthKey]
  );
  const byDate = useMemo(() => {
    const map = {};
    monthRecs.forEach((r) => { (map[r.date] ||= []).push(r); });
    return map;
  }, [monthRecs]);
  const monthAgg = aggregate(monthRecs, worker, settings);

  const [ws, we] = rangeOf("week", new Date());
  const weekRecs = useMemo(
    () => data.records.filter((r) => r.workerId === workerId && r.date >= dKey(ws) && r.date <= dKey(we)),
    [data.records, workerId, ws, we]
  );
  const weekAgg = aggregate(weekRecs, worker, settings);

  // 미리 받아 둔 양도(대신 근무 예정) — 날짜별로 모아서 달력에 표시
  const incomingByDate = useMemo(() => {
    const map = {};
    incomingCoversFor(data, workerId).forEach((t) => { (map[t.date] ||= []).push(t); });
    return map;
  }, [data.transfers, workerId]);
  const cellStatus = (dateKey) => {
    const recs = byDate[dateKey];
    if (!recs || recs.length === 0) {
      if (incomingByDate[dateKey]) return "incoming";
      const off = (data.transfers || []).find((t) => t.fromWorkerId === workerId && t.date === dateKey && t.status === "approved");
      if (off) return off.noRequest ? "offNoRequest" : "offRequested";
      return "none";
    }
    if (recs.some((r) => r.flatPay != null && r.oneOffStatus === "pending")) return "pending";
    if (recs.some((r) => !r.clockOut)) return "incomplete";
    return "complete";
  };

  const cellColors = {
    complete: ST.complete, incomplete: ST.incomplete, pending: ST.pending,
    offRequested: ST.offRequested, offNoRequest: ST.offNoRequest, incoming: ST.cover, none: C.tile,
  };

  const cells = [];
  for (let i = 0; i < startWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const selRecs = selDate ? (byDate[selDate] || []) : [];
  const selDayAgg = selDate ? aggregate(selRecs, worker, settings) : null;

  const openOneOff = () => {
    setOneOffForm({ siteName: worker.siteId ? (data.sites.find((s) => s.id === worker.siteId)?.name || "") : "", inT: "09:00", outT: "18:00", amount: "150000" });
    setOneOffOpen(true);
  };
  const [oneOffBusy, setOneOffBusy] = useState(false);
  const submitOneOff = async () => {
    if (!selDate) return;
    if (!oneOffForm.siteName.trim()) { setToast("현장(장소)을 입력해 주세요"); return; }
    setOneOffBusy(true);
    const mk = (t) => { const [h, mi] = t.split(":").map(Number); const d = parseKey(selDate); d.setHours(h, mi, 0, 0); return d.toISOString(); };
    const newId = uid();
    const ok = await saveConfirmed((d) => ({
      ...d,
      records: [...d.records, {
        id: newId, workerId, date: selDate, site: oneOffForm.siteName.trim(), siteId: null,
        clockIn: mk(oneOffForm.inT), clockOut: mk(oneOffForm.outT),
        flatPay: Number(oneOffForm.amount) || 0,
        oneOffStatus: isAdmin ? "approved" : "pending",
        breakMinutes: null, note: "일회성 근무", manual: true,
        inLoc: null, outLoc: null, inDist: null, outDist: null, outFlag: false,
      }],
    }));
    setOneOffBusy(false);
    if (!ok) return;
    setToast(isAdmin ? "일회성 근무를 추가했습니다" : "등록됐어요 — 관리자 승인 후 정산에 반영돼요");
    setOneOffOpen(false);
  };

  const [calEdit, setCalEdit] = useState(null);
  const openCalEdit = (r) => setCalEdit({
    id: r.id, date: r.date, siteId: r.siteId || "", siteName: r.site || "",
    inT: tstr(r.clockIn), outT: r.clockOut ? tstr(r.clockOut) : "",
    breakMinutes: r.breakMinutes == null ? "" : String(r.breakMinutes), note: r.note || "",
    flatPay: r.flatPay != null ? String(r.flatPay) : "", isFlat: r.flatPay != null,
    coverForName: r.coverForName || "", capBase: !!r.capBase, manual: !!r.manual,
    isExtra: !!r.isExtra || !!r.coverForName, // '대신 근무' 뱃지 켜짐 여부(대상자 이름이 없어도 켤 수 있음)
  });
  // 관리자가 특정 날짜에 "대신근무" 기록을 새로 직접 추가할 때 씀(기존 출퇴근 흐름을 안 거쳐도 됨) —
  // id를 비워두면(신규) saveCalEdit이 새 기록으로 추가하고, 있으면(기존 편집) 그대로 수정함.
  const openCoverAdd = () => {
    if (!selDate) return;
    setCalEdit({
      id: null, date: selDate, siteId: worker.siteId || "", siteName: worker.siteId ? (data.sites.find((s) => s.id === worker.siteId)?.name || "") : "",
      inT: "09:00", outT: "18:00", breakMinutes: "", note: "",
      flatPay: "", isFlat: false, coverForName: "", capBase: false, manual: true, isExtra: true,
    });
  };
  const [calEditBusy, setCalEditBusy] = useState(false);
  const saveCalEdit = async () => {
    if (!calEdit.siteId && !(calEdit.isFlat && calEdit.siteName.trim())) { setToast("현장을 선택하거나 이름을 입력해 주세요"); return; }
    setCalEditBusy(true);
    const mk = (t) => { if (!t) return null; const [h, mi] = t.split(":").map(Number); const d = parseKey(calEdit.date); d.setHours(h, mi, 0, 0); return d.toISOString(); };
    const site = data.sites.find((x) => x.id === calEdit.siteId);
    // '대신 근무' 뱃지를 끄면 대상자·혼합 확정도 함께 지움, 켜면 대상자 이름은 선택 사항
    const coverForName = calEdit.isExtra ? (calEdit.coverForName.trim() || null) : null;
    const amtStr = String(calEdit.flatPay ?? "").trim();
    if (calEdit.isFlat && amtStr !== "" && !(Number(amtStr) >= 0)) { setToast("금액은 숫자로 입력해 주세요"); setCalEditBusy(false); return; }
    // 현장 목록에서 고른 현장이 있으면 금액을 직접 입력해도 그 현장을 유지함(없을 때만 직접 입력한 이름 사용)
    const resolvedSiteId = (calEdit.isFlat && !calEdit.siteId) ? null : (site?.id || calEdit.siteId || null);
    const patch = {
      ...((calEdit.isFlat && !calEdit.siteId)
        ? { site: calEdit.siteName.trim() || "현장 미지정", siteId: null }
        : { site: site?.name || calEdit.siteName || "", siteId: resolvedSiteId }),
      isExtra: !!calEdit.isExtra,
      clockIn: mk(calEdit.inT), clockOut: mk(calEdit.outT),
      breakMinutes: calEdit.breakMinutes === "" ? null : Number(calEdit.breakMinutes),
      note: calEdit.note,
      coverForName, capBase: calEdit.isExtra ? !!calEdit.capBase : false,
      ...(calEdit.isFlat ? { flatPay: Number(calEdit.flatPay) || 0, oneOffStatus: "approved" } : { flatPay: null }),
      editedByAdminAt: new Date().toISOString(),
    };
    // 관리자가 "대신 근무 대상자"를 직접 채워 넣을 때, 마침 같은 근무자·날짜로 "승인은 됐지만
    // 근무자 본인의 혼합/순수 확인은 아직 안 된" 양도 신청이 있으면 그것도 같이 확정해줌 — 안 그러면
    // 나중에 근무자가 앱을 열었을 때 "이 근무 어떤 거였나요?" 질문이 또 뜨고, 거기서 지금 관리자가
    // 고른 혼합 여부와 다르게 답하면 방금 고친 내용이 다시 덮어써질 수 있음.
    const newRecId = uid(); // 신규 기록일 때 쓸 id를 미리 고정해서, 양도 쪽 fulfilledRecordId에도 같은 id를 연결해 줄 수 있게 함
    const linkMatchingTransfer = (d, recordId) => {
      if (!coverForName) return { d, extra: {} };
      const t = (d.transfers || []).find((x) =>
        x.status === "approved" && x.toWorkerId === workerId && x.date === calEdit.date &&
        (!x.siteId || x.siteId === resolvedSiteId) && !x.coverType
      );
      if (!t) return { d, extra: {} };
      const d2 = {
        ...d,
        // fulfilledRecordId까지 같이 채워줘야 "근무 양도" 관리 탭에서도 이 건이 "출근 완료"로 바로 보임 —
        // 안 그러면 실제로는 근무 기록이 다 있는데도 그 탭에서는 계속 "아직 출근 전"으로 표시되는 문제가 있었음
        transfers: d.transfers.map((x) => (x.id === t.id
          ? { ...x, coverType: patch.capBase ? "mixed" : "pure", confirmedAt: new Date().toISOString(), fulfilledRecordId: x.fulfilledRecordId || recordId }
          : x)),
      };
      return { d: d2, extra: { coverForId: t.fromWorkerId ?? null, transferId: t.id } };
    };
    const ok = calEdit.id
      ? await saveConfirmed((d) => {
          const { d: d2, extra } = linkMatchingTransfer(d, calEdit.id);
          return { ...d2, records: d2.records.map((r) => (r.id === calEdit.id ? { ...r, ...patch, ...extra, manual: !!calEdit.manual } : r)) };
        })
      : await saveConfirmed((d) => {
          const { d: d2, extra } = linkMatchingTransfer(d, newRecId);
          return {
            ...d2,
            records: [...d2.records, {
              id: newRecId, workerId, date: calEdit.date, manual: !!calEdit.manual,
              inLoc: null, outLoc: null, inDist: null, outDist: null, outFlag: false,
              ...patch, ...extra,
            }],
          };
        });
    setCalEditBusy(false);
    if (!ok) return;
    setCalEdit(null); setToast(calEdit.id ? "기록을 수정했습니다" : "대신근무 기록을 추가했습니다");
  };
  const removeCalEdit = async () => {
    if (!calEdit.id) { setCalEdit(null); return; }
    setCalEditBusy(true);
    const targetId = calEdit.id;
    const ok = await saveConfirmed((d) => ({ ...d, records: d.records.filter((r) => r.id !== targetId) }));
    setCalEditBusy(false);
    if (!ok) return;
    setCalEdit(null); setToast("기록을 삭제했습니다");
  };

  const [reviewRec, setReviewRec] = useState(null);
  const [reviewForm, setReviewForm] = useState({ siteName: "", inT: "", outT: "", amount: "" });
  const openReview = (r) => {
    setReviewForm({ siteName: r.site || "", inT: tstr(r.clockIn), outT: r.clockOut ? tstr(r.clockOut) : "", amount: String(r.flatPay ?? "") });
    setReviewRec(r);
  };
  const rejectOneOff = (recId) => {
    update((d) => ({ ...d, records: d.records.filter((r) => r.id !== recId) }));
    setToast("거절하고 삭제했습니다");
    setReviewRec(null);
  };
  const saveAndApproveOneOff = () => {
    if (!reviewForm.siteName.trim()) { setToast("현장(장소)을 입력해 주세요"); return; }
    const mk = (t) => { const [h, mi] = t.split(":").map(Number); const d = parseKey(reviewRec.date); d.setHours(h, mi, 0, 0); return d.toISOString(); };
    update((d) => ({
      ...d,
      records: d.records.map((r) => (r.id === reviewRec.id ? {
        ...r,
        site: reviewForm.siteName.trim(),
        clockIn: mk(reviewForm.inT), clockOut: mk(reviewForm.outT),
        flatPay: Number(reviewForm.amount) || 0,
        oneOffStatus: "approved",
      } : r)),
    }));
    setToast("승인했습니다 — 정산에 반영됐어요");
    setReviewRec(null);
  };

  const calScrollRef = useRef(null);
  useScrollTop(calScrollRef, [workerId]);

  if (!worker) return null;

  return (
    <div className="absolute inset-0 z-40 flex flex-col" style={{ background: C.tileSoft }}>
      <div className="sticky top-0 flex items-center gap-2 px-4 py-3" style={{ background: C.bg, borderBottom: `1px solid ${C.lineDark}` }}>
        <button onClick={onClose}><ArrowLeft size={20} color={C.onDark} /></button>
        <div style={{ flex: 1 }}>
          <div style={{ color: C.onDark, fontSize: 16, fontWeight: 900 }}>{worker.name}{worker.isTeamLead ? "" : ""} 님의 출퇴근 캘린더</div>
        </div>
      </div>

      <div ref={calScrollRef} className="flex-1 overflow-y-auto p-4">
        {/* 월 이동 */}
        <div className="flex items-center justify-between mb-3">
          <button onClick={() => setAnchor(new Date(y, m - 1, 1))} className="p-2" style={{ background: C.tile, border: `1px solid ${C.line}` }}>
            <ChevronLeft size={16} color={C.text} />
          </button>
          <div style={{ fontSize: 16, fontWeight: 900, color: C.text }}>{y}년 {m + 1}월</div>
          <button onClick={() => setAnchor(new Date(y, m + 1, 1))} className="p-2" style={{ background: C.tile, border: `1px solid ${C.line}` }}>
            <ChevronRight size={16} color={C.text} />
          </button>
        </div>

        {/* 이번 주 · 이번 달 요약 */}
        <div className="grid grid-cols-2 gap-2 mb-4">
          <div style={{ background: C.tile, padding: "12px 14px", boxShadow: SHADOW_SM, borderRadius: RADIUS_SM, minWidth: 0 }}>
            <div style={{ fontSize: 10.5, color: C.sub, fontWeight: 700, letterSpacing: "0.05em" }}>이번 주 합계</div>
            {/* weekAgg.net/pay는 "정상근무" 몫만이라, 대신근무·일회성까지 합친 진짜 하루/기간 총합을 보여주려면
                coverMin/coverPay·oneOffMin/oneOffPay를 다 더해야 함(그래야 "합계"라는 이름과 실제 내용이 맞음) */}
            <div className="mt-1" style={{ whiteSpace: "nowrap" }}><Num size={16}>{hmc(weekAgg.net + (weekAgg.coverMin || 0) / 60 + (weekAgg.oneOffMin || 0) / 60)}</Num></div>
            {worker.fixedSalary ? (
              <div style={{ fontSize: 9.5, color: C.coral, fontWeight: 800, marginTop: 2, lineHeight: 1.5 }}>{fixedSalaryLine(worker)}</div>
            ) : (
              <div style={{ fontSize: 10.5, color: C.coral, fontWeight: 800, marginTop: 2, whiteSpace: "nowrap" }}>{money(weekAgg.pay + (weekAgg.coverPay || 0) + (weekAgg.oneOffPay || 0))}원</div>
            )}
            {(weekAgg.coverCount > 0 || weekAgg.oneOffCount > 0) && (
              <div style={{ fontSize: 10, color: C.text, fontWeight: 700, marginTop: 4, paddingTop: 4, borderTop: `1px solid ${C.line}`, lineHeight: 1.6 }}>
                {weekAgg.coverCount > 0 && <div>(대신 근무 {weekAgg.coverCount}회 · {minStr(weekAgg.coverMin)} 포함)</div>}
                {weekAgg.oneOffCount > 0 && <div>(일회성 현장 근무 {weekAgg.oneOffCount}회 · {minStr(weekAgg.oneOffMin)} 포함)</div>}
              </div>
            )}
            {weekRecs.some((r) => !r.clockOut) && (
              <button onClick={() => setSelDate(weekRecs.find((r) => !r.clockOut).date)} className="w-full text-left"
                style={{ marginTop: 4, paddingTop: 4, borderTop: `1px solid ${C.line}` }}>
                <span style={{ fontSize: 10, color: ST.incomplete, fontWeight: 800 }}>⚠ 퇴근 안함 {weekRecs.filter((r) => !r.clockOut).length}건 · 눌러서 확인</span>
              </button>
            )}
          </div>
          <div style={{ background: C.tile, padding: "12px 14px", boxShadow: SHADOW_SM, borderRadius: RADIUS_SM, minWidth: 0 }}>
            <div style={{ fontSize: 10.5, color: C.sub, fontWeight: 700, letterSpacing: "0.05em" }}>{m + 1}월 합계</div>
            <div className="mt-1" style={{ whiteSpace: "nowrap" }}><Num size={16}>{hmc(monthAgg.net + (monthAgg.coverMin || 0) / 60 + (monthAgg.oneOffMin || 0) / 60)}</Num></div>
            {worker.fixedSalary ? (
              <div style={{ fontSize: 9.5, color: C.coral, fontWeight: 800, marginTop: 2, lineHeight: 1.5 }}>{fixedSalaryLine(worker)}</div>
            ) : (
              <div style={{ fontSize: 10.5, color: C.coral, fontWeight: 800, marginTop: 2, whiteSpace: "nowrap" }}>{money(monthAgg.pay + (monthAgg.coverPay || 0) + (monthAgg.oneOffPay || 0))}원</div>
            )}
            {(monthAgg.coverCount > 0 || monthAgg.oneOffCount > 0) && (
              <div style={{ fontSize: 10, color: C.text, fontWeight: 700, marginTop: 4, paddingTop: 4, borderTop: `1px solid ${C.line}`, lineHeight: 1.6 }}>
                {monthAgg.coverCount > 0 && <div>(대신 근무 {monthAgg.coverCount}회 · {minStr(monthAgg.coverMin)} 포함)</div>}
                {monthAgg.oneOffCount > 0 && <div>(일회성 현장 근무 {monthAgg.oneOffCount}회 · {minStr(monthAgg.oneOffMin)} 포함)</div>}
              </div>
            )}
            {monthRecs.some((r) => !r.clockOut) && (
              <button onClick={() => setSelDate(monthRecs.find((r) => !r.clockOut).date)} className="w-full text-left"
                style={{ marginTop: 4, paddingTop: 4, borderTop: `1px solid ${C.line}` }}>
                <span style={{ fontSize: 10, color: ST.incomplete, fontWeight: 800 }}>⚠ 퇴근 안함 {monthRecs.filter((r) => !r.clockOut).length}건 · 눌러서 확인</span>
              </button>
            )}
          </div>
        </div>

        {/* 요일 헤더 */}
        <div className="grid grid-cols-7 gap-1 mb-1">
          {WD.map((w, i) => (
            <div key={i} style={{ textAlign: "center", fontSize: 11, fontWeight: 800, color: i === 0 ? C.coral : i === 6 ? C.blue : C.sub }}>{w}</div>
          ))}
        </div>

        {/* 날짜 그리드 */}
        <div className="grid grid-cols-7 gap-1">
          {cells.map((d, i) => {
            if (d === null) return <div key={i} />;
            const dateKey = `${y}-${pad(m + 1)}-${pad(d)}`;
            const status = cellStatus(dateKey);
            const holiday = isHoliday(dateKey, settings);
            const closureInfo = closureInfoFor(dateKey, worker.siteIds || (worker.siteId ? [worker.siteId] : []), data.closurePeriods, data.sites);
            const isToday = dateKey === todayKey;
            const isSel = dateKey === selDate;
            const bg = cellColors[status] || C.tile;
            const col = status === "none" ? (holiday ? C.red : C.text) : "#fff";
            return (
              <button key={i} onClick={() => setSelDate(dateKey === selDate ? null : dateKey)}
                style={{
                  aspectRatio: "1", background: bg, color: col, fontSize: 12.5, fontWeight: 800,
                  border: isToday ? `2px solid ${C.blue}` : isSel ? `2px solid ${C.text}` : holiday ? `1.5px solid ${C.red}` : `1px solid ${C.line}`,
                  borderRadius: RADIUS_SM, position: "relative",
                }}>
                {d}
                {holiday && (
                  <div style={{ position: "absolute", bottom: 3, left: "50%", transform: "translateX(-50%)", width: 4, height: 4, borderRadius: 999, background: status === "none" ? C.red : "#fff" }} />
                )}
                {closureInfo && (
                  <div style={{ position: "absolute", top: 1, right: 2, fontSize: 8 }}>🏫</div>
                )}
                {incomingByDate[dateKey] && (
                  <div style={{ position: "absolute", top: 1, left: 2, fontSize: 8, fontWeight: 900, color: status === "incoming" ? "#fff" : ST.cover }}>대신</div>
                )}
              </button>
            );
          })}
        </div>

        {/* 범례 */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mt-3">
          <div className="flex items-center gap-1"><div style={{ width: 10, height: 10, background: ST.complete, borderRadius: 3 }} /><span style={{ fontSize: 11, color: C.sub }}>출퇴근 완료</span></div>
          <div className="flex items-center gap-1"><div style={{ width: 10, height: 10, background: ST.incomplete, borderRadius: 3 }} /><span style={{ fontSize: 11, color: C.sub }}>퇴근 안 누름</span></div>
          <div className="flex items-center gap-1"><div style={{ width: 10, height: 10, background: C.tile, border: `1px solid ${C.line}`, borderRadius: 3 }} /><span style={{ fontSize: 11, color: C.sub }}>기록 없음</span></div>
          <div className="flex items-center gap-1"><div style={{ width: 8, height: 8, borderRadius: 999, background: ST.holiday }} /><span style={{ fontSize: 11, color: C.sub }}>공휴일(1.5배)</span></div>
          <div className="flex items-center gap-1"><span style={{ fontSize: 11 }}>🏫</span><span style={{ fontSize: 11, color: C.sub }}>휴무 기간(방학 등)</span></div>
          <div className="flex items-center gap-1"><div style={{ width: 10, height: 10, background: ST.pending, borderRadius: 3 }} /><span style={{ fontSize: 11, color: C.sub }}>승인 대기</span></div>
          <div className="flex items-center gap-1"><div style={{ width: 10, height: 10, background: ST.offRequested, borderRadius: 3 }} /><span style={{ fontSize: 11, color: C.sub }}>휴무(양도)</span></div>
          <div className="flex items-center gap-1"><div style={{ width: 10, height: 10, background: ST.offNoRequest, borderRadius: 3 }} /><span style={{ fontSize: 11, color: C.sub }}>휴무(사후등록)</span></div>
          <div className="flex items-center gap-1"><div style={{ width: 10, height: 10, background: ST.cover, borderRadius: 3 }} /><span style={{ fontSize: 11, color: C.sub }}>대신 근무 예정(양도받음)</span></div>
        </div>

        {/* 선택한 날짜 상세 */}
        {selDate && (
          <div className="mt-4" style={{ background: C.tile, padding: 14, boxShadow: SHADOW_SM, borderRadius: RADIUS_SM }}>
            <div className="flex items-center gap-1.5">
              <span style={{ fontSize: 14, fontWeight: 900, color: C.text }}>{selDate} ({WD[parseKey(selDate).getDay()]})</span>
              {isHoliday(selDate, settings) && (
                <span style={{ fontSize: 10, fontWeight: 900, color: "#fff", background: ST.holiday, padding: "2px 6px", whiteSpace: "nowrap" }}>
                  공휴일 · {settings.holidayMultiplier || 1.5}배
                </span>
              )}
              {(() => {
                const info = closureInfoFor(selDate, worker.siteIds || (worker.siteId ? [worker.siteId] : []), data.closurePeriods, data.sites);
                if (!info) return null;
                return (
                  <span style={{ fontSize: 10, fontWeight: 900, color: "#fff", background: "#0369A1", padding: "2px 6px", whiteSpace: "nowrap" }}>
                    🏫 {info.siteName ? `${info.siteName} · ` : ""}{info.label}
                  </span>
                );
              })()}
            </div>
            {(incomingByDate[selDate] || []).map((t) => {
              const dd = daysUntil(t.date);
              return (
                <div key={t.id} className="mt-2" style={{ border: `1.5px solid ${ST.cover}`, padding: "8px 10px" }}>
                  <span style={{ fontSize: 11, fontWeight: 900, color: "#fff", background: ST.cover, padding: "2px 7px", whiteSpace: "nowrap" }}>
                    대신 근무 {dd > 0 ? `예정 · D-${dd}` : dd === 0 ? "오늘" : t.fulfilledRecordId ? "완료" : "예정이었던 날"}
                  </span>
                  <div style={{ fontSize: 13, fontWeight: 800, color: C.text, marginTop: 6 }}>{t.siteName}{t.startTime ? ` · ${t.startTime}–${t.endTime}` : ""}</div>
                  <div style={{ fontSize: 12, color: C.sub, marginTop: 2 }}>{t.fromWorkerName}님의 근무를 대신해요</div>
                  {t.message && <div style={{ fontSize: 12, color: C.sub, marginTop: 2 }}>"{t.message}"</div>}
                </div>
              );
            })}
            {selRecs.length === 0 ? (
              (() => {
                const offs = (data.transfers || []).filter((t) => t.fromWorkerId === workerId && t.date === selDate && t.status === "approved");
                const off = offs[0];
                if (off) {
                  const subNames = offs.map((t) => t.assignedWorkerName).filter(Boolean);
                  return (
                    <div className="mt-2">
                      <span style={{ fontSize: 11, fontWeight: 900, color: "#fff", background: off.noRequest ? ST.offNoRequest : ST.offRequested, padding: "2px 7px", whiteSpace: "nowrap" }}>
                        {off.noRequest ? "휴무 (사전 요청 없음 · 사후등록)" : "휴무 (양도 요청됨)"}
                      </span>
                      {subNames.length > 0 && (
                        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 6 }}>{subNames.join("·")}님이 대신 근무했어요.</div>
                      )}
                    </div>
                  );
                }
                if ((incomingByDate[selDate] || []).length > 0) return null;
                return <div style={{ fontSize: 13, color: C.sub, marginTop: 8 }}>이 날은 출퇴근 기록이 없어요.</div>;
              })()
            ) : (
              <>
                {selRecs.length > 1 && (worker.fixedSalary ? selRecs.some((r) => calcPay(r, worker, settings).flat) : true) && (
                  <div className="flex items-center justify-between mt-2.5" style={{ background: C.tileSoft, padding: "8px 10px" }}>
                    <span style={{ fontSize: 11.5, color: C.sub, fontWeight: 700 }}>{worker.fixedSalary ? "이날 대신근무·일회성 합계" : "이날 총 " + selRecs.length + "건 합계"}</span>
                    <span style={{ fontSize: 14, fontWeight: 900, color: C.text }}>
                      {money(selRecs.reduce((sum, r) => {
                        const pr = calcPay(r, worker, settings);
                        if (worker.fixedSalary && !pr.flat) return sum;
                        return sum + recordActualPay(r, pr);
                      }, 0))}원
                    </span>
                  </div>
                )}
                <div className="flex flex-col gap-2 mt-2.5">
                  {selRecs.map((r) => {
                    const p = calcPay(r, worker, settings);
                    return (
                      <div key={r.id} style={{ borderTop: `1px solid ${C.line}`, paddingTop: 8 }}>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5">
                            <span style={{ fontSize: 13, fontWeight: 800, color: C.text }}>{r.site || "현장 미지정"}</span>
                            {p.flat && !p.pending && <span style={{ fontSize: 9.5, fontWeight: 900, color: "#fff", background: (r.isExtra || r.coverForName) ? ST.cover : ST.extra, padding: "1px 5px", whiteSpace: "nowrap" }}>{(r.isExtra || r.coverForName) ? "대신 근무" : "일회성 현장 근무"}</span>}
                            {p.pending && <span style={{ fontSize: 9.5, fontWeight: 900, color: "#fff", background: ST.pending, padding: "1px 5px", whiteSpace: "nowrap" }}>승인 대기</span>}
                            {!p.flat && r.coverForName && <span style={{ fontSize: 9.5, fontWeight: 900, color: "#fff", background: ST.cover, padding: "1px 5px", whiteSpace: "nowrap" }}>대신 근무</span>}
                          </div>
                          <div className="flex items-center gap-2">
                            {!r.clockOut && <span style={{ fontSize: 10, fontWeight: 800, color: "#fff", background: ST.incomplete, padding: "1px 6px" }}>퇴근 전</span>}
                            {isAdmin && (
                              <button onClick={() => openCalEdit(r)} style={{ flexShrink: 0 }}><Pencil size={13} color={C.sub} /></button>
                            )}
                          </div>
                        </div>
                        <div style={{ fontSize: 12, color: C.text, fontWeight: 700, marginTop: 2, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>
                          출근 {tstr(r.clockIn)} · 퇴근 {r.clockOut ? tstr(r.clockOut) : "—"}
                          {r.clockOut && ` · ${hmc(p.net)}`}
                        </div>
                        {r.clockOut && !(worker.fixedSalary && !p.flat) && (() => {
                          let mainAmt, note2 = null;
                          if (p.pending) {
                            mainAmt = `${money(r.flatPay)}원`; note2 = "관리자 승인 전 · 아직 정산에는 반영 안 됨";
                          } else if (r.capBase && r.flatPay == null && settings.payMode === "shift") {
                            mainAmt = `${money(recordActualPay(r, p))}원`;
                          } else {
                            mainAmt = `${money(p.pay)}원`; if (p.flat) note2 = "고정 지급액";
                          }
                          return (
                            <>
                              <div style={{ fontSize: 15, fontWeight: 900, color: p.pending ? "#8B5CF6" : p.holiday ? C.red : C.coral, marginTop: 3, whiteSpace: "nowrap" }}>{mainAmt}</div>
                              {note2 && <div style={{ fontSize: 10.5, color: p.pending ? "#8B5CF6" : C.sub, marginTop: 1 }}>{note2}</div>}
                            </>
                          );
                        })()}
                        {r.clockOut && r.capBase && r.flatPay == null && settings.payMode === "shift" && (() => {
                          const rpc2 = resolvePay(worker, r.siteId, settings);
                          const extraHoursC2 = Math.max(0, p.net - rpc2.shiftHours);
                          return extraHoursC2 > 0.001 ? (
                            <div style={{ fontSize: 10.5, color: C.sub, marginTop: 1 }}>
                              (본인 몫 + 대신근무 몫 합산 금액이에요)
                            </div>
                          ) : null;
                        })()}
                        {p.holiday && !p.flat && r.clockOut && (
                          <div style={{ fontSize: 10.5, color: C.sub, marginTop: 1 }}>공휴일 {settings.holidayMultiplier || 1.5}배 적용됨</div>
                        )}
                        {r.coverForName && <div style={{ fontSize: 11.5, color: C.blue, marginTop: 2, fontWeight: 700 }}>{r.coverForName}님 대신 근무</div>}
                        {r.outFlag && <div style={{ fontSize: 11.5, color: ST.outside, marginTop: 2, fontWeight: 700 }}>현장 밖에서 처리됨</div>}
                        {p.pending && isAdmin && (
                          <div className="mt-2.5">
                            <Btn small onClick={() => openReview(r)}>내용 확인하고 승인하기</Btn>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between gap-2 mt-3 pt-3" style={{ borderTop: `1px solid ${C.line}` }}>
                  <span style={{ fontSize: 12.5, color: C.sub, fontWeight: 700, flexShrink: 0 }}>이날 합계</span>
                  <span style={{ fontSize: 13, fontWeight: 900, color: C.coral, whiteSpace: "nowrap", flexShrink: 0 }}>
                    {/* selDayAgg는 "정상근무" 몫만 집계하고 대신근무는 coverMin/coverPay로 따로 빠지므로,
                        진짜 "이날 하루 전체" 합계를 보여주려면 둘을 합쳐야 함(개별 카드 합산과 정확히 일치하도록) */}
                    {hmc(selDayAgg.net + (selDayAgg.coverMin || 0) / 60)}{!worker.fixedSalary && ` · ${money(selDayAgg.pay + (selDayAgg.coverPay || 0))}원`}
                  </span>
                </div>
              </>
            )}

            {(canAdd || isAdmin) && (
              <div className="mt-3 pt-3 flex flex-col gap-2" style={{ borderTop: `1px solid ${C.line}` }}>
                {canAdd && (
                  <button onClick={openOneOff} className="flex items-center gap-1.5" style={{ fontSize: 12.5, fontWeight: 800, color: C.aquaDeep }}>
                    <Plus size={14} /> 이 날짜에 일회성 근무 추가
                  </button>
                )}
                {isAdmin && (
                  <button onClick={openCoverAdd} className="flex items-center gap-1.5" style={{ fontSize: 12.5, fontWeight: 800, color: ST.cover }}>
                    <Plus size={14} /> 이 날짜에 대신근무 기록 추가
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <Modal open={oneOffOpen} onClose={() => setOneOffOpen(false)}>
        <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>일회성 근무 추가</div>
        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4, lineHeight: 1.5 }}>
          {selDate} · {worker.name}님 — 정규 시급/타임 계산과 별개로, 이 날 하루치 금액을 직접 지정해서 이번 달 정산에 합산해요.
        </div>
        <div className="mt-4 flex flex-col gap-2.5">
          <Field label="현장 (직접 입력)">
            <input type="text" value={oneOffForm.siteName} onChange={(e) => setOneOffForm((f) => ({ ...f, siteName: e.target.value }))}
              placeholder="예: 강남 오피스텔 청소" style={inputStyle} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="출근 시간"><input type="time" value={oneOffForm.inT} onChange={(e) => setOneOffForm((f) => ({ ...f, inT: e.target.value }))} style={inputStyle} /></Field>
            <Field label="퇴근 시간"><input type="time" value={oneOffForm.outT} onChange={(e) => setOneOffForm((f) => ({ ...f, outT: e.target.value }))} style={inputStyle} /></Field>
          </div>
          {isAdmin ? (
            <Field label="지급 금액 (원) · 기본 150,000원, 수정 가능">
              <input type="number" value={oneOffForm.amount} onChange={(e) => setOneOffForm((f) => ({ ...f, amount: e.target.value }))} style={inputStyle} />
            </Field>
          ) : (
            <Field label="지급 금액 (원)">
              <div style={{ ...inputStyle, display: "flex", alignItems: "center", background: C.tileSoft, color: C.sub }}>
                {money(Number(oneOffForm.amount))}원 (관리자가 정한 고정 금액)
              </div>
            </Field>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 mt-4">
          <Btn kind="ghost" full disabled={oneOffBusy} onClick={() => setOneOffOpen(false)}>취소</Btn>
          <Btn full disabled={oneOffBusy} onClick={submitOneOff}>{oneOffBusy ? "저장 중…" : "추가하기"}</Btn>
        </div>
      </Modal>

      {/* 관리자용 - 캘린더 안에서 바로 기록 수정 */}
      <Modal open={!!calEdit} onClose={() => setCalEdit(null)}>
        {calEdit && (
          <>
            <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>{calEdit.id ? "기록 수정" : "대신근무 기록 추가"}</div>
            <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4 }}>{calEdit.date}{!calEdit.id && ` · ${worker.name}`}</div>
            <div className="mt-4 flex flex-col gap-2.5">
              <Field label="지급 방식">
                <div className="grid grid-cols-2 gap-2">
                  <button onClick={() => setCalEdit((f) => ({ ...f, isFlat: false }))} className="pressable" style={{ fontSize: 12.5, fontWeight: 800, padding: "9px 0", borderRadius: RADIUS_SM, color: !calEdit.isFlat ? "#fff" : C.text, background: !calEdit.isFlat ? C.blue : C.tile }}>출퇴근시간으로 자동 계산</button>
                  <button onClick={() => setCalEdit((f) => ({ ...f, isFlat: true }))} className="pressable" style={{ fontSize: 12.5, fontWeight: 800, padding: "9px 0", borderRadius: RADIUS_SM, color: calEdit.isFlat ? "#fff" : C.text, background: calEdit.isFlat ? C.blue : C.tile }}>금액 직접 입력</button>
                </div>
              </Field>
              <Field label={calEdit.isFlat ? "현장 (목록에서 고르거나, 없으면 아래에 직접 입력)" : "현장"}>
                <select value={calEdit.siteId} onChange={(e) => setCalEdit((f) => ({ ...f, siteId: e.target.value }))} style={inputStyle}>
                  <option value="">{calEdit.isFlat ? "목록에 없음 (직접 입력)" : "현장 선택"}</option>
                  {data.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Field>
              {calEdit.isFlat && !calEdit.siteId && (
                <Field label="현장 이름 (직접 입력)">
                  <input value={calEdit.siteName} onChange={(e) => setCalEdit((f) => ({ ...f, siteName: e.target.value }))} placeholder="예: 강남현장" style={inputStyle} />
                </Field>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Field label="출근 시간">
                  <input type="time" value={calEdit.inT} onChange={(e) => setCalEdit((f) => ({ ...f, inT: e.target.value }))} style={inputStyle} />
                </Field>
                <Field label="퇴근 시간">
                  <input type="time" value={calEdit.outT} onChange={(e) => setCalEdit((f) => ({ ...f, outT: e.target.value }))} style={inputStyle} />
                </Field>
              </div>
              {calEdit.isFlat ? (
                <Field label="지급 금액 (원) — 입력한 금액이 시간과 상관없이 그대로 정산돼요">
                  <input type="number" value={calEdit.flatPay} onChange={(e) => setCalEdit((f) => ({ ...f, flatPay: e.target.value }))} style={inputStyle} />
                </Field>
              ) : (
                <Field label="휴게시간 (분) — 비우면 자동 계산">
                  <input type="number" value={calEdit.breakMinutes} onChange={(e) => setCalEdit((f) => ({ ...f, breakMinutes: e.target.value }))} style={inputStyle} />
                </Field>
              )}
              <Toggle label="'대신 근무' 뱃지 표시 (끄면 일반 근무로 바뀌어요)" on={!!calEdit.isExtra}
                onChange={(v) => setCalEdit((f) => ({ ...f, isExtra: v, ...(v ? {} : { coverForName: "", capBase: false }) }))} />
              {calEdit.isExtra && (
                <Field label="대신 근무 대상자 (선택 — 모르면 비워두세요)">
                  <input value={calEdit.coverForName} onChange={(e) => setCalEdit((f) => ({ ...f, coverForName: e.target.value }))} placeholder="예: 홍길동 (결근자 이름)" style={inputStyle} />
                </Field>
              )}
              {calEdit.isExtra && !calEdit.isFlat && (
                <Toggle label="본인근무+대신근무 혼합으로 확정 (본인 몫은 정상 지급, 초과분만 대신근무로 계산)"
                  on={calEdit.capBase} onChange={(v) => setCalEdit((f) => ({ ...f, capBase: v }))} />
              )}
              {canBadge && <Toggle label="'수기' 뱃지 표시" on={!!calEdit.manual} onChange={(v) => setCalEdit((f) => ({ ...f, manual: v }))} />}
              <Field label="비고">
                <textarea value={calEdit.note} onChange={(e) => setCalEdit((f) => ({ ...f, note: e.target.value }))} style={{ ...inputStyle, height: 70 }} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-4">
              {calEdit.id ? (
                <Btn kind="danger" full disabled={calEditBusy} onClick={removeCalEdit}><span className="flex items-center justify-center gap-1.5"><Trash2 size={14} /> {calEditBusy ? "처리 중…" : "삭제"}</span></Btn>
              ) : (
                <Btn kind="ghost" full disabled={calEditBusy} onClick={() => setCalEdit(null)}>취소</Btn>
              )}
              <Btn full disabled={calEditBusy} onClick={saveCalEdit}>{calEditBusy ? "저장 중…" : "저장"}</Btn>
            </div>
          </>
        )}
      </Modal>

      <Modal open={!!reviewRec} onClose={() => setReviewRec(null)}>
        {reviewRec && (
          <>
            <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>일회성 근무 확인</div>
            <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4, lineHeight: 1.5 }}>
              {reviewRec.date} · {worker.name}님이 요청한 내용이에요. 필요하면 아래 내용을 수정한 뒤 승인하세요.
            </div>
            <div className="mt-4 flex flex-col gap-2.5">
              <Field label="현장 (직접 입력)">
                <input type="text" value={reviewForm.siteName} onChange={(e) => setReviewForm((f) => ({ ...f, siteName: e.target.value }))} style={inputStyle} />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="출근 시간"><input type="time" value={reviewForm.inT} onChange={(e) => setReviewForm((f) => ({ ...f, inT: e.target.value }))} style={inputStyle} /></Field>
                <Field label="퇴근 시간"><input type="time" value={reviewForm.outT} onChange={(e) => setReviewForm((f) => ({ ...f, outT: e.target.value }))} style={inputStyle} /></Field>
              </div>
              <Field label="지급 금액 (원)">
                <input type="number" value={reviewForm.amount} onChange={(e) => setReviewForm((f) => ({ ...f, amount: e.target.value }))} style={inputStyle} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-4">
              <Btn kind="ghost" full onClick={() => rejectOneOff(reviewRec.id)}>거절(삭제)</Btn>
              <Btn full onClick={saveAndApproveOneOff}>저장하고 승인</Btn>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}


const PaperShell = ({ title, onClose, actions, children }) => {
  const scrollRef = useRef(null);
  useScrollTop(scrollRef, []);
  return (
    <div ref={scrollRef} className="absolute inset-0 z-40 overflow-y-auto" style={{ background: C.tileSoft }}>
      <style>{PRINT_CSS}</style>
      <div className="sticky top-0 flex items-center gap-2 px-4 py-3 no-print" style={{ background: C.bg, borderBottom: `1px solid ${C.lineDark}` }}>
        <button onClick={onClose}><ArrowLeft size={20} color={C.onDark} /></button>
        <div style={{ flex: 1, color: C.onDark, fontSize: 15, fontWeight: 800 }}>{title}</div>
        {actions}
      </div>
      <div className="p-3">
        <div id="paper" style={{ background: C.tile, padding: 22, borderRadius: RADIUS, boxShadow: SHADOW_MD }}>{children}</div>
        <div style={{ height: 20 }} />
      </div>
    </div>
  );
};

const Rule = ({ thick }) => <div style={{ height: thick ? 2 : 1, background: thick ? C.text : C.line, margin: "12px 0" }} />;
const LineItem = ({ k, v, sub, bold, color }) => (
  <div className="flex items-baseline justify-between gap-3" style={{ padding: "7px 0" }}>
    <div style={{ minWidth: 0 }}>
      <span style={{ fontSize: bold ? 14 : 13.5, fontWeight: bold ? 800 : 600, color: C.text }}>{k}</span>
      {sub && <span style={{ fontSize: 11.5, color: C.sub, marginLeft: 6 }}>{sub}</span>}
    </div>
    <Num size={bold ? 16 : 14.5} color={color || C.coral} weight={bold ? 800 : 700}>{v}</Num>
  </div>
);

/* ─────────────────────────  정산서 표시 모델 (관리자 화면 · 근무자 서명 화면 공용)  ─────────────────────────
   관리자가 보는 정산서와 근무자가 서명할 때 보는 정산서가 항목·순서·금액까지 똑같이 나오도록,
   화면에 그릴 내용을 한 번에 "순수 데이터(JSON)"로 만들어 두고 두 화면이 같은 컴포넌트(PayslipDetail)로 그림.
   근무자에게 전달할 때는 이 모델을 그대로 스냅샷에 담아서, 전달 이후에 기록이 바뀌어도 서명한 내용은 그대로 유지됨. */
function buildPayslipModel(data, workerId, ym) {
  const p = payslipCalc(data, workerId, ym);
  const { worker, recs, agg, adj } = p;
  const st = data.settings;
  const lines = [];
  if (p.isFixedSalary) {
    (worker.fixedSalaryItems && worker.fixedSalaryItems.length > 0 ? worker.fixedSalaryItems : [{ id: "base", label: "기본급 (월 고정)", amount: p.base }])
      .forEach((it) => lines.push({ k: it.label, sub: it.label.includes("기본급") ? "출퇴근 시간과 무관하게 고정 지급" : undefined, v: `${money(it.amount)}원` }));
  } else if (agg.shift) {
    lines.push({ k: "기본 타임", sub: `${agg.times}회 × ${money(worker.shiftPay ?? st.shiftPay)}원`, v: `${money(agg.base)}원` });
    if (agg.blocks > 0) lines.push({ k: "추가근무", sub: `${agg.blocks}회 × ${money(st.otPay)}원`, v: `${money(agg.otPay)}원` });
  } else {
    lines.push({ k: "기본급", sub: `${agg.net.toFixed(1)}시간 × ${money(agg.wage)}원`, v: `${money(agg.base)}원` });
    if (agg.otPay > 0) lines.push({ k: "연장근무", sub: `${(agg.otMin / 60).toFixed(1)}시간 × ${money(agg.wage)}원 × 1.5`, v: `${money(agg.otPay)}원` });
  }
  if (agg.holidayPay > 0) lines.push({ k: "공휴일 근무", sub: `${agg.holidayNet.toFixed(1)}시간 × ${money(agg.wage)}원 × ${agg.holidayMultiplier}`, v: `${money(agg.holidayPay)}원` });
  p.allowances.forEach((a) => lines.push({ k: a.label, v: `${money(a.amount)}원` }));
  if (Number(adj.extra) > 0) lines.push({ k: adj.extraLabel || "기타 수당", v: `${money(adj.extra)}원` });
  if (p.coverPay > 0) lines.push({ k: "대신 근무", sub: `${p.coverRecs.length}건`, v: `${money(p.coverPay)}원` });
  if (p.oneOffPay > 0) lines.push({ k: "일회성 현장 근무", sub: `${p.oneOffRecs.length}건`, v: `${money(p.oneOffPay)}원` });

  // "본인근무+대신근무 혼합" 확정된 날은 calcPay 기본값(본인 몫만)이 아니라 본인 몫 + 대신근무 몫을 합친 총액을 써야 함
  const mixedSplit = (r, q) => {
    const rpq = resolvePay(worker, r.siteId, st);
    const extraH = Math.max(0, q.net - rpq.shiftHours);
    const ownNet = Math.min(q.net, rpq.shiftHours);
    const hM = q.holiday ? (st.holidayMultiplier || 1.5) : 1;
    return { own: Math.round(ownNet / rpq.shiftHours) * rpq.shiftPay * hM, extra: Math.round(extraH / st.shiftHours) * st.shiftPay * hM, extraH };
  };
  const coverDetail = p.coverRecs.map((r) => {
    const q = calcPay(r, worker, st);
    let amt = q.open ? null : q.pay;
    if (!q.open && r.capBase && r.flatPay == null && agg.shift) amt = mixedSplit(r, q).extra;
    return { label: `${r.date.slice(5).replace("-", "/")} · ${r.site || "현장 미지정"} · 대신 근무${r.coverForName ? ` (${r.coverForName}님 대신)` : ""}`, v: q.open ? "진행중" : `${money(amt)}원` };
  });
  p.oneOffRecs.forEach((r) => {
    const q = calcPay(r, worker, st);
    coverDetail.push({ label: `${r.date.slice(5).replace("-", "/")} · ${r.site || "현장 미지정"} · 일회성 현장 근무`, v: q.open ? "진행중" : `${money(q.pay)}원` });
  });

  const tiles = p.isFixedSalary
    ? [["근무일수", `${agg.days}일`, "text"], ["근무시간", hmc(agg.net), "text"], ["초과 누계", `+${minStr(agg.otMin)}`, "blue"], ["부족 누계", `−${minStr(agg.shortMin)}`, agg.shortMin > 0 ? "red" : "sub"]]
    : agg.shift
    ? [["근무 타임", `${agg.times + agg.blocks}회`, "text"], ["근무시간", hmc(agg.net), "text"], ["└ 추가 인정 포함", `${agg.blocks}회`, "blue"], ["부족 누계", `−${minStr(agg.shortMin)}`, agg.shortMin > 0 ? "red" : "sub"]]
    : [["근무일수", `${agg.days}일`, "text"], ["근무시간", hmc(agg.net), "text"], ["추가근무", `+${hmc(agg.ot)}`, "blue"], ["부족시간", `−${hmc(agg.short)}`, agg.short > 0.01 ? "red" : "sub"]];

  const deductLines = [];
  if (p.tax > 0) deductLines.push({ k: "원천징수", sub: "사업소득 3.3%", v: `−${money(p.tax)}원` });
  if (p.deduct > 0) deductLines.push({ k: adj.deductLabel || "기타 공제", v: `−${money(p.deduct)}원` });

  const offDays = (data.transfers || [])
    .filter((t) => t.fromWorkerId === workerId && t.status === "approved" && t.date.slice(0, 7) === ym)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((t) => ({ label: `${t.date.slice(5).replace("-", "/")} · ${t.siteName}${t.startTime ? ` (${t.startTime}–${t.endTime})` : ""}`, who: t.toWorkerName ? `${t.toWorkerName}님이 대신 근무` : "휴무", message: t.message || "" }));

  const rows = recs.map((r) => {
    const q = calcPay(r, worker, st);
    const d = parseKey(r.date);
    const shortish = q.shortMin >= st.shortThreshold;
    const fixedDiffMin = p.isFixedSalary ? Math.round((q.net - agg.std) * 60) : 0;
    let displayPay = q.pay, mixedNote = "";
    if (r.capBase && r.flatPay == null && !q.open && agg.shift) {
      const ms = mixedSplit(r, q);
      displayPay = ms.own + ms.extra;
      if (ms.extraH > 0.001) mixedNote = ` (본인 ${money(ms.own)} + 대신 ${money(ms.extra)})`;
    }
    let diff, diffColor;
    if (p.isFixedSalary) {
      diff = fixedDiffMin === 0 ? "정확" : fixedDiffMin > 0 ? `+${minStr(fixedDiffMin)}` : `−${minStr(-fixedDiffMin)}`;
      diffColor = fixedDiffMin > 0 ? "blue" : fixedDiffMin < 0 ? "red" : "sub";
    } else {
      diff = r.capBase ? "혼합" : !agg.shift ? "—" : q.blocks > 0 ? `추가 ${otLabel(q.otMin)}` : q.diffMin < 0 ? `−${minStr(q.shortMin)}` : q.diffMin > 0 ? `+${minStr(q.diffMin)}` : "정확";
      diffColor = q.blocks > 0 ? "blue" : shortish ? "red" : "sub";
    }
    return {
      id: r.id, date: r.date.slice(5).replace("-", "."), wd: WD[d.getDay()], sun: d.getDay() === 0,
      site: `${r.site || ""}${r.note ? ` · ${r.note}` : ""}`,
      holiday: q.holiday ? `공휴일×${agg.holidayMultiplier}` : "", cover: r.coverForName ? `${r.coverForName}님 대신` : "",
      inout: `${tstr(r.clockIn)}–${tstr(r.clockOut)}`, work: hmc(q.net),
      diff, diffColor, pay: p.isFixedSalary ? null : money(displayPay), mixedNote,
    };
  });

  return {
    v: 2,
    isFixedSalary: p.isFixedSalary, shift: agg.shift,
    rateLine: worker.fixedSalary ? fixedSalaryLine(worker) : agg.shift ? `1타임 ${agg.sh}시간 · ${money(worker.shiftPay ?? st.shiftPay)}원` : `시급 ${money(agg.wage)}원 · 1일 ${agg.std}시간`,
    tiles, lines, gross: `${money(p.gross)}원`,
    coverDetail,
    shortNote: agg.shift && agg.shortMin > 0 ? `기준보다 모자란 ${minStr(agg.shortMin)}은 지급액에서 빼지 않았습니다. 확인용으로만 표시합니다.` : "",
    deductLines, net: `${money(p.net)}`, memo: adj.memo || "", offDays,
    dayTitle: p.isFixedSalary ? "출퇴근 확인 (참고용 · 지급액과 무관)" : agg.shift ? "타임별 근무 내역" : "일자별 근무 내역",
    dayNote: p.isFixedSalary ? "정규직은 근무시간과 무관하게 기본급이 고정 지급돼요. 아래는 출퇴근 확인용 참고 기록이고, 지급액 계산에는 반영되지 않아요. (대신근무·일회성 근무는 사전 협의된 별도 항목이라 위 \"지급 내역\"에 따로 표시돼요.)" : "",
    rows,
    totalLabel: `합계 ${p.isFixedSalary ? `${agg.days}일` : agg.shift ? `${agg.times + agg.blocks}타임 (${agg.days}일)` : `${agg.days}일`}`,
    totalWork: hmc(agg.net + (agg.coverMin || 0) / 60),
    totalBlocks: agg.blocks ? `${agg.blocks}회` : "",
    totalPay: p.isFixedSalary ? null : money(agg.pay + (agg.coverPay || 0)),
  };
}

const PS_COLOR = { text: C.text, blue: C.blue, red: C.red, sub: C.sub, coral: C.coral };
function PayslipDetail({ m, dayAction }) {
  return (
    <>
      <div style={{ fontSize: 13.5, color: C.sub, fontFamily: MONO, fontVariantNumeric: "tabular-nums", textAlign: "right" }}>{m.rateLine}</div>

      {/* 근무 요약 */}
      <div className="grid grid-cols-4 gap-0.5 mt-3" style={{ background: C.line }}>
        {m.tiles.map(([k, v, col]) => (
          <div key={k} style={{ background: C.tileSoft, padding: "10px 8px" }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: C.sub, letterSpacing: "0.06em" }}>{k}</div>
            <div style={{ marginTop: 3 }}><Num size={15} color={PS_COLOR[col]}>{v}</Num></div>
          </div>
        ))}
      </div>

      {/* 지급 · 공제 */}
      <div className="mt-5"><Eyebrow>지급 내역</Eyebrow></div>
      <div style={{ marginTop: 4 }}>
        {m.lines.map((l, i) => <LineItem key={i} k={l.k} sub={l.sub} v={l.v} />)}
        <div style={{ borderTop: `1px solid ${C.line}` }} />
        <LineItem k="지급 합계" v={m.gross} bold />
      </div>

      {m.coverDetail.length > 0 && (
        <div className="mt-4">
          <Eyebrow>대신 근무 · 일회성 현장 근무 상세</Eyebrow>
          <div style={{ marginTop: 6 }}>
            {m.coverDetail.map((c, i) => (
              <div key={i} className="flex items-center justify-between" style={{ padding: "5px 0", fontSize: 12, color: C.sub }}>
                <span>{c.label}</span>
                <span style={{ fontWeight: 700, color: C.text }}>{c.v}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {m.shortNote && <div style={{ fontSize: 11.5, color: C.sub, marginTop: 6, lineHeight: 1.6 }}>{m.shortNote}</div>}

      {m.deductLines.length > 0 && (
        <>
          <div className="mt-4"><Eyebrow>공제 내역</Eyebrow></div>
          <div style={{ marginTop: 4 }}>
            {m.deductLines.map((l, i) => <LineItem key={i} k={l.k} sub={l.sub} v={l.v} color={C.coral} />)}
          </div>
        </>
      )}

      <div className="mt-4" style={{ background: `linear-gradient(155deg, ${C.coral} 0%, #E85A4D 100%)`, padding: "17px 18px", borderRadius: RADIUS, boxShadow: `0 8px 20px ${C.coral}4D, 0 2px 6px rgba(0,0,0,0.15)` }}>
        <div style={{ color: "rgba(255,255,255,0.7)", fontSize: 11, fontWeight: 700, letterSpacing: "0.14em" }}>실지급액</div>
        <div className="mt-1" style={{ overflowWrap: "break-word", wordBreak: "break-all" }}>
          <Num size={26} color="#fff" weight={900}>{m.net}<span style={{ fontSize: 15 }}> 원</span></Num>
        </div>
      </div>

      {m.memo && <div style={{ marginTop: 12, fontSize: 12.5, color: C.text, background: C.tileSoft, padding: "9px 11px", lineHeight: 1.6 }}>※ {m.memo}</div>}

      {m.offDays.length > 0 && (
        <div className="mt-4">
          <Eyebrow>이 달 중 양도한 휴무 ({m.offDays.length}건)</Eyebrow>
          <div style={{ marginTop: 6 }}>
            {m.offDays.map((t, i) => (
              <div key={i} style={{ padding: "5px 0", fontSize: 12, color: C.sub }}>
                <div className="flex items-center justify-between">
                  <span>{t.label}</span>
                  <span style={{ fontWeight: 700, color: C.blue }}>{t.who}</span>
                </div>
                {t.message && <div style={{ fontSize: 11, color: C.text, marginTop: 1 }}>사유: {t.message}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 일자별 */}
      <div className="flex items-center justify-between mt-6 mb-2">
        <Eyebrow>{m.dayTitle}</Eyebrow>
        {dayAction}
      </div>
      {m.dayNote && <div style={{ fontSize: 11, color: C.sub, lineHeight: 1.6, marginBottom: 8 }}>{m.dayNote}</div>}
      <div style={{ overflowX: "auto" }}>
        <div style={{ borderTop: `2px solid ${C.text}`, minWidth: m.isFixedSalary ? 340 : 420 }}>
          <div className="flex items-center" style={{ padding: "7px 0", borderBottom: `1px solid ${C.line}`, fontSize: 10.5, fontWeight: 800, color: C.sub, letterSpacing: "0.04em" }}>
            <span style={{ width: 58 }}>날짜</span>
            <span style={{ width: 70 }}>현장</span>
            <span style={{ width: 84, textAlign: "right" }}>출퇴근</span>
            <span style={{ width: 46, textAlign: "right" }}>근무</span>
            {m.isFixedSalary ? (
              <span style={{ width: 60, textAlign: "right" }}>증감</span>
            ) : (
              <>
                <span style={{ width: 54, textAlign: "right" }}>증감</span>
                <span style={{ width: 80, textAlign: "right" }}>금액</span>
              </>
            )}
          </div>
          {m.rows.map((r) => (
            <div key={r.id} className="flex items-center" style={{ padding: "7px 0", borderBottom: `1px solid ${C.line}` }}>
              <span style={{ width: 58, fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: 13, fontWeight: 700, color: C.text }}>
                {r.date}<span style={{ color: r.sun ? C.coral : C.sub }}>({r.wd})</span>
              </span>
              <span style={{ width: 70, fontSize: 11.5, color: C.sub, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", paddingRight: 6 }}>
                {r.site}
                {r.holiday && <span style={{ color: C.coral, fontWeight: 800 }}> · {r.holiday}</span>}
                {r.cover && <span style={{ color: C.blue, fontWeight: 800 }}> · {r.cover}</span>}
              </span>
              <span style={{ width: 84, textAlign: "right", fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: 13, color: C.sub }}>{r.inout}</span>
              <span style={{ width: 46, textAlign: "right", fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: 13.5, fontWeight: 800, color: C.text }}>{r.work}</span>
              {m.isFixedSalary ? (
                <span style={{ width: 60, textAlign: "right", fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: 12.5, fontWeight: 800, color: PS_COLOR[r.diffColor] }}>{r.diff}</span>
              ) : (
                <>
                  <span style={{ width: 54, textAlign: "right", fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: 12.5, fontWeight: 800, color: PS_COLOR[r.diffColor] }}>{r.diff}</span>
                  <span style={{ width: 80, textAlign: "right", fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: 13, color: C.coral }} title={r.mixedNote}>{r.pay}</span>
                </>
              )}
            </div>
          ))}
          {m.rows.length === 0 && <div style={{ padding: "14px 0", fontSize: 12.5, color: C.sub }}>이 달의 근무 기록이 없습니다.</div>}
          <div className="flex items-center" style={{ padding: "9px 0", borderBottom: `2px solid ${C.text}` }}>
            <span style={{ width: 178, fontSize: 12, fontWeight: 800, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.totalLabel}</span>
            <span style={{ width: 46, textAlign: "right" }}><Num size={13}>{m.totalWork}</Num></span>
            {m.isFixedSalary ? (
              <span style={{ width: 60, textAlign: "right" }} />
            ) : (
              <>
                <span style={{ width: 54, textAlign: "right", fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: 12.5, fontWeight: 800, color: C.blue }}>{m.totalBlocks}</span>
                <span style={{ width: 80, textAlign: "right" }}><Num size={13}>{m.totalPay}</Num></span>
              </>
            )}
          </div>
        </div>
      </div>
      <div style={{ fontSize: 10.5, color: C.sub, marginTop: 4 }}>← 표가 넓으면 좌우로 밀어서 볼 수 있어요</div>
    </>
  );
}

/* ─────────────────────────  개인 월 정산서  ───────────────────────── */
function PayslipView({ data, update, workerId, ym, onClose, setToast }) {
  useBackClose(true, onClose);
  const [adjOpen, setAdjOpen] = useState(false);
  const [withDays, setWithDays] = useState(true);
  const [draft, setDraft] = useState(null);
  const [sendBusy, setSendBusy] = useState(false);
  const [dlBusy, setDlBusy] = useState(false);
  const p = payslipCalc(data, workerId, ym);
  const { worker, recs, agg, adj } = p;
  const liveModel = buildPayslipModel(data, workerId, ym);
  const company = data.settings.companyName || "";
  const issued = new Date();

  const sign = (data.payslipSigns || []).find((x) => x.workerId === workerId && x.ym === ym) || null;

  const sendToWorker = () => {
    if (sign?.signedAt) { setToast("이미 서명이 완료된 정산서는 다시 전달할 수 없어요"); return; }
    setSendBusy(true);
    // 관리자가 보는 정산서(이 화면의 "지급 내역")와 근무자가 서명할 때 보는 정산서가 똑같은 항목으로
    // 나오도록, 여기서도 똑같이 수당 각각·대신 근무·일회성 현장 근무를 따로따로 스냅샷에 담아둠.
    // (예전엔 이 항목들이 금액에는 포함되면서도 항목별 내역에는 안 보여서, 실지급액은 맞는데
    // "왜 이 금액이 나왔는지"가 관리자 화면과 다르게 보이는 문제가 있었음)
    const snapshot = {
      shift: agg.shift, times: agg.times, days: agg.days, net: agg.net,
      isFixedSalary: p.isFixedSalary,
      fixedSalaryItems: p.isFixedSalary
        ? (worker.fixedSalaryItems && worker.fixedSalaryItems.length > 0 ? worker.fixedSalaryItems : [{ id: "base", label: "기본급 (월 고정)", amount: p.base }])
        : null,
      base: p.base, otPay: agg.otPay, holidayPay: agg.holidayPay || 0,
      allowances: p.allowances,
      manualExtra: Number(adj.extra) || 0, extraLabel: adj.extraLabel,
      coverPay: p.coverPay, coverCount: p.coverRecs.length,
      oneOffPay: p.oneOffPay, oneOffCount: p.oneOffRecs.length,
      gross: p.gross,
      tax: p.tax, deduct: p.deduct, deductLabel: adj.deductLabel, net_pay: p.net,
      // 관리자 화면과 똑같은 지급 내역 · 타임별 근무 내역을 그대로 보여주기 위한 표시용 모델 (전달 시점 내용으로 고정)
      model: buildPayslipModel(data, workerId, ym),
    };
    update((d) => {
      // 이미 근무자가 서명한 정산서는 어떤 경우에도 덮어쓰거나 지우지 않음(지급이 끝난 건 보호)
      if ((d.payslipSigns || []).some((x) => x.workerId === workerId && x.ym === ym && x.signedAt)) return d;
      const others = (d.payslipSigns || []).filter((x) => !(x.workerId === workerId && x.ym === ym));
      return {
        ...d,
        payslipSigns: [...others, {
          id: sign?.id || uid(), workerId, workerName: worker.name, ym,
          company, snapshot, sentAt: new Date().toISOString(),
          signedAt: null, signatureDataUrl: null,
        }],
      };
    });
    setToast(`${worker.name}님에게 정산서를 전달했습니다`);
    setSendBusy(false);
  };

  // 서명 전에 잘못 보낸 정산서 전달을 회수 — 서명이 끝난 건은 불가(지급 끝난 정산서 보호)
  const cancelSend = () => {
    if (!sign || sign.signedAt) return;
    if (!window.confirm(`${worker.name}님에게 보낸 ${ymLabel(ym)} 정산서 전달을 취소할까요?\n근무자 화면에서 서명 요청이 사라져요.`)) return;
    update((d) => ({
      ...d,
      payslipSigns: (d.payslipSigns || []).filter((x) => !(x.id === sign.id && !x.signedAt)),
    }));
    setToast("정산서 전달을 취소했습니다");
  };

  const downloadSigned = async () => {
    if (!sign || !sign.signedAt) return;
    setDlBusy(true);
    try {
      const s = sign.snapshot;
      const m = s.model;
      const esc = (x) => String(x ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
      const td = (a, b, st = "") => `<tr><td style="padding:5px 0;${st}">${esc(a)}</td><td style="padding:5px 0; text-align:right;${st}">${esc(b)}</td></tr>`;
      const modelHtml = m ? `
        <div style="font-family:'Noto Sans CJK KR','Noto Sans KR',sans-serif; padding:36px; color:#1D232A; font-size:12px;">
          ${company ? `<div style="font-size:15px; font-weight:800;">${esc(company)}</div>` : ""}
          <div style="font-size:22px; font-weight:900; margin-top:6px;">${ymLabel(ym)} 근무 정산서</div>
          <div style="font-size:13px; color:#71767D; margin-top:8px;">${esc(sign.workerName)} 님 · ${esc(m.rateLine)}</div>
          <div style="display:flex; gap:4px; margin-top:12px;">${m.tiles.map(([k, v]) => `<div style="flex:1; background:#F3F0EA; padding:8px;"><div style="font-size:10px; color:#71767D;">${esc(k)}</div><div style="font-size:14px; font-weight:800; margin-top:2px;">${esc(v)}</div></div>`).join("")}</div>
          <div style="font-size:11px; font-weight:800; color:#71767D; margin-top:16px;">지급 내역</div>
          <table style="width:100%; border-collapse:collapse; font-size:13px;">
            ${m.lines.map((l) => td(l.k + (l.sub ? "  (" + l.sub + ")" : ""), l.v)).join("")}
            ${td("지급 합계", m.gross, "font-weight:800; border-top:1px solid #E5E1DA;")}
          </table>
          ${m.coverDetail.length ? `<div style="font-size:11px; font-weight:800; color:#71767D; margin-top:12px;">대신 근무 · 일회성 현장 근무 상세</div><table style="width:100%; border-collapse:collapse; font-size:12px; color:#555;">${m.coverDetail.map((c) => td(c.label, c.v)).join("")}</table>` : ""}
          ${m.deductLines.length ? `<div style="font-size:11px; font-weight:800; color:#71767D; margin-top:12px;">공제 내역</div><table style="width:100%; border-collapse:collapse; font-size:13px; color:#D8503F;">${m.deductLines.map((l) => td(l.k, l.v)).join("")}</table>` : ""}
          <div style="margin-top:12px; background:#1D232A; padding:14px; color:#fff;"><div style="font-size:11px; opacity:0.7;">실지급액</div><div style="font-size:24px; font-weight:900; margin-top:3px;">${esc(m.net)}원</div></div>
          ${m.memo ? `<div style="margin-top:8px; font-size:12px;">※ ${esc(m.memo)}</div>` : ""}
          <div style="font-size:11px; font-weight:800; color:#71767D; margin-top:16px;">${esc(m.dayTitle)}</div>
          <table style="width:100%; border-collapse:collapse; font-size:11.5px; margin-top:4px; border-top:2px solid #1D232A;">
            <tr style="color:#71767D;"><td style="padding:4px 0;">날짜</td><td>현장</td><td style="text-align:right;">출퇴근</td><td style="text-align:right;">근무</td><td style="text-align:right;">증감</td>${m.isFixedSalary ? "" : '<td style="text-align:right;">금액</td>'}</tr>
            ${m.rows.map((r) => `<tr style="border-top:1px solid #E5E1DA;"><td style="padding:4px 0;">${esc(r.date)}(${esc(r.wd)})</td><td>${esc(r.site)}${r.holiday ? " · " + esc(r.holiday) : ""}${r.cover ? " · " + esc(r.cover) : ""}</td><td style="text-align:right;">${esc(r.inout)}</td><td style="text-align:right;">${esc(r.work)}</td><td style="text-align:right;">${esc(r.diff)}</td>${m.isFixedSalary ? "" : `<td style="text-align:right;">${esc(r.pay)}</td>`}</tr>`).join("")}
            <tr style="border-top:2px solid #1D232A; font-weight:800;"><td colspan="3" style="padding:5px 0;">${esc(m.totalLabel)}</td><td style="text-align:right;">${esc(m.totalWork)}</td><td style="text-align:right;">${esc(m.totalBlocks)}</td>${m.isFixedSalary ? "" : `<td style="text-align:right;">${esc(m.totalPay)}</td>`}</tr>
          </table>
          <div style="margin-top:24px; display:flex; align-items:flex-end; justify-content:space-between;">
            <div style="font-size:12px; color:#71767D;">전달일 ${sign.sentAt.slice(0, 10)}<br/>서명일 ${sign.signedAt.slice(0, 10)}</div>
            <div style="text-align:center;"><img src="${sign.signatureDataUrl}" style="height:70px;" /><div style="font-size:11px; color:#71767D; border-top:1px solid #1D232A; padding-top:4px; margin-top:2px;">${esc(sign.workerName)} (서명)</div></div>
          </div>
        </div>` : null;
      const html = modelHtml || `
        <div style="font-family:'Noto Sans CJK KR','Noto Sans KR',sans-serif; padding:40px; color:#1D232A;">
          ${company ? `<div style="font-size:15px; font-weight:800;">${company}</div>` : ""}
          <div style="font-size:22px; font-weight:900; margin-top:6px;">${ymLabel(ym)} 근무 정산서</div>
          <div style="font-size:13px; color:#71767D; margin-top:10px;">${sign.workerName} 님</div>
          <table style="width:100%; border-collapse:collapse; margin-top:16px; font-size:13px;">
            ${s.isFixedSalary && s.fixedSalaryItems
              ? s.fixedSalaryItems.map((it) => `<tr><td style="padding:6px 0;">${it.label}</td><td style="padding:6px 0; text-align:right;">${money(it.amount)}원</td></tr>`).join("")
              : s.shift
              ? `<tr><td style="padding:6px 0;">기본 타임</td><td style="padding:6px 0; text-align:right;">${money(s.base)}원</td></tr>`
              : `<tr><td style="padding:6px 0;">기본급</td><td style="padding:6px 0; text-align:right;">${money(s.base)}원</td></tr>`}
            ${s.otPay ? `<tr><td style="padding:6px 0;">${s.shift ? "추가근무" : "연장근무"}</td><td style="padding:6px 0; text-align:right;">${money(s.otPay)}원</td></tr>` : ""}
            ${s.holidayPay ? `<tr><td style="padding:6px 0;">공휴일 근무</td><td style="padding:6px 0; text-align:right;">${money(s.holidayPay)}원</td></tr>` : ""}
            ${s.allowances === undefined
              ? (s.extra ? `<tr><td style="padding:6px 0;">${s.extraLabel || "기타 수당"}</td><td style="padding:6px 0; text-align:right;">${money(s.extra)}원</td></tr>` : "")
              : `${(s.allowances || []).map((a) => `<tr><td style="padding:6px 0;">${a.label}</td><td style="padding:6px 0; text-align:right;">${money(a.amount)}원</td></tr>`).join("")}
                 ${s.manualExtra ? `<tr><td style="padding:6px 0;">${s.extraLabel || "기타 수당"}</td><td style="padding:6px 0; text-align:right;">${money(s.manualExtra)}원</td></tr>` : ""}
                 ${s.coverPay ? `<tr><td style="padding:6px 0;">대신 근무${s.coverCount ? ` (${s.coverCount}건)` : ""}</td><td style="padding:6px 0; text-align:right;">${money(s.coverPay)}원</td></tr>` : ""}
                 ${s.oneOffPay ? `<tr><td style="padding:6px 0;">일회성 현장 근무${s.oneOffCount ? ` (${s.oneOffCount}건)` : ""}</td><td style="padding:6px 0; text-align:right;">${money(s.oneOffPay)}원</td></tr>` : ""}`}
            <tr style="border-top:1px solid #E5E1DA;"><td style="padding:8px 0; font-weight:800;">지급 합계</td><td style="padding:8px 0; text-align:right; font-weight:800;">${money(s.gross)}원</td></tr>
            ${s.tax ? `<tr><td style="padding:6px 0; color:#D8503F;">원천징수</td><td style="padding:6px 0; text-align:right; color:#D8503F;">−${money(s.tax)}원</td></tr>` : ""}
            ${s.deduct ? `<tr><td style="padding:6px 0; color:#D8503F;">${s.deductLabel || "기타 공제"}</td><td style="padding:6px 0; text-align:right; color:#D8503F;">−${money(s.deduct)}원</td></tr>` : ""}
          </table>
          <div style="margin-top:14px; background:#1D232A; padding:16px; color:#fff;">
            <div style="font-size:11px; opacity:0.7; letter-spacing:0.1em;">실지급액</div>
            <div style="font-size:26px; font-weight:900; margin-top:4px;">${money(s.net_pay)}원</div>
          </div>
          <div style="margin-top:28px; display:flex; align-items:flex-end; justify-content:space-between;">
            <div style="font-size:12px; color:#71767D;">
              전달일 ${sign.sentAt.slice(0, 10)}<br/>서명일 ${sign.signedAt.slice(0, 10)}
            </div>
            <div style="text-align:center;">
              <img src="${sign.signatureDataUrl}" style="height:70px;" />
              <div style="font-size:11px; color:#71767D; border-top:1px solid #1D232A; padding-top:4px; margin-top:2px;">${sign.workerName} (서명)</div>
            </div>
          </div>
        </div>`;
      await downloadHtmlAsPdf(html, `정산서_서명본_${sign.workerName}_${ym}.pdf`);
      setToast("서명본을 다운로드했습니다");
    } catch (e) {
      setToast("다운로드에 실패했어요");
    } finally {
      setDlBusy(false);
    }
  };

  const text = useMemo(() => {
    const L = [];
    if (company) L.push(company);
    L.push(`[${ymLabel(ym)} 근무 정산서]`, `${worker.name} 님`, "");
    if (p.isFixedSalary) {
      L.push(`근무일수  ${agg.days}일`, `근무시간  ${hm(agg.net)}`, "");
      (worker.fixedSalaryItems && worker.fixedSalaryItems.length > 0 ? worker.fixedSalaryItems : [{ label: "기본급", amount: p.base }])
        .forEach((it) => L.push(`${it.label}    ${money(it.amount)}원`));
    } else if (agg.shift) {
      L.push(`근무 타임  ${agg.times + agg.blocks}회 (기본 ${agg.times}회 + 추가인정 ${agg.blocks}회 · ${agg.days}일)`);
      L.push(`근무시간   ${hm(agg.net)}`);
      if (agg.blocks) L.push(`추가 인정  ${agg.blocks}회 (+${minStr(agg.otMin)})`);
      if (agg.shortMin > 0) L.push(`부족시간   -${minStr(agg.shortMin)} (지급 반영 없음)`);
      L.push("", `기본 타임  ${agg.times}회 × ${money(worker.shiftPay ?? data.settings.shiftPay)}원 = ${money(agg.base)}원`);
      if (agg.blocks) L.push(`추가근무   ${agg.blocks}회 × ${money(data.settings.otPay)}원 = ${money(agg.otPay)}원`);
    } else {
      L.push(`근무일수  ${agg.days}일`, `근무시간  ${hm(agg.net)}`);
      L.push("", `기본급    ${money(p.base)}원`);
    }
    if (p.extra) L.push(`${adj.extraLabel || "기타 수당"}  ${money(p.extra)}원`);
    if (agg.holidayPay > 0) L.push(`공휴일 근무 ${agg.holidayNet.toFixed(1)}시간 × ${agg.holidayMultiplier}배 = ${money(agg.holidayPay)}원`);
    L.push(`지급 합계  ${money(p.gross)}원`);
    if (p.tax) L.push(`원천징수  -${money(p.tax)}원 (3.3%)`);
    if (p.deduct) L.push(`${adj.deductLabel || "기타 공제"}  -${money(p.deduct)}원`);
    L.push("──────────────", `실지급액  ${money(p.net)}원`);
    if (withDays && recs.length) {
      L.push("", "■ 타임별 내역");
      recs.forEach((r) => {
        const q = calcPay(r, worker, data.settings);
        const d = parseKey(r.date);
        const mark = q.blocks > 0 ? ` 추가+${minStr(q.otMin)}` : q.shortMin >= data.settings.shortThreshold ? ` 부족-${minStr(q.shortMin)}` : "";
        const hol = q.holiday ? ` 공휴일×${agg.holidayMultiplier}` : "";
        const cov = r.coverForName ? ` (${r.coverForName}님 대신)` : "";
        // 본인근무+대신근무 혼합 확정된 날은 q.pay(본인 몫만)가 아니라 합산 금액을 써야 함
        let actualQPay = q.pay;
        if (r.capBase && r.flatPay == null && agg.shift) {
          const rpq2 = resolvePay(worker, r.siteId, data.settings);
          const ownHoursQ2 = rpq2.shiftHours;
          const extraHoursQ2 = Math.max(0, q.net - ownHoursQ2);
          const ownNetQ2 = Math.min(q.net, ownHoursQ2);
          const hMultQ2 = q.holiday ? (data.settings.holidayMultiplier || 1.5) : 1;
          const ownPayQ2 = Math.round(ownNetQ2 / rpq2.shiftHours) * rpq2.shiftPay * hMultQ2;
          const extraPayQ2 = Math.round(extraHoursQ2 / data.settings.shiftHours) * data.settings.shiftPay * hMultQ2;
          actualQPay = ownPayQ2 + extraPayQ2;
        }
        L.push(`${r.date.slice(5)}(${WD[d.getDay()]}) ${tstr(r.clockIn)}-${tstr(r.clockOut)} ${minStr(q.net * 60)}${mark}${hol}${cov} ${money(actualQPay)}원`);
      });
    }
    if (adj.memo) L.push("", `※ ${adj.memo}`);
    return L.join("\n");
  }, [data, workerId, ym, withDays]);

  const saveAdj = () => {
    update((d) => ({
      ...d,
      adjustments: {
        ...d.adjustments,
        [`${workerId}:${ym}`]: {
          extraLabel: draft.extraLabel.trim(), extra: Number(draft.extra) || 0,
          deductLabel: draft.deductLabel.trim(), deduct: Number(draft.deduct) || 0,
          tax: draft.tax, memo: draft.memo.trim(),
        },
      },
    }));
    setAdjOpen(false); setToast("정산 항목을 저장했습니다");
  };

  return (
    <PaperShell title="월 정산서" onClose={onClose} actions={
      <>
        <button onClick={() => { setDraft({ ...adj, extra: adj.extra || "", deduct: adj.deduct || "" }); setAdjOpen(true); }}
          className="flex items-center justify-center" title="수당·공제"
          style={{ border: `1px solid ${C.lineDark}`, color: C.aqua, width: 36, height: 34 }}>
          <SlidersHorizontal size={15} />
        </button>
        <button onClick={() => { navigator.clipboard?.writeText(text); setToast("복사했습니다 — 문자나 카톡에 붙여넣으세요"); }}
          className="flex items-center gap-1 px-2.5" style={{ background: C.aquaDeep, color: "#fff", fontSize: 12, fontWeight: 800, height: 34 }}>
          <Copy size={13} /> 복사
        </button>
        <button onClick={() => window.print()} className="flex items-center justify-center" title="인쇄 / PDF"
          style={{ border: `1px solid ${C.lineDark}`, color: C.onDarkSub, width: 36, height: 34 }}>
          <Printer size={15} />
        </button>
      </>
    }>
      {/* 표지 */}
      <div className="flex items-start justify-between gap-3">
        <div>
          {company && <div style={{ fontSize: 15, fontWeight: 900, color: C.text, letterSpacing: "0.02em" }}>{company}</div>}
          <div style={{ fontSize: 23, fontWeight: 900, color: C.text, marginTop: 4, letterSpacing: "-0.02em" }}>
            {ymLabel(ym)} 근무 정산서
          </div>
        </div>
        <div className="text-right" style={{ flexShrink: 0 }}>
          <Eyebrow>발행일</Eyebrow>
          <div style={{ marginTop: 2 }}><Num size={12}>{dKey(issued)}</Num></div>
        </div>
      </div>
      <Rule thick />

      {/* 근무자 서명 전달 */}
      <div style={{ background: sign?.signedAt ? "#EAF3DE" : C.tileSoft, border: `1px solid ${sign?.signedAt ? "#639922" : C.line}`, padding: 13, marginBottom: 4 }}>
        {!sign && (
          <>
            <div style={{ fontSize: 13, fontWeight: 800, color: C.text }}>근무자에게 이 정산서를 전달할 수 있어요</div>
            <div style={{ fontSize: 11.5, color: C.sub, marginTop: 3, lineHeight: 1.5 }}>전달하면 근무자 앱 화면에 뜨고, 확인 후 직접 서명할 수 있어요.</div>
            <div className="mt-2.5"><Btn small onClick={sendToWorker} disabled={sendBusy}>{sendBusy ? "전달 중…" : "근무자에게 전달"}</Btn></div>
          </>
        )}
        {sign && !sign.signedAt && (
          <>
            <div className="flex items-center gap-1.5" style={{ fontSize: 13, fontWeight: 800, color: C.text }}>
              <Send size={13} color={C.blue} /> 전달됨 · 서명 대기 중
            </div>
            <div style={{ fontSize: 11.5, color: C.sub, marginTop: 3 }}>{sign.sentAt.slice(0, 10)} 전달 · 아직 근무자가 서명하지 않았어요. 잘못 보냈다면 "전달 취소"로 회수할 수 있어요.</div>
            <div className="flex gap-2 mt-2.5">
              <Btn small kind="ghost" onClick={sendToWorker} disabled={sendBusy}>다시 전달하기</Btn>
              <Btn small kind="danger" onClick={cancelSend}>전달 취소</Btn>
            </div>
          </>
        )}
        {sign && sign.signedAt && (
          <>
            <div className="flex items-center gap-1.5" style={{ fontSize: 13, fontWeight: 800, color: "#3B6D11" }}>
              <Check size={14} color="#3B6D11" /> 서명 완료
            </div>
            <div style={{ fontSize: 11.5, color: C.sub, marginTop: 3 }}>{sign.sentAt.slice(0, 10)} 전달 · {sign.signedAt.slice(0, 10)} 서명</div>
            <div className="flex items-center gap-3 mt-2.5">
              <img src={sign.signatureDataUrl} style={{ height: 40, background: "#fff", border: `1px solid ${C.line}`, padding: 4 }} />
              <Btn small onClick={downloadSigned} disabled={dlBusy}>{dlBusy ? "생성 중…" : "서명본 PDF 다운로드"}</Btn>
            </div>
          </>
        )}
      </div>

      <div className="flex items-baseline gap-1.5 flex-wrap">
        <span style={{ fontSize: 20, fontWeight: 900, color: C.text }}>{worker.name} <span style={{ fontSize: 14, fontWeight: 700, color: C.sub }}>님</span></span>
        {worker.isTeamLead && <span style={{ fontSize: 9.5, fontWeight: 900, color: "#7A4E07", background: C.amber, padding: "1px 5px" }}>팀장{(worker.leaderSiteIds || []).length ? ` · ${worker.leaderSiteIds.map((id) => data.sites.find((s) => s.id === id)?.name).filter(Boolean).join("·")}` : ""}</span>}
      </div>

      {/* 지급 내역 · 타임별 근무 내역 — 근무자가 서명할 때 보는 화면과 같은 컴포넌트로 그림 */}
      <PayslipDetail m={liveModel} dayAction={
        <button onClick={() => setWithDays(!withDays)} className="no-print" style={{ fontSize: 11, color: C.sub, fontWeight: 700 }}>
          복사에 {withDays ? "포함됨" : "제외됨"}
        </button>
      } />

      <div className="flex items-end justify-between" style={{ marginTop: 26 }}>
        <div style={{ fontSize: 11.5, color: C.sub, lineHeight: 1.6, maxWidth: 200 }}>
          위 근무 내역과 지급액을 확인하였습니다.
        </div>
        <div className="text-right">
          <div style={{ borderBottom: `1px solid ${C.text}`, width: 130, height: 26 }} />
          <div style={{ fontSize: 11, color: C.sub, marginTop: 4 }}>근무자 확인 (서명)</div>
        </div>
      </div>

      {/* 수당·공제 편집 */}
      <Modal open={adjOpen} onClose={() => setAdjOpen(false)} title="수당 · 공제 입력">
        {draft && (
          <>
            <div style={{ fontSize: 12.5, color: C.sub, lineHeight: 1.6, marginBottom: 14 }}>
              {worker.name} 님의 {ymLabel(ym)} 정산에만 적용됩니다.
            </div>
            <Field label="기타 수당">
              <div className="flex gap-2">
                <input value={draft.extraLabel} onChange={(e) => setDraft({ ...draft, extraLabel: e.target.value })} placeholder="항목 (예: 교통비)" style={{ ...inputStyle, flex: 1 }} />
                <input type="number" inputMode="numeric" value={draft.extra} onChange={(e) => setDraft({ ...draft, extra: e.target.value })} placeholder="0" style={{ ...inputStyle, width: 110, fontFamily: MONO, fontVariantNumeric: "tabular-nums", textAlign: "right" }} />
              </div>
            </Field>
            <Field label="기타 공제">
              <div className="flex gap-2">
                <input value={draft.deductLabel} onChange={(e) => setDraft({ ...draft, deductLabel: e.target.value })} placeholder="항목 (예: 가불금)" style={{ ...inputStyle, flex: 1 }} />
                <input type="number" inputMode="numeric" value={draft.deduct} onChange={(e) => setDraft({ ...draft, deduct: e.target.value })} placeholder="0" style={{ ...inputStyle, width: 110, fontFamily: MONO, fontVariantNumeric: "tabular-nums", textAlign: "right" }} />
              </div>
            </Field>
            <div style={{ border: `1px solid ${C.line}`, padding: "4px 12px", marginBottom: 12 }}>
              <Toggle label="원천징수 3.3% 공제" desc="사업소득으로 지급하는 경우에 켭니다" first
                on={draft.tax} onChange={(v) => setDraft({ ...draft, tax: v })} />
            </div>
            <Field label="비고">
              <textarea value={draft.memo} onChange={(e) => setDraft({ ...draft, memo: e.target.value })} placeholder="정산서에 함께 표시할 내용" style={{ ...inputStyle, height: 64 }} />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Btn kind="ghost" full onClick={() => setAdjOpen(false)}>취소</Btn>
              <Btn full onClick={saveAdj}>저장</Btn>
            </div>
          </>
        )}
      </Modal>
    </PaperShell>
  );
}

/* ─────────────────────────  전체 급여대장  ───────────────────────── */
function PayrollBook({ data, ym, onClose, setToast, onOpenSlip }) {
  useBackClose(true, onClose);
  const shift = data.settings.payMode === "shift";
  const rows = data.workers.map((w) => ({ w, ...payslipCalc(data, w.id, ym) })).filter((r) => r.agg.times > 0 || r.extra || r.deduct);
  const sum = rows.reduce((a, r) => ({
    days: a.days + r.agg.days, times: a.times + r.agg.times, net: a.net + r.agg.net,
    blocks: a.blocks + r.agg.blocks, gross: a.gross + r.gross,
    cut: a.cut + r.tax + r.deduct, pay: a.pay + r.net,
  }), { days: 0, times: 0, net: 0, blocks: 0, gross: 0, cut: 0, pay: 0 });

  const text = useMemo(() => {
    const L = [];
    if (data.settings.companyName) L.push(data.settings.companyName);
    L.push(`[${ymLabel(ym)} 급여대장]`, "");
    rows.forEach((r) => L.push(
      shift
        ? `${r.w.name}  ${r.agg.times}타임  추가${r.agg.blocks}회  ${money(r.net)}원`
        : `${r.w.name}  ${r.agg.days}일  ${hmc(r.agg.net)}  ${money(r.net)}원`));
    L.push("──────────────", `합계 ${rows.length}명  ${money(sum.pay)}원`);
    return L.join("\n");
  }, [data, ym]);

  return (
    <PaperShell title="급여대장" onClose={onClose} actions={
      <>
        <button onClick={() => { navigator.clipboard?.writeText(text); setToast("복사했습니다"); }}
          className="flex items-center gap-1 px-2.5" style={{ background: C.aquaDeep, color: "#fff", fontSize: 12, fontWeight: 800, height: 34 }}>
          <Copy size={13} /> 복사
        </button>
        <button onClick={() => window.print()} className="flex items-center justify-center" title="인쇄 / PDF"
          style={{ border: `1px solid ${C.lineDark}`, color: C.onDarkSub, width: 36, height: 34 }}>
          <Printer size={15} />
        </button>
      </>
    }>
      <div className="flex items-start justify-between gap-3">
        <div>
          {data.settings.companyName && <div style={{ fontSize: 15, fontWeight: 900, color: C.text, letterSpacing: "0.02em" }}>{data.settings.companyName}</div>}
          <div style={{ fontSize: 23, fontWeight: 900, color: C.text, marginTop: 4, letterSpacing: "-0.02em" }}>{ymLabel(ym)} 급여대장</div>
        </div>
        <div className="text-right" style={{ flexShrink: 0 }}>
          <Eyebrow>인원</Eyebrow>
          <div style={{ marginTop: 2 }}><Num size={14}>{rows.length}명</Num></div>
        </div>
      </div>
      <Rule thick />

      <div style={{ overflowX: "auto" }}>
        <div style={{ minWidth: 460 }}>
          <div className="flex items-center" style={{ padding: "7px 0", borderBottom: `1px solid ${C.line}`, fontSize: 10.5, fontWeight: 800, color: C.sub }}>
            <span style={{ width: 90 }}>이름</span>
            <span style={{ width: 50, textAlign: "right" }}>{shift ? "타임" : "일수"}</span>
            <span style={{ width: 50, textAlign: "right" }}>추가</span>
            <span style={{ width: 90, textAlign: "right" }}>지급</span>
            <span style={{ width: 80, textAlign: "right" }}>공제</span>
            <span style={{ width: 100, textAlign: "right" }}>실지급</span>
          </div>
          {rows.map((r) => (
            <div key={r.w.id} onClick={() => onOpenSlip(r.w.id)} className="flex items-center"
              style={{ padding: "9px 0", borderBottom: `1px solid ${C.line}`, cursor: "pointer" }}>
              <span style={{ width: 90, fontSize: 13.5, fontWeight: 800, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.w.name}</span>
              <span style={{ width: 50, textAlign: "right", fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: 13.5, color: C.sub }}>{shift ? r.agg.times : r.agg.days}</span>
              <span style={{ width: 50, textAlign: "right", fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: 13.5, color: r.agg.blocks ? C.blue : C.sub }}>{r.agg.blocks || "—"}</span>
              <span style={{ width: 90, textAlign: "right", fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: 13.5, color: C.coral }}>{money(r.gross)}</span>
              <span style={{ width: 80, textAlign: "right", fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: 13.5, color: r.tax + r.deduct > 0 ? C.coral : C.sub }}>
                {r.tax + r.deduct > 0 ? `−${money(r.tax + r.deduct)}` : "—"}
              </span>
              <span style={{ width: 100, textAlign: "right" }}><Num size={14.5} weight={800} color={C.coral}>{money(r.net)}</Num></span>
            </div>
          ))}
          {rows.length === 0 && <div style={{ padding: "16px 0", fontSize: 13, color: C.sub }}>이 달의 근무 기록이 없습니다.</div>}

          <div className="flex items-center" style={{ padding: "11px 0", borderBottom: `2px solid ${C.text}` }}>
            <span style={{ width: 90, fontSize: 13, fontWeight: 900, color: C.text }}>합계</span>
            <span style={{ width: 50, textAlign: "right", fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: 13.5, fontWeight: 800 }}>{shift ? sum.times : sum.days}</span>
            <span style={{ width: 50, textAlign: "right", fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: 13.5, fontWeight: 800, color: C.blue }}>{sum.blocks || "—"}</span>
            <span style={{ width: 90, textAlign: "right", fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: 13.5, fontWeight: 800, color: C.coral }}>{money(sum.gross)}</span>
            <span style={{ width: 80, textAlign: "right", fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: 13.5, fontWeight: 800, color: C.coral }}>
              {sum.cut > 0 ? `−${money(sum.cut)}` : "—"}
            </span>
            <span style={{ width: 100, textAlign: "right" }}><Num size={16} weight={900} color={C.coral}>{money(sum.pay)}</Num></span>
          </div>
        </div>
      </div>
      <div style={{ fontSize: 10.5, color: C.sub, marginTop: 4 }}>← 표가 넓으면 좌우로 밀어서 볼 수 있어요</div>

      <div style={{ marginTop: 14, fontSize: 11.5, color: C.sub, lineHeight: 1.6 }}>
        {shift ? `총 ${sum.times}타임 · 추가근무 ${sum.blocks}회 · 실근무 ${hm(sum.net)}` : `총 ${sum.days}일 · 실근무 ${hm(sum.net)}`}
      </div>
      <div style={{ marginTop: 6, fontSize: 11.5, color: C.sub, lineHeight: 1.6 }}>
        이름을 누르면 그 사람의 정산서로 넘어갑니다.
      </div>
    </PaperShell>
  );
}

/* ─────────────────────────  설정  ───────────────────────── */
function SettingsView({ data, update, dev, updateDev, setToast, autoOpenContractReqId, onAutoOpenHandled }) {
  const { workers, sites, settings } = data;
  const [wEdit, setWEdit] = useState(null);
  const [sEdit, setSEdit] = useState(null);
  const [cap, setCap] = useState("idle");
  const [bind, setBind] = useState(null);
  const [reset, setReset] = useState(false);
  const [pinEdit, setPinEdit] = useState(null);
  const [addrQ, setAddrQ] = useState("");
  const [addrState, setAddrState] = useState("idle"); // idle | loading | done | fail
  const [addrResults, setAddrResults] = useState([]);
  const [manualBusy, setManualBusy] = useState(false);
  const [closureEdit, setClosureEdit] = useState(null);
  const [catalogEdit, setCatalogEdit] = useState(null);

  const [checklistItemsDraft, setChecklistItemsDraft] = useState(null); // 편집 중일 때만 값 있음
  const startEditChecklistItems = () => setChecklistItemsDraft((data.checklistItems || []).map((x) => ({ ...x })));
  const saveChecklistItems = () => {
    const cleaned = checklistItemsDraft.filter((x) => x.text.trim()).map((x) => ({ ...x, text: x.text.trim() }));
    if (cleaned.length === 0) { setToast("항목을 한 개 이상 남겨주세요"); return; }
    update((d) => ({ ...d, checklistItems: cleaned }));
    setChecklistItemsDraft(null);
    setToast("체크리스트 항목을 저장했습니다");
  };

  const [personnelPdfBusy, setPersonnelPdfBusy] = useState(false);
  const downloadPersonnelPdf = async () => {
    setPersonnelPdfBusy(true);
    try {
      const cardsHtml = workers.map((w) => {
        const siteIds = w.siteIds || (w.siteId ? [w.siteId] : []);
        const siteNames = siteIds.map((id) => sites.find((s) => s.id === id)?.name).filter(Boolean).join(" · ") || "—";
        const contractPeriod = (w.contractStartDate || w.contractEndDate) ? `${w.contractStartDate || "?"} ~ ${w.contractEndDate || "?"}` : "—";
        return `
          <div style="border:1px solid #E6E2DB; border-radius:8px; padding:18px; margin-bottom:14px; break-inside:avoid;">
            <div style="font-size:17px; font-weight:900; color:#1D232A; margin-bottom:10px; border-bottom:2px solid #1D232A; padding-bottom:8px;">${w.name}</div>
            <table style="width:100%; border-collapse:collapse; font-size:12px;">
              <tr>
                <td style="width:90px; padding:5px 8px; color:#71767D; font-weight:700; background:#F5F2ED;">담당 현장</td>
                <td style="padding:5px 8px; color:#1D232A;">${siteNames}</td>
              </tr>
              <tr>
                <td style="padding:5px 8px; color:#71767D; font-weight:700; background:#F5F2ED;">연락처</td>
                <td style="padding:5px 8px; color:#1D232A;">${w.phone || "—"}</td>
              </tr>
              <tr>
                <td style="padding:5px 8px; color:#71767D; font-weight:700; background:#F5F2ED;">주소</td>
                <td style="padding:5px 8px; color:#1D232A;">${w.address || "—"}</td>
              </tr>
              <tr>
                <td style="padding:5px 8px; color:#71767D; font-weight:700; background:#F5F2ED;">계좌</td>
                <td style="padding:5px 8px; color:#1D232A;">${w.bankName ? `${w.bankName} ${w.accountNumber || ""}` : (w.accountNumber || "—")}</td>
              </tr>
              <tr>
                <td style="padding:5px 8px; color:#71767D; font-weight:700; background:#F5F2ED;">계약 기간</td>
                <td style="padding:5px 8px; color:#1D232A;">${contractPeriod}</td>
              </tr>
            </table>
          </div>`;
      }).join("");
      const html = `
        <div style="font-family:'Noto Sans CJK KR','Malgun Gothic',sans-serif; padding:24px; color:#1D232A;">
          <div style="font-size:20px; font-weight:900;">${settings.companyName || "인사기록카드"}</div>
          <div style="font-size:12px; color:#71767D; margin-top:4px; margin-bottom:16px;">근무자 ${workers.length}명 · ${dKey(new Date())} 기준</div>
          ${cardsHtml}
        </div>`;
      await downloadHtmlAsPdf(html, `인사기록카드_${dKey(new Date())}.pdf`, 700);
      setToast("PDF를 다운로드했습니다");
    } catch (e) {
      setToast("PDF 생성에 실패했습니다");
    } finally {
      setPersonnelPdfBusy(false);
    }
  };
  const downloadPersonnelCsv = () => {
    const head = "이름,담당현장,연락처,주소,은행,계좌번호,계약시작일,계약종료일";
    const lines = workers.map((w) => {
      const siteIds = w.siteIds || (w.siteId ? [w.siteId] : []);
      const siteNames = siteIds.map((id) => sites.find((s) => s.id === id)?.name).filter(Boolean).join("·");
      return [w.name, siteNames, w.phone || "", w.address || "", w.bankName || "", w.accountNumber || "", w.contractStartDate || "", w.contractEndDate || ""]
        .map((v) => String(v).replace(/,/g, " ")).join(",");
    });
    const csvText = "\uFEFF" + [head, ...lines].join("\n");
    const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `인사기록카드_${dKey(new Date())}.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setToast("엑셀 파일을 다운로드했습니다");
  };

  const openNewCatalog = () => setCatalogEdit({ id: null, itemName: "", vendors: [{ vendor: "", method: "online", unitPrice: "" }] });
  const addCatalogVendor = () => setCatalogEdit((f) => ({ ...f, vendors: [...f.vendors, { vendor: "", method: "online", unitPrice: "" }] }));
  const removeCatalogVendor = (i) => setCatalogEdit((f) => ({ ...f, vendors: f.vendors.filter((_, idx) => idx !== i) }));
  const saveCatalog = () => {
    if (!catalogEdit.itemName.trim()) { setToast("품목명을 입력해 주세요"); return; }
    const vendors = catalogEdit.vendors
      .filter((v) => v.vendor.trim())
      .map((v) => ({ vendor: v.vendor.trim(), method: v.method, unitPrice: v.unitPrice === "" ? null : Number(v.unitPrice) }));
    const c = { id: catalogEdit.id || uid(), itemName: catalogEdit.itemName.trim(), vendors };
    update((d) => ({
      ...d,
      // 구매 정보에서 저장해 둔 단위는 목록을 수정해도 유지
      supplyCatalog: catalogEdit.id ? (d.supplyCatalog || []).map((x) => (x.id === c.id ? { ...c, ...(x.unit ? { unit: x.unit } : {}) } : x)) : [...(d.supplyCatalog || []), c],
    }));
    setToast("저장했습니다");
    setCatalogEdit(null);
  };
  const removeCatalog = (id) => {
    if (!window.confirm("이 항목을 삭제할까요?")) return;
    update((d) => ({ ...d, supplyCatalog: (d.supplyCatalog || []).filter((x) => x.id !== id) }));
    setCatalogEdit(null);
    setToast("삭제했습니다");
  };
  // 시작일 하루 전 / 종료일 하루 뒤 날짜 계산 (며칠까지 근무, 며칠부터 재개 문구용)
  const dayBefore = (dateStr) => dKey(new Date(new Date(dateStr + "T00:00:00").getTime() - 86400000));
  const dayAfter = (dateStr) => dKey(new Date(new Date(dateStr + "T00:00:00").getTime() + 86400000));
  const mdLabel = (dateStr) => `${Number(dateStr.slice(5, 7))}월 ${Number(dateStr.slice(8, 10))}일`;
  const defaultClosureNotice = (label, startDate, endDate, recurringDays) => {
    if (recurringDays && recurringDays.length > 0) {
      const dayNames = recurringDays.slice().sort().map((d) => WD[d]).join("·");
      return {
        title: `${label} 안내`,
        message: `매주 ${dayNames}요일은 ${label}(으)로 쉽니다.\n적용 기간: ${mdLabel(startDate)} ~ ${mdLabel(endDate)}`,
      };
    }
    return {
      title: `${label} 안내`,
      message: `${mdLabel(startDate)}부터 ${mdLabel(endDate)}까지 ${label} 기간입니다.\n${mdLabel(dayBefore(startDate))}까지 정상 근무해 주시고, ${mdLabel(dayAfter(endDate))}부터 다시 근무를 시작해 주세요.`,
    };
  };
  const openNewClosure = () => {
    const startDate = dKey(new Date()), endDate = dKey(new Date());
    setClosureEdit({ id: null, label: "", startDate, endDate, siteIds: [], recurringDays: [], sendNotice: true, ...defaultClosureNotice("", startDate, endDate, []) });
  };
  const saveClosure = () => {
    if (!closureEdit.label.trim()) { setToast("이름을 입력해 주세요 (예: 겨울방학)"); return; }
    if (!closureEdit.startDate || !closureEdit.endDate) { setToast("기간을 입력해 주세요"); return; }
    if (closureEdit.startDate > closureEdit.endDate) { setToast("종료일이 시작일보다 늦어야 해요"); return; }
    if (closureEdit.sendNotice && !closureEdit.title.trim()) { setToast("공지 제목을 입력해 주세요"); return; }
    const c = {
      id: closureEdit.id || uid(), label: closureEdit.label.trim(), startDate: closureEdit.startDate, endDate: closureEdit.endDate,
      siteIds: closureEdit.siteIds, recurringDays: closureEdit.recurringDays || [],
    };
    update((d) => {
      let next = {
        ...d,
        closurePeriods: closureEdit.id ? (d.closurePeriods || []).map((x) => (x.id === c.id ? c : x)) : [...(d.closurePeriods || []), c],
      };
      if (closureEdit.sendNotice) {
        const siteNames = (c.siteIds && c.siteIds.length > 0) ? c.siteIds.map((id) => sites.find((s) => s.id === id)?.name).filter(Boolean) : [];
        next.notices = [...(d.notices || []), {
          id: uid(), title: closureEdit.title.trim(), message: closureEdit.message.trim(),
          audience: (c.siteIds && c.siteIds.length > 0) ? "site" : "all",
          siteIds: c.siteIds || [], siteName: siteNames.join("·"), workerIds: [],
          startDate: dKey(new Date()), endDate: c.recurringDays?.length > 0 ? c.endDate : c.startDate,
          active: true, createdAt: new Date().toISOString(), createdBy: "admin", createdByName: "관리자",
        }];
      }
      return next;
    });
    setToast(closureEdit.sendNotice ? "휴무 기간을 저장하고 공지도 보냈습니다" : "휴무 기간을 저장했습니다");
    setClosureEdit(null);
  };
  const removeClosure = (id) => {
    if (!window.confirm("이 휴무 기간을 삭제할까요?")) return;
    update((d) => ({ ...d, closurePeriods: (d.closurePeriods || []).filter((x) => x.id !== id) }));
    setClosureEdit(null);
    setToast("삭제했습니다");
  };
  const uploadManualFile = async (siteId, siteName, file) => {
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) { setToast("파일이 너무 커요 (최대 15MB)"); return; }
    setManualBusy(true);
    try {
      const res = await fetch("/api/photo", { method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file });
      if (!res.ok) throw new Error("upload failed");
      const { id: fileId } = await res.json();
      const displayName = file.name.startsWith(siteName) ? file.name : `${siteName}_${file.name}`;
      update((d) => ({
        ...d,
        siteManuals: [...(d.siteManuals || []), {
          id: uid(), siteId, siteName, fileId, fileName: displayName, contentType: file.type,
          uploadedAt: new Date().toISOString(),
        }],
      }));
      setToast("매뉴얼을 등록했습니다");
    } catch (e) {
      setToast("업로드에 실패했어요 — 인터넷 연결을 확인해 주세요");
    } finally {
      setManualBusy(false);
    }
  };
  const removeManual = (id) => update((d) => ({ ...d, siteManuals: (d.siteManuals || []).filter((m) => m.id !== id) }));

  const bound = workers.find((w) => w.id === dev.workerId);
  const noCoord = sites.filter((s) => s.lat == null).length;

  const [sealUploadBusy, setSealUploadBusy] = useState(false);
  const uploadSealFile = async (file) => {
    if (!file) return;
    setSealUploadBusy(true);
    try {
      const fileId = await uploadPngKeepAlpha(file);
      update((d) => ({ ...d, settings: { ...d.settings, companySealFileId: fileId } }));
      setToast("도장 이미지를 등록했습니다");
    } catch (e) {
      setToast("업로드에 실패했어요 — 인터넷 연결을 확인해 주세요");
    } finally {
      setSealUploadBusy(false);
    }
  };

  const [contractBusy, setContractBusy] = useState(false);
  const uploadContractFile = async (file) => {
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) { setToast("파일이 너무 커요 (최대 15MB)"); return; }
    setContractBusy(true);
    try {
      const res = await fetch("/api/photo", { method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file });
      if (!res.ok) throw new Error("upload failed");
      const { id: fileId } = await res.json();
      setWEdit((f) => ({ ...f, contractFileId: fileId, contractFileName: file.name, contractFileTouched: true }));
      setToast("근로계약서를 첨부했습니다 (저장을 눌러야 최종 반영돼요)");
    } catch (e) {
      setToast("업로드에 실패했어요 — 인터넷 연결을 확인해 주세요");
    } finally {
      setContractBusy(false);
    }
  };

  // 근로계약서 서명 요청 — 관리자가 세부 항목을 입력하면 근무자 화면에 "서명해주세요" 요청이 뜸.
  // 주민번호는 계약서 생성 이 순간에만 쓰고, 서명 완료 즉시 요청 자체를 삭제해서 앱 데이터에 남기지 않음.
  const [contractReqEdit, setContractReqEdit] = useState(null);
  // 이미 보낸 서명 요청(아직 서명 안 된 것)을 다시 열어서 내용을 고치거나 취소할 수 있게 함
  const cancelContractRequest = async (r) => {
    if (!window.confirm(`${r.workerName}님에게 보낸 서명 요청을 취소할까요?`)) return;
    const mut = (d) => ({ ...d, contractRequests: (d.contractRequests || []).filter((x) => x.id !== r.id) });
    update(mut);
    setContractReqEdit(null); // 편집 화면이 열려있었다면 같이 닫아줌
    // 화면엔 바로 지워진 것처럼 보여도 서버 저장이 조용히 실패하면 다시 나타날 수 있어서, 실제로 반영됐는지 확인함
    let ok = false;
    for (let i = 0; i < 3 && !ok; i++) {
      await new Promise((res) => setTimeout(res, 1000));
      try {
        const check = await loadShared();
        const fresh = check ? migrate(check) : null;
        if (fresh && !(fresh.contractRequests || []).some((x) => x.id === r.id)) { ok = true; break; }
      } catch (err) {}
      if (!ok && i < 2) update(mut);
    }
    setToast(ok ? "요청을 취소했습니다" : "취소가 서버에 반영되지 않았어요 — 인터넷 연결을 확인하고 다시 시도해 주세요");
  };
  const openEditPendingRequest = (r) => {
    const matchedSite = !r.siteIsCustom ? sites.find((s) => s.name === r.siteName) : null;
    setContractReqEdit({
      id: r.id, // 있으면 "수정" 모드로 동작 — 저장 시 이 id의 요청을 그대로 갱신
      workerId: r.workerId, workerName: r.workerName, workerAddress: r.workerAddress || "",
      contractStart: r.contractStart, contractEnd: r.contractEnd,
      siteId: matchedSite?.id || "", siteMode: matchedSite ? "site" : "custom", siteCustom: matchedSite ? "" : (r.siteName || ""),
      jobDesc: r.jobDesc || "", ssn: r.ssn || "",
      workDaysLabel: r.workDaysLabel || "", offDayLabel: r.offDayLabel || "", hoursLabel: r.hoursLabel || "", breakLabel: r.breakLabel || "", netHoursLabel: r.netHoursLabel || "",
      wageItems: r.wageItems && r.wageItems.length > 0 ? r.wageItems.map((it) => ({ ...it, id: it.id || uid(), amount: String(it.amount) })) : [{ id: uid(), label: "기본급", amount: "", note: "" }],
      payDayLabel: r.payDayLabel || "매월 1일부터 말일까지 계산하여 (익월 10일) 지급한다.",
      probationOn: !!r.probationOn, probationMonths: r.probationMonths || "3", probationPayPercent: r.probationPayPercent || "90",
    });
  };
  // 배너("OOO님 서명 대기 중이에요")를 눌러서 설정 화면으로 들어온 경우, 그 요청을 자동으로 바로 열어줌
  useEffect(() => {
    if (!autoOpenContractReqId) return;
    const r = (data.contractRequests || []).find((x) => x.id === autoOpenContractReqId);
    if (r) openEditPendingRequest(r);
    onAutoOpenHandled && onAutoOpenHandled();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenContractReqId]);
  const [contractPreviewOpen, setContractPreviewOpen] = useState(false);
  const [previewSigData, setPreviewSigData] = useState(null); // 미리보기에서 위치 확인용 테스트 서명(저장 안 됨)
  const openContractRequest = (w) => {
    const siteId = (w.siteIds || [])[0] || w.siteId || "";
    const start = w.contractStartDate || dKey(new Date());
    // 기본 계약기간은 3개월 — 시작일로부터 3개월 후 같은 날짜를 종료일로 자동 계산 (물론 수정 가능)
    const defaultEnd = w.contractEndDate || (() => {
      const d = parseKey(start); d.setMonth(d.getMonth() + 3); return dKey(d);
    })();
    setContractReqEdit({
      workerId: w.id, workerName: w.name, workerAddress: w.address || "",
      contractStart: start,
      contractEnd: defaultEnd,
      siteId, siteMode: "site", siteCustom: "", jobDesc: "", ssn: "",
      workDaysLabel: "주6일(월~토)", offDayLabel: "주휴일", hoursLabel: "", breakLabel: "", netHoursLabel: "",
      wageItems: [{ id: uid(), label: "기본급", amount: "", note: "" }],
      payDayLabel: "매월 1일부터 말일까지 계산하여 (익월 10일) 지급한다.",
      probationOn: false, probationMonths: "3", probationPayPercent: "90",
    });
  };
  const [contractReqBusy, setContractReqBusy] = useState(false);
  // 근무자가 정보 입력 링크로 보낸 주민번호가 서버에 있으면 불러옴 (공용 데이터에는 없고 서버 보관함에만 있음)
  const loadOnboardSsn = async (workerId, quiet) => {
    try {
      const r = await fetch(`/api/onboard?action=ssn&workerId=${encodeURIComponent(workerId)}`, { headers: { "x-admin-pin": String(data.settings.adminPin || "") }, cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (j.ssn) { setContractReqEdit((f) => (f && f.workerId === workerId ? { ...f, ssn: j.ssn, ssnFromLink: true } : f)); if (!quiet) setToast("근무자가 입력한 주민번호를 불러왔어요"); }
      else if (!quiet) setToast("서버에 입력받은 주민번호가 없어요");
    } catch (e) { if (!quiet) setToast("불러오지 못했어요"); }
  };
  const submitContractRequest = async () => {
    const f = fillContractDefaults(contractReqEdit);
    const validWageItems = (f.wageItems || []).filter((it) => it.label.trim() && it.amount !== "");
    if (!f.contractEnd) { setToast("계약 종료일을 입력해 주세요"); return; }
    if (validWageItems.length === 0) { setToast("임금 항목을 한 개 이상 입력해 주세요"); return; }
    const site = sites.find((s) => s.id === f.siteId);
    const worker = workers.find((w) => w.id === f.workerId);
    const siteName = f.siteMode === "custom" ? (f.siteCustom || "").trim() : (site?.name || "");
    const probationEnd = f.probationOn ? (() => {
      const d = parseKey(f.contractStart); d.setMonth(d.getMonth() + (Number(f.probationMonths) || 3)); return dKey(d);
    })() : null;
    const req = {
      id: f.id || uid(), workerId: f.workerId, workerName: f.workerName,
      workerAddress: f.workerAddress || worker?.address || "", workerPhone: worker?.phone || "",
      contractStart: f.contractStart, contractEnd: f.contractEnd,
      siteName, siteIsCustom: f.siteMode === "custom", jobDesc: (f.jobDesc || "").trim(), ssn: f.ssn.trim(),
      workDaysLabel: f.workDaysLabel, offDayLabel: f.offDayLabel, hoursLabel: f.hoursLabel, breakLabel: f.breakLabel, netHoursLabel: f.netHoursLabel,
      wageItems: validWageItems.map((it) => ({ label: it.label.trim(), amount: Number(it.amount) || 0, note: it.note || "" })),
      payDayLabel: f.payDayLabel,
      probationOn: !!f.probationOn, probationMonths: f.probationMonths, probationPayPercent: f.probationPayPercent, probationEnd,
      createdAt: new Date().toISOString(),
    };
    const mut = (d) => ({ ...d, contractRequests: [...(d.contractRequests || []).filter((x) => x.workerId !== f.workerId), req] });
    update(mut);
    setContractReqEdit(null);
    // 실제로 서버에 반영됐는지 확인 — 안 됐으면 근무자 화면에 영영 안 뜰 수 있으니 반드시 확인함
    let ok = false;
    for (let i = 0; i < 3 && !ok; i++) {
      await new Promise((res) => setTimeout(res, 1000));
      try {
        const check = await loadShared();
        const fresh = check ? migrate(check) : null;
        if (fresh && (fresh.contractRequests || []).some((x) => x.id === req.id)) { ok = true; break; }
      } catch (e) {}
      if (!ok && i < 2) update(mut);
    }
    if (ok && contractReqEdit && contractReqEdit.ssnFromLink) {
      fetch("/api/onboard", { method: "POST", headers: { "Content-Type": "application/json", "x-admin-pin": String(data.settings.adminPin || "") }, body: JSON.stringify({ action: "clear-ssn", workerId: f.workerId }) }).catch(() => {});
    }
    setToast(ok
      ? (f.id ? "수정한 내용으로 다시 보냈습니다 (서버 저장 확인 완료)" : "근로계약서 서명 요청을 보냈습니다 — 근무자 화면에 알림이 떠요")
      : "요청 저장이 서버에 반영되지 않았어요 — 다시 시도해 주세요");
  };

  const saveWorker = async () => {
    if (!wEdit.name.trim()) { setToast("이름을 입력하세요"); return; }
    const opt = (v) => (v === "" || v == null || Number.isNaN(Number(v)) ? null : Number(v));
    const siteIds = wEdit.siteIds || [];
    const leaderSiteIds = (wEdit.leaderSiteIds || []).filter((id) => siteIds.includes(id)); // 담당 현장이 아니면 팀장 지정 무효
    const allowances = (wEdit.allowances || [])
      .filter((a) => a.label && a.label.trim())
      .map((a) => ({ id: a.id || uid(), label: a.label.trim(), amount: Number(a.amount) || 0 }));
    // 정규직은 "1일 순수 근무시간"을 직접 입력받지 않고, 계약 출퇴근 시각으로부터 자동 계산해서 넣음
    // (휴게·점심시간도 근무시간에 포함되므로 별도로 빼지 않음 — 실제 근무시간 계산도 동일한 기준)
    let fixedStdHours = null;
    if (wEdit.fixedSalary) {
      const [sh, sm] = (wEdit.fixedWorkStart ?? "09:00").split(":").map(Number);
      const [eh, em] = (wEdit.fixedWorkEnd ?? "18:00").split(":").map(Number);
      let diffMin = (eh * 60 + em) - (sh * 60 + sm);
      if (diffMin < 0) diffMin += 24 * 60;
      fixedStdHours = Math.max(0, diffMin / 60);
    }
    const w = {
      id: wEdit.id || uid(), name: wEdit.name.trim(),
      siteIds, siteId: siteIds[0] || null, // siteId는 하위호환용(대표 현장)
      wage: opt(wEdit.wage), stdHours: wEdit.fixedSalary ? fixedStdHours : opt(wEdit.stdHours),
      shiftHours: opt(wEdit.shiftHours), shiftPay: opt(wEdit.shiftPay),
      paySettingsBySite: wEdit.paySettingsBySite || {},
      leaderSiteIds, isTeamLead: leaderSiteIds.length > 0, allowances,
      checklistSiteIds: (wEdit.checklistSiteIds || []).filter((id) => siteIds.includes(id)),
      canSelfLogOneOff: !!wEdit.canSelfLogOneOff,
      fixedSalary: !!wEdit.fixedSalary,
      fixedSalaryItems: (wEdit.fixedSalaryItems || []).filter((it) => it.label.trim() && it.amount !== "").map((it) => ({ id: it.id || uid(), label: it.label.trim(), amount: Number(it.amount) || 0 })),
      fixedMonthlyPay: (wEdit.fixedSalaryItems || []).reduce((sum, it) => sum + (Number(it.amount) || 0), 0),
      fixedBreakMinutes: opt(wEdit.fixedBreakMinutes),
      fixedWorkStart: wEdit.fixedWorkStart || "09:00", fixedWorkEnd: wEdit.fixedWorkEnd || "18:00",
      code: wEdit.code || String(Math.floor(100000 + Math.random() * 900000)),
      phone: (wEdit.phone || "").trim(), bankName: (wEdit.bankName || "").trim(), accountNumber: (wEdit.accountNumber || "").trim(),
      address: (wEdit.address || "").trim(),
      contractStartDate: wEdit.contractStartDate || "", contractEndDate: wEdit.contractEndDate || "",
    };
    const wasContractTouched = !!wEdit.contractFileTouched;
    const targetFileId = wEdit.contractFileId || null;
    const mut = (d) => {
      const prev = d.workers.find((x) => x.id === w.id);
      // 계약서 파일(첨부/서명 상태)은, 이번 편집 화면에서 관리자가 실제로 손댄 경우(새로 첨부 또는 X로 삭제)에만 반영함.
      // 안 그러면, 이 편집창을 열어둔 사이에 다른 경로로 서버 쪽이 바뀌어도
      // "저장"을 누르는 순간 화면에 남아있던 예전 값으로 도로 덮어써버리는 문제가 있었음 — 그래서 분리함.
      const contractFields = wasContractTouched
        ? { contractFileId: wEdit.contractFileId || null, contractFileName: wEdit.contractFileName || "", contractSignedAt: wEdit.contractSignedAt || null }
        : { contractFileId: prev?.contractFileId ?? null, contractFileName: prev?.contractFileName ?? "", contractSignedAt: prev?.contractSignedAt ?? null };
      const wFinal = { ...w, ...contractFields };
      return {
        ...d,
        workers: wEdit.id ? d.workers.map((x) => (x.id === wFinal.id ? wFinal : x)) : [...d.workers, wFinal],
      };
    };
    update(mut);
    setWEdit(null);
    if (!wasContractTouched) { setToast("근무자를 저장했습니다"); return; }
    // 계약서 파일을 새로 첨부/삭제한 경우엔, 화면엔 바로 반영된 것처럼 보여도 실제 서버 저장이 조용히
    // 실패하면 나중에 사라진 것처럼 보일 수 있어서, 잠깐 기다렸다가 서버에서 다시 읽어와 확인하고 필요하면 재시도함.
    let ok = false;
    for (let i = 0; i < 3 && !ok; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        const check = await loadShared();
        const fresh = check ? migrate(check) : null;
        const savedWorker = fresh?.workers.find((x) => x.id === w.id);
        if (savedWorker && savedWorker.contractFileId === targetFileId) { ok = true; break; }
      } catch (e) {}
      if (!ok && i < 2) update(mut);
    }
    setToast(ok ? "근무자를 저장했습니다 (계약서 파일 저장 확인 완료)" : "계약서 파일 저장이 서버에 반영되지 않았어요 — 다시 첨부해 주세요");
  };
  const delWorker = () => {
    update((d) => ({
      ...d, workers: d.workers.filter((x) => x.id !== wEdit.id),
      records: d.records.filter((r) => r.workerId !== wEdit.id),
    }));
    if (dev.workerId === wEdit.id) updateDev({ ...dev, workerId: null, boundAt: null });
    setWEdit(null); setToast("근무자와 기록을 삭제했습니다");
  };

  const saveSite = () => {
    if (!sEdit.name.trim()) { setToast("현장 이름을 입력하세요"); return; }
    const s = {
      id: sEdit.id || uid(), name: sEdit.name.trim(),
      lat: sEdit.lat === "" || sEdit.lat == null ? null : Number(sEdit.lat),
      lng: sEdit.lng === "" || sEdit.lng == null ? null : Number(sEdit.lng),
      radius: Number(sEdit.radius) || settings.defaultRadius,
      workDays: sEdit.workDays || [],
      startTime: sEdit.startTime || "",
      endTime: sEdit.endTime || "",
      checklistEnabled: clOn(sEdit, "daily"),
      ...(sEdit.checklist ? { checklist: { ...sEdit.checklist, daily: clOn(sEdit, "daily"), weekly: clOn(sEdit, "weekly"), monthly: clOn(sEdit, "monthly") } } : {}),
      ...(sEdit.umbrella ? { umbrella: sEdit.umbrella } : {}),
    };
    const clW = sEdit.clWorkers;
    update((d) => ({
      ...d, sites: sEdit.id ? d.sites.map((x) => (x.id === s.id ? s : x)) : [...d.sites, s],
      ...(clW ? { workers: d.workers.map((w) => {
        const cur = w.checklistSiteIds || [];
        const has = cur.includes(s.id), want = clW.includes(w.id);
        return has === want ? w : { ...w, checklistSiteIds: want ? [...cur, s.id] : cur.filter((x) => x !== s.id) };
      }) } : {}),
    }));
    setSEdit(null); setCap("idle"); setToast("현장을 저장했습니다");
  };
  const capture = async () => {
    setCap("loading");
    const v = await getLoc();
    if (v) { setSEdit((p) => ({ ...p, lat: v.lat, lng: v.lng, acc: v.acc })); setCap("ok"); }
    else setCap("fail");
  };
  const [lastBackup, setLastBackup] = useState(() => { try { return localStorage.getItem("dcn:lastBackup") || ""; } catch (e) { return ""; } });
  const downloadBackup = () => {
    try {
      const now = new Date();
      const pad2 = (n) => String(n).padStart(2, "0");
      const stamp = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}_${pad2(now.getHours())}${pad2(now.getMinutes())}`;
      const payload = { app: "daechinam", kind: "backup", exportedAt: now.toISOString(), data };
      const blob = new Blob([JSON.stringify(payload, null, 1)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `대치남_백업_${stamp}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      const label = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
      try { localStorage.setItem("dcn:lastBackup", label); } catch (e) {}
      setLastBackup(label);
      setToast("백업 파일을 내려받았어요");
    } catch (e) {
      setToast("백업 파일을 만들지 못했어요");
    }
  };
  const searchAddr = async () => {
    if (!addrQ.trim()) return;
    setAddrState("loading"); setAddrResults([]);
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=kr&accept-language=ko&limit=5&q=${encodeURIComponent(addrQ.trim())}`;
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      const list = await res.json();
      if (!list || list.length === 0) { setAddrState("fail"); return; }
      setAddrResults(list);
      setAddrState("done");
    } catch (e) {
      setAddrState("fail");
    }
  };
  const pickAddr = (item) => {
    setSEdit((p) => ({ ...p, lat: Number(item.lat).toFixed(6), lng: Number(item.lon).toFixed(6), acc: null }));
    setCap("ok");
    setAddrResults([]); setAddrQ(item.display_name); setAddrState("idle");
  };

  const doBind = (workerId) => {
    const at = new Date().toISOString();
    updateDev({ ...dev, workerId, boundAt: workerId ? at : null });
    if (workerId) {
      update((d) => {
        const prev = d.bindings[workerId];
        const changed = prev && prev.deviceId !== dev.deviceId;
        return {
          ...d,
          bindings: { ...d.bindings, [workerId]: { deviceId: dev.deviceId, at } },
          bindLog: changed
            ? [{ workerId, at, from: prev.deviceId.slice(0, 6), to: dev.deviceId.slice(0, 6) }, ...d.bindLog].slice(0, 30)
            : d.bindLog,
        };
      });
    }
    setBind(null);
    setToast(workerId ? "이 기기를 연결했습니다" : "기기 연결을 해제했습니다");
  };

  return (
    <div className="px-4 pt-5 pb-8">
      {/* 기기 연결 */}
      <Sec title="이 기기의 근무자">
        <Tile style={{ padding: 14 }}>
          <div className="flex items-start gap-2.5">
            <Smartphone size={17} color={bound ? C.aquaDeep : C.sub} style={{ flexShrink: 0, marginTop: 2 }} />
            <div style={{ minWidth: 0, flex: 1 }}>
              {bound ? (
                <>
                  <div style={{ fontSize: 16, fontWeight: 900, color: C.text }}>{bound.name}</div>
                  <div style={{ fontSize: 13, color: C.sub, marginTop: 2, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>
                    {dev.boundAt ? `${dev.boundAt.slice(0, 10)} 연결됨` : "연결됨"} · 기기 {dev.deviceId.slice(0, 6)}
                  </div>
                </>
              ) : (
                <div style={{ fontSize: 14, fontWeight: 800, color: C.text }}>연결 안 됨</div>
              )}
              <div style={{ fontSize: 12, color: C.sub, marginTop: 8, lineHeight: 1.6 }}>
                이 휴대폰의 출퇴근은 연결된 한 사람 이름으로만 기록됩니다. 근무자 화면에서는 이름을 바꿀 수 없어, 한 대로 여러 명이 찍는 대리출석이 되지 않습니다.
              </div>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <Btn small kind="ghost" onClick={() => setBind({ id: bound?.id || "" })}>{bound ? "다른 사람으로 변경" : "근무자 연결"}</Btn>
            {bound && <Btn small kind="danger" onClick={() => doBind(null)}>연결 해제</Btn>}
          </div>
        </Tile>
      </Sec>

      {/* 현장 */}
      <Sec title={`현장 · 좌표와 반경 (${sites.length})`} right={
        <button onClick={() => { setCap("idle"); setAddrQ(""); setAddrState("idle"); setAddrResults([]); setSEdit({ id: null, name: "", lat: "", lng: "", radius: settings.defaultRadius, workDays: [], startTime: "", endTime: "" }); }}
          className="flex items-center gap-1" style={{ color: C.aqua, fontSize: 12, fontWeight: 700 }}><Plus size={13} /> 추가</button>}>
        {sites.length === 0 && <Tile><div style={{ color: C.sub, fontSize: 13 }}>현장을 추가하고, 현장에 도착해서 좌표를 등록하세요.</div></Tile>}
        {sites.map((s) => (
          <Tile key={s.id} onClick={() => { setCap("idle"); setAddrQ(""); setAddrState("idle"); setAddrResults([]); setSEdit({ workDays: [], startTime: "", endTime: "", ...s }); }} style={{ padding: "12px 14px" }}>
            <div className="flex items-center justify-between gap-3">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 15, color: C.text }}>{s.name}</div>
                {s.lat != null ? (
                  <div style={{ color: C.sub, fontSize: 13, marginTop: 2, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>
                    {s.lat}, {s.lng} · 반경 {s.radius}m
                  </div>
                ) : (
                  <div className="flex items-center gap-1" style={{ color: C.amber, fontSize: 11.5, marginTop: 3, fontWeight: 700 }}>
                    <AlertTriangle size={11} /> 좌표 미등록 — 위치 확인 없이 기록됨
                  </div>
                )}
                {(s.workDays && s.workDays.length > 0) || s.startTime ? (
                  <div style={{ color: C.blue, fontSize: 11, marginTop: 3, fontWeight: 700 }}>
                    {s.workDays && s.workDays.length > 0 ? s.workDays.map((d) => WD[d]).join("·") : "요일 미지정"}
                    {s.startTime ? ` · ${s.startTime}–${s.endTime}` : ""}
                  </div>
                ) : null}
              </div>
              <Pencil size={14} color={C.sub} style={{ flexShrink: 0 }} />
            </div>
          </Tile>
        ))}
        <Tile soft style={{ padding: 13 }}>
          <Toggle label="현장 반경 확인" desc="현장 밖에서는 출근 버튼이 눌리지 않습니다"
            on={settings.geofence} onChange={(v) => update((d) => ({ ...d, settings: { ...d.settings, geofence: v } }))} first />
          {settings.geofence && noCoord > 0 && (
            <div style={{ color: C.amber, fontSize: 11.5, marginTop: 8, lineHeight: 1.5, fontWeight: 700 }}>
              좌표가 없는 현장 {noCoord}곳은 아직 위치 확인이 되지 않습니다.
            </div>
          )}
        </Tile>
      </Sec>

      {/* 근무자 */}
      <Sec title={`근무자 (${workers.length}명)`} right={
        <div className="flex items-center gap-2">
          <button onClick={downloadPersonnelCsv} className="flex items-center gap-1" style={{ color: C.sub, fontSize: 11.5, fontWeight: 700 }}>
            <FileText size={12} /> 엑셀
          </button>
          <button onClick={downloadPersonnelPdf} disabled={personnelPdfBusy} className="flex items-center gap-1" style={{ color: C.sub, fontSize: 11.5, fontWeight: 700 }}>
            <Printer size={12} /> {personnelPdfBusy ? "생성 중…" : "PDF"}
          </button>
          <button onClick={() => setWEdit({ id: null, name: "", siteIds: sites[0] ? [sites[0].id] : [], leaderSiteIds: [], paySettingsBySite: {}, wage: "", stdHours: "", shiftHours: "", shiftPay: "" })}
            className="flex items-center gap-1" style={{ color: C.aqua, fontSize: 12, fontWeight: 700 }}><Plus size={13} /> 추가</button>
        </div>}>
        {workers.length === 0 && <Tile><div style={{ color: C.sub, fontSize: 13 }}>아직 등록된 근무자가 없습니다.</div></Tile>}
        {workers.map((w) => (
          <Tile key={w.id} onClick={() => setWEdit({ ...w, wage: w.wage ?? "", stdHours: w.stdHours ?? "", shiftHours: w.shiftHours ?? "", shiftPay: w.shiftPay ?? "", siteIds: w.siteIds || (w.siteId ? [w.siteId] : []), paySettingsBySite: w.paySettingsBySite || {}, leaderSiteIds: w.leaderSiteIds || [], allowances: (w.allowances || []).map((a) => ({ ...a })) })} style={{ padding: "12px 14px" }}>
            <div className="flex items-center justify-between flex-wrap" style={{ rowGap: 4 }}>
              <div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span style={{ fontWeight: 800, fontSize: 15, color: C.text }}>{w.name}</span>
                  {w.isTeamLead && <span style={{ fontSize: 9.5, fontWeight: 900, color: "#7A4E07", background: C.amber, padding: "1px 5px", whiteSpace: "nowrap" }}>팀장{(w.leaderSiteIds || []).length ? ` · ${w.leaderSiteIds.map((id) => sites.find((s) => s.id === id)?.name).filter(Boolean).join("·")}` : ""}</span>}
                  {w.id === dev.workerId && <span style={{ fontSize: 9.5, fontWeight: 800, color: C.aquaDeep, border: `1px solid ${C.aquaDeep}`, padding: "1px 4px", whiteSpace: "nowrap" }}>이 기기</span>}
                  {(() => {
                    if (!w.contractEndDate) return null;
                    const today = dKey(new Date());
                    const daysLeft = Math.round((parseKey(w.contractEndDate) - parseKey(today)) / 86400000);
                    if (daysLeft < 0) return <span style={{ fontSize: 9.5, fontWeight: 900, color: "#fff", background: C.red, padding: "1px 5px", whiteSpace: "nowrap" }}>계약 만료됨</span>;
                    if (daysLeft <= 14) return <span style={{ fontSize: 9.5, fontWeight: 900, color: "#fff", background: C.amber, padding: "1px 5px", whiteSpace: "nowrap" }}>계약만료 D-{daysLeft}</span>;
                    return null;
                  })()}
                </div>
                <div style={{ color: C.sub, fontSize: 13, marginTop: 2, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>
                  {(() => {
                    const ids = w.siteIds || (w.siteId ? [w.siteId] : []);
                    const names = ids.map((id) => sites.find((s) => s.id === id)?.name).filter(Boolean);
                    return names.length ? names.join(" · ") : "현장 미지정";
                  })()} · {w.fixedSalary
                    ? `월 고정급여 ${money(w.fixedMonthlyPay || 0)}원`
                    : settings.payMode === "shift"
                    ? `1타임 ${w.shiftHours ?? settings.shiftHours}h / ${money(w.shiftPay ?? settings.shiftPay)}원`
                    : `${money(w.wage ?? settings.wage)}원/h · 1일 ${w.stdHours ?? settings.stdHours}h`}
                </div>
              </div>
              <Pencil size={14} color={C.sub} />
            </div>
            <div className="flex items-center justify-between mt-2.5 pt-2.5" style={{ borderTop: `1px solid ${C.line}` }}>
              <div className="flex items-center gap-2">
                <span style={{ fontSize: 10.5, color: C.sub, fontWeight: 700 }}>연결 코드</span>
                {w.onboardedAt && <span style={{ fontSize: 9.5, fontWeight: 900, color: "#fff", background: ST.complete, padding: "1px 5px" }}>정보 입력 완료</span>}
                <span style={{ fontSize: 18, fontWeight: 900, color: C.coral, fontFamily: MONO, letterSpacing: "0.12em" }}>{w.code || "——————"}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button onClick={(e) => {
                  e.stopPropagation();
                  navigator.clipboard?.writeText(w.code || "");
                  setToast(`${w.name}님 연결 코드를 복사했습니다`);
                }} className="flex items-center gap-1" style={{ fontSize: 11, fontWeight: 800, color: "#fff", background: C.coral, padding: "5px 8px", flexShrink: 0 }}>
                  <Copy size={11} /> 코드
                </button>
                <button onClick={(e) => {
                  e.stopPropagation();
                  const url = `${window.location.origin}/invite/${w.id}`;
                  navigator.clipboard?.writeText(url);
                  setToast(`${w.name}님 연결 링크를 복사했습니다`);
                }} className="flex items-center gap-1" style={{ fontSize: 11, fontWeight: 800, color: C.sub, border: `1px solid ${C.line}`, padding: "5px 8px", flexShrink: 0 }}>
                  <Copy size={11} /> 링크
                </button>
                <button onClick={async (e) => {
                  e.stopPropagation();
                  try {
                    const r = await fetch("/api/onboard", { method: "POST", headers: { "Content-Type": "application/json", "x-admin-pin": String(data.settings.adminPin || "") }, body: JSON.stringify({ action: "create", workerId: w.id }) });
                    const j = await r.json().catch(() => ({}));
                    if (!j.token) { setToast(r.status === 401 ? "관리자 PIN이 맞지 않아 링크를 만들지 못했어요" : "정보 입력 링크를 만들지 못했어요"); return; }
                    const url = `${window.location.origin}/join/${j.token}`;
                    const text = `[(주)이엘씨_대치남] ${w.name}님, 근무 확정 안내드립니다. 근로계약서 작성에 필요한 정보를 아래 링크에서 직접 입력해 주세요. (7일간, 1회용)\n${url}`;
                    try { await navigator.clipboard.writeText(text); setToast(`${w.name}님 정보 입력 링크(안내 문구 포함)를 복사했습니다`); }
                    catch (err) { window.prompt("복사해서 보내 주세요", text); }
                  } catch (err) { setToast("정보 입력 링크를 만들지 못했어요"); }
                }} className="flex items-center gap-1" style={{ fontSize: 11, fontWeight: 800, color: "#fff", background: "#0369A1", padding: "5px 8px", flexShrink: 0 }}>
                  <Copy size={11} /> 정보입력
                </button>
              </div>
            </div>
          </Tile>
        ))}
      </Sec>

      {/* 근로계약서 */}
      <Sec title="근로계약서 (회사 정보 · 도장)">
        <Tile style={{ padding: 14 }}>
          <div style={{ fontSize: 11.5, color: C.sub, lineHeight: 1.6, marginBottom: 10 }}>
            여기 입력해둔 정보와 도장 이미지가, 근로계약서를 만들 때마다 자동으로 들어가요.
          </div>
          <Field label="상호 (근로계약서용)">
            <input value={settings.contractCompanyName || ""} placeholder="예: 주식회사 이엘씨" style={inputStyle}
              onChange={(e) => update((d) => ({ ...d, settings: { ...d.settings, contractCompanyName: e.target.value } }))} />
          </Field>
          <div className="mt-2.5">
            <Field label="대표자 성명">
              <input value={settings.companyRepName || ""} placeholder="예: 김지연" style={inputStyle}
                onChange={(e) => update((d) => ({ ...d, settings: { ...d.settings, companyRepName: e.target.value } }))} />
            </Field>
          </div>
          <div className="mt-2.5">
            <Field label="회사 주소">
              <input value={settings.companyAddress || ""} placeholder="예: 경기도 하남시 검단산로 63-11 3층" style={inputStyle}
                onChange={(e) => update((d) => ({ ...d, settings: { ...d.settings, companyAddress: e.target.value } }))} />
            </Field>
          </div>
          <div className="mt-3">
            <Eyebrow>회사 도장(직인) 이미지</Eyebrow>
            {settings.companySealFileId ? (
              <div className="flex items-center gap-3 mt-2">
                <img src={photoUrl(settings.companySealFileId)} style={{ width: 64, height: 64, objectFit: "contain", background: C.tileSoft, borderRadius: 6 }} />
                <button onClick={() => update((d) => ({ ...d, settings: { ...d.settings, companySealFileId: null } }))} style={{ fontSize: 12, color: C.coral, fontWeight: 700 }}>삭제</button>
              </div>
            ) : (
              <label className="flex items-center justify-center gap-1.5 mt-2" style={{ padding: "12px 0", border: `1.5px dashed ${C.line}`, cursor: "pointer", background: C.tileSoft }}>
                <Camera size={14} color={C.sub} />
                <span style={{ fontSize: 12.5, color: C.sub, fontWeight: 700 }}>{sealUploadBusy ? "업로드 중…" : "도장 이미지 선택 (배경 투명 PNG 권장)"}</span>
                <input type="file" accept="image/*" style={{ display: "none" }} disabled={sealUploadBusy}
                  onChange={(e) => { uploadSealFile(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
            )}
          </div>
        </Tile>
      </Sec>

      {/* 정산 */}
      <Sec title="정산 기준">
        <Tile style={{ padding: 14 }}>
          <Field label="회사명 · 정산서 머리글에 표시됩니다">
            <input value={settings.companyName || ""} placeholder="예: 한빛클린" style={inputStyle}
              onChange={(e) => update((d) => ({ ...d, settings: { ...d.settings, companyName: e.target.value } }))} />
          </Field>
          <div className="mb-3">
            <div className="mb-1.5"><Eyebrow>정산 방식</Eyebrow></div>
            <div className="grid grid-cols-2 gap-0.5" style={{ background: C.line }}>
              {[["shift", "타임제", "한 타임 단위로 지급"], ["hourly", "시간제", "실근무 시간 × 시급"]].map(([k, l, d2]) => (
                <button key={k} onClick={() => update((d) => ({ ...d, settings: { ...d.settings, payMode: k } }))}
                  className="py-2.5 px-2" style={{ background: settings.payMode === k ? C.aquaDeep : C.tileSoft, color: settings.payMode === k ? "#fff" : C.sub }}>
                  <div style={{ fontSize: 13.5, fontWeight: 800 }}>{l}</div>
                  <div style={{ fontSize: 10.5, marginTop: 2, opacity: 0.85 }}>{d2}</div>
                </button>
              ))}
            </div>
          </div>

          {settings.payMode === "shift" ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                <Field label="1타임 기본 시간">
                  <input type="number" step="0.5" value={settings.shiftHours} style={inputStyle}
                    onChange={(e) => update((d) => ({ ...d, settings: { ...d.settings, shiftHours: Number(e.target.value) || 0 } }))} />
                </Field>
                <Field label="1타임 지급액 (원)">
                  <input type="number" value={settings.shiftPay} style={inputStyle}
                    onChange={(e) => update((d) => ({ ...d, settings: { ...d.settings, shiftPay: Number(e.target.value) || 0 } }))} />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Field label="추가 인정 기준 (분 이상)">
                  <input type="number" value={settings.otThreshold} style={inputStyle}
                    onChange={(e) => update((d) => ({ ...d, settings: { ...d.settings, otThreshold: Number(e.target.value) || 1 } }))} />
                </Field>
                <Field label="추가 1회 지급액 (원)">
                  <input type="number" value={settings.otPay} style={inputStyle}
                    onChange={(e) => update((d) => ({ ...d, settings: { ...d.settings, otPay: Number(e.target.value) || 0 } }))} />
                </Field>
              </div>
              <Toggle label={`${settings.otThreshold}분마다 반복 가산`} first
                desc={settings.otRepeat
                  ? `${settings.otThreshold * 2}분 이상 초과하면 ${money(settings.otPay * 2)}원으로 늘어납니다`
                  : `얼마를 초과하든 ${money(settings.otPay)}원만 더합니다`}
                on={settings.otRepeat} onChange={(v) => update((d) => ({ ...d, settings: { ...d.settings, otRepeat: v } }))} />
              <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 12, marginTop: 4 }}>
                <Field label="부족 표시 기준 (분 이상)">
                  <input type="number" value={settings.shortThreshold} style={inputStyle}
                    onChange={(e) => update((d) => ({ ...d, settings: { ...d.settings, shortThreshold: Number(e.target.value) || 0 } }))} />
                </Field>
                <div style={{ fontSize: 11.5, color: C.sub, marginTop: -8, lineHeight: 1.6 }}>
                  기준보다 모자란 타임에 부족 표시가 붙습니다. 지급액은 그대로 {money(settings.shiftPay)}원입니다.
                </div>
              </div>
              <div style={{ background: C.tileSoft, padding: 12, marginTop: 14 }}>
                <Eyebrow>지금 설정으로 계산하면</Eyebrow>
                <div style={{ fontSize: 13.5, color: C.text, marginTop: 7, lineHeight: 1.8, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>
                  {[Math.round(settings.shiftHours * 60) - 20, Math.round(settings.shiftHours * 60) + 12,
                    Math.round(settings.shiftHours * 60) + settings.otThreshold,
                    Math.round(settings.shiftHours * 60) + settings.otThreshold * 2].map((m, i) => {
                    const fake = { clockIn: new Date(2020, 0, 1, 8, 0).toISOString(), clockOut: new Date(2020, 0, 1, 8, 0, 0).toISOString() };
                    const q = calcPay({ ...fake, clockOut: new Date(2020, 0, 1, 8, m).toISOString() }, null, settings);
                    return (
                      <div key={i} className="flex items-center justify-between">
                        <span style={{ color: C.sub }}>{minStr(m)} 근무</span>
                        <span style={{ fontWeight: 800, color: q.blocks ? C.coral : q.shortMin >= settings.shortThreshold ? C.red : C.text }}>
                          {money(q.pay)}원{q.blocks ? ` (추가 ${q.blocks}회)` : q.shortMin >= settings.shortThreshold ? ` (부족 −${minStr(q.shortMin)})` : ""}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <Field label="기본 시급 (원)">
                  <input type="number" value={settings.wage} onChange={(e) => update((d) => ({ ...d, settings: { ...d.settings, wage: Number(e.target.value) || 0 } }))} style={inputStyle} />
                </Field>
                <Field label="1일 소정근로 (시간)">
                  <input type="number" step="0.5" value={settings.stdHours} onChange={(e) => update((d) => ({ ...d, settings: { ...d.settings, stdHours: Number(e.target.value) || 0 } }))} style={inputStyle} />
                </Field>
              </div>
              <Toggle label="휴게시간 자동 차감" first desc="4시간 근무 시 30분, 8시간 이상 60분을 뺍니다"
                on={settings.autoBreak} onChange={(v) => update((d) => ({ ...d, settings: { ...d.settings, autoBreak: v } }))} />
              <Toggle label="연장근로 1.5배 적용" desc="1일 소정시간을 넘긴 시간에 가산 수당을 계산합니다"
                on={settings.otPremium} onChange={(v) => update((d) => ({ ...d, settings: { ...d.settings, otPremium: v } }))} />
            </>
          )}
        </Tile>
      </Sec>

      {/* 서명 대기 중인 근로계약서 요청 */}
      {(data.contractRequests || []).length > 0 && (
        <Sec title={`근로계약서 서명 대기 중 (${(data.contractRequests || []).length}건)`}>
          <Tile>
            <div style={{ fontSize: 11.5, color: C.sub, lineHeight: 1.6 }}>
              근무자가 아직 서명을 완료하지 않은 요청이에요. 눌러서 내용을 고쳐 다시 보내거나, 취소할 수 있어요.
            </div>
          </Tile>
          {(data.contractRequests || []).map((r) => (
            <Tile key={r.id} onClick={() => openEditPendingRequest(r)} style={{ padding: "12px 14px" }}>
              <div className="flex items-center justify-between">
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: C.text }}>{r.workerName}</div>
                  <div style={{ fontSize: 11.5, color: C.sub, marginTop: 2 }}>
                    {r.contractStart} ~ {r.contractEnd} · {r.siteName || "현장 미지정"}
                  </div>
                  <div style={{ fontSize: 10.5, color: C.sub, marginTop: 1 }}>
                    {new Date(r.createdAt).toLocaleDateString("ko-KR")} 요청됨
                  </div>
                </div>
                <div className="flex items-center gap-3" style={{ flexShrink: 0 }}>
                  <span className="flex items-center gap-1" style={{ fontSize: 12, color: C.aquaDeep, fontWeight: 700 }}>
                    <Pencil size={12} /> 수정
                  </span>
                  <button onClick={(e) => { e.stopPropagation(); cancelContractRequest(r); }} className="flex items-center gap-1" style={{ fontSize: 12, color: C.coral, fontWeight: 700 }}>
                    <X size={13} /> 취소
                  </button>
                </div>
              </div>
            </Tile>
          ))}
        </Sec>
      )}

      <PunchAuditPanel data={data} setToast={setToast} />
      <ChecklistAdminPanel data={data} />

      {/* 용품 구매 정보(자주 사는 품목 미리 등록) */}
      <Sec title="공통 체크리스트 항목 (관리자 사이트와 연결 안 한 현장의 일일 항목)" right={
        <button onClick={startEditChecklistItems} className="flex items-center gap-1" style={{ color: C.aqua, fontSize: 12, fontWeight: 700 }}><Pencil size={12} /> 편집</button>}>
        <Tile>
          <div style={{ fontSize: 11.5, color: C.sub, lineHeight: 1.6 }}>
            "일일체크리스트 대상 현장"으로 켜둔 현장의 팀장에게 매일 이 항목들이 예/아니오 체크리스트로 나타나요.
          </div>
        </Tile>
        {(data.checklistItems || []).length === 0 && <Tile><div style={{ color: C.sub, fontSize: 13 }}>등록된 항목이 없습니다.</div></Tile>}
        {(data.checklistItems || []).map((it, i) => (
          <Tile key={it.id} style={{ padding: "10px 14px" }}>
            <span style={{ fontSize: 13.5, color: C.text }}>{i + 1}. {it.text}</span>
          </Tile>
        ))}
      </Sec>

      <Modal open={!!checklistItemsDraft} onClose={() => setChecklistItemsDraft(null)}>
        {checklistItemsDraft && (
          <>
            <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>일일체크리스트 항목 편집</div>
            <div style={{ fontSize: 12, color: C.sub, marginTop: 3, marginBottom: 12 }}>예/아니오로 체크하는 항목들이에요.</div>
            <div className="flex flex-col gap-2">
              {checklistItemsDraft.map((it, i) => (
                <div key={it.id} className="flex items-center gap-2">
                  <input value={it.text} onChange={(e) => {
                    const next = [...checklistItemsDraft]; next[i] = { ...it, text: e.target.value };
                    setChecklistItemsDraft(next);
                  }} style={inputStyle} />
                  <button onClick={() => setChecklistItemsDraft(checklistItemsDraft.filter((_, idx) => idx !== i))}><X size={16} color={C.sub} /></button>
                </div>
              ))}
            </div>
            <button onClick={() => setChecklistItemsDraft([...checklistItemsDraft, { id: uid(), text: "" }])}
              className="flex items-center gap-1 mt-2" style={{ fontSize: 12, fontWeight: 800, color: C.aquaDeep }}>
              <Plus size={13} /> 항목 추가
            </button>
            <div className="grid grid-cols-2 gap-2 mt-4">
              <Btn kind="ghost" full onClick={() => setChecklistItemsDraft(null)}>취소</Btn>
              <Btn full onClick={saveChecklistItems}>저장</Btn>
            </div>
          </>
        )}
      </Modal>

      <Sec title="용품 구매 정보 (자주 사는 품목)" right={
        <button onClick={openNewCatalog} className="flex items-center gap-1" style={{ color: C.aqua, fontSize: 12, fontWeight: 700 }}><Plus size={13} /> 추가</button>}>
        <Tile>
          <div style={{ fontSize: 11.5, color: C.sub, lineHeight: 1.6 }}>
            자주 구매하는 용품의 <b style={{ color: C.text }}>업체·구매방식·단가</b>를 미리 등록해두면, 근무자가 그 이름으로 요청했을 때 "구매 정보 입력"에서 자동으로 채워져요. 한 품목을 여러 업체에서 구매하신다면 업체를 여러 개 등록해두고 그때그때 고를 수 있어요.
          </div>
        </Tile>
        {(data.supplyCatalog || []).length === 0 && <Tile><div style={{ color: C.sub, fontSize: 13 }}>등록된 품목이 없습니다.</div></Tile>}
        {(data.supplyCatalog || []).map((c) => (
          <Tile key={c.id} onClick={() => setCatalogEdit({ id: c.id, itemName: c.itemName, vendors: (c.vendors && c.vendors.length > 0 ? c.vendors : [{ vendor: "", method: "online", unitPrice: null }]).map((v) => ({ ...v, unitPrice: v.unitPrice != null ? String(v.unitPrice) : "" })) })} style={{ padding: "12px 14px" }}>
            <div className="flex items-center justify-between">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: C.text }}>{c.itemName}</div>
                {(c.vendors || []).length === 0 ? (
                  <div style={{ fontSize: 12, color: C.sub, marginTop: 2 }}>등록된 구매처 없음</div>
                ) : (
                  <div style={{ fontSize: 12, color: C.sub, marginTop: 2 }}>
                    {c.vendors.map((v, i) => (
                      <div key={i}>{v.vendor} · {v.method === "offline" ? "오프라인" : "온라인"}{v.unitPrice != null ? ` · 단가 ${money(v.unitPrice)}원` : ""}</div>
                    ))}
                  </div>
                )}
              </div>
              <Pencil size={14} color={C.sub} style={{ flexShrink: 0 }} />
            </div>
          </Tile>
        ))}
      </Sec>

      <Modal open={!!catalogEdit} onClose={() => setCatalogEdit(null)}>
        {catalogEdit && (
          <>
            <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>용품 구매 정보 {catalogEdit.id ? "수정" : "추가"}</div>
            <div className="mt-4 flex flex-col gap-2.5">
              <Field label="① 제품명">
                <input value={catalogEdit.itemName} onChange={(e) => setCatalogEdit((f) => ({ ...f, itemName: e.target.value }))}
                  placeholder="예: 고무장갑, 대걸레, 쓰레기봉투 20L" style={inputStyle} />
              </Field>
              <div>
                <Eyebrow>구매처 (여러 곳 등록 가능)</Eyebrow>
                <div className="flex flex-col gap-2 mt-2">
                  {catalogEdit.vendors.map((v, i) => (
                    <div key={i} style={{ background: C.tileSoft, padding: 10 }}>
                      <div className="flex items-center justify-end mb-1">
                        {catalogEdit.vendors.length > 1 && (
                          <button onClick={() => removeCatalogVendor(i)}><X size={16} color={C.sub} /></button>
                        )}
                      </div>
                      <Field label="② 구매 방식">
                        <div className="grid grid-cols-2 gap-1.5">
                          {[["online", "온라인"], ["offline", "오프라인"]].map(([k, l]) => (
                            <button key={k} onClick={() => {
                              const vendors = [...catalogEdit.vendors]; vendors[i] = { ...v, method: k };
                              setCatalogEdit((f) => ({ ...f, vendors }));
                            }} style={{ padding: "8px 0", fontSize: 12, fontWeight: 800, background: v.method === k ? C.aquaDeep : C.tile, color: v.method === k ? "#fff" : C.sub }}>{l}</button>
                          ))}
                        </div>
                      </Field>
                      <div className="mt-1.5">
                        <Field label="③ 구매처 (업체명)">
                          <input value={v.vendor} onChange={(e) => {
                            const vendors = [...catalogEdit.vendors]; vendors[i] = { ...v, vendor: e.target.value };
                            setCatalogEdit((f) => ({ ...f, vendors }));
                          }} placeholder="예: 쿠팡, 다이소 강남점" style={{ ...inputStyle, background: C.tile }} />
                        </Field>
                      </div>
                      <div className="mt-1.5">
                        <Field label="④ 단가 (원, 부가세 별도)">
                          <input type="number" value={v.unitPrice} onChange={(e) => {
                            const vendors = [...catalogEdit.vendors]; vendors[i] = { ...v, unitPrice: e.target.value };
                            setCatalogEdit((f) => ({ ...f, vendors }));
                          }} placeholder="이 업체에서의 단가 (원)" style={{ ...inputStyle, background: C.tile }} />
                        </Field>
                      </div>
                    </div>
                  ))}
                </div>
                <button onClick={addCatalogVendor} className="flex items-center gap-1 mt-2" style={{ fontSize: 12, fontWeight: 800, color: C.aquaDeep }}>
                  <Plus size={13} /> 구매처 추가
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-4">
              {catalogEdit.id ? <Btn kind="danger" full onClick={() => removeCatalog(catalogEdit.id)}><span className="flex items-center justify-center gap-1.5"><Trash2 size={14} /> 삭제</span></Btn>
                : <Btn kind="ghost" full onClick={() => setCatalogEdit(null)}>취소</Btn>}
              <Btn full onClick={saveCatalog}>저장</Btn>
            </div>
          </>
        )}
      </Modal>

      {/* 휴무 기간(방학 등) 관리 */}
      <Sec title="휴무 기간 · 방학 등" right={
        <button onClick={openNewClosure} className="flex items-center gap-1" style={{ color: C.aqua, fontSize: 12, fontWeight: 700 }}><Plus size={13} /> 추가</button>}>
        <Tile>
          <div style={{ fontSize: 11.5, color: C.sub, lineHeight: 1.6 }}>
            공휴일과는 별개로, 학원 방학처럼 <b style={{ color: C.text }}>특정 현장(또는 전체)이 통째로 쉬는 기간</b>을 미리 등록해두면, 그 기간엔 캘린더와 출근 현황판에 "휴무 기간"으로 표시되고 결근으로 잡히지 않아요. 급여 배율은 붙지 않아요.
          </div>
        </Tile>
        {(data.closurePeriods || []).length === 0 && <Tile><div style={{ color: C.sub, fontSize: 13 }}>등록된 휴무 기간이 없습니다.</div></Tile>}
        {(data.closurePeriods || []).map((c) => (
          <Tile key={c.id} onClick={() => setClosureEdit({ ...c, recurringDays: c.recurringDays || [] })} style={{ padding: "12px 14px" }}>
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-center gap-1.5">
                  <span style={{ fontSize: 14, fontWeight: 800, color: C.text }}>{c.label}</span>
                  {c.recurringDays?.length > 0 && (
                    <span style={{ fontSize: 9.5, fontWeight: 900, color: "#fff", background: "#0369A1", padding: "1px 5px", whiteSpace: "nowrap" }}>
                      매주 {c.recurringDays.slice().sort().map((d) => WD[d]).join("·")}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 12, color: C.sub, marginTop: 2, fontFamily: MONO }}>
                  {c.startDate} ~ {c.endDate} · {(!c.siteIds || c.siteIds.length === 0) ? "전체 현장" : c.siteIds.map((id) => sites.find((s) => s.id === id)?.name).filter(Boolean).join("·")}
                </div>
              </div>
              <Pencil size={14} color={C.sub} />
            </div>
          </Tile>
        ))}
      </Sec>

      <Modal open={!!closureEdit} onClose={() => setClosureEdit(null)}>
        {closureEdit && (
          <>
            <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>휴무 기간 {closureEdit.id ? "수정" : "추가"}</div>
            <div className="mt-4 flex flex-col gap-2.5">
              <Field label="이름">
                <input value={closureEdit.label} onChange={(e) => {
                  const label = e.target.value;
                  setClosureEdit((f) => ({ ...f, label, ...(f.sendNotice ? defaultClosureNotice(label, f.startDate, f.endDate, f.recurringDays) : {}) }));
                }} placeholder="예: 겨울방학, 화요일 휴진" style={inputStyle} />
              </Field>

              <Field label="휴무 방식">
                <div className="grid grid-cols-2 gap-1.5">
                  {[["range", "특정 기간 전체"], ["weekly", "매주 반복 요일"]].map(([k, l]) => (
                    <button key={k} onClick={() => setClosureEdit((f) => {
                      const recurringDays = k === "weekly" ? (f.recurringDays?.length ? f.recurringDays : [2]) : [];
                      return { ...f, recurringDays, ...(f.sendNotice ? defaultClosureNotice(f.label, f.startDate, f.endDate, recurringDays) : {}) };
                    })}
                      style={{ padding: "9px 0", fontSize: 12.5, fontWeight: 800, background: (k === "weekly" ? (closureEdit.recurringDays?.length > 0) : !(closureEdit.recurringDays?.length > 0)) ? C.aquaDeep : C.tileSoft, color: (k === "weekly" ? (closureEdit.recurringDays?.length > 0) : !(closureEdit.recurringDays?.length > 0)) ? "#fff" : C.sub }}>
                      {l}
                    </button>
                  ))}
                </div>
              </Field>

              {closureEdit.recurringDays?.length > 0 && (
                <Field label="반복 요일 (여러 개 선택 가능)">
                  <div className="grid grid-cols-7 gap-1">
                    {WD.map((wd, i) => {
                      const on = closureEdit.recurringDays.includes(i);
                      return (
                        <button key={i} onClick={() => setClosureEdit((f) => {
                          const recurringDays = on ? f.recurringDays.filter((x) => x !== i) : [...f.recurringDays, i];
                          return { ...f, recurringDays, ...(f.sendNotice ? defaultClosureNotice(f.label, f.startDate, f.endDate, recurringDays) : {}) };
                        })}
                          style={{ padding: "8px 0", fontSize: 12.5, fontWeight: 800, background: on ? C.aquaDeep : C.tileSoft, color: on ? "#fff" : C.sub }}>
                          {wd}
                        </button>
                      );
                    })}
                  </div>
                </Field>
              )}

              <div className="grid grid-cols-2 gap-2">
                <Field label={closureEdit.recurringDays?.length > 0 ? "적용 시작일" : "시작일"}>
                  <input type="date" value={closureEdit.startDate} onChange={(e) => {
                    const startDate = e.target.value;
                    setClosureEdit((f) => ({ ...f, startDate, ...(f.sendNotice ? defaultClosureNotice(f.label, startDate, f.endDate, f.recurringDays) : {}) }));
                  }} style={inputStyle} />
                </Field>
                <Field label={closureEdit.recurringDays?.length > 0 ? "적용 종료일" : "종료일"}>
                  <input type="date" value={closureEdit.endDate} onChange={(e) => {
                    const endDate = e.target.value;
                    setClosureEdit((f) => ({ ...f, endDate, ...(f.sendNotice ? defaultClosureNotice(f.label, f.startDate, endDate, f.recurringDays) : {}) }));
                  }} style={inputStyle} />
                </Field>
              </div>
              {closureEdit.recurringDays?.length > 0 && (
                <div style={{ fontSize: 11, color: C.sub, marginTop: -6 }}>
                  이 기간 안에서, 위에서 고른 요일마다 매번 반복 적용돼요. 계속 반복하고 싶으면 종료일을 넉넉히(예: 1년 뒤) 잡아두세요.
                </div>
              )}
              <Field label="적용 현장 (비워두면 전체 현장)">
                <div className="flex flex-wrap gap-1.5">
                  {sites.length === 0 && <div style={{ fontSize: 12.5, color: C.sub }}>등록된 현장이 없습니다.</div>}
                  {sites.map((s) => {
                    const on = (closureEdit.siteIds || []).includes(s.id);
                    return (
                      <button key={s.id} onClick={() => setClosureEdit((f) => ({
                        ...f, siteIds: on ? f.siteIds.filter((x) => x !== s.id) : [...(f.siteIds || []), s.id],
                      }))}
                        style={{ padding: "7px 11px", fontSize: 12.5, fontWeight: 800, background: on ? C.aquaDeep : C.tileSoft, color: on ? "#fff" : C.sub }}>
                        {s.name}
                      </button>
                    );
                  })}
                </div>
              </Field>

              <label className="flex items-center gap-2 mt-1" style={{ cursor: "pointer" }}>
                <input type="checkbox" checked={closureEdit.sendNotice}
                  onChange={(e) => setClosureEdit((f) => ({
                    ...f, sendNotice: e.target.checked,
                    ...(e.target.checked && !f.title ? defaultClosureNotice(f.label, f.startDate, f.endDate, f.recurringDays) : {}),
                  }))} />
                <span style={{ fontSize: 13, fontWeight: 800, color: C.text }}>저장하면서 근무자들에게 공지도 함께 보내기</span>
              </label>

              {closureEdit.sendNotice && (
                <div style={{ background: C.tileSoft, padding: 12 }}>
                  <Field label="공지 제목">
                    <input value={closureEdit.title} onChange={(e) => setClosureEdit((f) => ({ ...f, title: e.target.value }))} style={{ ...inputStyle, background: C.tile }} />
                  </Field>
                  <div className="mt-2.5">
                    <Field label="공지 내용 (자동으로 채워드렸어요, 자유롭게 수정하세요)">
                      <textarea value={closureEdit.message} onChange={(e) => setClosureEdit((f) => ({ ...f, message: e.target.value }))}
                        rows={4} style={{ ...inputStyle, background: C.tile, resize: "none" }} />
                    </Field>
                  </div>
                  <div style={{ fontSize: 11, color: C.sub, marginTop: 6 }}>
                    {(closureEdit.siteIds && closureEdit.siteIds.length > 0)
                      ? `적용 현장(${closureEdit.siteIds.map((id) => sites.find((s) => s.id === id)?.name).filter(Boolean).join("·")}) 근무자에게만 전달돼요.`
                      : "전체 근무자에게 전달돼요."}
                  </div>
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 mt-4">
              {closureEdit.id ? <Btn kind="danger" full onClick={() => removeClosure(closureEdit.id)}><span className="flex items-center justify-center gap-1.5"><Trash2 size={14} /> 삭제</span></Btn>
                : <Btn kind="ghost" full onClick={() => setClosureEdit(null)}>취소</Btn>}
              <Btn full onClick={saveClosure}>{closureEdit.sendNotice ? "저장하고 공지 보내기" : "저장"}</Btn>
            </div>
          </>
        )}
      </Modal>

      {/* 공휴일 관리 */}
      <Sec title="공휴일 · 휴일수당">
        <Tile>
          <div className="grid grid-cols-2 gap-2">
            <Field label="공휴일 배율 (배)">
              <input type="number" step="0.1" min="1" value={settings.holidayMultiplier ?? 1.5}
                onChange={(e) => update((d) => ({ ...d, settings: { ...d.settings, holidayMultiplier: Number(e.target.value) || 1 } }))}
                style={inputStyle} />
            </Field>
            <Field label="공휴일 날짜 추가">
              <input type="date" style={inputStyle}
                onChange={(e) => {
                  const v = e.target.value;
                  if (!v) return;
                  update((d) => ({
                    ...d,
                    settings: {
                      ...d.settings,
                      holidays: d.settings.holidays.includes(v) ? d.settings.holidays : [...d.settings.holidays, v].sort(),
                    },
                  }));
                  setToast(`${v}를 공휴일로 추가했습니다`);
                  e.target.value = "";
                }} />
            </Field>
          </div>
          <div style={{ fontSize: 11.5, color: C.sub, marginTop: -6, lineHeight: 1.6 }}>
            등록된 날짜에 근무한 시간은 시급(또는 타임 지급액)의 {settings.holidayMultiplier ?? 1.5}배로 자동 계산됩니다.
          </div>

          <div className="flex gap-2" style={{ marginTop: 10 }}>
            {Object.keys(KR_HOLIDAYS).map((year) => (
              <button key={year}
                onClick={() => {
                  const dates = KR_HOLIDAYS[year].map(([d]) => d);
                  update((d) => ({
                    ...d,
                    settings: {
                      ...d.settings,
                      holidays: Array.from(new Set([...d.settings.holidays, ...dates])).sort(),
                    },
                  }));
                  setToast(`${year}년 공휴일 ${dates.length}일을 채웠습니다`);
                }}
                style={{
                  flex: 1, padding: "10px 0", fontSize: 12.5, fontWeight: 800,
                  background: C.tileSoft, border: `1px solid ${C.line}`, color: C.text,
                }}>
                {year}년 공휴일 자동 채우기
              </button>
            ))}
          </div>
          <div style={{ fontSize: 11, color: C.sub, marginTop: 6, lineHeight: 1.6 }}>
            정부 발표(관공서의 공휴일에 관한 규정) 기준 날짜예요. 근로자의 날(5/1)도 포함되어 있어요 — 5인 미만 사업장이라도 근로기준법상 유급휴일이라 근무 시 수당 대상이에요. 실제 지정 여부는 자유롭게 태그를 눌러 빼실 수 있어요.
          </div>

          {settings.holidays && settings.holidays.length > 0 ? (
            <div className="flex flex-wrap gap-1.5" style={{ marginTop: 10 }}>
              {settings.holidays.map((h) => {
                const label = Object.values(KR_HOLIDAYS).flat().find(([d]) => d === h)?.[1];
                return (
                  <button key={h} onClick={() => update((d) => ({ ...d, settings: { ...d.settings, holidays: d.settings.holidays.filter((x) => x !== h) } }))}
                    style={{
                      display: "flex", alignItems: "center", gap: 5, padding: "6px 10px",
                      background: C.tileSoft, border: `1px solid ${C.line}`, fontSize: 13.5, fontFamily: MONO, fontVariantNumeric: "tabular-nums", color: C.text,
                    }}>
                    {h}{label ? ` ${label}` : ""} <X size={12} color={C.sub} />
                  </button>
                );
              })}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: C.sub, marginTop: 10 }}>등록된 공휴일이 없습니다.</div>
          )}
        </Tile>
      </Sec>

      {/* 기기 변경 이력 */}
      {data.bindLog.length > 0 && (
        <Sec title="기기 변경 이력">
          {data.bindLog.slice(0, 8).map((l, i) => (
            <Tile key={i} soft style={{ padding: "10px 14px" }}>
              <div className="flex items-center gap-2">
                <ShieldAlert size={13} color={C.amber} style={{ flexShrink: 0 }} />
                <span style={{ fontSize: 12.5, color: C.text, fontWeight: 700 }}>
                  {workers.find((w) => w.id === l.workerId)?.name || "삭제된 근무자"} 님이 다른 기기로 연결됨
                </span>
              </div>
              <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3, fontFamily: MONO, fontVariantNumeric: "tabular-nums", marginLeft: 21 }}>
                {l.at.slice(0, 10)} {l.at.slice(11, 16)} · {l.from} → {l.to}
              </div>
            </Tile>
          ))}
        </Sec>
      )}

      <Sec title="보안 · 데이터">
        <Tile style={{ padding: 14 }}>
          <div style={{ color: C.sub, fontSize: 12.5, lineHeight: 1.6 }}>
            근무 기록과 급여는 관리자 PIN을 아는 사람만 볼 수 있습니다. 출퇴근 탭으로 나가면 자동으로 다시 잠깁니다.
          </div>
          <div style={{ marginTop: 10, background: C.tileSoft, padding: "9px 11px", fontSize: 12, lineHeight: 1.6, color: C.text }}>
            <b>백업</b> · 마지막 내려받기: {lastBackup ? lastBackup : "아직 없음"}<br />
            <span style={{ color: C.sub }}>근무자·현장·근무 기록·급여 설정·재고·용품 요청 등 앱의 모든 기록이 파일 하나로 저장돼요. 사진·영상·계약서 파일과 품의서는 포함되지 않아요. 파일에 개인정보가 들어 있으니 안전한 곳에만 보관하세요.</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Btn small kind="ghost" onClick={() => setPinEdit({ a: "", b: "" })}>PIN 변경</Btn>
            <Btn small onClick={downloadBackup}>📥 데이터 백업 내려받기</Btn>
            {workers.length === 0 && <Btn small kind="ghost" onClick={() => update(sampleData())}>샘플 데이터 넣기</Btn>}
            <Btn small kind="danger" onClick={() => setReset(true)}>전체 초기화</Btn>
          </div>
        </Tile>
      </Sec>

      {/* 기기 연결 모달 */}
      <Modal open={!!bind} onClose={() => setBind(null)} title="이 기기에 연결할 근무자">
        {bind && (
          <>
            <div style={{ fontSize: 12.5, color: C.sub, lineHeight: 1.6, marginBottom: 12 }}>
              연결한 뒤에는 이 휴대폰의 모든 출퇴근이 이 사람 이름으로 남습니다. 근무자 본인 휴대폰에서 설정해 주세요.
            </div>
            <div className="flex flex-col gap-0.5" style={{ background: C.line }}>
              {workers.map((w) => (
                <Tile key={w.id} onClick={() => doBind(w.id)} style={{ padding: "13px 14px" }}>
                  <div className="flex items-center justify-between">
                    <span style={{ fontWeight: 800, fontSize: 15, color: C.text }}>{w.name}</span>
                    {w.id === dev.workerId && <Check size={17} color={C.aquaDeep} />}
                  </div>
                </Tile>
              ))}
              {workers.length === 0 && <Tile><div style={{ color: C.sub, fontSize: 13 }}>먼저 근무자를 등록하세요.</div></Tile>}
            </div>
          </>
        )}
      </Modal>

      {/* 현장 편집 */}
      <Modal open={!!sEdit} onClose={() => { setSEdit(null); setCap("idle"); }} title={sEdit?.id ? "현장 수정" : "현장 추가"}>
        {sEdit && (
          <>
            <Field label="현장 이름"><input value={sEdit.name} onChange={(e) => setSEdit({ ...sEdit, name: e.target.value })} placeholder="예: 강남타워" style={inputStyle} /></Field>

            <div className="mb-3" style={{ background: C.tileSoft, border: `1px solid ${C.line}`, padding: 13 }}>
              <Eyebrow>현장 좌표</Eyebrow>

              <div style={{ fontSize: 12, color: C.sub, marginTop: 6, marginBottom: 8, lineHeight: 1.6 }}>
                주소로 검색하거나, 현장에 도착해서 GPS로 등록하세요.
              </div>
              <div className="flex gap-1.5">
                <input value={addrQ} onChange={(e) => setAddrQ(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") searchAddr(); }}
                  placeholder="예: 서울 강남구 테헤란로 123" style={{ ...inputStyle, background: C.tile, flex: 1 }} />
                <button onClick={searchAddr} disabled={addrState === "loading"}
                  style={{ background: C.aquaDeep, color: "#fff", padding: "0 16px", fontSize: 13, fontWeight: 800, flexShrink: 0 }}>
                  {addrState === "loading" ? <Loader2 size={15} className="animate-spin" /> : "검색"}
                </button>
              </div>
              {addrState === "fail" && (
                <div style={{ color: C.amber, fontSize: 11.5, marginTop: 6, fontWeight: 700 }}>
                  주소를 찾지 못했습니다. 조금 더 정확하게(도로명+건물번호) 입력하거나 아래 GPS 방식을 이용하세요.
                </div>
              )}
              {addrResults.length > 0 && (
                <div className="mt-2 flex flex-col gap-0.5">
                  {addrResults.map((item, i) => (
                    <button key={i} onClick={() => pickAddr(item)} className="text-left"
                      style={{ background: C.tile, border: `1px solid ${C.line}`, padding: "9px 10px", fontSize: 12.5, color: C.text, lineHeight: 1.4 }}>
                      {item.display_name}
                    </button>
                  ))}
                </div>
              )}

              <div style={{ height: 1, background: C.line, margin: "12px 0" }} />

              <div style={{ fontSize: 12, color: C.sub, lineHeight: 1.6 }}>
                현장에 도착해서 아래 버튼을 누르면 지금 서 있는 자리가 현장 중심으로 등록됩니다. 건물 정문 앞이 가장 정확합니다.
              </div>
              <div className="mt-3">
                <Btn small full onClick={capture} disabled={cap === "loading"}>
                  <span className="flex items-center justify-center gap-2">
                    {cap === "loading" ? <Loader2 size={14} className="animate-spin" /> : <Crosshair size={14} />}
                    {cap === "loading" ? "위치 확인 중…" : "현재 위치로 등록"}
                  </span>
                </Btn>
              </div>
              {cap === "fail" && <div style={{ color: C.amber, fontSize: 11.5, marginTop: 8, fontWeight: 700 }}>위치를 가져오지 못했습니다. 실외에서 다시 시도하거나 아래에 직접 입력하세요.</div>}
              {cap === "ok" && <div style={{ color: C.aquaDeep, fontSize: 13, marginTop: 8, fontWeight: 700, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>등록됨{sEdit.acc ? ` · 오차 ±${sEdit.acc}m` : ""}</div>}
              <div className="grid grid-cols-2 gap-2 mt-3">
                <Field label="위도"><input value={sEdit.lat ?? ""} onChange={(e) => setSEdit({ ...sEdit, lat: e.target.value })} placeholder="37.4979" style={{ ...inputStyle, fontFamily: MONO, fontVariantNumeric: "tabular-nums", background: C.tile }} /></Field>
                <Field label="경도"><input value={sEdit.lng ?? ""} onChange={(e) => setSEdit({ ...sEdit, lng: e.target.value })} placeholder="127.0276" style={{ ...inputStyle, fontFamily: MONO, fontVariantNumeric: "tabular-nums", background: C.tile }} /></Field>
              </div>
            </div>

            <div className="mb-3" style={{ background: C.tileSoft, border: `1px solid ${C.line}`, padding: 13 }}>
              <Eyebrow>근무 요일 · 시간 (선택)</Eyebrow>
              <div style={{ fontSize: 11.5, color: C.sub, marginTop: 5, marginBottom: 8, lineHeight: 1.5 }}>
                이 현장에서 정기적으로 근무하는 요일과 시간대를 기록해 두면, 근무자·관리자 화면에 참고용으로 표시돼요. 출퇴근 자체를 막지는 않아요.
              </div>
              <div className="grid grid-cols-7 gap-1">
                {WD.map((w, i) => {
                  const on = (sEdit.workDays || []).includes(i);
                  return (
                    <button key={i} onClick={() => {
                      const cur = sEdit.workDays || [];
                      setSEdit({ ...sEdit, workDays: on ? cur.filter((x) => x !== i) : [...cur, i].sort() });
                    }} style={{
                      padding: "8px 0", fontSize: 12.5, fontWeight: 800,
                      background: on ? C.aquaDeep : C.tile, color: on ? "#fff" : C.sub,
                      border: `1px solid ${on ? C.aquaDeep : C.line}`,
                    }}>{w}</button>
                  );
                })}
              </div>
              <div className="grid grid-cols-2 gap-2 mt-2.5">
                <Field label="시작 시간"><input type="time" value={sEdit.startTime || ""} onChange={(e) => setSEdit({ ...sEdit, startTime: e.target.value })} style={inputStyle} /></Field>
                <Field label="종료 시간"><input type="time" value={sEdit.endTime || ""} onChange={(e) => setSEdit({ ...sEdit, endTime: e.target.value })} style={inputStyle} /></Field>
              </div>
            </div>

            <UmbrellaConfigEditor sEdit={sEdit} setSEdit={setSEdit} data={data} setToast={setToast} />
            {sEdit.id && (data.sites || []).find((x) => x.id === sEdit.id)?.umbrella?.enabled && (
              <UmbrellaAdminPanel site={(data.sites || []).find((x) => x.id === sEdit.id)} setToast={setToast} />
            )}

            <ChecklistLinkEditor sEdit={sEdit} setSEdit={setSEdit} data={data} setToast={setToast} />

            {sEdit.id && (
              <div className="mb-3" style={{ background: C.tileSoft, border: `1px solid ${C.line}`, padding: 13 }}>
                <Eyebrow>현장 매뉴얼</Eyebrow>
                <div style={{ fontSize: 11.5, color: C.sub, marginTop: 5, marginBottom: 10, lineHeight: 1.5 }}>
                  PDF, 이미지 등을 올려두면 이 현장 소속 근무자·팀장이 앱에서 열람·다운로드할 수 있어요.
                </div>
                {(data.siteManuals || []).filter((m) => m.siteId === sEdit.id).map((m) => (
                  <div key={m.id} className="flex items-center justify-between" style={{ padding: "8px 0", borderBottom: `1px solid ${C.line}` }}>
                    <a href={photoUrl(m.fileId)} target="_blank" rel="noreferrer" className="flex items-center gap-2" style={{ minWidth: 0 }}>
                      <FileText size={14} color={C.aquaDeep} style={{ flexShrink: 0 }} />
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.fileName}</span>
                    </a>
                    <button onClick={() => { if (window.confirm(`"${m.fileName}" 파일을 정말 삭제할까요?`)) removeManual(m.id); }} style={{ flexShrink: 0 }}><X size={14} color={C.sub} /></button>
                  </div>
                ))}
                <label style={{
                  display: "flex", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 10,
                  border: `1.5px dashed ${C.line}`, padding: "10px 0", cursor: "pointer", fontSize: 12.5, fontWeight: 800, color: C.aquaDeep,
                }}>
                  {manualBusy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                  {manualBusy ? "업로드 중…" : "매뉴얼 파일 추가"}
                  <input type="file" accept=".pdf,image/*" style={{ display: "none" }} disabled={manualBusy}
                    onChange={(e) => { uploadManualFile(sEdit.id, sEdit.name, e.target.files?.[0]); e.target.value = ""; }} />
                </label>
              </div>
            )}

            <div className="mb-3">
              <div className="mb-1.5"><Eyebrow>허용 반경</Eyebrow></div>
              <div className="grid grid-cols-3 gap-0.5" style={{ background: C.line }}>
                {[50, 100, 150, 200, 300, 500].map((r) => (
                  <button key={r} onClick={() => setSEdit({ ...sEdit, radius: r })} className="py-2.5"
                    style={{ background: Number(sEdit.radius) === r ? C.aquaDeep : C.tileSoft, color: Number(sEdit.radius) === r ? "#fff" : C.sub, fontSize: 13, fontWeight: 800, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>
                    {r}m
                  </button>
                ))}
              </div>
              <div style={{ fontSize: 11.5, color: C.sub, marginTop: 7, lineHeight: 1.5 }}>
                건물 한 동이면 100~150m, 넓은 단지나 지하 작업이 많으면 200~300m를 권합니다.
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 mt-1">
              {sEdit.id
                ? <Btn kind="danger" full onClick={() => { update((d) => ({ ...d, sites: d.sites.filter((x) => x.id !== sEdit.id) })); setSEdit(null); setToast("현장을 삭제했습니다"); }}>
                    <span className="flex items-center justify-center gap-1.5"><Trash2 size={14} /> 삭제</span>
                  </Btn>
                : <Btn kind="ghost" full onClick={() => setSEdit(null)}>취소</Btn>}
              <Btn full onClick={saveSite}>저장</Btn>
            </div>
          </>
        )}
      </Modal>

      {/* 근무자 편집 */}
      <Modal open={!!wEdit} onClose={() => setWEdit(null)} title={wEdit?.id ? "근무자 수정" : "근무자 추가"}>
        {wEdit && (
          <>
            <Field label="이름"><input value={wEdit.name} onChange={(e) => setWEdit({ ...wEdit, name: e.target.value })} placeholder="예: 김순자" style={inputStyle} /></Field>

            <div className="grid grid-cols-2 gap-2 mt-2.5">
              <Field label="핸드폰 번호">
                <input value={wEdit.phone || ""} onChange={(e) => setWEdit({ ...wEdit, phone: e.target.value })} placeholder="010-0000-0000" style={inputStyle} />
              </Field>
              <Field label="은행명">
                <input value={wEdit.bankName || ""} onChange={(e) => setWEdit({ ...wEdit, bankName: e.target.value })} placeholder="예: 국민은행" style={inputStyle} />
              </Field>
            </div>
            <div className="mt-2.5">
              <Field label="주소">
                <input value={wEdit.address || ""} onChange={(e) => setWEdit({ ...wEdit, address: e.target.value })} placeholder="예: 서울시 강남구 ○○로 12" style={inputStyle} />
              </Field>
            </div>
            <div className="mt-2.5">
              <Field label="계좌번호">
                <input value={wEdit.accountNumber || ""} onChange={(e) => setWEdit({ ...wEdit, accountNumber: e.target.value })} placeholder="000-0000-0000-00" style={inputStyle} />
              </Field>
            </div>

            <div className="mt-3" style={{ background: C.tileSoft, padding: 12 }}>
              <Eyebrow>근로계약서</Eyebrow>
              {wEdit.contractFileId ? (
                <div className="flex items-center justify-between mt-2">
                  <div style={{ minWidth: 0 }}>
                    <button onClick={() => triggerDownload(wEdit.contractFileId, wEdit.contractFileName || "근로계약서.pdf", setToast)} className="flex items-center gap-1.5" style={{ fontSize: 13, fontWeight: 700, color: C.aquaDeep, minWidth: 0 }}>
                      <FileText size={14} style={{ flexShrink: 0 }} /> <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{wEdit.contractFileName || "계약서.pdf"}</span>
                    </button>
                    {wEdit.contractSignedAt && (
                      <div style={{ fontSize: 10.5, color: ST.complete, fontWeight: 700, marginTop: 3 }}>
                        ✓ {new Date(wEdit.contractSignedAt).toLocaleString("ko-KR", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}에 본인 서명 완료
                      </div>
                    )}
                  </div>
                  <button onClick={() => setWEdit((f) => ({ ...f, contractFileId: null, contractFileName: "", contractSignedAt: null, contractFileTouched: true }))} style={{ flexShrink: 0 }}>
                    <X size={15} color={C.sub} />
                  </button>
                </div>
              ) : (
                <label className="flex items-center justify-center gap-1.5 mt-2" style={{ padding: "10px 0", border: `1.5px dashed ${C.line}`, cursor: "pointer", background: C.tile }}>
                  <FileText size={14} color={C.sub} />
                  <span style={{ fontSize: 12.5, color: C.sub, fontWeight: 700 }}>{contractBusy ? "업로드 중…" : "PDF 첨부하기"}</span>
                  <input type="file" accept="application/pdf" style={{ display: "none" }} disabled={contractBusy}
                    onChange={(e) => { uploadContractFile(e.target.files?.[0]); e.target.value = ""; }} />
                </label>
              )}
              <div className="grid grid-cols-2 gap-2 mt-2.5">
                <Field label="계약 시작일">
                  <input type="date" value={wEdit.contractStartDate || ""} onChange={(e) => setWEdit({ ...wEdit, contractStartDate: e.target.value })} style={{ ...inputStyle, background: C.tile }} />
                </Field>
                <Field label="계약 종료일">
                  <input type="date" value={wEdit.contractEndDate || ""} onChange={(e) => setWEdit({ ...wEdit, contractEndDate: e.target.value })} style={{ ...inputStyle, background: C.tile }} />
                </Field>
              </div>
              <div style={{ fontSize: 11, color: C.sub, marginTop: 6, lineHeight: 1.5 }}>
                계약 종료일을 입력해두시면, 종료 2주 전부터 관리자 화면에 자동으로 알림이 떠요.
              </div>
              {wEdit.id && (
                <>
                  <div style={{ borderTop: `1px solid ${C.line}`, margin: "10px 0" }} />
                  <button onClick={() => openContractRequest(wEdit)} className="flex items-center justify-center gap-1.5 w-full" style={{ padding: "10px 0", background: "#0369A1", color: "#fff", fontSize: 12.5, fontWeight: 800 }}>
                    <FileText size={13} /> 근로계약서 작성해서 서명 요청하기
                  </button>
                  <div style={{ fontSize: 10.5, color: C.sub, marginTop: 5, lineHeight: 1.5 }}>
                    이름·주소·연락처 등은 자동으로 채워지고, 근무시간·임금만 입력하면 돼요. 근무자가 앱에서 서명하면 도장까지 자동으로 찍힌 PDF가 여기에 바로 저장돼요.
                  </div>
                </>
              )}
            </div>

            <Field label="담당 현장 (여러 곳 선택 가능)">
              <div className="flex flex-wrap gap-1.5">
                {sites.map((s) => {
                  const on = (wEdit.siteIds || []).includes(s.id);
                  return (
                    <button key={s.id} onClick={() => {
                      const cur = wEdit.siteIds || [];
                      setWEdit({ ...wEdit, siteIds: on ? cur.filter((id) => id !== s.id) : [...cur, s.id] });
                    }} style={{
                      padding: "8px 12px", fontSize: 12.5, fontWeight: 800,
                      background: on ? C.aquaDeep : C.tileSoft, color: on ? "#fff" : C.sub,
                    }}>{s.name}</button>
                  );
                })}
                {sites.length === 0 && <div style={{ fontSize: 12.5, color: C.sub }}>등록된 현장이 없습니다.</div>}
              </div>
              {(wEdit.siteIds || []).length > 1 && (
                <div style={{ fontSize: 11.5, color: C.sub, marginTop: 6, lineHeight: 1.5 }}>
                  여러 현장에 배정됐어요. 첫 번째로 선택한 곳이 출근 시 기본 현장으로 표시돼요.
                </div>
              )}
            </Field>

            <Field label="팀장으로 임명할 현장 (선택)">
              {(wEdit.siteIds || []).length === 0 ? (
                <div style={{ fontSize: 12.5, color: C.sub }}>먼저 위에서 담당 현장을 선택해 주세요.</div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {(wEdit.siteIds || []).map((sid) => {
                    const site = sites.find((s) => s.id === sid);
                    if (!site) return null;
                    const on = (wEdit.leaderSiteIds || []).includes(sid);
                    return (
                      <button key={sid} onClick={() => {
                        const cur = wEdit.leaderSiteIds || [];
                        setWEdit({ ...wEdit, leaderSiteIds: on ? cur.filter((id) => id !== sid) : [...cur, sid] });
                      }} className="flex items-center gap-1.5"
                        style={{
                          padding: "8px 12px", fontSize: 12.5, fontWeight: 800,
                          background: on ? C.amber : C.tileSoft, color: on ? "#3D2600" : C.sub,
                        }}>
                        <ShieldCheck size={13} />{site.name}
                      </button>
                    );
                  })}
                </div>
              )}
              <div style={{ fontSize: 11.5, color: C.sub, marginTop: 6, lineHeight: 1.5 }}>
                담당 현장 중 팀장을 맡을 곳만 선택하세요. 이름 옆에 "팀장" 뱃지가 붙고, 선택한 현장 동료들에게만 공지를 보낼 수 있게 돼요.
              </div>
            </Field>

            <Field label="체크리스트를 작성할 현장 (선택)">
              {(wEdit.siteIds || []).length === 0 ? (
                <div style={{ fontSize: 12.5, color: C.sub }}>먼저 위에서 담당 현장을 선택해 주세요.</div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {(wEdit.siteIds || []).map((sid) => {
                    const site = sites.find((x) => x.id === sid);
                    if (!site) return null;
                    const on = (wEdit.checklistSiteIds || []).includes(sid);
                    return (
                      <button key={sid} onClick={() => {
                        const cur = wEdit.checklistSiteIds || [];
                        setWEdit({ ...wEdit, checklistSiteIds: on ? cur.filter((id) => id !== sid) : [...cur, sid] });
                      }} style={{ padding: "8px 12px", fontSize: 12.5, fontWeight: 800, background: on ? "#0369A1" : C.tileSoft, color: on ? "#fff" : C.sub }}>
                        {site.name}
                      </button>
                    );
                  })}
                </div>
              )}
              <div style={{ fontSize: 11.5, color: C.sub, marginTop: 6, lineHeight: 1.5 }}>
                선택한 현장의 일일·주간·월간 체크리스트(현장 설정에서 켠 것)를 이 근무자가 작성해요. 팀장 여부와는 상관없어요. 한 현장에 지정된 사람이 아무도 없으면 그 현장 팀장이 작성해요.
              </div>
            </Field>

            <div style={{ fontSize: 11.5, color: C.sub, marginTop: 2, marginBottom: 4 }}>아래는 이 근무자의 기본 급여예요 (현장 구분 없이 적용).</div>
            <div className="mb-3" style={{ background: C.tileSoft, border: `1px solid ${C.line}`, padding: 13 }}>
              <Toggle label="월급 총액 (정규직)" first
                desc="출퇴근 시간과 상관없이 매달 같은 금액을 지급해요. 출퇴근 기록은 확인용으로 그대로 남아요."
                on={!!wEdit.fixedSalary} onChange={(v) => setWEdit((f) => ({
                  ...f, fixedSalary: v,
                  fixedSalaryItems: f.fixedSalaryItems && f.fixedSalaryItems.length > 0 ? f.fixedSalaryItems : [{ id: uid(), label: "기본급", amount: "" }],
                }))} />
              {wEdit.fixedSalary && (
                <div className="mt-2.5">
                  <div className="flex flex-col gap-2">
                    {(wEdit.fixedSalaryItems || []).map((it, i) => (
                      <div key={it.id} style={{ background: C.tile, padding: 10 }}>
                        <div className="flex items-center gap-2 mb-1.5">
                          <input value={it.label} onChange={(e) => {
                            const items = [...wEdit.fixedSalaryItems]; items[i] = { ...it, label: e.target.value };
                            setWEdit({ ...wEdit, fixedSalaryItems: items });
                          }} placeholder="예: 기본급, 식대, 직책수당" style={{ ...inputStyle, background: C.tileSoft, flex: 1 }} />
                          {wEdit.fixedSalaryItems.length > 1 && (
                            <button onClick={() => setWEdit({ ...wEdit, fixedSalaryItems: wEdit.fixedSalaryItems.filter((_, idx) => idx !== i) })}><X size={16} color={C.sub} /></button>
                          )}
                        </div>
                        <input type="number" value={it.amount} onChange={(e) => {
                          const items = [...wEdit.fixedSalaryItems]; items[i] = { ...it, amount: e.target.value };
                          setWEdit({ ...wEdit, fixedSalaryItems: items });
                        }} placeholder="금액(원)" style={{ ...inputStyle, background: C.tileSoft }} />
                      </div>
                    ))}
                  </div>
                  <button onClick={() => setWEdit((f) => ({ ...f, fixedSalaryItems: [...(f.fixedSalaryItems || []), { id: uid(), label: "", amount: "" }] }))}
                    className="flex items-center gap-1 mt-2" style={{ fontSize: 12, fontWeight: 800, color: C.aquaDeep }}>
                    <Plus size={13} /> 항목 추가 (식대 등)
                  </button>
                  <div className="flex items-center justify-between mt-2" style={{ background: C.tile, padding: "8px 10px" }}>
                    <span style={{ fontSize: 12, color: C.sub, fontWeight: 700 }}>월급 총액 (자동 합계)</span>
                    <span style={{ fontSize: 14, fontWeight: 900, color: C.coral }}>
                      {money((wEdit.fixedSalaryItems || []).reduce((sum, it) => sum + (Number(it.amount) || 0), 0))}원
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 mt-2.5">
                    <Field label="계약 출근시각">
                      <input type="time" value={wEdit.fixedWorkStart ?? "09:00"}
                        onChange={(e) => setWEdit({ ...wEdit, fixedWorkStart: e.target.value })} style={{ ...inputStyle, background: C.tile }} />
                    </Field>
                    <Field label="계약 퇴근시각">
                      <input type="time" value={wEdit.fixedWorkEnd ?? "18:00"}
                        onChange={(e) => setWEdit({ ...wEdit, fixedWorkEnd: e.target.value })} style={{ ...inputStyle, background: C.tile }} />
                    </Field>
                  </div>
                  {(() => {
                    const [sh, sm] = (wEdit.fixedWorkStart ?? "09:00").split(":").map(Number);
                    const [eh, em] = (wEdit.fixedWorkEnd ?? "18:00").split(":").map(Number);
                    let diffMin = (eh * 60 + em) - (sh * 60 + sm);
                    if (diffMin < 0) diffMin += 24 * 60; // 야간근무 등 자정 넘어가는 경우
                    const netH = Math.max(0, diffMin / 60);
                    return (
                      <div style={{ fontSize: 11, color: C.sub, marginTop: 6, lineHeight: 1.6 }}>
                        계약 근무 <b style={{ color: C.text }}>{netH.toFixed(1)}시간</b> (휴게·점심시간도 근무시간에 포함) · 이 시간을 기준으로 매일 추가·부족 시간을 판단해요. 출퇴근도 실제 찍은 시각 그대로(휴게시간 차감 없이) 계산돼요.
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
            {wEdit.fixedSalary ? null : settings.payMode === "shift" ? (
              <div className="grid grid-cols-2 gap-2">
                <Field label="1타임 시간 · 비우면 기본값">
                  <input type="number" step="0.5" value={wEdit.shiftHours ?? ""} placeholder={String(settings.shiftHours)}
                    onChange={(e) => setWEdit({ ...wEdit, shiftHours: e.target.value })} style={inputStyle} />
                </Field>
                <Field label="1타임 지급액 · 비우면 기본값">
                  <input type="number" value={wEdit.shiftPay ?? ""} placeholder={String(settings.shiftPay)}
                    onChange={(e) => setWEdit({ ...wEdit, shiftPay: e.target.value })} style={inputStyle} />
                </Field>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Field label="시급 (원)"><input type="number" value={wEdit.wage ?? ""} placeholder={String(settings.wage)} onChange={(e) => setWEdit({ ...wEdit, wage: e.target.value })} style={inputStyle} /></Field>
                <Field label="1일 소정근로 (시간)"><input type="number" step="0.5" value={wEdit.stdHours ?? ""} placeholder={String(settings.stdHours)} onChange={(e) => setWEdit({ ...wEdit, stdHours: e.target.value })} style={inputStyle} /></Field>
              </div>
            )}
            {!wEdit.fixedSalary && settings.payMode === "shift" && (
              <div style={{ fontSize: 10.5, color: C.sub, marginTop: 5, lineHeight: 1.5 }}>
                "1타임 시간"이 이 근무자의 하루 몫이에요(예: 하루 2타임을 뛰면 4시간을 넣으면 돼요). 대신근무와 본인 근무가 하루에 섞였을 때, 이 시간만큼은 자동으로 "본인 몫"으로 구분돼요.
              </div>
            )}

            {(wEdit.siteIds || []).length > 1 && (
              <div className="mt-3" style={{ background: C.tileSoft, padding: 13 }}>
                <Eyebrow>현장마다 급여를 다르게 (선택)</Eyebrow>
                <div style={{ fontSize: 11.5, color: C.sub, marginTop: 5, marginBottom: 10, lineHeight: 1.5 }}>
                  특정 현장에서만 급여가 다르면 여기에 입력하세요. 비워두면 위 기본값을 그대로 씁니다.
                </div>
                <div className="flex flex-col gap-3">
                  {(wEdit.siteIds || []).map((sid) => {
                    const site = sites.find((s) => s.id === sid);
                    if (!site) return null;
                    const ov = (wEdit.paySettingsBySite || {})[sid] || {};
                    const setOv = (patch) => setWEdit({
                      ...wEdit,
                      paySettingsBySite: { ...(wEdit.paySettingsBySite || {}), [sid]: { ...ov, ...patch } },
                    });
                    return (
                      <div key={sid}>
                        <div style={{ fontSize: 12.5, fontWeight: 800, color: C.text, marginBottom: 5 }}>{site.name}</div>
                        {settings.payMode === "shift" ? (
                          <div className="grid grid-cols-2 gap-2">
                            <input type="number" step="0.5" value={ov.shiftHours ?? ""} placeholder={`시간 (기본 ${wEdit.shiftHours || settings.shiftHours})`}
                              onChange={(e) => setOv({ shiftHours: e.target.value === "" ? undefined : Number(e.target.value) })} style={{ ...inputStyle, background: C.tile }} />
                            <input type="number" value={ov.shiftPay ?? ""} placeholder={`지급액 (기본 ${wEdit.shiftPay || settings.shiftPay})`}
                              onChange={(e) => setOv({ shiftPay: e.target.value === "" ? undefined : Number(e.target.value) })} style={{ ...inputStyle, background: C.tile }} />
                          </div>
                        ) : (
                          <input type="number" value={ov.wage ?? ""} placeholder={`시급 (기본 ${wEdit.wage || settings.wage})`}
                            onChange={(e) => setOv({ wage: e.target.value === "" ? undefined : Number(e.target.value) })} style={{ ...inputStyle, background: C.tile }} />
                        )}
                        {settings.payMode === "shift" && (
                          <div style={{ fontSize: 10.5, color: C.sub, marginTop: 4 }}>
                            → "시간"이 이 현장에서 이 근무자의 하루 몫이에요(하루 2타임을 뛰면 4시간을 넣으면 돼요). 대신근무와 섞인 날, 이 시간만큼 자동으로 "본인 몫"으로 구분돼요.
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <button onClick={() => setWEdit({ ...wEdit, canSelfLogOneOff: !wEdit.canSelfLogOneOff })}
              className="flex items-center justify-between w-full mt-3"
              style={{ background: wEdit.canSelfLogOneOff ? "#EAF3DE" : C.tileSoft, border: `1px solid ${wEdit.canSelfLogOneOff ? "#639922" : C.line}`, padding: "11px 13px" }}>
              <div style={{ minWidth: 0, textAlign: "left" }}>
                <div style={{ fontSize: 13, fontWeight: 800, color: wEdit.canSelfLogOneOff ? "#3B6D11" : C.text }}>본인이 캘린더에서 일회성 근무 직접 등록</div>
                <div style={{ fontSize: 11, color: C.sub, marginTop: 2, lineHeight: 1.4 }}>켜두면 이 근무자가 본인 캘린더에서 직접 날짜·현장·금액을 입력해 추가할 수 있어요.</div>
              </div>
              <div style={{
                width: 38, height: 22, borderRadius: 999, background: wEdit.canSelfLogOneOff ? "#639922" : C.line,
                position: "relative", flexShrink: 0, marginLeft: 10,
              }}>
                <div style={{
                  width: 18, height: 18, borderRadius: 999, background: "#fff", position: "absolute", top: 2,
                  left: wEdit.canSelfLogOneOff ? 18 : 2, transition: "left 0.15s",
                }} />
              </div>
            </button>

            <div className="mt-3" style={{ background: C.tileSoft, padding: 13 }}>
              <Eyebrow>고정 수당 (선택)</Eyebrow>
              <div style={{ fontSize: 11.5, color: C.sub, marginTop: 5, marginBottom: 10, lineHeight: 1.5 }}>
                팀장수당, 주유수당처럼 매달 자동으로 더해줄 금액이 있으면 등록하세요. 정산서에 매달 자동으로 반영돼요.
              </div>

              {(wEdit.allowances || []).length > 0 && (
                <div className="flex flex-col gap-2 mb-2.5">
                  {wEdit.allowances.map((a, i) => (
                    <div key={a.id} className="flex items-center gap-2">
                      <input value={a.label} placeholder="항목명 (예: 팀장수당)"
                        onChange={(e) => {
                          const next = [...wEdit.allowances]; next[i] = { ...a, label: e.target.value };
                          setWEdit({ ...wEdit, allowances: next });
                        }} style={{ ...inputStyle, background: C.tile, flex: 2 }} />
                      <input type="number" value={a.amount} placeholder="금액"
                        onChange={(e) => {
                          const next = [...wEdit.allowances]; next[i] = { ...a, amount: e.target.value };
                          setWEdit({ ...wEdit, allowances: next });
                        }} style={{ ...inputStyle, background: C.tile, flex: 1 }} />
                      <button onClick={() => setWEdit({ ...wEdit, allowances: wEdit.allowances.filter((x) => x.id !== a.id) })}>
                        <X size={16} color={C.sub} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex gap-1.5">
                <button onClick={() => setWEdit({ ...wEdit, allowances: [...(wEdit.allowances || []), { id: uid(), label: "팀장수당", amount: "" }] })}
                  style={{ fontSize: 12, fontWeight: 800, color: C.aquaDeep, border: `1px solid ${C.aquaDeep}`, padding: "7px 11px" }}>
                  + 팀장수당
                </button>
                <button onClick={() => setWEdit({ ...wEdit, allowances: [...(wEdit.allowances || []), { id: uid(), label: "주유수당", amount: "" }] })}
                  style={{ fontSize: 12, fontWeight: 800, color: C.aquaDeep, border: `1px solid ${C.aquaDeep}`, padding: "7px 11px" }}>
                  + 주유수당
                </button>
                <button onClick={() => setWEdit({ ...wEdit, allowances: [...(wEdit.allowances || []), { id: uid(), label: "", amount: "" }] })}
                  style={{ fontSize: 12, fontWeight: 800, color: C.sub, border: `1px solid ${C.line}`, padding: "7px 11px" }}>
                  + 직접 입력
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 mt-3">
              {wEdit.id ? <Btn kind="danger" full onClick={delWorker}><span className="flex items-center justify-center gap-1.5"><Trash2 size={14} /> 삭제</span></Btn>
                : <Btn kind="ghost" full onClick={() => setWEdit(null)}>취소</Btn>}
              <Btn full onClick={saveWorker}>저장</Btn>
            </div>
          </>
        )}
      </Modal>

      {/* 근로계약서 서명 요청 작성 */}
      <Modal open={!!contractReqEdit} onClose={() => setContractReqEdit(null)}>
        {contractReqEdit && (
          <>
            <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>{contractReqEdit.id ? "서명 요청 수정" : "근로계약서 작성"}</div>
            <div style={{ fontSize: 12, color: C.sub, marginTop: 3, marginBottom: 4 }}>{contractReqEdit.workerName}님</div>
            <div style={{ fontSize: 11, color: "#9D174D", background: "#FDF2F8", padding: 8, marginBottom: 10, lineHeight: 1.5 }}>
              주민번호는 계약서 생성에만 쓰이고, 근무자가 서명을 완료하면 앱에는 저장되지 않고 사라져요.
            </div>
            <div className="flex flex-col gap-2.5">
              <Field label="계약서에 표기될 이름 (서명란·상단 표에 전부 이 이름으로 들어가요)">
                <input value={contractReqEdit.workerName} onChange={(e) => setContractReqEdit((f) => ({ ...f, workerName: e.target.value }))} style={inputStyle} />
              </Field>
              <Field label="주소">
                <input value={contractReqEdit.workerAddress} onChange={(e) => setContractReqEdit((f) => ({ ...f, workerAddress: e.target.value }))} placeholder="예: 하남시 풍산동 미사강변서로85 ○○아파트 000동 000호" style={inputStyle} />
              </Field>
              <Field label="주민등록번호">
                {!contractReqEdit.id && (workers.find((x) => x.id === contractReqEdit.workerId) || {}).onboardedAt && !contractReqEdit.ssn && (
                  <button onClick={() => loadOnboardSsn(contractReqEdit.workerId)} className="w-full" style={{ marginBottom: 6, padding: "9px 0", fontSize: 12.5, fontWeight: 900, color: "#fff", background: "#0369A1" }}>근무자가 입력한 주민번호 불러오기</button>
                )}
                <input value={contractReqEdit.ssn} onChange={(e) => setContractReqEdit((f) => ({ ...f, ssn: e.target.value }))} placeholder="000000-0000000" style={inputStyle} />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="계약 시작일">
                  <input type="date" value={contractReqEdit.contractStart} onChange={(e) => {
                    const contractStart = e.target.value;
                    const d = parseKey(contractStart); d.setMonth(d.getMonth() + 3);
                    setContractReqEdit((f) => ({ ...f, contractStart, contractEnd: dKey(d) }));
                  }} style={inputStyle} />
                </Field>
                <Field label="계약 종료일">
                  <input type="date" value={contractReqEdit.contractEnd} onChange={(e) => setContractReqEdit((f) => ({ ...f, contractEnd: e.target.value }))} style={inputStyle} />
                </Field>
              </div>
              <Field label="근무장소">
                <div className="grid grid-cols-2 gap-1.5 mb-1.5">
                  {[["site", "현장에서 선택"], ["custom", "직접 입력"]].map(([k, l]) => (
                    <button key={k} onClick={() => setContractReqEdit((f) => ({ ...f, siteMode: k }))}
                      style={{ padding: "8px 0", fontSize: 12, fontWeight: 800, background: (contractReqEdit.siteMode || "site") === k ? C.aquaDeep : C.tileSoft, color: (contractReqEdit.siteMode || "site") === k ? "#fff" : C.sub }}>{l}</button>
                  ))}
                </div>
                {(contractReqEdit.siteMode || "site") === "site" ? (
                  <select value={contractReqEdit.siteId} onChange={(e) => setContractReqEdit((f) => ({ ...f, siteId: e.target.value }))} style={inputStyle}>
                    {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                ) : (
                  <input value={contractReqEdit.siteCustom || ""} onChange={(e) => setContractReqEdit((f) => ({ ...f, siteCustom: e.target.value }))}
                    placeholder="예: 미사정상어 학원" style={inputStyle} />
                )}
              </Field>
              <Field label="업무내용 (선택)">
                <input value={contractReqEdit.jobDesc || ""} onChange={(e) => setContractReqEdit((f) => ({ ...f, jobDesc: e.target.value }))}
                  placeholder="예: 사무업무 및 경리업무" style={inputStyle} />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="근무 요일 표기">
                  <input value={contractReqEdit.workDaysLabel} onChange={(e) => setContractReqEdit((f) => ({ ...f, workDaysLabel: e.target.value }))} placeholder="예: 주6일(월~토)" style={inputStyle} />
                </Field>
                <Field label="휴무 표기">
                  <input value={contractReqEdit.offDayLabel} onChange={(e) => setContractReqEdit((f) => ({ ...f, offDayLabel: e.target.value }))} placeholder="예: 주휴일(일)" style={inputStyle} />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Field label="시종업시간">
                  <input value={contractReqEdit.hoursLabel} onChange={(e) => setContractReqEdit((f) => ({ ...f, hoursLabel: e.target.value }))} placeholder="예: 2.0시간(6:00~8:00)" style={inputStyle} />
                </Field>
                <Field label="휴게시간">
                  <input value={contractReqEdit.breakLabel} onChange={(e) => setContractReqEdit((f) => ({ ...f, breakLabel: e.target.value }))} placeholder="예: 10분(자율적)" style={inputStyle} />
                </Field>
              </div>
              <Field label="실근로시간 표기">
                <input value={contractReqEdit.netHoursLabel} onChange={(e) => setContractReqEdit((f) => ({ ...f, netHoursLabel: e.target.value }))} placeholder="예: 1시간50분(주당 11시간)" style={inputStyle} />
              </Field>
              <div>
                <Eyebrow>임금 항목 (기본급 외에 식대·수당 등 자유롭게 추가 가능)</Eyebrow>
                <div className="flex flex-col gap-2 mt-2">
                  {(contractReqEdit.wageItems || []).map((it, i) => (
                    <div key={it.id} style={{ background: C.tileSoft, padding: 10 }}>
                      <div className="flex items-center gap-2 mb-1.5">
                        <input value={it.label} onChange={(e) => {
                          const items = [...contractReqEdit.wageItems]; items[i] = { ...it, label: e.target.value };
                          setContractReqEdit((f) => ({ ...f, wageItems: items }));
                        }} placeholder="예: 기본급, 식대, 직책수당" style={{ ...inputStyle, background: C.tile, flex: 1 }} />
                        {contractReqEdit.wageItems.length > 1 && (
                          <button onClick={() => setContractReqEdit((f) => ({ ...f, wageItems: f.wageItems.filter((_, idx) => idx !== i) }))}><X size={16} color={C.sub} /></button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input type="number" value={it.amount} onChange={(e) => {
                          const items = [...contractReqEdit.wageItems]; items[i] = { ...it, amount: e.target.value };
                          setContractReqEdit((f) => ({ ...f, wageItems: items }));
                        }} placeholder="금액(원)" style={{ ...inputStyle, background: C.tile }} />
                        <input value={it.note} onChange={(e) => {
                          const items = [...contractReqEdit.wageItems]; items[i] = { ...it, note: e.target.value };
                          setContractReqEdit((f) => ({ ...f, wageItems: items }));
                        }} placeholder="내역 (선택, 예: 월48시간=15,000원)" style={{ ...inputStyle, background: C.tile }} />
                      </div>
                    </div>
                  ))}
                </div>
                <button onClick={() => setContractReqEdit((f) => ({ ...f, wageItems: [...(f.wageItems || []), { id: uid(), label: "", amount: "", note: "" }] }))}
                  className="flex items-center gap-1 mt-2" style={{ fontSize: 12, fontWeight: 800, color: C.aquaDeep }}>
                  <Plus size={13} /> 임금 항목 추가
                </button>
                <div className="flex items-center justify-between mt-2" style={{ background: C.tileSoft, padding: "8px 10px" }}>
                  <span style={{ fontSize: 12, color: C.sub, fontWeight: 700 }}>월급 총액 (자동 합계)</span>
                  <span style={{ fontSize: 14, fontWeight: 900, color: C.coral }}>
                    {money((contractReqEdit.wageItems || []).reduce((sum, it) => sum + (Number(it.amount) || 0), 0))}원
                  </span>
                </div>
              </div>
              <Field label="지급일 조항">
                <input value={contractReqEdit.payDayLabel} onChange={(e) => setContractReqEdit((f) => ({ ...f, payDayLabel: e.target.value }))} style={inputStyle} />
              </Field>
              <div style={{ background: C.tileSoft, padding: 12 }}>
                <Toggle label="수습기간 적용" first desc="적용하면 계약기간·임금 조항에 수습기간 문구가 자동으로 추가돼요."
                  on={!!contractReqEdit.probationOn} onChange={(v) => setContractReqEdit((f) => ({ ...f, probationOn: v }))} />
                {contractReqEdit.probationOn && (
                  <div className="grid grid-cols-2 gap-2 mt-2">
                    <Field label="수습 기간 (개월)">
                      <input type="number" value={contractReqEdit.probationMonths} onChange={(e) => setContractReqEdit((f) => ({ ...f, probationMonths: e.target.value }))} style={{ ...inputStyle, background: C.tile }} />
                    </Field>
                    <Field label="수습 중 지급률 (%)">
                      <input type="number" value={contractReqEdit.probationPayPercent} onChange={(e) => setContractReqEdit((f) => ({ ...f, probationPayPercent: e.target.value }))} style={{ ...inputStyle, background: C.tile }} />
                    </Field>
                  </div>
                )}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 mt-4">
              <Btn kind="ghost" full onClick={() => setContractReqEdit(null)}>닫기</Btn>
              <Btn kind="ghost" full onClick={() => setContractPreviewOpen(true)}>미리보기</Btn>
              <Btn full onClick={submitContractRequest}>{contractReqEdit.id ? "수정해서 다시 보내기" : "서명 요청 보내기"}</Btn>
            </div>
            {contractReqEdit.id && (
              <button onClick={() => cancelContractRequest(contractReqEdit)} className="w-full flex items-center justify-center gap-1.5 mt-2.5"
                style={{ padding: "11px 0", background: "#FDF2F2", color: C.coral, fontSize: 13, fontWeight: 800 }}>
                <X size={14} /> 이 요청 취소하기 (근무자한테 안 보이게 됨)
              </button>
            )}
          </>
        )}
      </Modal>

      {/* 근로계약서 미리보기 (서명 전) */}
      <Modal open={contractPreviewOpen} onClose={() => { setContractPreviewOpen(false); setPreviewSigData(null); }}>
        {contractReqEdit && (
          <>
            <div style={{ fontSize: 19, fontWeight: 900, color: C.text }}>근로계약서 미리보기</div>
            <div style={{ fontSize: 12, color: C.sub, marginTop: 3, marginBottom: 10 }}>
              {previewSigData ? "아래 서명 위치·크기가 실제 결과물과 동일해요." : "서명은 아직 안 찍힌 상태예요. 아래에서 테스트로 그려보면 실제 위치를 바로 확인할 수 있어요."}
            </div>
            <div style={{ maxHeight: 420, overflowY: "auto", border: `1px solid ${C.line}`, background: "#fff" }}>
              {(() => {
                const f = fillContractDefaults(contractReqEdit);
                return (
              <div style={{ transform: "scale(0.62)", transformOrigin: "top left", width: "161%" }}
                dangerouslySetInnerHTML={{ __html: buildContractHtml({
                  companyName: data.settings.contractCompanyName || data.settings.companyName || "", companyRepName: data.settings.companyRepName || "", companyAddress: data.settings.companyAddress || "",
                  workerName: f.workerName, workerAddress: f.workerAddress || workers.find((w) => w.id === f.workerId)?.address || "",
                  workerPhone: workers.find((w) => w.id === f.workerId)?.phone || "",
                  ssn: f.ssn, hireDate: f.contractStart,
                  contractStart: f.contractStart, contractEnd: f.contractEnd,
                  siteName: f.siteMode === "custom" ? (f.siteCustom || "") : (sites.find((s) => s.id === f.siteId)?.name || ""),
                  jobDesc: f.jobDesc || "",
                  workDaysLabel: f.workDaysLabel, offDayLabel: f.offDayLabel,
                  hoursLabel: f.hoursLabel, breakLabel: f.breakLabel, netHoursLabel: f.netHoursLabel,
                  wageItems: f.wageItems, payDayLabel: f.payDayLabel,
                  probationOn: f.probationOn, probationMonths: f.probationMonths, probationPayPercent: f.probationPayPercent,
                  probationEnd: f.probationOn ? (() => { const d = parseKey(f.contractStart); d.setMonth(d.getMonth() + (Number(f.probationMonths) || 3)); return dKey(d); })() : null,
                  signDateLabel: `${parseKey(dKey(new Date())).getFullYear()}년 ${parseKey(dKey(new Date())).getMonth() + 1}월 ${parseKey(dKey(new Date())).getDate()}일 (서명 시점 날짜로 자동 표시됨)`,
                  sig: previewSigData, seal: data.settings.companySealFileId ? photoUrl(data.settings.companySealFileId) : null,
                }) }} />
                ); })()}
            </div>
            <div className="mt-3">
              <div className="flex items-center justify-between">
                <Eyebrow>테스트 서명 (실제로 저장되지 않아요, 위치 확인용)</Eyebrow>
                {previewSigData && <button onClick={() => setPreviewSigData(null)} style={{ fontSize: 11, color: C.sub, fontWeight: 700 }}>지우기</button>}
              </div>
              <div className="mt-1.5"><SignaturePad onChange={setPreviewSigData} /></div>
            </div>
            <div className="mt-4">
              <Btn kind="ghost" full onClick={() => { setContractPreviewOpen(false); setPreviewSigData(null); }}>닫고 계속 수정하기</Btn>
            </div>
          </>
        )}
      </Modal>

      {/* 근로계약서 이력 전체보기 (월별 정리) */}

      <Modal open={!!pinEdit} onClose={() => setPinEdit(null)} title="관리자 PIN 변경">
        {pinEdit && (
          <>
            <Field label="새 PIN (숫자 4자리)">
              <input type="password" inputMode="numeric" maxLength={4} value={pinEdit.a} onChange={(e) => setPinEdit({ ...pinEdit, a: e.target.value.replace(/\D/g, "") })} style={{ ...inputStyle, fontFamily: MONO, fontVariantNumeric: "tabular-nums", letterSpacing: "0.4em" }} />
            </Field>
            <Field label="확인">
              <input type="password" inputMode="numeric" maxLength={4} value={pinEdit.b} onChange={(e) => setPinEdit({ ...pinEdit, b: e.target.value.replace(/\D/g, "") })} style={{ ...inputStyle, fontFamily: MONO, fontVariantNumeric: "tabular-nums", letterSpacing: "0.4em" }} />
            </Field>
            <Btn full disabled={pinEdit.a.length !== 4 || pinEdit.a !== pinEdit.b}
              onClick={() => { update((d) => ({ ...d, settings: { ...d.settings, adminPin: pinEdit.a } })); setPinEdit(null); setToast("PIN을 변경했습니다"); }}>
              변경하기
            </Btn>
          </>
        )}
      </Modal>

      <Modal open={reset} onClose={() => setReset(false)} title="전체 초기화">
        <div style={{ fontSize: 14.5, color: C.text, lineHeight: 1.6 }}>
          근무자, 현장, 모든 출퇴근 기록과 관리자 PIN이 지워집니다. 되돌릴 수 없습니다.
        </div>
        <div className="grid grid-cols-2 gap-2 mt-4">
          <Btn kind="ghost" full onClick={() => setReset(false)}>취소</Btn>
          <Btn kind="danger" full onClick={() => { update(DEFAULTS); updateDev({ ...dev, workerId: null, boundAt: null }); setReset(false); setToast("초기화했습니다"); }}>모두 지우기</Btn>
        </div>
      </Modal>
    </div>
  );
}

/* ─────────────────────────  서명 패드  ───────────────────────── */
function SignaturePad({ onChange }) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const empty = useRef(true);
  const [hasDrawn, setHasDrawn] = useState(false);

  const getCtx = () => canvasRef.current.getContext("2d");
  const setupCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    const ctx = getCtx();
    ctx.scale(dpr, dpr);
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#1D232A";
  };
  useEffect(() => { setupCanvas(); }, []);

  const pos = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    const t = e.touches ? e.touches[0] : e;
    return { x: t.clientX - rect.left, y: t.clientY - rect.top };
  };
  const start = (e) => {
    e.preventDefault();
    drawing.current = true;
    const { x, y } = pos(e);
    const ctx = getCtx();
    ctx.beginPath();
    ctx.moveTo(x, y);
  };
  const move = (e) => {
    if (!drawing.current) return;
    e.preventDefault();
    const { x, y } = pos(e);
    const ctx = getCtx();
    ctx.lineTo(x, y);
    ctx.stroke();
    empty.current = false;
    setHasDrawn(true);
  };
  // 캔버스 전체(빈 여백 포함)를 그대로 쓰면, 사용자가 패드 어디에 서명하냐에 따라 계약서 안에서
  // 위/아래로 치우쳐 보이는 문제가 생김. 그래서 실제로 잉크가 있는 부분만 딱 잘라냄.
  const trimCanvas = (canvas) => {
    const ctx = canvas.getContext("2d");
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;
    let minX = width, minY = height, maxX = 0, maxY = 0, found = false;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] > 10) { // 알파값 있는(잉크가 있는) 픽셀
          found = true;
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
    }
    if (!found) return canvas;
    const pad = 6;
    minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
    maxX = Math.min(width, maxX + pad); maxY = Math.min(height, maxY + pad);
    const out = document.createElement("canvas");
    out.width = maxX - minX; out.height = maxY - minY;
    out.getContext("2d").drawImage(canvas, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
    return out;
  };
  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    onChange(empty.current ? null : trimCanvas(canvasRef.current).toDataURL("image/png"));
  };
  const clear = () => {
    const canvas = canvasRef.current;
    const ctx = getCtx();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    empty.current = true;
    setHasDrawn(false);
    onChange(null);
  };

  return (
    <div>
      <div style={{ position: "relative", background: "#fff", border: `1.5px dashed ${C.line}`, borderRadius: RADIUS_SM, height: 160 }}>
        <canvas ref={canvasRef}
          onMouseDown={start} onMouseMove={move} onMouseUp={end} onMouseLeave={end}
          onTouchStart={start} onTouchMove={move} onTouchEnd={end}
          style={{ width: "100%", height: "100%", touchAction: "none", display: "block" }} />
        {!hasDrawn && (
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none", color: C.sub, fontSize: 12.5 }}>
            여기에 손가락(또는 마우스)으로 서명하세요
          </div>
        )}
      </div>
      <button onClick={clear} className="flex items-center gap-1 mt-2" style={{ fontSize: 12, color: C.sub, fontWeight: 700 }}>
        <Trash2 size={12} /> 다시 서명
      </button>
    </div>
  );
}

const Sec = ({ title, children, right }) => (
  <div className="mb-5">
    <div className="flex items-center justify-between mb-2"><Eyebrow dark>{title}</Eyebrow>{right}</div>
    <div className="flex flex-col gap-0.5" style={{ background: C.grout }}>{children}</div>
  </div>
);

const Toggle = ({ label, desc, on, onChange, first }) => (
  <button onClick={() => onChange(!on)} className="flex items-center justify-between w-full gap-3 py-2.5 text-left"
    style={{ borderTop: first ? "none" : `1px solid ${C.line}` }}>
    <div>
      <div style={{ fontSize: 14, fontWeight: 700, color: C.text }}>{label}</div>
      <div style={{ fontSize: 11.5, color: C.sub, marginTop: 2 }}>{desc}</div>
    </div>
    <div style={{ width: 44, height: 26, background: on ? C.aquaDeep : C.line, flexShrink: 0, padding: 3 }}>
      <div style={{ width: 20, height: 20, background: "#fff", marginLeft: on ? 18 : 0, transition: "margin-left .15s" }} />
    </div>
  </button>
);
