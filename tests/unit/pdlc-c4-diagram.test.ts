import { describe, expect, it } from "vitest"
import { c4ToDrawio } from "@/lib/pdlc/c4-diagram"

const declaration = {
    system: {
        id: "pdlc/example",
        name: "Wiki & Docs",
        description: "Documents",
    },
    nodes: [
        { id: "member", name: "Member", kind: "person", description: "Reads" },
        { id: "web", name: "Web", kind: "container", description: "UI" },
        { id: "api", name: "API", kind: "container", description: "Backend" },
        { id: "db", name: "DB", kind: "store", description: "Stores" },
    ],
    relationships: [
        { id: "uses", from: "member", to: "web", description: "Reads" },
        { id: "request", from: "web", to: "api", description: "Queries" },
        { id: "save", from: "api", to: "db", description: "Writes" },
    ],
}

describe("repository C4 diagram", () => {
    it("projects context and containers from the same model", () => {
        const result = c4ToDrawio(JSON.stringify(declaration))
        const [context, containers] = result.split('<diagram id="containers"')
        expect(context).toContain('target="node-pdlc/example"')
        expect(context).not.toContain('id="node-db"')
        expect(containers).toContain('source="node-api" target="node-db"')
        expect(containers).toContain('id="node-web"')
        expect(result).toContain("Wiki &amp; Docs")
    })

    it("rejects dangling relationships", () => {
        expect(() =>
            c4ToDrawio(
                JSON.stringify({
                    ...declaration,
                    nodes: declaration.nodes.slice(0, -1),
                }),
            ),
        ).toThrow("Invalid C4 node references")
    })
})
