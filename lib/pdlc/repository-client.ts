import { getApiEndpoint } from "@/lib/base-path"
import { apiFetch } from "@/lib/pdlc/browser"

export class RepositoryApiError extends Error {
    constructor(readonly status: number) {
        super(`Forge: HTTP ${status}`)
    }
}

export type ProposalInput = {
    repository: string
    operation_id: string
    branch: string
    base: string
    path: string
    expected_blob: string | null
    content: string
}

export type ProposalReceipt = {
    repository: string
    branch: string
    target: string
    commit: string
    blob: string
    forge_url: string | null
    publication: "forge_only" | "sync_available" | "unknown"
    upstream_url: string | null
}

export async function saveRepositoryProposal(
    input: ProposalInput,
): Promise<ProposalReceipt> {
    const response = await apiFetch(
        getApiEndpoint("/api/pdlc/repository-diagrams"),
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(input),
            cache: "no-store",
        },
    )
    if (!response.ok) throw new RepositoryApiError(response.status)
    return response.json()
}

export async function readRepository<T>(
    query: Record<string, string>,
    signal?: AbortSignal,
): Promise<T> {
    const response = await apiFetch(
        `${getApiEndpoint("/api/pdlc/repository-diagrams")}?${new URLSearchParams(query)}`,
        { signal, cache: "no-store" },
    )
    if (!response.ok) throw new RepositoryApiError(response.status)
    return response.json()
}
