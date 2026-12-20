"use client"

import { useEffect, useRef, useState } from "react"
import { CanvasStage } from "@/components/canvas/canvas-stage"
import { Button } from "@/components/ui/button"
import { PdlcSession } from "@/components/workspace/pdlc-session"
import { RepositoryDiagrams } from "@/components/workspace/repository-diagrams"
import { useDiagram } from "@/contexts/diagram-context"
import { readDiagramDocument } from "@/lib/drawio/diagram-file"
import { EMPTY_DRAWIO_DOCUMENT } from "@/lib/drawio/drawio-config"
import {
    type ProposalInput,
    type ProposalReceipt,
    RepositoryApiError,
    readRepository,
    saveRepositoryProposal,
} from "@/lib/pdlc/repository-client"
import { useSettingsStore } from "@/stores/settings-store"

type RepositorySource = {
    mode: "repository"
    repository: string
    branch: string
    ref: string
    path: string
    new?: "1"
}
type SnapshotSource = {
    mode: "snapshot"
    project: string
    scan: string
    digest: string
    transfer: string
}
type Source = RepositorySource | SnapshotSource
type RepositoryDocument = {
    content: string | null
    sha: string | null
    repository: string
    name: string
}
type SnapshotReceipt = {
    receipt: { scan_id: string; content_sha256: string }
    inputs: { repository_id: string; commit: string }[]
}
type Loaded = {
    title: string
    blob?: string | null
    inputs?: SnapshotReceipt["inputs"]
}

function matchesInputs(
    reference: unknown,
    receipt: SnapshotReceipt,
    source: SnapshotSource,
) {
    if (typeof reference !== "object" || !reference) return false
    const value = reference as Record<string, unknown>
    if (
        value.project !== source.project ||
        value.scan !== source.scan ||
        value.digest !== source.digest ||
        !Array.isArray(value.inputs)
    )
        return false
    const inputs = value.inputs
    if (inputs.length !== receipt.inputs.length) return false
    return receipt.inputs.every((input) =>
        inputs.some(
            (item) =>
                item?.repository_id === input.repository_id &&
                item?.commit === input.commit,
        ),
    )
}

