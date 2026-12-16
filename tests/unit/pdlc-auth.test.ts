// @vitest-environment node

import { createHash } from "node:crypto"
import { exportJWK, generateKeyPair, SignJWT } from "jose"
import { NextRequest } from "next/server"
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest"
import { GET as configRoute } from "@/app/api/config/route"
import { GET as catalogRoute } from "@/app/api/pdlc/catalog/route"
import { GET as sessionRoute } from "@/app/api/pdlc/session/route"
import { GET as login } from "@/app/login/route"
import { GET as callback, POST as logout } from "@/app/sso/[action]/route"
import { withPdlcAccess } from "@/lib/pdlc/api"
import { pdlcConfig, providerCookieHeader } from "@/lib/pdlc/config"
import { scopeHeader } from "@/lib/pdlc/session"
import { proxy } from "@/proxy"

const studio = "https://studio.example.test"
const auth = "https://auth.example.test"
const clientId = "next-ai-draw-io"
const subject = "123e4567-e89b-12d3-a456-426614174000"
const signingKeyId = "local-test-key"
const avatarPng =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl9Z8sAAAAASUVORK5CYII="
let keyPair: Awaited<ReturnType<typeof generateKeyPair>>
let publicKey: Awaited<ReturnType<typeof exportJWK>>

function present<T>(value: T | null | undefined): T {
    if (value == null) throw new Error("Missing required fixture value")
    return value
}

const context = (action: string) => ({ params: Promise.resolve({ action }) })

beforeAll(async () => {
    keyPair = await generateKeyPair("ES256")
    publicKey = await exportJWK(keyPair.publicKey)
})

beforeEach(() => {
    vi.stubEnv("PDLC_AUTH_ISSUER", auth)
    vi.stubEnv("PDLC_AUTH_INTERNAL_ORIGIN", "")
    vi.stubEnv("PDLC_ADMIN_INTERNAL_ORIGIN", "https://admin.example.test")
    vi.stubEnv("PDLC_PUBLIC_ORIGIN", studio)
    vi.stubEnv("PDLC_OIDC_CLIENT_ID", clientId)
    vi.stubEnv("PDLC_SESSION_KEY", Buffer.alloc(32, 4).toString("base64url"))
    vi.stubEnv("NEXT_PUBLIC_BASE_PATH", "")
    vi.stubEnv("NEXT_PUBLIC_DRAWIO_BASE_URL", "")
    vi.stubEnv("ACCESS_CODE_LIST", "")
})

function jwt(audience: string, claims: Record<string, string>) {
    return new SignJWT(claims)
        .setProtectedHeader({ alg: "ES256", kid: signingKeyId })
        .setAudience(audience)
        .setSubject(subject)
        .setIssuer(auth)
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(keyPair.privateKey)
}

function start(path = "/en?session=diagram") {
    return login(
        new NextRequest(studio + "/login?return=" + encodeURIComponent(path)),
    )
}

