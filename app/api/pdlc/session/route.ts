import { withPdlcAccess } from "@/lib/pdlc/api"
import { pdlcConfig } from "@/lib/pdlc/config"

export const GET = withPdlcAccess(
    () => new Response(null, { status: pdlcConfig() ? 204 : 404 }),
)
