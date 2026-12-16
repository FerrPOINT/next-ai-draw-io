import { withPdlcAccess } from "@/lib/pdlc/api"
import { authFailure } from "@/lib/pdlc/session"

export const GET = withPdlcAccess(async (_request, pdlc) => {
    if (!pdlc) return new Response(null, { status: 404 })
    try {
        return Response.json({
            ...pdlc.admission.account,
            avatarPng: await pdlc.admission.accountAvatar(),
        })
    } catch (error) {
        return authFailure(error)
    }
})
