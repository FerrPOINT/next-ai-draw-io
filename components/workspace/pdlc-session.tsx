"use client"

import { LogOut } from "lucide-react"
import { useEffect } from "react"
import { getApiEndpoint, getBasePath } from "@/lib/base-path"
import { apiFetch } from "@/lib/pdlc/browser"

export function PdlcSession() {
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
                .then((response) => {
                    if (
                        !controller.signal.aborted &&
                        [401, 403].includes(response.status)
                    ) {
                        document.body.hidden = true
                        window.location.reload()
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
        <header className="flex h-10 shrink-0 items-center justify-between border-b border-border bg-card px-3 text-sm">
            <span className="font-medium">PDLC · Diagrams</span>
            <form action={getBasePath() + "/sso/logout"} method="post">
                <button
                    type="submit"
                    className="flex h-8 items-center gap-2 rounded-md px-2 text-xs hover:bg-muted"
                    title="Sign out of PDLC"
                >
                    <LogOut aria-hidden="true" size={14} /> Sign out of PDLC
                </button>
            </form>
        </header>
    )
}
