type TextPart = { type: string; text?: string }
type ChatMessage = {
    role: string
    content?: string | TextPart[] | null
    tool_calls?: unknown
    tool_call_id?: string
}
type ChatTool = {
    type: "function"
    function: { name: string; description?: string; parameters: unknown }
}

export function pdlcAiHubFetch(baseURL: string): typeof fetch {
    const endpoint = new URL("chat/completions", baseURL.replace(/\/?$/, "/"))
    let previous: { body: string; key: string } | undefined

    return async (input, init) => {
        const request = new Request(input, init)
        if (request.url !== endpoint.href || request.method !== "POST") {
            throw new Error("Unexpected PDLC AI Hub request")
        }

        const sdk = await request.json()
        const messages = (sdk.messages as ChatMessage[]).map((message) => {
            let content = message.content ?? null
            if (Array.isArray(content)) {
                if (content.some((part) => part.type !== "text")) {
                    throw new Error("The PDLC AI Hub profile accepts text only")
                }
                content = content.map((part) => part.text).join("")
            }
            return {
                role: message.role,
                content,
                tool_calls: message.tool_calls,
                tool_call_id: message.tool_call_id,
            }
        })
        const tools = (sdk.tools as ChatTool[] | undefined)?.map(
            ({ type, function: { name, description, parameters } }) => ({
                type,
                function: { name, description, parameters },
            }),
        )
        const body = JSON.stringify({
            model: sdk.model,
            messages,
            stream: sdk.stream,
            tools,
            tool_choice: sdk.tool_choice,
            temperature: sdk.temperature,
            top_p: sdk.top_p,
        })
        // AI Hub applies the published profile's output limit and streams usage.
        // A transport retry of the same step must reuse its operation identity.
        if (previous?.body !== body) {
            previous = { body, key: crypto.randomUUID() }
        }
        const headers = new Headers(request.headers)
        headers.set("Idempotency-Key", previous.key)
        return fetch(endpoint, {
            method: "POST",
            headers,
            body,
            signal: request.signal,
            redirect: "error",
        })
    }
}
