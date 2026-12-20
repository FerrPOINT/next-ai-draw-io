import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ManagedDiagramWorkspace } from "@/components/workspace/managed-diagram-workspace"
import {
    RepositoryApiError,
    readRepository,
    saveRepositoryProposal,
} from "@/lib/pdlc/repository-client"

const editor = vi.hoisted(() => ({
    loadDiagram: vi.fn(() => null),
    clearDiagram: vi.fn(),
    saveDiagramToFile: vi.fn(),
    requestExport: vi.fn(),
    chartXMLRef: { current: "draft" },
    isDrawioReady: true,
}))
const settings = vi.hoisted(() => ({ hydrate: vi.fn() }))
vi.mock("@/stores/settings-store", () => ({
    useSettingsStore: (select: (state: typeof settings) => unknown) =>
        select(settings),
}))
vi.mock("@/contexts/diagram-context", () => ({ useDiagram: () => editor }))
vi.mock("@/components/canvas/canvas-stage", () => ({
    CanvasStage: ({ readOnly }: { readOnly?: boolean }) => (
        <div data-testid="managed-canvas" data-read-only={readOnly} />
    ),
}))
vi.mock("@/components/workspace/pdlc-session", () => ({
    PdlcSession: () => null,
}))
vi.mock("@/components/workspace/repository-diagrams", () => ({
    RepositoryDiagrams: () => null,
}))
vi.mock("@/lib/pdlc/repository-client", async (original) => ({
    ...(await original<object>()),
    readRepository: vi.fn(),
    saveRepositoryProposal: vi.fn(),
}))

const source = {
    mode: "repository" as const,
    repository: "11111111-1111-4111-8111-111111111111",
    branch: "main",
    ref: "a".repeat(40),
    path: "docs/architecture/manual.drawio",
}
const sourceDocument = {
    repository: source.repository,
    name: "pdlc/wiki",
    sha: "b".repeat(40),
    content:
        '<mxfile><diagram id="one" name="One"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>',
}

