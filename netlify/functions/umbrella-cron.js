// 우산꽂이 알림 스케줄러 — 10분마다 자동 실행 (Netlify 예약 함수)
// 실제 판단·알림 로직은 umbrella.js 의 runCron 에 있음. (시간 비교는 한국 시간으로 처리)
import { runCron } from "./umbrella.js";

export default async () => {
  try {
    const log = await runCron();
    if (log.length) console.log("[umbrella-cron]", log.join(" | "));
  } catch (e) {
    console.error("[umbrella-cron] 실패", e);
  }
  return new Response("ok");
};

export const config = { schedule: "*/10 * * * *" };
