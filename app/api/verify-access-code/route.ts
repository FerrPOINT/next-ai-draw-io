import { checkAccessCode } from "@/lib/access-code"
import { withPdlcAccess } from "@/lib/pdlc/api"

async function handlePost(req: Request) {
    if (checkAccessCode(req)) {
        return Response.json(
            { valid: false, message: "Invalid or missing access code" },
            { status: 401 },
        )
    }

    return Response.json({ valid: true, message: "Access code is valid" })
}

export const POST = withPdlcAccess(handlePost)
