import { NextRequest } from "next/server"
import { AdmissionError } from "./auth"
import { pdlcConfig } from "./config"
import {
    authFailure,
    privateResponse,
    requireAdmission,
    scopeHeader,
} from "./session"

export function withPdlcAccess(
    handler: (request: Request) => Response | Promise<Response>,
) {
    return async (request: Request) => {
        const config = pdlcConfig()
        if (!config) return handler(request)
        const safe = request.method === "GET" || request.method === "HEAD"
        if (!safe && request.headers.get("origin") !== config.publicOrigin) {
            return authFailure(
                new AdmissionError(403, "Cross-origin studio request"),
            )
        }
        try {
            const admission = await requireAdmission(
                config,
                request instanceof NextRequest
                    ? request
                    : new NextRequest(request.url, {
                          headers: request.headers,
                      }),
            )
            const scope = request.headers.get(scopeHeader)
            if ((!safe || scope) && scope !== admission.scope) {
                throw new AdmissionError(
                    403,
                    "This page belongs to a different PDLC account",
                )
            }
        } catch (error) {
            return authFailure(error)
        }
        return privateResponse(await handler(request))
    }
}