afterEach(() => {
    cleanup()
    vi.mocked(readRepository).mockReset()
    vi.mocked(saveRepositoryProposal).mockReset()
    editor.requestExport.mockReset()
    vi.clearAllMocks()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

it("opens a confirmed snapshot in the native viewer without a proposal action", async () => {
    const snapshot = {
        mode: "snapshot" as const,
        project: "22222222-2222-4222-8222-222222222222",
        scan: "33333333-3333-4333-8333-333333333333",
        digest: "c".repeat(64),
        transfer: "44444444-4444-4444-8444-444444444444",
    }
    const inputs = [{ repository_id: source.repository, commit: source.ref }]
    vi.stubGlobal("opener", window)
    const post = vi.spyOn(window, "postMessage").mockImplementation(() => {})
    vi.mocked(readRepository).mockResolvedValue({
        receipt: { scan_id: snapshot.scan, content_sha256: snapshot.digest },
        inputs,
    })
    render(<ManagedDiagramWorkspace source={snapshot} />)
    await waitFor(() => expect(post).toHaveBeenCalled())
    fireEvent(
        window,
        new MessageEvent("message", {
            origin: window.location.origin,
            source: window,
            data: {
                type: "pdlc-diagrams-snapshot",
                transfer: snapshot.transfer,
                reference: { ...snapshot, inputs },
                document: sourceDocument.content,
                title: "C1 · Контекст системы",
            },
        }),
    )
    const canvas = await screen.findByTestId("managed-canvas")
    expect(canvas.getAttribute("data-read-only")).toBe("true")
    expect(
        screen.queryByRole("button", { name: "Предложить изменение" }),
    ).toBeNull()
})

describe("managed repository diagram", () => {
    it("rejects malformed native XML before opening the editor", async () => {
        vi.mocked(readRepository).mockResolvedValue({
            ...sourceDocument,
            content: "<mxfile><diagram>",
        })
        render(<ManagedDiagramWorkspace source={source} />)
        expect((await screen.findByRole("alert")).textContent).toContain(
            "Файл диаграммы повреждён",
        )
        expect(screen.queryByTestId("managed-canvas")).toBeNull()
        expect(editor.loadDiagram).not.toHaveBeenCalled()
    })
    it("loads from the exact source and closes the canvas when Forge revokes access", async () => {
        vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible")
        vi.mocked(readRepository)
            .mockResolvedValueOnce(sourceDocument)
            .mockRejectedValueOnce(new RepositoryApiError(403))
        render(<ManagedDiagramWorkspace source={source} />)
        expect(
            (await screen.findByTestId("managed-canvas")).getAttribute(
                "data-read-only",
            ),
        ).toBe("false")
        expect(readRepository).toHaveBeenCalledWith(
            {
                action: "file",
                repository: source.repository,
                ref: source.ref,
                path: source.path,
            },
            expect.any(AbortSignal),
        )
        expect(editor.loadDiagram).toHaveBeenCalledTimes(1)
        fireEvent.focus(window)
        await waitFor(() =>
            expect(screen.queryByTestId("managed-canvas")).toBeNull(),
        )
        expect(screen.getByRole("alert").textContent).toContain("Доступ")
        expect(editor.clearDiagram).toHaveBeenCalledTimes(1)
        expect(
            (
                screen.getByRole("button", {
                    name: "Экспорт",
                }) as HTMLButtonElement
            ).disabled,
        ).toBe(true)
    })

    it("hides the document during an unavailable permission check and keeps the draft for a verified retry", async () => {
        vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible")
        vi.mocked(readRepository)
            .mockResolvedValueOnce(sourceDocument)
            .mockRejectedValueOnce(new RepositoryApiError(502))
            .mockResolvedValueOnce(sourceDocument)
        render(<ManagedDiagramWorkspace source={source} />)
        await screen.findByTestId("managed-canvas")
        fireEvent.focus(window)
        await waitFor(() =>
            expect(screen.queryByTestId("managed-canvas")).toBeNull(),
        )
        expect(editor.clearDiagram).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole("button", { name: "Повторить" }))
        expect(await screen.findByTestId("managed-canvas")).toBeTruthy()
        expect(editor.loadDiagram).toHaveBeenCalledTimes(1)
    })

    it("retries an unconfirmed proposal with the same operation and original blob", async () => {
        vi.mocked(readRepository).mockResolvedValue(sourceDocument)
        editor.requestExport.mockResolvedValue({ xml: sourceDocument.content })
        vi.mocked(saveRepositoryProposal)
            .mockRejectedValueOnce(new RepositoryApiError(502))
            .mockResolvedValueOnce({
                repository: source.repository,
                branch: "diagrams/proposal",
                target: source.branch,
                blob: "c".repeat(40),
                commit: "d".repeat(40),
                forge_url: null,
                publication: "forge_only",
                upstream_url: null,
            })
        render(<ManagedDiagramWorkspace source={source} />)
        await screen.findByTestId("managed-canvas")
        fireEvent.click(
            screen.getByRole("button", { name: "Предложить изменение" }),
        )
        await screen.findByRole("alert")
        fireEvent.click(
            screen.getByRole("button", { name: "Повторить сохранение" }),
        )
        await screen.findByText(/Предложение сохранено в Forge/)
        expect(saveRepositoryProposal).toHaveBeenCalledTimes(2)
        const [first, second] = vi.mocked(saveRepositoryProposal).mock.calls
        expect(first[0]).toEqual(second[0])
        expect(first[0]).toMatchObject({
            repository: source.repository,
            branch: source.branch,
            base: source.ref,
            path: source.path,
            expected_blob: sourceDocument.sha,
        })
        expect(editor.requestExport).toHaveBeenCalledTimes(1)
    })

    it("retains the document after a write denial when the read remains authorized", async () => {
        vi.mocked(readRepository).mockResolvedValue(sourceDocument)
        editor.requestExport.mockResolvedValue({ xml: sourceDocument.content })
        vi.mocked(saveRepositoryProposal).mockRejectedValueOnce(
            new RepositoryApiError(403),
        )
        render(<ManagedDiagramWorkspace source={source} />)
        await screen.findByTestId("managed-canvas")
        fireEvent.click(
            screen.getByRole("button", { name: "Предложить изменение" }),
        )
        expect((await screen.findByRole("alert")).textContent).toContain(
            "Нет права записи",
        )
        expect(screen.getByTestId("managed-canvas")).toBeTruthy()
        expect(editor.clearDiagram).not.toHaveBeenCalled()
    })
})
