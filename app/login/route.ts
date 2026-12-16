import { createHash } from "node:crypto"
import { type NextRequest, NextResponse } from "next/server"
import { pdlcConfig } from "@/lib/pdlc/config"
import {
    localReturnPath,
    newSecret,
    privateResponse,
    seal,
    writeCookie,
} from "@/lib/pdlc/session"

export async function GET(request: NextRequest) {
    const config = pdlcConfig()
    if (!config) return new NextResponse(null, { status: 404 })
    const { searchParams } = request.nextUrl
    const signedOut = searchParams.get("logged_out") === "1"
    if (signedOut) {
        const link = config.basePath + "/login"
        return privateResponse(
            new NextResponse(
                '<!doctype html><html lang="en"><title>Signed out</title><main><h1>Signed out</h1><a href="' +
                    link +
                    '">Sign in with PDLC</a></main></html>',
                { headers: { "Content-Type": "text/html; charset=utf-8" } },
            ),
        )
    }

    const transaction = {
        verifier: newSecret(),
        state: newSecret(),
        nonce: newSecret(),
        returnPath: localReturnPath(config, searchParams.get("return")),
    }
    const authorize = new URL("/oidc/authorize", config.issuer)
    authorize.search = new URLSearchParams({
        response_type: "code",
        client_id: config.clientId,
        redirect_uri: config.callback,
        scope: "openid profile email",
        state: transaction.state,
        nonce: transaction.nonce,
        code_challenge: createHash("sha256")
            .update(transaction.verifier)
            .digest("base64url"),
        code_challenge_method: "S256",
    }).toString()
    const response = privateResponse(NextResponse.redirect(authorize, 303))
    writeCookie(
        config,
        response,
        config.loginCookie,
        await seal(
            config,
            config.loginCookie,
            transaction,
            Math.floor(Date.now() / 1000) + 600,
        ),
        600,
    )
    return response
}
