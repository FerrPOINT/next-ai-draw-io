"use client"

import { Button } from "@pdlc/ui/ui"
import { BookOpen } from "lucide-react"
import Link from "next/link"
import { ButtonTooltip } from "@/components/workspace/icon-button"
import { useDictionary } from "@/hooks/use-dictionary"
import { usePathLocale } from "@/hooks/use-path-locale"
import { noteAction } from "@/lib/user-actions"

/** Opens the docs in the editor's language, in a new tab */
export function DocsButton() {
    const label = useDictionary().nav.docs
    const lang = usePathLocale()
    return (
        <ButtonTooltip label={label}>
            <Button
                asChild
                variant="ghost"
                size="icon"
                className="shrink-0 rounded-lg text-muted-foreground hover:text-foreground [&_svg]:size-4 [&_svg]:stroke-[1.75]"
            >
                <Link
                    href={`/${lang}/docs`}
                    target="_blank"
                    // A new tab loads the page itself: nothing to prefetch
                    prefetch={false}
                    onClick={() => noteAction("open docs")}
                    aria-label={label}
                    data-testid="docs-button"
                >
                    <BookOpen />
                </Link>
            </Button>
        </ButtonTooltip>
    )
}
