import { afterEach, expect, it, vi } from "vitest"
import { pdlcAiHubFetch } from "@/lib/pdlc/ai-hub"

afterEach(() => vi.unstubAllGlobals())

const root = "http://aihub-api:8191/v1"
const chat = root + "/chat/completions"

it("sends the Hub chat contract and reuses the key when the SDK retries", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response())
    vi.stubGlobal("fetch", fetch)
    const send = pdlcAiHubFetch(root)
    const body = {
        model: "app-test",
        messages: [{ role: "user", content: [{ type: "text", text: "UML" }] }],
        stream: true,
        stream_options: { include_usage: true },
        max_tokens: 64000,
        tools: [
            {
                type: "function",
                function: {
                    name: "display_diagram",
                    parameters: { type: "object" },
                    strict: false,
                },
            },
        ],
        tool_choice: "auto",
    }
    const init = {
        method: "POST",
        headers: { authorization: "Bearer example" },
        body: JSON.stringify(body),
    }
    await send(chat, init)
    await send(chat, init)
    await send(chat, { ...init, body: JSON.stringify({ ...body, tools: [] }) })

    const sent = fetch.mock.calls[0][1]
    expect(sent?.redirect).toBe("error")
    expect(new Headers(sent?.headers).get("authorization")).toBe(
        "Bearer example",
    )
    expect(JSON.parse(sent?.body as string)).toEqual({
        model: "app-test",
        messages: [{ role: "user", content: "UML" }],
        stream: true,
        tools: [
            {
                type: "function",
                function: {
                    name: "display_diagram",
                    parameters: { type: "object" },
                },
            },
        ],
        tool_choice: "auto",
    })
    const keys = fetch.mock.calls.map(([, options]) =>
        new Headers(options?.headers).get("idempotency-key"),
    )
    expect(keys[0]).toMatch(/^[a-f0-9-]{36}$/)
    expect(keys[1]).toBe(keys[0])
    expect(keys[2]).not.toBe(keys[0])
})

it("refuses other destinations and attachments the Hub cannot interpret", async () => {
    const fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)
    const send = pdlcAiHubFetch(root)
    await expect(
        send("https://other.invalid", { method: "POST" }),
    ).rejects.toThrow("Unexpected PDLC AI Hub request")
    await expect(
        send(chat, {
            method: "POST",
            body: JSON.stringify({
                messages: [{ role: "user", content: [{ type: "image_url" }] }],
            }),
        }),
    ).rejects.toThrow("The PDLC AI Hub profile accepts text only")
    expect(fetch).not.toHaveBeenCalled()
})
