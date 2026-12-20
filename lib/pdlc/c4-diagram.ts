import { z } from "zod"

const model = z.object({
    system: z.object({
        id: z.string(),
        name: z.string(),
        description: z.string(),
    }),
    nodes: z
        .array(
            z.object({
                id: z.string(),
                kind: z.enum([
                    "person",
                    "external_system",
                    "container",
                    "store",
                ]),
                name: z.string(),
                description: z.string(),
                technology: z.string().optional(),
            }),
        )
        .max(150),
    relationships: z
        .array(
            z.object({
                id: z.string(),
                from: z.string(),
                to: z.string(),
                description: z.string(),
                protocol: z.string().optional(),
            }),
        )
        .max(500),
})
type Node = z.infer<typeof model>["nodes"][number]
type Relationship = z.infer<typeof model>["relationships"][number]
const internal = (node: Node) =>
    node.kind === "container" || node.kind === "store"

function escapeXml(value: string) {
    return value.replace(
        /[&<>"'\n\r]/g,
        (character) =>
            ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&apos;",
                "\n": "&#10;",
                "\r": "",
            })[character] ?? "",
    )
}

function vertex(
    id: string,
    value: string,
    style: string,
    x: number,
    y: number,
    width: number,
    height: number,
) {
    return `<mxCell id="${escapeXml(id)}" value="${escapeXml(value)}" style="${style}" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="${width}" height="${height}" as="geometry"/></mxCell>`
}

const box =
    "rounded=1;whiteSpace=wrap;html=0;align=center;verticalAlign=middle;fontSize=14;spacing=10;strokeWidth=1.5;"
const nodeStyle: Record<Node["kind"], string> = {
    person: "fillColor=#08427b;strokeColor=#063461;fontColor=#ffffff;",
    container: "fillColor=#1168bd;strokeColor=#0b4889;fontColor=#ffffff;",
    store: "shape=cylinder3;boundedLbl=1;backgroundOutline=1;fillColor=#1168bd;strokeColor=#0b4889;fontColor=#ffffff;",
    external_system: "fillColor=#64748b;strokeColor=#475569;fontColor=#ffffff;",
}

function edge(relationship: Relationship, index: number) {
    const words = relationship.description.split(/\s+/)
    const lines: string[] = []
    for (const word of words) {
        const last = lines.at(-1)
        if (last && last.length + word.length + 1 <= 27) {
            lines[lines.length - 1] = `${last} ${word}`
        } else {
            lines.push(word)
        }
    }
    const label = [
        ...lines,
        relationship.protocol && `[${relationship.protocol}]`,
    ]
        .filter(Boolean)
        .join("\n")
    return `<mxCell id="edge-${index}" value="${escapeXml(label)}" style="edgeStyle=orthogonalEdgeStyle;rounded=1;html=0;endArrow=block;endFill=1;strokeColor=#64748b;fontColor=#475569;fontSize=12;labelBackgroundColor=#ffffff;" edge="1" parent="1" source="${escapeXml("node-" + relationship.from)}" target="${escapeXml("node-" + relationship.to)}"><mxGeometry relative="1" as="geometry"/></mxCell>`
}

function drawNode(node: Node, x: number, y: number) {
    const label = [
        node.name,
        node.technology && `[${node.technology}]`,
        node.description,
    ]
        .filter(Boolean)
        .join("\n")
    return vertex(
        "node-" + node.id,
        label,
        box + nodeStyle[node.kind],
        x,
        y,
        250,
        116,
    )
}

function page(id: string, name: string, cells: string[]) {
    return `<diagram id="${id}" name="${escapeXml(name)}"><mxGraphModel grid="1" gridSize="10" page="0" pageScale="1" pageWidth="1600" pageHeight="1100"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join("")}</root></mxGraphModel></diagram>`
}

