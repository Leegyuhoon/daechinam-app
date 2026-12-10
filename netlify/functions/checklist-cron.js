// 체크리스트 마감 알림 — 매일 아침 8시(한국 시간)에 자동 실행 (Netlify 예약 함수)
// 주간·월간 체크리스트가 "열림 / 내일 마감 / 오늘 마감 / 지연"일 때 담당 근무자에게, 지연되면 관리자에게도 푸시를 보냄.
// 판단 로직은 ops-link.js 의 runChecklistCron 에 있음.
import { runChecklistCron } from "./ops-link.js";

export default async () => {
  try {
    const log = await runChecklistCron();
    if (log.length) console.log("[checklist-cron]", log.join(" | "));
  } catch (e) {
    console.error("[checklist-cron] 실패", e);
  }
  return new Response("ok");
};

export const config = { schedule: "0 23 * * *" };
