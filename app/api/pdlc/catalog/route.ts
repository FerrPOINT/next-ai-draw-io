import { permitsApplication } from "@pdlc/ui/application-access"
import { z } from "zod"
import { withPdlcAccess } from "@/lib/pdlc/api"
import { platformDocument } from "@/lib/pdlc/platform"

const catalog = z.object({
    services: z.array(z.looseObject({ key: z.string().min(1) })),
})

export const GET = withPdlcAccess(async (_request, pdlc) => {
    if (!pdlc) return new Response(null, { status: 404 })
    try {
        const response = await platformDocument(pdlc.config, "services")
        if (response.ok) {
            const payload = catalog.parse(await response.json())
            const access = pdlc.admission.access
            if (performance.now() < access.deadline) {
                return Response.json({
                    services: payload.services.filter(({ key }) =>
                        permitsApplication(access, [key]),
                    ),
                })
            }
        }
    } catch {
        // The switcher displays the platform's unavailable state.
    }
    return Response.json({ error: "PDLC catalog unavailable" }, { status: 503 })
})
