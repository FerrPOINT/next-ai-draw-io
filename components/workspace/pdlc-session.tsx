"use client"

import { BrandingMark, createBrandDocument } from "@pdlc/ui/branding"
import { pdlcLocales } from "@pdlc/ui/i18n"
import { ThemeProvider, useTheme } from "@pdlc/ui/lib"
import {
    Button,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    PlatformHeader,
    PlatformServicesProvider,
    ThemeMenuItems,
    UserAvatar,
} from "@pdlc/ui/ui"
import { createInstance } from "i18next"
import { LogOut } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { I18nextProvider } from "react-i18next"
import { z } from "zod"
import { getApiEndpoint, getBasePath } from "@/lib/base-path"
import { apiFetch } from "@/lib/pdlc/browser"
import { useSettingsStore } from "@/stores/settings-store"
import { renderPdlcFavicon } from "./pdlc-favicon"

const labels = createInstance()
void labels.init({
    lng: "ru",
    fallbackLng: "ru",
    resources: { ru: { translation: pdlcLocales.ru } },
    initAsync: false,
    interpolation: { escapeValue: false },
})

const accountShape = z.object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    avatarPng: z.string().nullable(),
})

const brandingAsset = z.object({
    id: z.string(),
    name: z.string(),
    url: z.url({ protocol: /^https?$/ }),
})

