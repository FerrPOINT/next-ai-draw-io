import { createHash } from "node:crypto"

const settings = [
    "PDLC_AUTH_ISSUER",
    "PDLC_AUTH_INTERNAL_ORIGIN",
    "PDLC_ADMIN_INTERNAL_ORIGIN",
    "PDLC_PUBLIC_ORIGIN",
    "PDLC_OIDC_CLIENT_ID",
    "PDLC_SESSION_KEY",
] as const

function origin(value: string | undefined, name: string, internal = false) {
    if (!value) throw new Error(name + " is required for PDLC SSO")
    const url = new URL(value)
    const local = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\])$/.test(url.hostname)
    const privateDns = internal && /^[a-z][a-z0-9-]*$/i.test(url.hostname)
    if (
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        url.pathname !== "/" ||
        (url.protocol !== "https:" &&
            !(url.protocol === "http:" && (local || privateDns)))
    ) {
        throw new Error(
            name + " must be an HTTPS origin or an allowed local origin",
        )
    }
    return url.origin
}

export function pdlcConfig(env = process.env) {
    if (!settings.some((name) => env[name])) return null

    const issuer = origin(env.PDLC_AUTH_ISSUER, "PDLC_AUTH_ISSUER")
    const publicOrigin = origin(env.PDLC_PUBLIC_ORIGIN, "PDLC_PUBLIC_ORIGIN")
    const authOrigin = env.PDLC_AUTH_INTERNAL_ORIGIN
        ? origin(
              env.PDLC_AUTH_INTERNAL_ORIGIN,
              "PDLC_AUTH_INTERNAL_ORIGIN",
              true,
          )
        : issuer
    const adminOrigin = origin(
        env.PDLC_ADMIN_INTERNAL_ORIGIN,
        "PDLC_ADMIN_INTERNAL_ORIGIN",
        true,
    )
    const forgeOrigin = env.PDLC_FORGE_INTERNAL_ORIGIN
        ? origin(
              env.PDLC_FORGE_INTERNAL_ORIGIN,
              "PDLC_FORGE_INTERNAL_ORIGIN",
              true,
          )
        : null
    const clientId = env.PDLC_OIDC_CLIENT_ID
    if (!clientId || !/^[a-zA-Z0-9-]{1,64}$/.test(clientId)) {
        throw new Error("PDLC_OIDC_CLIENT_ID must be a registered client ID")
    }
    const basePath = env.NEXT_PUBLIC_BASE_PATH ?? ""
    if (basePath && !/^\/[a-z\d-]+(?:\/[a-z\d-]+)*$/.test(basePath)) {
        throw new Error("Invalid NEXT_PUBLIC_BASE_PATH for PDLC SSO")
    }
    const key = Buffer.from(env.PDLC_SESSION_KEY ?? "", "base64url")
    if (
        key.length !== 32 ||
        key.toString("base64url") !== env.PDLC_SESSION_KEY
    ) {
        throw new Error(
            "PDLC_SESSION_KEY must encode 32 random bytes as base64url",
        )
    }
    if (env.ACCESS_CODE_LIST?.trim()) {
        throw new Error("Remove ACCESS_CODE_LIST when using PDLC SSO")
    }
    if (env.NEXT_PUBLIC_DRAWIO_BASE_URL) {
        throw new Error("PDLC SSO requires the bundled draw.io editor")
    }
    if (env.NEXT_AI_DRAWIO_DESKTOP === "1") {
        throw new Error("PDLC SSO requires the web application")
    }

    const binding = createHash("sha256")
        .update(JSON.stringify([issuer, publicOrigin, clientId, basePath]))
        .digest("hex")
    const secure = publicOrigin.startsWith("https:")
    const prefix =
        (secure ? "__Host-" : "") + "pdlc-drawio-" + binding.slice(0, 20)
    const callback = publicOrigin + basePath + "/sso/callback"
    return {
        issuer,
        authOrigin,
        adminOrigin,
        forgeOrigin,
        publicOrigin,
        clientId,
        basePath,
        key,
        binding,
        secure,
        callback,
        sessionCookie: prefix + "-session",
        loginCookie: prefix + "-login",
    }
}

export type PdlcConfig = NonNullable<ReturnType<typeof pdlcConfig>>

/** EdgeOne can keep its own cookies. Studio bindings remain on our origin. */
export function providerCookieHeader(request: Request) {
    const header = request.headers.get("cookie")
    const config = pdlcConfig()
    if (!config || !header) return header
    const cookies = header
        .split(";")
        .filter((cookie) => {
            const name = cookie.trim().split("=", 1)[0]
            return name !== config.sessionCookie && name !== config.loginCookie
        })
        .join(";")
        .trim()
    return cookies || null
}
