export default {
  async fetch(request, env) {
    const incoming = new URL(request.url);
    if (!incoming.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    if (!env.BACKEND_ORIGIN) {
      return Response.json(
        { detail: "后端服务地址尚未配置" },
        { status: 503 },
      );
    }

    const origin = new URL(env.BACKEND_ORIGIN);
    if (origin.protocol !== "https:") {
      return Response.json(
        { detail: "后端服务需要 HTTPS 连接" },
        { status: 503 },
      );
    }
    origin.pathname = `${origin.pathname.replace(/\/$/, "")}${incoming.pathname}`;
    origin.search = incoming.search;
    const headers = new Headers(request.headers);
    headers.delete("host");
    headers.set("X-Forwarded-Host", incoming.host);
    headers.set("X-Forwarded-Proto", "https");

    try {
      const upstream = await fetch(origin, {
        method: request.method,
        headers,
        body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
        redirect: "manual",
      });
      if (upstream.status === 101) return upstream;
      const responseHeaders = new Headers(upstream.headers);
      responseHeaders.set("Cache-Control", "no-store");
      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      });
    } catch {
      return Response.json(
        { detail: "暂时无法连接后端服务，请稍后重试" },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }
  },
};