async function setupLogin(
    options: { nonce?: string; accessAudience?: string } = {},
) {
    const entrance = await start()
    const authUrl = new URL(present(entrance.headers.get("location")))
    const config = present(pdlcConfig())
    const loginCookie = present(entrance.cookies.get(config.loginCookie))
    const state = present(authUrl.searchParams.get("state"))
    const access = await jwt(options.accessAudience ?? "pdlc", {
        sid: "central-session",
    })
    const id = await jwt(clientId, {
        nonce: options.nonce ?? present(authUrl.searchParams.get("nonce")),
    })
    let allow = true
    let revoked = false
    const fetchAuth = vi.fn(
        async (input: string | URL | Request, init?: RequestInit) => {
            const url = new URL(input instanceof Request ? input.url : input)
            if (url.origin === "https://admin.example.test") {
                expect(url.pathname).toBe("/api/v1/runtime/services")
                expect(
                    new Headers(init?.headers).get("authorization"),
                ).toBeNull()
                return Response.json({
                    services: [
                        { key: clientId, label: "PDLC Diagrams" },
                        { key: "wiki", label: "Wiki" },
                    ],
                })
            }
            expect(url.origin).toBe(auth)
            if (url.pathname === "/oidc/jwks") {
                return Response.json({
                    keys: [{ ...publicKey, kid: signingKeyId }],
                })
            }
            if (url.pathname === "/oidc/token") {
                const form = init?.body as URLSearchParams
                const challenge = createHash("sha256")
                    .update(present(form.get("code_verifier")))
                    .digest("base64url")
                expect(form.get("redirect_uri")).toBe(studio + "/sso/callback")
                expect(form.get("client_id")).toBe(clientId)
                expect(challenge).toBe(
                    authUrl.searchParams.get("code_challenge"),
                )
                return Response.json({ access_token: access, id_token: id })
            }
            expect(new Headers(init?.headers).get("authorization")).toBe(
                "Bearer " + access,
            )
            if (url.pathname === "/auth/v2/account/presentation") {
                return Response.json({ id: subject, avatar_png: avatarPng })
            }
            expect(url.pathname).toBe("/auth/me")
            if (revoked) return new Response(null, { status: 401 })
            const now = Date.now()
            return Response.json(
                {
                    id: subject,
                    email: "studio@example.test",
                    display_name: "Studio Operator",
                    application_access: {
                        schema_version: 1,
                        issuer: auth,
                        subject,
                        role: "user",
                        applications: allow ? [clientId] : ["wiki"],
                        revision: 1,
                        enforced: true,
                        observed_at: new Date(now).toISOString(),
                        expires_at: new Date(now + 30000).toISOString(),
                    },
                },
                {
                    headers: {
                        "Cache-Control": "no-store",
                        Date: new Date(now).toUTCString(),
                    },
                },
            )
        },
    )
    vi.stubGlobal("fetch", fetchAuth)
    const finish = (returnedState = state) =>
        callback(
            new NextRequest(
                studio +
                    "/sso/callback?code=one-time-code&state=" +
                    returnedState,
                {
                    headers: {
                        cookie: loginCookie.name + "=" + loginCookie.value,
                    },
                },
            ),
            context("callback"),
        )
    return {
        finish,
        entrance,
        authUrl,
        fetchAuth,
        access,
        config,
        denyApplication: () => {
            allow = false
        },
        revokeSession: () => {
            revoked = true
        },
    }
}

afterEach(() => vi.unstubAllGlobals())

