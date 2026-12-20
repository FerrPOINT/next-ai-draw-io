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
} from "@/lib/pdlc/repository-client"

const editor = vi.hoisted(() => ({
    loadDiagram: vi.fn(() => null),
    clearDiagram: vi.fn(),
    saveDiagramToFile: vi.fn(),
    isDrawioReady: true,
}))
const settings = vi.hoisted(() => ({ hydrate: vi.fn() }))
vi.mock("@/stores/settings-store", () => ({
    useSettingsStore: (select: (state: typeof settings) => unknown) =>
        select(settings),
}))
vi.mock("@/contexts/diagram-context", () => ({ useDiagram: () => editor }))
vi.mock("@/components/canvas/canvas-stage", () => ({
    CanvasStage: () => <div data-testid="managed-canvas" />,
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
    sha: "blob",
    content:
        '<mxfile><diagram id="one" name="One"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>',
}

afterEach(() => {
    cleanup()
    vi.clearAllMocks()
    vi.restoreAllMocks()
})

describe("managed repository diagram", () => {
    it("loads from the exact source and closes the canvas when Forge revokes access", async () => {
        vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible")
        vi.mocked(readRepository)
            .mockResolvedValueOnce(sourceDocument)
            .mockRejectedValueOnce(new RepositoryApiError(403))
        render(<ManagedDiagramWorkspace source={source} />)
        expect(await screen.findByTestId("managed-canvas")).toBeTruthy()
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
})
