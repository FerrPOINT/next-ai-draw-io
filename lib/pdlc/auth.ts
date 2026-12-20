import { createHash } from "node:crypto"
import {
    ApplicationAccessError,
    confirmApplicationAccess,
    permitsApplication,
} from "@pdlc/ui/application-access"
import { createRemoteJWKSet, jwtVerify } from "jose"
import { z } from "zod"
import type { PdlcConfig } from "./config"

const applicationKey = "next-ai-draw-io"
const accessClaims = z.object({
    sub: z.string().min(1),
    sid: z.string().min(1),
    exp: z.number(),
})

export class AdmissionError extends Error {
    constructor(
        readonly status: number,
        message: string,
    ) {
        super(message)
    }
}

const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>()

function jwks(config: PdlcConfig) {
    let keys = keySets.get(config.authOrigin)
    if (!keys) {
        keys = createRemoteJWKSet(new URL("/oidc/jwks", config.authOrigin))
        keySets.set(config.authOrigin, keys)
    }
    return keys
}

export async function readAuthJson(
    config: PdlcConfig,
    path: string,
    options: RequestInit,
    maxBytes = 16384,
) {
    let response: Response
    try {
        response = await fetch(new URL(path, config.authOrigin), {
            ...options,
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.timeout(5000),
        })
    } catch {
        throw new AdmissionError(503, "Central Auth temporarily unavailable")
    }
    if (!response.ok) {
        await response.body?.cancel()
        if (
            response.status === 401 ||
            response.status === 403 ||
            response.status === 429
        ) {
            throw new AdmissionError(
                response.status,
                "Central Auth refused the request",
            )
        }
        throw new AdmissionError(503, "Central Auth temporarily unavailable")
    }

    const reader = response.body?.getReader()
    if (!reader) throw new AdmissionError(503, "Empty Central Auth response")
    const chunks: Uint8Array[] = []
    let size = 0
    try {
        for (;;) {
            const next = await reader.read()
            if (next.done) break
            size += next.value.byteLength
            if (size > maxBytes) throw new Error("Response too large")
            chunks.push(next.value)
        }
        return {
            body: JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown,
            date: response.headers.get("date"),
            cacheControl: response.headers.get("cache-control"),
            age: response.headers.get("age"),
        }
    } catch {
        throw new AdmissionError(503, "Invalid Central Auth reply")
    } finally {
        await reader.cancel().catch(() => undefined)
    }
}

async function verifyToken(
    config: PdlcConfig,
    token: string,
    audience: string,
) {
    try {
        return (
            await jwtVerify(token, jwks(config), {
                issuer: config.issuer,
                audience,
                algorithms: ["ES256"],
                requiredClaims: ["sub", "exp", "iat"],
            })
        ).payload
    } catch (error) {
        const code =
            error instanceof Error && "code" in error ? error.code : null
        const invalid = [
            "ERR_JWT_EXPIRED",
            "ERR_JWT_CLAIM_VALIDATION_FAILED",
            "ERR_JWT_INVALID",
            "ERR_JWS_INVALID",
            "ERR_JWS_SIGNATURE_VERIFICATION_FAILED",
            "ERR_JOSE_ALG_NOT_ALLOWED",
            "ERR_JWKS_NO_MATCHING_KEY",
        ].includes(String(code))
        throw new AdmissionError(
            invalid ? 401 : 503,
            "Central Auth token verification failed",
        )
    }
}

export async function verifyAdmission(
    config: PdlcConfig,
    accessToken: string,
    login?: { idToken: string; nonce: string },
) {
    const claims = accessClaims.safeParse(
        await verifyToken(config, accessToken, "pdlc"),
    )
    if (!claims.success)
        throw new AdmissionError(401, "Invalid PDLC browser token")

    const { sub, exp } = claims.data
    if (login) {
        const identity = await verifyToken(
            config,
            login.idToken,
            config.clientId,
        )
        if (identity.nonce !== login.nonce || identity.sub !== sub) {
            throw new AdmissionError(401, "OIDC transaction identity mismatch")
        }
    }

    const startedAt = performance.now()
    const reply = await readAuthJson(config, "/auth/me", {
        headers: {
            Authorization: "Bearer " + accessToken,
            Accept: "application/json",
        },
    })
    const profile = z
        .object({
            id: z.literal(sub),
            email: z.string().min(1),
            display_name: z.string().min(1),
            application_access: z.unknown(),
        })
        .safeParse(reply.body)
    if (!profile.success)
        throw new AdmissionError(503, "Invalid Central Auth profile")

    const receivedAt = performance.now()
    let wallAtReceipt = Date.now()
    if (reply.date !== null) {
        const ownerDate = Date.parse(reply.date)
        if (
            !Number.isFinite(ownerDate) ||
            !reply.cacheControl
                ?.split(",")
                .some((part) => part.trim().toLowerCase() === "no-store") ||
            (reply.age !== null && Number(reply.age) !== 0)
        ) {
            throw new AdmissionError(
                503,
                "Unverifiable Central Auth response lifetime",
            )
        }
        wallAtReceipt = ownerDate + 1000 + receivedAt - startedAt
    }
    let access: ReturnType<typeof confirmApplicationAccess>
    try {
        access = confirmApplicationAccess(profile.data.application_access, {
            issuer: config.issuer,
            subject: sub,
            startedAt,
            receivedAt,
            wallAtReceipt,
            tokenExpiresAt: exp * 1000,
        })
        if (!permitsApplication(access, [applicationKey])) {
            throw new AdmissionError(
                403,
                "The PDLC account has no access to the studio",
            )
        }
    } catch (error) {
        if (error instanceof ApplicationAccessError) {
            throw new AdmissionError(
                error.status,
                "Central Auth admission could not be confirmed",
            )
        }
        throw error
    }

    const scope = createHash("sha256")
        .update(JSON.stringify([config.issuer, sub]))
        .digest("hex")
    return {
        scope,
        accessToken,
        expiresAt: exp,
        access,
        account: {
            id: profile.data.id,
            email: profile.data.email,
            name: profile.data.display_name,
        },
        async accountAvatar() {
            const reply = await readAuthJson(
                config,
                "/auth/v2/account/presentation",
                { headers: { Authorization: "Bearer " + accessToken } },
                98304,
            )
            const value = z
                .object({
                    id: z.literal(sub),
                    avatar_png: z
                        .string()
                        .max(93336)
                        .regex(/^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/)
                        .nullable(),
                })
                .safeParse(reply.body)
            if (!value.success) {
                throw new AdmissionError(503, "Invalid Central Auth avatar")
            }
            return value.data.avatar_png
        },
    }
}
