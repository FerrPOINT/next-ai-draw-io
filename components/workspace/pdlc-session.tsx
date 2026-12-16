"use client"

import { pdlcLocales } from "@pdlc/ui/i18n"
import { PlatformProvider, ThemeProvider, useTheme } from "@pdlc/ui/lib"
import {
    Button,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    PlatformHeader,
    PlatformMark,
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
})

function StudioHeader() {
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
            leading={<PlatformMark size="sm" />}
            actions={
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
                            <UserAvatar
                                name={account?.name}
                                userId={account?.id}
                            />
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
                            <LogOut className="h-4 w-4" aria-hidden="true" />
                            Выйти
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            }
        />
    )
}

export function PdlcSession() {
    return (
        <I18nextProvider i18n={labels}>
            <ThemeProvider>
                <PlatformProvider
                    configUrl={getApiEndpoint("/api/pdlc/branding")}
                    serviceName="PDLC Diagrams"
                >
                    <PlatformServicesProvider
                        catalogUrl={getApiEndpoint("/api/pdlc/catalog")}
                    >
                        <StudioHeader />
                    </PlatformServicesProvider>
                </PlatformProvider>
            </ThemeProvider>
        </I18nextProvider>
    )
}
