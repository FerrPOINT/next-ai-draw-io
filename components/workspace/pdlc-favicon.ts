import type { BrandDesignDocument, BrandTheme } from "@pdlc/ui/branding"
import {
    brandingFavicon,
    effectiveMark,
    fourLetterOffset,
    markCount,
    markFontSize,
    markLetters,
} from "../../node_modules/@pdlc/ui/src/lib/branding-marks.js"

const system =
    'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
const families = {
    system,
    inter: '"PDLC Inter", system-ui, sans-serif',
    "noto-sans": '"PDLC Noto Sans", system-ui, sans-serif',
}

export async function renderPdlcFavicon(
    brand: BrandDesignDocument,
    theme: BrandTheme,
) {
    const mark = effectiveMark(brand, theme)
    if (mark.kind !== "letters" || brand.design.favicon.mode === "image") {
        return brandingFavicon(brand, theme)
    }

    const size = 64
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = size
    const context = canvas.getContext("2d")
    if (!context) return null

    const count = markCount(mark, brand.design.favicon.mode !== "logo", false)
    const letters = markLetters(brand, mark).slice(0, count)
    const preset = brand.design.font_preset
    const font = `700 ${markFontSize(count, size)}px ${families[preset]}`
    if (preset !== "system") {
        await document.fonts.load(font, letters.join("")).catch(() => undefined)
    }

    const radius =
        mark.shape === "circle"
            ? size / 2
            : mark.shape === "square"
              ? 0
              : brand.design.radii.mark
    context.beginPath()
    context.roundRect(0, 0, size, size, radius)
    context.clip()
    context.fillStyle = mark.background
    context.fillRect(0, 0, size, size)
    context.fillStyle = mark.foreground
    context.font = font
    context.textAlign = "center"
    context.textBaseline = "middle"

    if (count === 4) {
        letters.forEach((letter, index) => {
            const { x, y } = fourLetterOffset(index, size)
            context.fillText(
                letter,
                (index % 2 === 0 ? 16 : 48) + x,
                (index < 2 ? 16 : 48) + y + 1,
            )
        })
    } else {
        context.fillText(letters.join(""), 32, 33)
    }

    return canvas.toDataURL("image/png")
}