const brandingMark = z.object({
    kind: z.enum(["letters", "icon", "image"]),
    count: z.union([z.literal(1), z.literal(2), z.literal(4)]),
    letters: z.string().max(128),
    icon: z.string(),
    foreground: z.string().regex(/^#[0-9a-f]{6}$/i),
    background: z.string().regex(/^#[0-9a-f]{6}$/i),
    shape: z.enum(["square", "rounded", "circle"]),
    fit: z.enum(["contain", "cover"]),
    image: brandingAsset.nullable(),
})

const publishedBranding = z.object({
    branding: z.object({
        product_short_name: z.string().min(1),
        design: z.object({
            version: z.literal(1),
            initial_theme: z.enum(["dark", "gray", "light"]),
            font_preset: z.enum(["system", "inter", "noto-sans"]),
            favicon: z.object({
                mode: z.enum(["auto", "logo", "image"]),
                image: brandingAsset.nullable(),
            }),
            radii: z.object({ mark: z.number().int().min(0).max(16) }),
            marks: z.object({
                common: brandingMark,
                light: brandingMark.nullable(),
                dark: brandingMark.nullable(),
            }),
        }),
    }),
})

function StudioMark() {
    const [document, setDocument] = useState<ReturnType<
        typeof createBrandDocument
    > | null>(null)
    const { theme, setPlatformDefault } = useTheme()
    useEffect(() => {
        const request = new AbortController()
        void apiFetch(getApiEndpoint("/api/pdlc/branding"), {
            signal: request.signal,
            cache: "no-store",
        })
            .then(async (response) => {
                if (request.signal.aborted) return
                const markDocument = createBrandDocument()
                if (response.status === 404) {
                    setDocument(markDocument)
                    return
                }
                if (!response.ok) return
                const { branding } = publishedBranding.parse(
                    await response.json(),
                )
                if (request.signal.aborted) return
                markDocument.product_short_name = branding.product_short_name
                markDocument.design.marks = branding.design.marks
                markDocument.design.radii.mark = branding.design.radii.mark
                markDocument.design.favicon = branding.design.favicon
                markDocument.design.font_preset = branding.design.font_preset
                setPlatformDefault(branding.design.initial_theme)
                setDocument(markDocument)
            })
            .catch(() => undefined)
        return () => {
            request.abort()
            setPlatformDefault(null)
        }
    }, [setPlatformDefault])

    useEffect(() => {
        if (!document) return
        let current = true
        const icon = window.document.createElement("link")
        icon.rel = "icon"
        icon.type = "image/png"
        void renderPdlcFavicon(document, theme)
            .then((source) => {
                if (!current || !source) return
                icon.href = source
                window.document.head.append(icon)
            })
            .catch(() => undefined)
        return () => {
            current = false
            icon.remove()
        }
    }, [document, theme])

    return (
        <Button asChild variant="ghost" size="icon">
            <a href={getBasePath() + "/"} aria-label="PDLC Diagrams">
                <span className="base-shell-mark">
                    {document && (
                        <BrandingMark
                            document={document}
                            theme={theme}
                            size="shell"
                        />
                    )}
                </span>
            </a>
        </Button>
    )
}

function StudioHeader({
    repositoryAction,
}: {
    repositoryAction?: React.ReactNode
}) {
    const [account, setAccount] = useState<z.infer<typeof accountShape> | null>(
        null,
    )
    const form = useRef<HTMLFormElement>(null)
    const { theme } = useTheme()
    const applyTheme = useSettingsStore((s) => s.applyTheme)
    useEffect(
        () => applyTheme(theme === "light" ? "light" : "dark"),
        [applyTheme, theme],
    )

    useEffect(() => {
        let pending: AbortController | null = null
        function recheck() {
            if (document.visibilityState !== "visible" || pending) return
            const controller = new AbortController()
            pending = controller
            void apiFetch(getApiEndpoint("/api/pdlc/session"), {
                cache: "no-store",
                signal: AbortSignal.any([
                    controller.signal,
                    AbortSignal.timeout(6000),
                ]),
            })
                .then(async (response) => {
                    if (controller.signal.aborted) return
                    if ([401, 403].includes(response.status)) {
                        document.body.hidden = true
                        window.location.reload()
                    } else if (response.ok) {
                        const value = accountShape.parse(await response.json())
                        if (!controller.signal.aborted) setAccount(value)
                    }
                })
                .catch(() => undefined)
                .finally(() => {
                    pending = null
                })
        }
        const timer = window.setInterval(recheck, 30000)
        window.addEventListener("pageshow", recheck)
        document.addEventListener("visibilitychange", recheck)
        recheck()
        return () => {
            pending?.abort()
            window.clearInterval(timer)
            window.removeEventListener("pageshow", recheck)
            document.removeEventListener("visibilitychange", recheck)
        }
    }, [])

    return (
        <PlatformHeader
            currentServiceKey="next-ai-draw-io"
            leading={<StudioMark />}
            actions={
                <>
                    {repositoryAction}
                    <DropdownMenu modal={false}>
                        <form
                            ref={form}
                            action={getBasePath() + "/sso/logout"}
                            method="post"
                            hidden
                        />
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Аккаунт"
                            >
                                {account?.avatarPng ? (
                                    <span
                                        role="img"
                                        aria-label={account.name}
                                        className="inline-flex h-8 w-8 shrink-0 overflow-hidden rounded-full bg-surface-raised"
                                    >
                                        {/* biome-ignore lint/performance/noImgElement: Central Auth supplies an inline PNG. */}
                                        <img
                                            alt=""
                                            className="h-full w-full object-cover"
                                            src={`data:image/png;base64,${account.avatarPng}`}
                                        />
                                    </span>
                                ) : account ? (
                                    <UserAvatar
                                        name={account.name}
                                        userId={account.id}
                                        size="md"
                                    />
                                ) : (
                                    <span
                                        aria-hidden
                                        className="h-8 w-8 shrink-0 rounded-full bg-surface-raised"
                                    />
                                )}
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                            {account && (
                                <div className="break-words px-2 py-1.5">
                                    <div className="text-sm font-medium text-text-primary">
                                        {account.name}
                                    </div>
                                    {account.name !== account.email && (
                                        <div className="text-xs text-text-muted">
                                            {account.email}
                                        </div>
                                    )}
                                </div>
                            )}
                            <ThemeMenuItems />
                            <DropdownMenuItem
                                onSelect={() => form.current?.requestSubmit()}
                                className="gap-2"
                            >
                                <LogOut
                                    className="h-4 w-4"
                                    aria-hidden="true"
                                />
                                Выйти
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </>
            }
        />
    )
}

export function PdlcSession({
    repositoryAction,
}: {
    repositoryAction?: React.ReactNode
}) {
    return (
        <I18nextProvider i18n={labels}>
            <ThemeProvider>
                <PlatformServicesProvider
                    catalogUrl={getApiEndpoint("/api/pdlc/catalog")}
                >
                    <StudioHeader repositoryAction={repositoryAction} />
                </PlatformServicesProvider>
            </ThemeProvider>
        </I18nextProvider>
    )
}
