import type { PdlcConfig } from "./config"

export async function platformDocument(
    config: PdlcConfig,
    resource: "services" | "branding",
) {
    return fetch(new URL("/api/v1/runtime/" + resource, config.adminOrigin), {
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
    })
}
