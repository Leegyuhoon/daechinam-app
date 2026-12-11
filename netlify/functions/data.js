import { getStore } from "@netlify/blobs";

const NOCACHE = { "Cache-Control": "no-store" };
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, If-Match, If-None-Match",
  "Access-Control-Expose-Headers": "ETag",
};

export default async (req, context) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }

  // 읽기도 항상 "가장 최신 저장본"을 보게 함(strong). 기본값(eventual)은 저장 직후에도 몇 초~1분간 옛날 값이
  // 나올 수 있어서, 그 옛날 값을 기준으로 다른 기기가 저장하면 방금 저장된 출근 기록이 통째로 사라질 수 있었음.
  let store;
  try { store = getStore({ name: "daechinam-data", consistency: "strong" }); } catch (e) { store = getStore("daechinam-data"); }
  const key = "shared";

  try {
    if (req.method === "GET") {
      // 휴대폰이 "내가 가진 버전(etag)이 아직 최신이에요?"라고 물어보면, 같으면 수 MB짜리 본문을 보내지 않고 304만 답함.
      // (화면을 켜 둔 근무자 기기들이 20초마다 새로고침하는 것이 대부분 이 짧은 답으로 끝나서 훨씬 가벼워짐)
      const inm = req.headers.get("if-none-match");
      if (inm) {
        try {
          const meta = await store.getMetadata(key);
          if (meta && meta.etag && meta.etag === inm) {
            return new Response(null, { status: 304, headers: { ETag: meta.etag, ...NOCACHE, ...CORS } });
          }
        } catch (e) { /* 확인 못 하면 그냥 전체를 내려줌 */ }
      }
      // 값과 함께 "지금 버전이 몇 번째인지"(etag)도 같이 내려주려고 시도함(여러 기기 동시 저장 충돌 방지용).
      // 혹시 이 방식이 어떤 이유로든 실패하면, 즉시 예전의 단순한 방식(그냥 값만 반환)으로 자동 전환함 —
      // 새 기능 때문에 서비스 전체가 멈추는 일이 절대 없도록 하기 위함.
      try {
        const entry = await store.getWithMetadata(key, { type: "text" });
        const headers = { "Content-Type": "application/json", ...NOCACHE, ...CORS };
        if (entry?.etag) headers["ETag"] = entry.etag;
        return new Response(entry?.data ?? "null", { status: 200, headers });
      } catch (e) {
        const value = await store.get(key);
        return new Response(value ?? "null", { status: 200, headers: { "Content-Type": "application/json", ...CORS } });
      }
    }

    if (req.method === "PUT") {
      const body = await req.text();
      JSON.parse(body); // 유효한 JSON인지만 검증
      const ifMatch = req.headers.get("if-match");
      let conflict = false;
      if (ifMatch) {
        // 근무자/관리자가 여러 기기(휴대폰+PC 등)에서 동시에 저장을 시도하면, 둘 다 "내가 마지막으로 본 버전"을
        // 기준으로 쓰려고 함 — 이때 먼저 저장한 쪽이 버전을 올려버리면, 뒤에 저장하려는 쪽은 자기가 봤던 버전이
        // 이미 낡은 것이므로 여기서 실패시킴(그냥 덮어쓰지 않음). 그러면 클라이언트가 최신본을 다시 받아서
        // 그 위에 자기 변경사항을 다시 적용해 재시도함 — 이렇게 해야 한쪽 기기의 저장이 다른 쪽에 씻겨나가지 않음.
        // 이 조건부 쓰기 자체가 어떤 이유로든 동작 안 하면(에러), 조용히 예전처럼 무조건 저장으로 넘어감.
        try {
          const result = await store.set(key, body, { onlyIfMatch: ifMatch });
          if (!result || result.modified === false) conflict = true;
        } catch (e) {
          // 조건부 쓰기 자체가 에러났을 때 예전에는 그냥 덮어썼는데, 그러면 오래된 데이터를 기준으로 한 저장이
          // 최신 기록(출근 등)을 지워버릴 수 있음. 그래서 지금 저장본의 버전이 클라이언트가 본 버전과 같을 때만 저장함.
          const cur = await store.getWithMetadata(key, { type: "text", consistency: "strong" }).catch(() => null);
          if (cur && cur.etag && cur.etag !== ifMatch) conflict = true;
          else await store.set(key, body);
        }
      } else {
        // If-Match 없이 오는 예전 클라이언트 호환용 — 조건 없이 그냥 씀
        await store.set(key, body);
      }
      if (conflict) {
        return new Response(JSON.stringify({ error: "conflict", conflict: true }), {
          status: 409,
          headers: { "Content-Type": "application/json", ...CORS },
        });
      }
      const headers = { "Content-Type": "application/json", ...CORS };
      try {
        const after = await store.getWithMetadata(key, { type: "text" });
        if (after?.etag) headers["ETag"] = after.etag;
      } catch (e) {}
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
    }

    return new Response(JSON.stringify({ error: "method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json", ...CORS },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e && e.message || e) }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...CORS },
    });
  }
};

export const config = {
  path: "/api/data",
};