describe("PDLC authorization", () => {
    it("redirects private pages to login and denies direct editor and API requests", async () => {
        const redirect = await proxy(
            new NextRequest(studio + "/en?session=diagram"),
        )
        expect(redirect?.status).toBe(307)
        expect(
            new URL(redirect?.headers.get("location") ?? "").searchParams.get(
                "return",
            ),
        ).toBe("/en?session=diagram")
        expect(
            (await proxy(new NextRequest(studio + "/drawio/index.html")))
                ?.status,
        ).toBe(401)
        expect(
            (await configRoute(new Request(studio + "/api/config"))).status,
        ).toBe(401)
    })

    it("exchanges PKCE and grants only the current Central Auth session", async () => {
        const fixture = await setupLogin()
        expect(fixture.authUrl.pathname).toBe("/oidc/authorize")
        expect(fixture.authUrl.searchParams.get("code_challenge_method")).toBe(
            "S256",
        )
        expect(fixture.entrance.headers.get("cache-control")).toContain(
            "no-store",
        )
        const signedIn = await fixture.finish()
        expect(signedIn.headers.get("location")).toBe(
            studio + "/en?session=diagram",
        )
        const cookie = present(
            signedIn.cookies.get(fixture.config.sessionCookie),
        )
        expect(cookie).toMatchObject({
            httpOnly: true,
            secure: true,
            sameSite: "lax",
            path: "/",
        })
        expect(cookie.value).not.toContain(fixture.access)
        expect(signedIn.cookies.get(fixture.config.loginCookie)?.maxAge).toBe(0)

        const headers = {
            cookie: cookie.name + "=" + cookie.value,
            origin: studio,
        }
        const loaded = await proxy(new NextRequest(studio + "/en", { headers }))
        const scope = loaded?.headers.get("x-middleware-request-" + scopeHeader)
        expect(scope).toMatch(/^[a-f0-9]{64}$/)
        expect(
            (
                await configRoute(
                    new Request(studio + "/api/config", { headers }),
                )
            ).status,
        ).toBe(200)
        expect(
            (
                await sessionRoute(
                    new Request(studio + "/api/pdlc/session", {
                        headers: {
                            ...headers,
                            [scopeHeader]: "a-different-account",
                        },
                    }),
                )
            ).status,
        ).toBe(403)

        const protectedWrite = withPdlcAccess((request) =>
            Response.json({
                cookie: providerCookieHeader(request),
            }),
        )
        const allowed = await protectedWrite(
            new Request(studio + "/api/private", {
                method: "POST",
                headers: { ...headers, [scopeHeader]: present(scope) },
            }),
        )
        expect(await allowed.json()).toEqual({ cookie: null })
        expect(
            (
                await protectedWrite(
                    new Request(studio + "/api/private", {
                        method: "POST",
                        headers: {
                            ...headers,
                            origin: "https://other.example.test",
                            [scopeHeader]: present(scope),
                        },
                    }),
                )
            ).status,
        ).toBe(403)

        fixture.denyApplication()
        expect(
            (
                await configRoute(
                    new Request(studio + "/api/config", { headers }),
                )
            ).status,
        ).toBe(403)
        fixture.revokeSession()
        expect(
            (
                await configRoute(
                    new Request(studio + "/api/config", { headers }),
                )
            ).status,
        ).toBe(401)
    })

    it("returns confirmed account data and only allowed catalog entries", async () => {
        expect(
            (await catalogRoute(new Request(studio + "/api/pdlc/catalog")))
                .status,
        ).toBe(401)
        const fixture = await setupLogin()
        const signedIn = await fixture.finish()
        const cookie = present(
            signedIn.cookies.get(fixture.config.sessionCookie),
        )
        const headers = { cookie: cookie.name + "=" + cookie.value }
        const session = await sessionRoute(
            new Request(studio + "/api/pdlc/session", { headers }),
        )
        expect(await session.json()).toEqual({
            id: subject,
            name: "Studio Operator",
            email: "studio@example.test",
            avatarPng,
        })
        const catalog = await catalogRoute(
            new Request(studio + "/api/pdlc/catalog", { headers }),
        )
        expect(await catalog.json()).toEqual({
            services: [{ key: clientId, label: "PDLC Diagrams" }],
        })
    })

    it("rejects foreign state before accessing the token endpoint", async () => {
        const fixture = await setupLogin()
        expect((await fixture.finish("foreign-state")).status).toBe(401)
        expect(fixture.fetchAuth).not.toHaveBeenCalled()
    })

    it("rejects an ID token without the transaction nonce", async () => {
        const fixture = await setupLogin({ nonce: "foreign-nonce" })
        const denied = await fixture.finish()
        expect(denied.status).toBe(401)
        expect(denied.cookies.get(fixture.config.sessionCookie)).toBeUndefined()
    })

    it("rejects an access token outside the PDLC audience", async () => {
        const fixture = await setupLogin({ accessAudience: "other-audience" })
        expect((await fixture.finish()).status).toBe(401)
    })

    it("does not bind an account without the studio grant", async () => {
        const fixture = await setupLogin()
        fixture.denyApplication()
        const denied = await fixture.finish()
        expect(denied.status).toBe(403)
        expect(denied.cookies.get(fixture.config.sessionCookie)).toBeUndefined()
    })

    it("allows same-origin logout and returns to a signed-out page", async () => {
        const denied = await logout(
            new NextRequest(studio + "/sso/logout", {
                method: "POST",
                headers: { origin: auth },
            }),
            context("logout"),
        )
        expect(denied.status).toBe(403)
        const response = await logout(
            new NextRequest(studio + "/sso/logout", {
                method: "POST",
                headers: { origin: studio },
            }),
            context("logout"),
        )
        expect(response.status).toBe(303)
        expect(response.headers.get("location")).toBe(
            auth + "/oidc/logout?client_id=" + clientId,
        )
        expect(
            response.cookies.get(present(pdlcConfig()).sessionCookie)?.maxAge,
        ).toBe(0)
        const signedOut = await login(
            new NextRequest(studio + "/login?logged_out=1"),
        )
        expect(signedOut.status).toBe(200)
        expect(await signedOut.text()).toContain("Sign in with PDLC")
    })

    it("falls back to the studio root for unsafe return URLs and requires complete settings", async () => {
        const response = await start("//other.example.test")
        expect(response.headers.get("location")).not.toContain(
            "other.example.test",
        )
        vi.stubEnv("PDLC_SESSION_KEY", "")
        expect(() => pdlcConfig()).toThrow("PDLC_SESSION_KEY")
    })
})
