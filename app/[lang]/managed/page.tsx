import { notFound } from "next/navigation"
import { z } from "zod"
import { ManagedDiagramWorkspace } from "@/components/workspace/managed-diagram-workspace"
import { DiagramProvider } from "@/contexts/diagram-context"
import { hasLocale } from "@/lib/i18n/dictionaries"
import { pdlcConfig } from "@/lib/pdlc/config"

const sourceSchema = z.discriminatedUnion("mode", [
    z.object({
        mode: z.literal("repository"),
        repository: z.string().uuid(),
        branch: z.string().min(1),
        ref: z.string().regex(/^[a-f0-9]{40}$/),
        path: z.string().regex(/^docs\/architecture\/[a-zA-Z0-9_.-]+\.drawio$/),
        new: z.literal("1").optional(),
    }),
    z.object({
        mode: z.literal("snapshot"),
        project: z.string().uuid(),
        scan: z.string().uuid(),
        digest: z.string().regex(/^[a-f0-9]{64}$/),
        transfer: z.string().uuid(),
    }),
])

export default async function ManagedDiagramPage({
    params,
    searchParams,
}: {
    params: Promise<{ lang: string }>
    searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
    const { lang } = await params
    const source = sourceSchema.safeParse(await searchParams)
    if (!hasLocale(lang) || !pdlcConfig()?.forgeOrigin || !source.success)
        notFound()
    return (
        <DiagramProvider>
            <main>
                <ManagedDiagramWorkspace source={source.data} />
            </main>
        </DiagramProvider>
    )
}
