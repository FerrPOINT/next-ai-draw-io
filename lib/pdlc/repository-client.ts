import { getApiEndpoint } from "@/lib/base-path"
import { apiFetch } from "@/lib/pdlc/browser"

export class RepositoryApiError extends Error {
    constructor(readonly status: number) {
        super(`Forge: HTTP ${status}`)
    }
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
