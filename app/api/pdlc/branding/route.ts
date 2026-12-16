import { withPdlcAccess } from "@/lib/pdlc/api"
import { platformDocument } from "@/lib/pdlc/platform"

export const GET = withPdlcAccess(async (_request, pdlc) => {
    if (!pdlc) return new Response(null, { status: 404 })
    try {
        const response = await platformDocument(pdlc.config, "branding")
        if (response.ok) return Response.json(await response.json())
        if (response.status === 404) return new Response(null, { status: 404 })
    } catch {
        // Base keeps its standard branding when Admin is unavailable.
    }
    return Response.json(
        { error: "PDLC branding unavailable" },
        { status: 503 },
    )
})
