import { z } from "zod"
import { withPdlcAccess } from "@/lib/pdlc/api"

const uuid = z.string().uuid()
const commitSha = /^[a-f0-9]{40}$/
const diagramPath = /^docs\/architecture\/[a-zA-Z0-9_.-]+\.drawio$/
const catalogRepository = z.object({
    id: uuid,
    public_name: z.string(),
    ready: z.boolean(),
    kind: z.string(),
})

const repositoryList = z.object({
    items: z.array(catalogRepository),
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

const snapshot = z.object({
    receipt: z.object({ scan_id: uuid, content_sha256: z.string() }),
    inputs: z.array(z.object({ repository_id: uuid, commit: z.string() })),
})

async function forgeFailure(upstream: Response) {
    await upstream.body?.cancel()
    const status = [400, 401, 403, 404, 429].includes(upstream.status)
        ? upstream.status
        : 502
    return Response.json({ error: `Forge returned ${status}` }, { status })
}

export const GET = withPdlcAccess(async (request, pdlc) => {
    if (!pdlc?.config.forgeOrigin)
        return Response.json(
            { error: "Forge is not configured" },
            { status: 503 },
        )
    const forgeOrigin = pdlc.config.forgeOrigin
    const query = new URL(request.url).searchParams
    const action = query.get("action")
    const repository = query.get("repository") ?? ""
    const ref = query.get("ref") ?? ""
    const path = query.get("path") ?? ""
    const offset = Number(query.get("offset") ?? 0)
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000)
        return Response.json({ error: "Invalid offset" }, { status: 400 })
    const read = (endpoint: string) =>
        fetch(new URL(endpoint, forgeOrigin), {
            headers: {
                Authorization: `Bearer ${pdlc.admission.accessToken}`,
                Accept: "application/json",
            },
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.timeout(10000),
        })
    try {
        if (action === "snapshot") {
            const project = uuid.safeParse(query.get("project"))
            const scan = uuid.safeParse(query.get("scan"))
            const digest = query.get("digest") ?? ""
            if (
                !project.success ||
                !scan.success ||
                !/^[a-f0-9]{64}$/.test(digest)
            )
                return Response.json(
                    { error: "Invalid snapshot reference" },
                    { status: 400 },
                )
            const upstream = await read(
                `/api/v1/projects/${project.data}/reports/architecture?scan_id=${scan.data}`,
            )
            if (!upstream.ok) return forgeFailure(upstream)
            const result = snapshot.safeParse(await upstream.json())
            if (
                !result.success ||
                result.data.receipt.scan_id !== scan.data ||
                result.data.receipt.content_sha256 !== digest
            )
                return Response.json(
                    { error: "Snapshot unavailable" },
                    { status: 404 },
                )
            return Response.json(result.data)
        }
        if (action === "repositories") {
            const upstream = await read(
                `/api/v1/catalog/repositories?limit=100&offset=${offset}`,
            )
            if (!upstream.ok) return forgeFailure(upstream)
            const response = repositoryList.parse(await upstream.json())
            return Response.json({
                items: response.items
                    .filter((item) => item.ready && item.kind === "hosted")
                    .map((item) => ({ id: item.id, name: item.public_name })),
                total: response.total,
            })
        }
        if (!uuid.safeParse(repository).success)
            return Response.json(
                { error: "Invalid repository" },
                { status: 400 },
            )
        if (!["refs", "files", "file"].includes(action ?? ""))
            return Response.json(
                { error: "Unknown repository action" },
                { status: 400 },
            )
        if (action !== "refs" && !commitSha.test(ref))
            return Response.json(
                { error: "Select an immutable Git revision" },
                { status: 400 },
            )
        if (action === "file" && !diagramPath.test(path))
            return Response.json(
                { error: "Invalid diagram source" },
                { status: 400 },
            )
        const catalogResponse = await read(
            `/api/v1/catalog/repositories/${repository}`,
        )
        if (!catalogResponse.ok) return forgeFailure(catalogResponse)
        const catalog = catalogRepository.parse(await catalogResponse.json())
        if (
            catalog.id !== repository ||
            !catalog.ready ||
            catalog.kind !== "hosted"
        )
            return Response.json(
                { error: "Repository unavailable" },
                { status: 404 },
            )
        const repo = `/api/v1/repos/${encodeURIComponent(catalog.public_name)}`
        const endpoint =
            action === "refs"
                ? `${repo}/refs?limit=100&offset=${offset}&kind=branch`
                : action === "files"
                  ? `${repo}/tree?ref=${ref}&path=docs%2Farchitecture&limit=100&offset=${offset}`
                  : `${repo}/blob?ref=${ref}&path=${encodeURIComponent(path)}`
        const upstream = await read(endpoint)
        if (!upstream.ok) return forgeFailure(upstream)
        const data = await upstream.json()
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
        return Response.json({
            content: result.content,
            sha: result.sha,
            repository: catalog.id,
            name: catalog.public_name,
        })
    } catch {
        return Response.json(
            { error: "Forge is temporarily unavailable" },
            { status: 502 },
        )
    }
})
