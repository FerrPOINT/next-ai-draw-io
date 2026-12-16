import { type NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { AdmissionError, readAuthJson, verifyAdmission } from "@/lib/pdlc/auth"
import { type PdlcConfig, pdlcConfig } from "@/lib/pdlc/config"
import {
    authFailure,
    localReturnPath,
    loginClaims,
    privateResponse,
    seal,
    unseal,
    writeCookie,
} from "@/lib/pdlc/session"

const tokenResponse = z.object({
    access_token: z.string().min(1),
    id_token: z.string().min(1),
})

function redirect(url: string | URL) {
    return privateResponse(NextResponse.redirect(url, 303))
}

async function callback(config: PdlcConfig, request: NextRequest) {
    let response: NextResponse
    try {
        const transaction = loginClaims.safeParse(
            await unseal(
                config,
                config.loginCookie,
                request.cookies.get(config.loginCookie)?.value,
            ),
        )
        const { searchParams } = request.nextUrl
        const code = searchParams.get("code")
        if (
            !transaction.success ||
            searchParams.get("state") !== transaction.data.state ||
            !code
        ) {
            throw new AdmissionError(401, "Invalid OIDC transaction")
        }
        const tokens = tokenResponse.safeParse(
            (
                await readAuthJson(config, "/oidc/token", {
                    method: "POST",
                    body: new URLSearchParams({
                        grant_type: "authorization_code",
                        client_id: config.clientId,
                        redirect_uri: config.callback,
                        code,
                        code_verifier: transaction.data.verifier,
                    }),
                })
            ).body,
        )
        if (!tokens.success)
            throw new AdmissionError(503, "Invalid OIDC token response")

        const { access_token, id_token } = tokens.data
        const admission = await verifyAdmission(config, access_token, {
            idToken: id_token,
            nonce: transaction.data.nonce,
        })
        const target = localReturnPath(config, transaction.data.returnPath)
        response = redirect(new URL(target, config.publicOrigin))
        writeCookie(
            config,
            response,
            config.sessionCookie,
            await seal(
                config,
                config.sessionCookie,
                { accessToken: access_token },
                admission.expiresAt,
            ),
            Math.max(0, admission.expiresAt - Math.floor(Date.now() / 1000)),
        )
    } catch (error) {
        response = authFailure(error)
    }
    writeCookie(config, response, config.loginCookie, "", 0)
    return response
}

type Route = { params: Promise<{ action: string }> }

export async function GET(request: NextRequest, { params }: Route) {
    const config = pdlcConfig()
    if (!config) return new NextResponse(null, { status: 404 })
    const { action } = await params
    if (action === "callback") return callback(config, request)
    return new NextResponse(null, { status: 404 })
}

export async function POST(request: NextRequest, { params }: Route) {
    const config = pdlcConfig()
    if (!config || (await params).action !== "logout") {
        return new NextResponse(null, { status: 404 })
    }
    if (request.headers.get("origin") !== config.publicOrigin) {
        return authFailure(new AdmissionError(403, "Cross-origin logout"))
    }
    const logoutUrl = new URL("/oidc/logout", config.issuer)
    logoutUrl.searchParams.set("client_id", config.clientId)
    const response = redirect(logoutUrl)
    writeCookie(config, response, config.sessionCookie, "", 0)
    writeCookie(config, response, config.loginCookie, "", 0)
    return response
}
