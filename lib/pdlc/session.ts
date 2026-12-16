import { randomBytes } from "node:crypto"
import { EncryptJWT, type JWTPayload, jwtDecrypt } from "jose"
import { type NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { AdmissionError, verifyAdmission } from "./auth"
import type { PdlcConfig } from "./config"

export const scopeHeader = "x-pdlc-drawio-scope"
const sessionClaims = z.object({ accessToken: z.string().min(1) })
export const loginClaims = z.object({
    verifier: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    state: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    nonce: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    returnPath: z.string(),
})

export const newSecret = () => randomBytes(32).toString("base64url")

export function seal(
    config: PdlcConfig,
    cookie: string,
    value: JWTPayload,
    expiresAt: number,
) {
    return new EncryptJWT(value)
        .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
        .setAudience(cookie)
        .setIssuer(config.binding)
        .setExpirationTime(expiresAt)
        .encrypt(config.key)
}

export async function unseal(
    config: PdlcConfig,
    cookie: string,
    value?: string,
) {
    if (!value || value.length > 3900) return null
    try {
        return (
            await jwtDecrypt(value, config.key, {
                issuer: config.binding,
                audience: cookie,
                keyManagementAlgorithms: ["dir"],
                contentEncryptionAlgorithms: ["A256GCM"],
                requiredClaims: ["exp"],
            })
        ).payload
    } catch {
        return null
    }
}

export function writeCookie(
    config: PdlcConfig,
    response: NextResponse,
    name: string,
    value: string,
    maxAge: number,
) {
    if (value.length > 3900)
        throw new AdmissionError(503, "PDLC session is too large")
    response.cookies.set(name, value, {
        httpOnly: true,
        secure: config.secure,
        sameSite: "lax",
        path: "/",
        maxAge,
    })
}

export function privateResponse<T extends Response>(response: T): T {
    response.headers.set("Cache-Control", "private, no-store")
    response.headers.set("Referrer-Policy", "no-referrer")
    if (!response.headers.has("Content-Security-Policy")) {
        response.headers.set(
            "Content-Security-Policy",
            "frame-ancestors 'self'",
        )
    }
    return response
}

export function authFailure(error: unknown) {
    const status =
        error instanceof AdmissionError &&
        [401, 403, 429].includes(error.status)
            ? error.status
            : 503
    const messages: Record<number, string> = {
        401: "Sign in with Central Auth to continue",
        403: "Central Auth denied access",
        429: "Central Auth is busy. Try again shortly",
        503: "Central Auth is temporarily unavailable",
    }
    return privateResponse(
        NextResponse.json({ error: messages[status] }, { status }),
    )
}

export async function requireAdmission(
    config: PdlcConfig,
    request: NextRequest,
) {
    const value = request.cookies.get(config.sessionCookie)?.value
    const session = sessionClaims.safeParse(
        await unseal(config, config.sessionCookie, value),
    )
    if (!session.success) throw new AdmissionError(401, "Sign in required")
    return verifyAdmission(config, session.data.accessToken)
}

export function localReturnPath(config: PdlcConfig, value: string | null) {
    const root = config.basePath + "/"
    if (
        !value?.startsWith(root) ||
        value.startsWith("//") ||
        value.includes("\\") ||
        [...value].some((character) => character.charCodeAt(0) < 32)
    ) {
        return root
    }
    const url = new URL(value, config.publicOrigin)
    if (
        url.origin !== config.publicOrigin ||
        !url.pathname.startsWith(root) ||
        url.pathname === root + "login" ||
        url.pathname.startsWith(root + "sso/") ||
        url.pathname.startsWith(root + "api/")
    )
        return root
    const target = url.pathname + url.search
    return target.length <= 1024 ? target : root
}
