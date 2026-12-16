import { withPdlcAccess } from "@/lib/pdlc/api"

export const GET = withPdlcAccess((_request, pdlc) =>
    pdlc
        ? Response.json(pdlc.admission.account)
        : new Response(null, { status: 404 }),
)
