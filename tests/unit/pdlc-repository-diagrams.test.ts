import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/pdlc/api", () => ({
    withPdlcAccess:
        (handler: (request: Request, context: unknown) => Promise<Response>) =>
        (request: Request) =>
            handler(request, {
                config: { forgeOrigin: "https://forge.example.test" },
                admission: { accessToken: "fixture-user-token" },
            }),
}))

import { GET } from "@/app/api/pdlc/repository-diagrams/route"

const repository = "11111111-1111-4111-8111-111111111111"
const project = "22222222-2222-4222-8222-222222222222"
const scan = "33333333-3333-4333-8333-333333333333"
const commit = "a".repeat(40)
const digest = "b".repeat(64)
const file = "docs/architecture/diagram.drawio"
const catalog = {
    id: repository,
    public_name: "pdlc/renamed",
    ready: true,
    kind: "hosted",
}

function request(query: Record<string, string>) {
    return new Request(
        `https://studio.example.test/api/pdlc/repository-diagrams?${new URLSearchParams(query)}`,
    )
}

afterEach(() => vi.unstubAllGlobals())

describe("repository diagram source requests", () => {
    it("resolves the stable repository identity and reads the exact Git revision", async () => {
        const upstream = vi
            .fn()
            .mockResolvedValueOnce(Response.json(catalog))
            .mockResolvedValueOnce(
                Response.json({
                    content: "<mxfile/>",
                    sha: "blob",
                    binary: false,
                    truncated: false,
                }),
            )
        vi.stubGlobal("fetch", upstream)
        const result = await GET(
            request({ action: "file", repository, ref: commit, path: file }),
        )
        expect(result.status).toBe(200)
        expect(await result.json()).toMatchObject({
            repository,
            sha: "blob",
            name: catalog.public_name,
        })
        expect(String(upstream.mock.calls[0][0])).toContain(
            `/catalog/repositories/${repository}`,
        )
        expect(String(upstream.mock.calls[1][0])).toContain(
            `repos/pdlc%2Frenamed/blob?ref=${commit}`,
        )
        expect(upstream.mock.calls[1][1].headers.Authorization).toBe(
            "Bearer fixture-user-token",
        )
    })

    it.each([403, 404])(
        "retains a repository access failure (%s) instead of returning an empty list",
        async (status) => {
            vi.stubGlobal(
                "fetch",
                vi
                    .fn()
                    .mockResolvedValueOnce(Response.json(catalog))
                    .mockResolvedValueOnce(new Response(null, { status })),
            )
            const result = await GET(
                request({ action: "files", repository, ref: commit }),
            )
            expect(result.status).toBe(status)
            expect(await result.json()).not.toHaveProperty("items")
        },
    )

    it("validates the immutable snapshot receipt under the current user", async () => {
        const response = {
            receipt: { scan_id: scan, content_sha256: digest },
            inputs: [{ repository_id: repository, commit }],
            c4_inputs: [{ ignored: true }],
        }
        const upstream = vi
            .fn()
            .mockResolvedValueOnce(Response.json(response))
            .mockResolvedValueOnce(Response.json(response))
        vi.stubGlobal("fetch", upstream)
        const valid = await GET(
            request({ action: "snapshot", project, scan, digest }),
        )
        expect(valid.status).toBe(200)
        expect(await valid.json()).toEqual({
            receipt: response.receipt,
            inputs: response.inputs,
        })
        const wrong = await GET(
            request({
                action: "snapshot",
                project,
                scan,
                digest: "c".repeat(64),
            }),
        )
        expect(wrong.status).toBe(404)
    })

    it("does not route raw architecture declarations through the drawing editor", async () => {
        const upstream = vi.fn()
        vi.stubGlobal("fetch", upstream)
        const response = await GET(
            request({
                action: "file",
                repository,
                ref: commit,
                path: "docs/architecture/c4.json",
            }),
        )
        expect(response.status).toBe(400)
        expect(upstream).not.toHaveBeenCalled()
    })
})
