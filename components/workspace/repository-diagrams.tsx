"use client"

import { FolderGit2 } from "lucide-react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog"
import { getApiEndpoint } from "@/lib/base-path"
import { apiFetch } from "@/lib/pdlc/browser"
import { c4ToDrawio } from "@/lib/pdlc/c4-diagram"

type Ref = { name: string; sha: string }
type Diagram = { name: string; path: string }

async function request<T>(
    query: Record<string, string>,
    signal?: AbortSignal,
): Promise<T> {
    const response = await apiFetch(
        getApiEndpoint("/api/pdlc/repository-diagrams") +
            "?" +
            new URLSearchParams(query),
        { signal, cache: "no-store" },
    )
    if (!response.ok) throw new Error(`Forge: HTTP ${response.status}`)
    return response.json()
}

async function list<T>(query: Record<string, string>, signal: AbortSignal) {
    const items: T[] = []
    for (let offset = 0; ; offset += 100) {
        const result = await request<{ items: T[]; total: number }>(
            { ...query, offset: String(offset) },
            signal,
        )
        items.push(...result.items)
        if (offset + 100 >= result.total) return items
    }
}

export function RepositoryDiagrams({
    openFile,
}: {
    openFile: (file: File) => Promise<void>
}) {
    const [open, setOpen] = useState(false)
    const [repositories, setRepositories] = useState<string[]>([])
    const [repository, setRepository] = useState("")
    const [refs, setRefs] = useState<Ref[]>([])
    const [revision, setRevision] = useState("")
    const [files, setFiles] = useState<Diagram[]>([])
    const [path, setPath] = useState("")
    const [error, setError] = useState("")
    const [busy, setBusy] = useState(false)

    useEffect(() => {
        if (!open) return
        const controller = new AbortController()
        setError("")
        list<string>({ action: "repositories" }, controller.signal)
            .then(setRepositories)
            .catch((error) => {
                if (!controller.signal.aborted) setError(error.message)
            })
        return () => controller.abort()
    }, [open])

    useEffect(() => {
        setRefs([])
        setRevision("")
        setFiles([])
        setPath("")
        if (!open || !repository) return
        const controller = new AbortController()
        setError("")
        list<Ref>({ action: "refs", repository }, controller.signal)
            .then(setRefs)
            .catch((error) => {
                if (!controller.signal.aborted) setError(error.message)
            })
        return () => controller.abort()
    }, [open, repository])

    useEffect(() => {
        setFiles([])
        setPath("")
        if (!open || !repository || !revision) return
        const controller = new AbortController()
        setError("")
        list<Diagram>(
            { action: "files", repository, ref: revision },
            controller.signal,
        )
            .then(setFiles)
            .catch((error) => {
                if (!controller.signal.aborted) setError(error.message)
            })
        return () => controller.abort()
    }, [open, repository, revision])

    async function load() {
        setBusy(true)
        setError("")
        try {
            const result = await request<{ content: string; sha: string }>({
                action: "file",
                repository,
                ref: revision,
                path,
            })
            const isC4 = path.endsWith("/c4.json")
            const xml = isC4 ? c4ToDrawio(result.content) : result.content
            const name = isC4
                ? `${repository.split("/").at(-1)} C4 · ${revision.slice(0, 8)}.drawio`
                : `${path
                      .split("/")
                      .at(-1)
                      ?.replace(
                          /\.drawio$/,
                          "",
                      )} · ${revision.slice(0, 8)}.drawio`
            await openFile(new File([xml], name, { type: "application/xml" }))
            setOpen(false)
        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Не удалось открыть диаграмму",
            )
        } finally {
            setBusy(false)
        }
    }

    const selectClass =
        "w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button variant="ghost" size="sm">
                    <FolderGit2 className="size-4" /> Репозитории
                </Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg">
                <DialogHeader>
                    <DialogTitle>Диаграммы из Forge</DialogTitle>
                    <DialogDescription>
                        Откройте сохранённую архитектурную модель или файл
                        draw.io из выбранной версии репозитория.
                    </DialogDescription>
                </DialogHeader>
                <div className="space-y-4">
                    <label className="block space-y-1 text-sm font-medium">
                        Репозиторий
                        <select
                            className={selectClass}
                            value={repository}
                            onChange={(event) =>
                                setRepository(event.target.value)
                            }
                        >
                            <option value="">Выберите репозиторий</option>
                            {repositories.map((name) => (
                                <option key={name}>{name}</option>
                            ))}
                        </select>
                    </label>
                    <label className="block space-y-1 text-sm font-medium">
                        Ветка
                        <select
                            className={selectClass}
                            disabled={!repository}
                            value={revision}
                            onChange={(event) =>
                                setRevision(event.target.value)
                            }
                        >
                            <option value="">Выберите ветку</option>
                            {refs.map((ref) => (
                                <option key={ref.name} value={ref.sha}>
                                    {ref.name} · {ref.sha.slice(0, 8)}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className="block space-y-1 text-sm font-medium">
                        Диаграмма
                        <select
                            className={selectClass}
                            disabled={!revision}
                            value={path}
                            onChange={(event) => setPath(event.target.value)}
                        >
                            <option value="">Выберите файл</option>
                            {files.map((file) => (
                                <option value={file.path} key={file.path}>
                                    {file.name}
                                </option>
                            ))}
                        </select>
                    </label>
                    {revision && !files.length && (
                        <p className="text-sm text-muted-foreground">
                            В docs/architecture этой версии пока нет доступных
                            диаграмм.
                        </p>
                    )}
                    {path && (
                        <p className="break-all text-xs text-muted-foreground">
                            {repository}/{path} · {revision.slice(0, 12)}
                        </p>
                    )}
                    {path.endsWith("/c4.json") && (
                        <p className="text-xs text-muted-foreground">
                            C1 и C2 строятся из декларации. Исходная модель
                            остаётся в Git.
                        </p>
                    )}
                    {error && (
                        <p role="alert" className="text-sm text-destructive">
                            {error}
                        </p>
                    )}
                    <Button
                        className="w-full"
                        disabled={!path || busy}
                        onClick={load}
                    >
                        {busy ? "Открываем…" : "Открыть в Diagrams"}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    )
}