/** Projects the repository declaration onto C1 and C2. Component/code facts come from Forge snapshots. */
export function c4ToDrawio(json: string) {
    const data = model.parse(JSON.parse(json))
    const nodes = new Map(data.nodes.map((node) => [node.id, node]))
    if (
        nodes.size !== data.nodes.length ||
        nodes.has(data.system.id) ||
        data.relationships.some(
            (relation) => !nodes.has(relation.from) || !nodes.has(relation.to),
        )
    )
        throw new Error("Invalid C4 node references")
    const people = data.nodes.filter((node) => node.kind === "person")
    const external = data.nodes.filter(
        (node) => node.kind === "external_system",
    )
    const containers = data.nodes.filter(internal)
    const containerIds = new Set(containers.map((node) => node.id))
    const title = (name: string) =>
        vertex(
            "heading",
            `${data.system.name} · ${name}`,
            "text;html=0;strokeColor=none;fillColor=none;fontSize=26;fontStyle=1;align=left;",
            40,
            20,
            1180,
            60,
        )
    const sides = [
        ...people.map((node, index) => drawNode(node, 40, 150 + index * 190)),
        ...external.map((node, index) =>
            drawNode(node, 1100, 150 + index * 190),
        ),
    ]
    const systemNode: Node = { ...data.system, kind: "container" }
    const contextRelations = new Map<string, Relationship>()
    for (const relationship of data.relationships) {
        const from = containerIds.has(relationship.from)
            ? data.system.id
            : relationship.from
        const to = containerIds.has(relationship.to)
            ? data.system.id
            : relationship.to
        if (from === to) continue
        const key = JSON.stringify([
            from,
            to,
            relationship.description,
            relationship.protocol,
        ])
        contextRelations.set(key, { ...relationship, from, to })
    }
    const c1 = page("context", "C1 · Контекст", [
        title("Контекст"),
        drawNode(systemNode, 565, 190),
        ...sides,
        ...Array.from(contextRelations.values()).map(edge),
    ])
    // Place callers above their dependencies, with stores in a separate row.
    // Strongly connected components still have a deterministic placement.
    const remaining = containers.filter((node) => node.kind === "container")
    const layers: Node[][] = []
    const placed = new Set<string>()
    while (placed.size < remaining.length) {
        const unplaced = remaining.filter((node) => !placed.has(node.id))
        const layer = unplaced.filter(
            (node) =>
                !data.relationships.some(
                    (relation) =>
                        relation.to === node.id &&
                        unplaced.some((source) => source.id === relation.from),
                ),
        )
        const next = layer.length ? layer : unplaced.slice(0, 1)
        layers.push(next)
        for (const node of next) placed.add(node.id)
    }
    const stores = containers.filter((node) => node.kind === "store")
    if (stores.length) layers.push(stores)
    const columns = Math.max(1, ...layers.map((layer) => layer.length))
    const width = Math.max(710, columns * 250 + (columns - 1) * 190 + 100)
    const height = Math.max(
        240,
        layers.length * 116 + (layers.length - 1) * 170 + 120,
    )
    const middleY = 100 + height / 2 - 58
    const c2Sides = [
        ...people.map((node, index) => drawNode(node, 40, 155 + index * 190)),
        ...external.map((node, index) =>
            drawNode(node, 390 + width + 140, middleY + index * 190),
        ),
    ]
    const c2 = page("containers", "C2 · Контейнеры", [
        title("Контейнеры"),
        vertex(
            "boundary",
            data.system.name,
            "rounded=1;whiteSpace=wrap;html=0;verticalAlign=top;align=left;spacing=15;fontSize=15;fontStyle=1;dashed=1;strokeColor=#94a3b8;fillColor=none;",
            390,
            100,
            width,
            height,
        ),
        ...c2Sides,
        ...layers.flatMap((layer, row) => {
            const span = layer.length * 250 + (layer.length - 1) * 190
            const start = 390 + (width - span) / 2
            return layer.map((node, column) =>
                drawNode(node, start + column * 440, 155 + row * 286),
            )
        }),
        ...data.relationships.map(edge),
    ])
    return `<mxfile host="PDLC Diagrams" compressed="false">${c1}${c2}</mxfile>`
}
