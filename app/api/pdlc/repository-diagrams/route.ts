import { z } from "zod"
import { withPdlcAccess } from "@/lib/pdlc/api"
import { platformDocument } from "@/lib/pdlc/platform"
import { isMxFile } from "@/packages/mcp-server/src/pages"
import { getXmlSyntaxError } from "@/packages/mcp-server/src/xml-syntax"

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

const proposal = z.object({
    repository: uuid,
    operation_id: uuid,
    branch: z.string().min(1),
    base: z.string().regex(commitSha),
    path: z.string().regex(diagramPath),
    expected_blob: z.string().regex(commitSha).nullable(),
    content: z.string().min(1),
})
const receipt = z.object({
    repository: uuid,
    branch: z.string(),
    target: z.string(),
    commit: z.string().regex(commitSha),
    blob: z.string().regex(commitSha),
})

const syncConnection = z.object({
    worker_enabled: z.boolean(),
    has_credential: z.boolean(),
    paused_reason: z.string().nullable(),
    settings: z.object({
        provider: z.string(),
        instance_url: z.string(),
        repository_path: z.string(),
        direction: z.enum(["disabled", "pull", "push", "both"]),
        branch: z.string().nullable().optional(),
    }),
})

async function forgeFailure(upstream: Response) {
    await upstream.body?.cancel()
    const status = [400, 401, 403, 404, 409, 422, 429].includes(upstream.status)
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
    const creating = query.get("new") === "1"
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
        if (action === "files" && upstream.status === 404) {
            await upstream.body?.cancel()
            const root = await read(`${repo}/tree?ref=${ref}&limit=1`)
            if (!root.ok) return forgeFailure(root)
            treeList.parse(await root.json())
            return Response.json({ items: [], total: 0 })
        }
        if (action === "file" && creating && upstream.status === 404) {
            await upstream.body?.cancel()
            // Confirm access to the exact Git tree independently of the absent file.
            const root = await read(`${repo}/tree?ref=${ref}&limit=1`)
            if (!root.ok) return forgeFailure(root)
            treeList.parse(await root.json())
            return Response.json({
                content: null,
                sha: null,
                repository: catalog.id,
                name: catalog.public_name,
            })
        }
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
        if (creating)
            return Response.json(
                { error: "Diagram already exists" },
                { status: 409 },
            )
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

export const POST = withPdlcAccess(async (request, pdlc) => {
    if (!pdlc?.config.forgeOrigin)
        return Response.json(
            { error: "Forge is not configured" },
            { status: 503 },
        )
    const body = proposal.safeParse(await request.json().catch(() => null))
    if (
        !body.success ||
        Buffer.byteLength(body.data.content, "utf8") > 512 * 1024 ||
        !isMxFile(body.data.content) ||
        getXmlSyntaxError(body.data.content)
    )
        return Response.json(
            { error: "Invalid diagram proposal" },
            { status: 400 },
        )
    const { repository, ...input } = body.data
    try {
        const upstream = await fetch(
            new URL(
                `/api/v1/catalog/repositories/${repository}/diagram-proposals`,
                pdlc.config.forgeOrigin,
            ),
            {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${pdlc.admission.accessToken}`,
                    "Content-Type": "application/json",
                    Accept: "application/json",
                },
                body: JSON.stringify(input),
                cache: "no-store",
                redirect: "error",
                signal: AbortSignal.timeout(30000),
            },
        )
        if (!upstream.ok) return forgeFailure(upstream)
        const result = receipt.parse(await upstream.json())
        if (result.repository !== repository || result.target !== input.branch)
            return Response.json(
                { error: "Invalid Forge receipt" },
                { status: 502 },
            )
        // The catalog owns the public Forge URL. A missing catalog does not invalidate a committed proposal.
        let forgeUrl: string | null = null
        let upstreamUrl: string | null = null
        let publication: "forge_only" | "sync_available" | "unknown" = "unknown"
        const [catalogRead, syncRead] = await Promise.allSettled([
            platformDocument(pdlc.config, "services"),
            fetch(
                new URL(
                    `/api/v1/catalog/repositories/${repository}/sync`,
                    pdlc.config.forgeOrigin,
                ),
                {
                    headers: {
                        Authorization: `Bearer ${pdlc.admission.accessToken}`,
                        Accept: "application/json",
                    },
                    cache: "no-store",
                    redirect: "error",
                    signal: AbortSignal.timeout(10000),
                },
            ),
        ])
        try {
            if (catalogRead.status === "fulfilled" && catalogRead.value.ok) {
                const catalogResponse = catalogRead.value
                const catalog = z
                    .object({
                        services: z.array(
                            z.object({
                                key: z.string(),
                                ui_url: z.string().nullable(),
                            }),
                        ),
                    })
                    .parse(await catalogResponse.json())
                const address = catalog.services.find(
                    ({ key }) => key === "ci-cd",
                )?.ui_url
                if (address) {
                    const url = new URL(address)
                    if (url.origin === pdlc.config.publicOrigin) {
                        url.pathname = `${url.pathname.replace(/\/+$/, "")}/catalog/repositories/${repository}`
                        url.search = new URLSearchParams({
                            proposal: result.branch,
                            target: result.target,
                        }).toString()
                        url.hash = ""
                        forgeUrl = url.href
                    }
                }
            }
        } catch {
            /* The Git receipt remains available. */
        }
        try {
            if (syncRead.status === "fulfilled" && syncRead.value.ok) {
                const connection = syncConnection.parse(
                    await syncRead.value.json(),
                )
                const settings = connection.settings
                publication =
                    connection.worker_enabled &&
                    connection.has_credential &&
                    !connection.paused_reason &&
                    ["push", "both"].includes(settings.direction) &&
                    (!settings.branch || settings.branch === result.branch)
                        ? "sync_available"
                        : "forge_only"
                if (
                    settings.provider === "github" &&
                    /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(
                        settings.repository_path,
                    )
                ) {
                    const url = new URL(settings.instance_url)
                    if (
                        url.protocol === "https:" &&
                        !url.username &&
                        !url.password &&
                        !url.search &&
                        !url.hash
                    ) {
                        url.pathname = `${url.pathname.replace(/\/+$/, "")}/${settings.repository_path}`
                        upstreamUrl = url.href
                    }
                }
            }
        } catch {
            /* Publication status remains explicitly unknown. */
        }
        return Response.json({
            ...result,
            forge_url: forgeUrl,
            publication,
            upstream_url: upstreamUrl,
        })
    } catch {
        return Response.json(
            { error: "Proposal result unconfirmed" },
            { status: 502 },
        )
    }
})
