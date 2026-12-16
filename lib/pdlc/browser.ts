import { getApiEndpoint } from "@/lib/base-path"

export function pdlcBrowserScope() {
    return typeof document === "undefined"
        ? undefined
        : document.documentElement.dataset.pdlcScope
}

export function privateStorageKey(name: string) {
    const scope = pdlcBrowserScope()
    return scope ? name + ":pdlc:" + scope : name
}

export const apiFetch: typeof fetch = (input, init) => {
    const scope = pdlcBrowserScope()
    if (!scope) return fetch(input, init)
    const address = input instanceof Request ? input.url : input
    const url = new URL(address, window.location.href)
    if (
        url.origin !== window.location.origin ||
        !url.pathname.startsWith(getApiEndpoint("/api/"))
    )
        return fetch(input, init)
    const headers = new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined),
    )
    headers.set("x-pdlc-drawio-scope", scope)
    return fetch(input, { ...init, headers })
}
