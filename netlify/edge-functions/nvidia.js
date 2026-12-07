const NVIDIA_ORIGIN = "https://integrate.api.nvidia.com";
const methods = new Map([
    ["/v1/models", "GET"],
    ["/v1/chat/completions", "POST"]
]);

export default async function nvidia(request) {
    const { pathname, search } = new URL(request.url);
    const method = methods.get(pathname);
    if (!method) {
        return Response.json({ title: "Not found" }, { status: 404 });
    }
    if (request.method !== method) {
        return Response.json({ title: "Method not allowed" }, { status: 405, headers: { Allow: method } });
    }

    const headers = new Headers();
    for (const name of ["Accept", "Authorization", "Content-Type"]) {
        const value = request.headers.get(name);
        if (value) headers.set(name, value);
    }
    try {
        const upstream = await fetch(NVIDIA_ORIGIN + pathname + search, {
            method,
            headers,
            body: method === "POST" ? await request.arrayBuffer() : undefined,
            redirect: "error",
            signal: request.signal
        });
        const returned = new Headers({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
        const contentType = upstream.headers.get("Content-Type");
        if (contentType) returned.set("Content-Type", contentType);
        return new Response(upstream.body, { status: upstream.status, headers: returned });
    } catch {
        return Response.json({ title: "Could not reach NVIDIA API" }, { status: 502 });
    }
}
