"use client"

import { Button } from "@pdlc/ui/ui"
import type React from "react"
import { forwardRef } from "react"
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

interface ButtonTooltipProps {
    label: string
    /** Shown next to the label in the tooltip, e.g. "⌘B" */
    shortcut?: string
    side?: "top" | "bottom" | "left" | "right"
    /** The button the tooltip is for */
    children: React.ReactElement
}

/** The header buttons' tooltip: the label, then its shortcut */
export function ButtonTooltip({
    label,
    shortcut,
    side = "bottom",
    children,
}: ButtonTooltipProps) {
    return (
        <Tooltip>
            <TooltipTrigger asChild>{children}</TooltipTrigger>
            <TooltipContent side={side} className="flex items-center gap-2">
                {label}
                {shortcut && (
                    <kbd className="font-sans text-[11px] opacity-60">
                        {shortcut}
                    </kbd>
                )}
            </TooltipContent>
        </Tooltip>
    )
}

interface IconButtonProps
    extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    label: string
    /** Shown next to the label in the tooltip, e.g. "⌘B" */
    shortcut?: string
    tooltipSide?: "top" | "bottom" | "left" | "right"
}

/** Square icon button with a tooltip; the tooltip text is also its label */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
    function IconButton(
        {
            label,
            shortcut,
            tooltipSide = "bottom",
            className,
            children,
            ...props
        },
        ref,
    ) {
        return (
            <ButtonTooltip label={label} shortcut={shortcut} side={tooltipSide}>
                <Button
                    ref={ref}
                    type="button"
                    aria-label={label}
                    variant="ghost"
                    size="icon"
                    className={cn(
                        "shrink-0 rounded-lg text-muted-foreground transition-colors hover:text-foreground [&_svg]:size-4 [&_svg]:stroke-[1.75]",
                        className,
                    )}
                    {...props}
                >
                    {children}
                </Button>
            </ButtonTooltip>
        )
    },
)
