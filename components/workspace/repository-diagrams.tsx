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
import { getBasePath } from "@/lib/base-path"
import { readRepository } from "@/lib/pdlc/repository-client"

type Ref = { name: string; sha: string }
type Diagram = { name: string; path: string }
type Repository = { id: string; name: string }

async function list<T>(query: Record<string, string>, signal: AbortSignal) {
    const items: T[] = []
    for (let offset = 0; ; offset += 100) {
        const page = await readRepository<{ items: T[]; total: number }>(
            { ...query, offset: String(offset) },
            signal,
        )
        items.push(...page.items)
        if (offset + 100 >= page.total) return items
    }
}

export function RepositoryDiagrams() {
    const [open, setOpen] = useState(false)
    const [repositories, setRepositories] = useState<Repository[]>([])
    const [repository, setRepository] = useState("")
    const [refs, setRefs] = useState<Ref[]>([])
    const [branch, setBranch] = useState("")
    const [files, setFiles] = useState<Diagram[]>([])
    const [path, setPath] = useState("")
    const [filename, setFilename] = useState("")
    const [error, setError] = useState("")
    const [filesLoaded, setFilesLoaded] = useState(false)
    const revision = refs.find((ref) => ref.name === branch)?.sha ?? ""

    useEffect(() => {
        if (!open) return
        const controller = new AbortController()
        setError("")
        list<Repository>({ action: "repositories" }, controller.signal)
            .then((result) => {
                if (!controller.signal.aborted) setRepositories(result)
            })
            .catch((error) => {
                if (!controller.signal.aborted) setError(error.message)
            })
        return () => controller.abort()
    }, [open])

    useEffect(() => {
        setRefs([])
        setBranch("")
        setFiles([])
        setPath("")
        if (!open || !repository) return
        const controller = new AbortController()
        setError("")
        list<Ref>({ action: "refs", repository }, controller.signal)
            .then((result) => {
                if (!controller.signal.aborted) setRefs(result)
            })
            .catch((error) => {
                if (!controller.signal.aborted) setError(error.message)
            })
        return () => controller.abort()
    }, [open, repository])

    useEffect(() => {
        setFiles([])
        setPath("")
        setFilename("")
        setFilesLoaded(false)
        if (!open || !repository || !revision) return
        const controller = new AbortController()
        setError("")
        list<Diagram>(
            { action: "files", repository, ref: revision },
            controller.signal,
        )
            .then((result) => {
                if (!controller.signal.aborted) {
                    setFiles(result)
                    setFilesLoaded(true)
                }
            })
            .catch((error) => {
                if (!controller.signal.aborted) setError(error.message)
            })
        return () => controller.abort()
    }, [open, repository, revision])

    const creating = path === "new"
    const selectedPath = creating
        ? /^[a-zA-Z0-9_.-]+\.drawio$/.test(filename) &&
          !files.some((file) => file.name === filename)
            ? `docs/architecture/${filename}`
            : ""
        : path
    const destination =
        selectedPath && revision && branch
            ? `${getBasePath()}/managed?${new URLSearchParams({ mode: "repository", repository, branch, ref: revision, path: selectedPath, ...(creating ? { new: "1" } : {}) })}`
            : null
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
                        Откройте файл draw.io из выбранной версии репозитория.
                        Снимки C1–C4 открываются из отчёта архитектуры Forge.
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
                            {repositories.map(({ id, name }) => (
                                <option key={id} value={id}>
                                    {name}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className="block space-y-1 text-sm font-medium">
                        Ветка
                        <select
                            className={selectClass}
                            disabled={!repository}
                            value={branch}
                            onChange={(event) => setBranch(event.target.value)}
                        >
                            <option value="">Выберите ветку</option>
                            {refs.map((ref) => (
                                <option key={ref.name} value={ref.name}>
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
                            <option value="new">Новая диаграмма…</option>
                        </select>
                    </label>
                    {creating && (
                        <label className="block space-y-1 text-sm font-medium">
                            Имя файла
                            <input
                                className={selectClass}
                                value={filename}
                                onChange={(event) =>
                                    setFilename(event.target.value)
                                }
                                placeholder="architecture.drawio"
                            />
                        </label>
                    )}
                    {revision && filesLoaded && !files.length && (
                        <p className="text-sm text-muted-foreground">
                            В docs/architecture этой версии пока нет нативных
                            схем.
                        </p>
                    )}
                    {selectedPath && (
                        <p className="break-all text-xs text-muted-foreground">
                            {
                                repositories.find(
                                    (item) => item.id === repository,
                                )?.name
                            }
                            /{selectedPath} · {revision.slice(0, 12)}
                        </p>
                    )}
                    {error && (
                        <p role="alert" className="text-sm text-destructive">
                            {error}
                        </p>
                    )}
                    {destination ? (
                        <Button asChild className="w-full">
                            <a
                                href={destination}
                                target="_blank"
                                rel="noopener"
                                onClick={() => setOpen(false)}
                            >
                                Открыть в Diagrams
                            </a>
                        </Button>
                    ) : (
                        <Button disabled className="w-full">
                            Открыть в Diagrams
                        </Button>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    )
}
