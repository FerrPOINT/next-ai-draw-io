import { z } from "zod"
import { withPdlcAccess } from "@/lib/pdlc/api"

const repositoryName =
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*(?:\/[a-zA-Z0-9][a-zA-Z0-9._-]*)+$/
const commitSha = /^[a-f0-9]{40}$/
const diagramPath =
    /^docs\/architecture\/(?:[a-zA-Z0-9_-]+\/)*(?:c4\.json|[a-zA-Z0-9_.-]+\.drawio)$/

const repositoryList = z.object({
    items: z.array(
        z.object({
            public_name: z.string(),
            ready: z.boolean(),
            kind: z.string(),
        }),
    ),
    total: z.number(),
})
const refList = z.object({
    items: z.array(
        z.object({ name: z.string(), kind: z.string(), sha: z.string() }),
    ),
    total: z.number(),
})
const treeList = z.object({
    items: z.array(
        z.object({ name: z.string(), path: z.string(), kind: z.string() }),
    ),
    total: z.number(),
})
const blob = z.object({
    content: z.string().nullable(),
    binary: z.boolean(),
    truncated: z.boolean(),
    sha: z.string(),
})

export const GET = withPdlcAccess(async (request, pdlc) => {
    if (!pdlc?.config.forgeOrigin)
        return Response.json(
            { error: "Forge is not configured" },
            { status: 503 },
        )
    const query = new URL(request.url).searchParams
    const action = query.get("action")
    const repository = query.get("repository") ?? ""
    const ref = query.get("ref") ?? ""
    const path = query.get("path") ?? ""
    const offset = Number(query.get("offset") ?? 0)
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000)
        return Response.json({ error: "Invalid offset" }, { status: 400 })
    if (action !== "repositories" && !repositoryName.test(repository))
        return Response.json({ error: "Invalid repository" }, { status: 400 })
    const repo = `/api/v1/repos/${encodeURIComponent(repository)}`
    let endpoint: string
    switch (action) {
        case "repositories":
            endpoint = `/api/v1/catalog/repositories?limit=100&offset=${offset}`
            break
        case "refs":
            endpoint = `${repo}/refs?limit=100&offset=${offset}&kind=branch`
            break
        case "files":
            if (!commitSha.test(ref))
                return Response.json(
                    { error: "Select an immutable Git revision" },
                    { status: 400 },
                )
            endpoint = `${repo}/tree?ref=${ref}&path=docs%2Farchitecture&limit=100&offset=${offset}`
            break
        case "file":
            if (!commitSha.test(ref) || !diagramPath.test(path))
                return Response.json(
                    { error: "Invalid diagram source" },
                    { status: 400 },
                )
            endpoint = `${repo}/blob?ref=${ref}&path=${encodeURIComponent(path)}`
            break
        default:
            return Response.json(
                { error: "Unknown repository action" },
                { status: 400 },
            )
    }
    try {
        const upstream = await fetch(
            new URL(endpoint, pdlc.config.forgeOrigin),
            {
                headers: {
                    Authorization: `Bearer ${pdlc.admission.accessToken}`,
                    Accept: "application/json",
                },
                cache: "no-store",
                redirect: "error",
                signal: AbortSignal.timeout(10000),
            },
        )
        if (!upstream.ok) {
            await upstream.body?.cancel()
            const status = [401, 403, 404, 429].includes(upstream.status)
                ? upstream.status
                : 502
            if (action === "files" && status === 404)
                return Response.json({ items: [], total: 0 })
            return Response.json(
                { error: `Forge returned ${status}` },
                { status },
            )
        }
        const data = await upstream.json()
        if (action === "repositories") {
            const response = repositoryList.parse(data)
            return Response.json({
                items: response.items
                    .filter((item) => item.ready && item.kind === "hosted")
                    .map((item) => item.public_name),
                total: response.total,
            })
        }
        if (action === "refs") return Response.json(refList.parse(data))
        if (action === "files") {
            const response = treeList.parse(data)
            return Response.json({
                items: response.items.filter(
                    (item) =>
                        item.kind === "blob" && diagramPath.test(item.path),
                ),
                total: response.total,
            })
        }
        const result = blob.parse(data)
        if (result.binary || result.truncated || result.content === null)
            return Response.json(
                { error: "Diagram is not a complete text file" },
                { status: 422 },
            )
        return Response.json({ content: result.content, sha: result.sha })
    } catch {
        return Response.json(
            { error: "Forge is temporarily unavailable" },
            { status: 502 },
        )
    }
})