export function ManagedDiagramWorkspace({ source }: { source: Source }) {
    const diagram = useDiagram()
    const diagramRef = useRef(diagram)
    diagramRef.current = diagram
    const hydrate = useSettingsStore((state) => state.hydrate)
    const [loaded, setLoaded] = useState<Loaded | null>(null)
    const [error, setError] = useState("")
    const [authorized, setAuthorized] = useState(false)
    const [retry, setRetry] = useState(0)
    const [saving, setSaving] = useState(false)
    const saveInFlight = useRef(false)
    const [saveError, setSaveError] = useState("")
    const [receipt, setReceipt] = useState<ProposalReceipt | null>(null)
    const pendingProposal = useRef<ProposalInput | null>(null)
    const submittedDraft = useRef("")
    const baseline = useRef("")
    const loadedRef = useRef<Loaded | null>(null)
    const request = useRef<{
        controller: AbortController
        result: Promise<boolean>
    } | null>(null)

    async function readSource(signal: AbortSignal) {
        if (source.mode === "repository")
            return readRepository<RepositoryDocument>(
                {
                    action: "file",
                    repository: source.repository,
                    ref: source.ref,
                    path: source.path,
                    ...(source.new ? { new: source.new } : {}),
                },
                signal,
            )
        return readRepository<SnapshotReceipt>(
            {
                action: "snapshot",
                project: source.project,
                scan: source.scan,
                digest: source.digest,
            },
            signal,
        )
    }

    function revoke(message: string) {
        setAuthorized(false)
        loadedRef.current = null
        setLoaded(null)
        pendingProposal.current = null
        setReceipt(null)
        setSaveError("")
        baseline.current = ""
        diagramRef.current.clearDiagram()
        setError(message)
    }

    function display(content: string, metadata: Loaded) {
        const xml = readDiagramDocument(content)
        if (!xml)
            throw new Error(
                "Файл диаграммы повреждён или имеет неподдерживаемый формат",
            )
        if (diagramRef.current.loadDiagram(xml, true))
            throw new Error("Не удалось загрузить документ")
        baseline.current = diagramRef.current.chartXMLRef?.current ?? xml
        loadedRef.current = metadata
        setLoaded(metadata)
        setAuthorized(true)
        setError("")
    }

    useEffect(() => {
        hydrate(true)
        const controller = new AbortController()
        const { signal } = controller
        let timeout: ReturnType<typeof setTimeout> | undefined
        let listener: ((event: MessageEvent) => void) | undefined

        async function open() {
            try {
                const result = await readSource(signal)
                if (signal.aborted) return
                if (source.mode === "repository" && "content" in result) {
                    display(result.content ?? EMPTY_DRAWIO_DOCUMENT, {
                        title: `${result.name}/${source.path}`,
                        blob: result.sha,
                    })
                    return
                }
                if (source.mode !== "snapshot" || !("receipt" in result))
                    throw new Error("Источник диаграммы недоступен")
                const opener = window.opener as Window | null
                if (!opener)
                    throw new Error(
                        "Откройте сохранённый снимок из отчёта Forge",
                    )
                const snapshotSource = source
                const receipt = result
                const stopListening = () => {
                    clearTimeout(timeout)
                    if (listener)
                        window.removeEventListener("message", listener)
                }
                listener = (event: MessageEvent) => {
                    if (
                        signal.aborted ||
                        event.source !== opener ||
                        event.origin !== window.location.origin ||
                        event.data?.transfer !== snapshotSource.transfer
                    )
                        return
                    if (event.data.type === "pdlc-diagrams-unavailable") {
                        stopListening()
                        revoke("Снимок недоступен")
                        return
                    }
                    if (event.data.type !== "pdlc-diagrams-snapshot") return
                    stopListening()
                    if (
                        !matchesInputs(
                            event.data.reference,
                            receipt,
                            snapshotSource,
                        ) ||
                        typeof event.data.document !== "string" ||
                        typeof event.data.title !== "string"
                    ) {
                        revoke(
                            "Полученное представление не соответствует снимку",
                        )
                        return
                    }
                    try {
                        display(event.data.document, {
                            title: event.data.title,
                            inputs: receipt.inputs,
                        })
                    } catch (error) {
                        revoke(
                            error instanceof Error
                                ? error.message
                                : "Снимок недоступен",
                        )
                    }
                }
                window.addEventListener("message", listener)
                timeout = setTimeout(() => {
                    stopListening()
                    revoke(
                        "Время открытия снимка истекло. Откройте его из Forge повторно.",
                    )
                }, 120_000)
                opener.postMessage(
                    { type: "pdlc-diagrams-ready", transfer: source.transfer },
                    window.location.origin,
                )
            } catch (error) {
                if (!signal.aborted)
                    revoke(
                        error instanceof Error
                            ? error.message
                            : "Источник недоступен",
                    )
            }
        }

        void open()
        return () => {
            controller.abort()
            clearTimeout(timeout)
            if (listener) window.removeEventListener("message", listener)
            request.current?.controller.abort()
        }
    }, [source, retry, hydrate])

    function confirmAccess(): Promise<boolean> {
        if (!loadedRef.current) return Promise.resolve(false)
        if (request.current) return request.current.result
        const controller = new AbortController()
        const result = (async () => {
            try {
                const result = await readSource(controller.signal)
                if (controller.signal.aborted) return false
                const valid =
                    source.mode === "repository"
                        ? "sha" in result &&
                          result.sha === loadedRef.current?.blob
                        : "receipt" in result &&
                          result.receipt.content_sha256 === source.digest
                if (!valid) {
                    revoke("Исходный документ изменился или недоступен")
                    return false
                }
                setAuthorized(true)
                setError("")
                return true
            } catch (error) {
                if (!controller.signal.aborted) {
                    if (
                        error instanceof RepositoryApiError &&
                        [401, 403, 404].includes(error.status)
                    ) {
                        revoke("Доступ к исходному документу отозван")
                    } else {
                        // Fail closed on a transient error, retaining the unsaved draft in memory.
                        setAuthorized(false)
                        setError(
                            "Не удалось подтвердить доступ. Повторите проверку.",
                        )
                    }
                }
                return false
            } finally {
                if (request.current?.controller === controller)
                    request.current = null
            }
        })()
        request.current = { controller, result }
        return result
    }

    const confirmRef = useRef(confirmAccess)
    confirmRef.current = confirmAccess
    useEffect(() => {
        const check = () => {
            if (document.visibilityState === "visible" && loadedRef.current)
                void confirmRef.current()
        }
        const timer = window.setInterval(check, 30_000)
        window.addEventListener("focus", check)
        document.addEventListener("visibilitychange", check)
        return () => {
            window.clearInterval(timer)
            window.removeEventListener("focus", check)
            document.removeEventListener("visibilitychange", check)
        }
    }, [])

    const exportDocument = async () => {
        if (await confirmAccess())
            await diagram.saveDiagramToFile(
                loadedRef.current?.title
                    .split("/")
                    .at(-1)
                    ?.replace(/\.drawio$/, "") ?? "diagram",
                "drawio",
            )
    }

    useEffect(() => {
        const warn = (event: BeforeUnloadEvent) => {
            if (
                source.mode === "repository" &&
                loadedRef.current &&
                (pendingProposal.current ||
                    diagramRef.current.chartXMLRef?.current !==
                        baseline.current)
            ) {
                event.preventDefault()
                event.returnValue = ""
            }
        }
        window.addEventListener("beforeunload", warn)
        return () => window.removeEventListener("beforeunload", warn)
    }, [source.mode])

    const saveProposal = async () => {
        if (
            source.mode !== "repository" ||
            saveInFlight.current ||
            receipt ||
            !authorized
        )
            return
        const original = loadedRef.current
        if (!original || original.blob === undefined) return
        saveInFlight.current = true
        setSaving(true)
        setSaveError("")
        try {
            if (!(await confirmAccess())) return
            if (!pendingProposal.current) {
                submittedDraft.current = diagramRef.current.chartXMLRef.current
                const exported = await diagram.requestExport(
                    { format: "xml" },
                    30000,
                )
                const content =
                    exported?.xml && readDiagramDocument(exported.xml)
                if (!content)
                    throw new Error("Не удалось получить документ из редактора")
                if (!(await confirmAccess())) return
                pendingProposal.current = {
                    repository: source.repository,
                    operation_id: crypto.randomUUID(),
                    branch: source.branch,
                    base: source.ref,
                    path: source.path,
                    expected_blob: original.blob,
                    content,
                }
            }
            const result = await saveRepositoryProposal(pendingProposal.current)
            if (!(await confirmAccess())) return
            pendingProposal.current = null
            baseline.current = submittedDraft.current
            setReceipt(result)
        } catch (error) {
            if (error instanceof RepositoryApiError) {
                if ([401, 403, 404].includes(error.status)) {
                    pendingProposal.current = null
                    if (await confirmAccess())
                        setSaveError("Нет права записи в этот репозиторий")
                    return
                }
                if ([400, 409, 422].includes(error.status)) {
                    pendingProposal.current = null
                    setSaveError(
                        error.status === 409
                            ? "Forge отклонил изменение. Проверьте актуальную ветку и исходный файл."
                            : "Forge отклонил документ.",
                    )
                    return
                }
                setSaveError(
                    "Результат сохранения не подтверждён. Повторите ту же операцию.",
                )
            } else {
                setSaveError(
                    error instanceof Error
                        ? error.message
                        : "Сохранение недоступно",
                )
            }
        } finally {
            saveInFlight.current = false
            setSaving(false)
        }
    }

    return (
        <div className="fixed inset-0 flex flex-col overflow-hidden bg-canvas">
            <PdlcSession repositoryAction={<RepositoryDiagrams />} />
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-4 py-2">
                <div className="min-w-0 text-sm">
                    <h1 className="break-all font-semibold">
                        {loaded?.title ?? "Архитектурная диаграмма"}
                    </h1>
                    <p className="break-all text-xs text-muted-foreground">
                        {source.mode === "repository"
                            ? `${source.branch} · ${source.ref}`
                            : `Снимок ${source.scan} · ${source.digest}`}
                    </p>
                    {source.mode === "repository" && loaded && (
                        <p className="break-all text-xs text-muted-foreground">
                            {loaded.blob ? `Blob ${loaded.blob}` : "Новый файл"}
                        </p>
                    )}
                </div>
                <div className="flex gap-2">
                    {source.mode === "repository" && !receipt && (
                        <Button
                            size="sm"
                            disabled={
                                !authorized ||
                                !diagram.isDrawioReady ||
                                saving ||
                                (!pendingProposal.current &&
                                    !source.new &&
                                    diagram.chartXML === baseline.current)
                            }
                            onClick={saveProposal}
                        >
                            {saving
                                ? "Сохраняем…"
                                : pendingProposal.current
                                  ? "Повторить сохранение"
                                  : "Предложить изменение"}
                        </Button>
                    )}
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={!authorized || !diagram.isDrawioReady}
                        onClick={exportDocument}
                    >
                        Экспорт
                    </Button>
                </div>
            </div>
            {authorized && (saveError || receipt) && (
                <div className="shrink-0 border-b border-border bg-card px-4 py-2 text-sm">
                    {saveError && (
                        <p role="alert" className="text-destructive">
                            {saveError}
                        </p>
                    )}
                    {receipt && (
                        <div role="status" className="space-y-1">
                            <p>
                                Предложение сохранено в Forge. Ветка{" "}
                                {receipt.branch} · {receipt.commit.slice(0, 12)}
                            </p>
                            <p>
                                {receipt.publication === "forge_only"
                                    ? "Публикация через синхронизацию недоступна. Отправьте эту ветку из Forge в исходный репозиторий обычным Git push и оформите PR."
                                    : receipt.publication === "sync_available"
                                      ? "Публикация ветки доступна через штатную синхронизацию Forge. Проверьте её результат перед PR."
                                      : "Публикация в исходный репозиторий пока не подтверждена. Проверьте настройки синхронизации Forge."}
                            </p>
                            {receipt.forge_url && (
                                <a
                                    className="underline"
                                    href={receipt.forge_url}
                                    target="_blank"
                                    rel="noopener"
                                >
                                    Открыть в Forge и создать PR
                                </a>
                            )}
                            {receipt.upstream_url && (
                                <a
                                    className="ml-3 underline"
                                    href={receipt.upstream_url}
                                    target="_blank"
                                    rel="noopener"
                                >
                                    Открыть GitHub
                                </a>
                            )}
                        </div>
                    )}
                </div>
            )}
            <div className="relative min-h-0 flex-1">
                {authorized ? (
                    <CanvasStage
                        className="inset-0"
                        hideOverlays
                        readOnly={source.mode === "snapshot"}
                    />
                ) : (
                    <div className="absolute inset-0 grid place-items-center p-8 text-center">
                        <div className="space-y-3">
                            <p
                                role={error ? "alert" : "status"}
                                className="text-sm"
                            >
                                {error || "Проверяем доступ и загружаем схему…"}
                            </p>
                            {error &&
                                (source.mode === "repository" ||
                                    loadedRef.current) && (
                                    <Button
                                        variant="outline"
                                        onClick={() => {
                                            if (loadedRef.current)
                                                void confirmAccess()
                                            else {
                                                setError("")
                                                setRetry((value) => value + 1)
                                            }
                                        }}
                                    >
                                        Повторить
                                    </Button>
                                )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    )
}
