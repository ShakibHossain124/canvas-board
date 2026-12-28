"use client";

import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";

import {
    Stage,
    Layer,
    Rect,
    Circle,
    Line,
    Text,
} from "react-konva";

import {
    MousePointer2,
    Pencil,
    Square,
    Circle as CircleIcon,
    Type,
    Eraser,
    ZoomIn,
    ZoomOut,
    Maximize2,
    Check,
    LoaderCircle,
    AlertCircle,
} from "lucide-react";

import type { LucideIcon } from "lucide-react";

import {
    createBoardElement,
    deleteBoardElement,
    getBoardElements,
    updateBoardElement,
} from "@/lib/api";

import type {
    ElementData,
    ElementType,
} from "@/lib/api";

import HistoryPanel from "./history-panel";

type Tool =
    | "select"
    | "pen"
    | "rectangle"
    | "circle"
    | "text"
    | "eraser";

type CanvasElement = ElementData & {
    id: string;
    type: ElementType;
    revision: number;
};

type Point = {
    x: number;
    y: number;
};

type BoardCanvasProps = {
    boardId: string;
    participantId: string;
};

type SaveStatus = "loading" | "saving" | "saved" | "error";

const COLORS = [
    "#171717",
    "#64748b",
    "#ef4444",
    "#f97316",
    "#eab308",
    "#22c55e",
    "#0ea5e9",
    "#6366f1",
    "#a855f7",
    "#ec4899",
];

const TOOLS: {
    id: Tool;
    label: string;
    icon: LucideIcon;
    shortcut: string;
}[] = [
        { id: "select", label: "Select", icon: MousePointer2, shortcut: "V" },
        { id: "pen", label: "Pencil", icon: Pencil, shortcut: "P" },
        { id: "rectangle", label: "Rectangle", icon: Square, shortcut: "R" },
        { id: "circle", label: "Circle", icon: CircleIcon, shortcut: "O" },
        { id: "text", label: "Text", icon: Type, shortcut: "T" },
        { id: "eraser", label: "Eraser", icon: Eraser, shortcut: "E" },
    ];

export default function BoardCanvas({
    boardId,
    participantId,
}: BoardCanvasProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const startPoint = useRef<Point | null>(null);

    const [dimensions, setDimensions] = useState({
        width: 0,
        height: 0,
    });

    const [elements, setElements] = useState<CanvasElement[]>([]);

    const [tool, setTool] = useState<Tool>("select");
    const [color, setColor] = useState("#6366f1");
    const [zoom, setZoom] = useState(1);

    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [drawingId, setDrawingId] = useState<string | null>(null);

    const [loadingElements, setLoadingElements] = useState(true);
    const [loadError, setLoadError] = useState("");

    const [saveStatus, setSaveStatus] = useState<SaveStatus>("loading");
    const [saveError, setSaveError] = useState("");

    // Refresh the combined activity history after drawing operations.
    const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

    // Convert a canvas object into data stored by the backend.
    function getElementData(element: CanvasElement): ElementData {
        const {
            id: _id,
            type: _type,
            revision: _revision,
            ...data
        } = element;

        return data;
    }

    // Load saved drawing objects.
    const loadElements = useCallback(async () => {
        setLoadingElements(true);
        setLoadError("");

        try {
            const records = await getBoardElements(boardId);

            const restored: CanvasElement[] = records.map((record) => ({
                ...record.data,
                id: record.id,
                type: record.type,
                revision: record.revision,
            }));

            setElements(restored);
            setSaveStatus("saved");
        } catch (error) {
            const message =
                error instanceof Error
                    ? error.message
                    : "Unable to load the drawing.";

            setLoadError(message);
            setSaveStatus("error");
        } finally {
            setLoadingElements(false);
        }
    }, [boardId]);

    useEffect(() => {
        void loadElements();
    }, [loadElements]);

    // Measure available canvas area.
    useEffect(() => {
        const container = containerRef.current;

        if (!container) return;

        const observer = new ResizeObserver((entries) => {
            const entry = entries[0];

            if (!entry) return;

            setDimensions({
                width: entry.contentRect.width,
                height: entry.contentRect.height,
            });
        });

        observer.observe(container);

        return () => observer.disconnect();
    }, []);

    // Save a newly created drawing object.
    const persistCreate = useCallback(
        async (element: CanvasElement) => {
            setSaveStatus("saving");
            setSaveError("");

            try {
                const saved = await createBoardElement(boardId, {
                    id: element.id,
                    participantId,
                    type: element.type,
                    data: getElementData(element),
                });

                setElements((current) =>
                    current.map((item) =>
                        item.id === element.id
                            ? { ...item, revision: saved.revision }
                            : item,
                    ),
                );

                setSaveStatus("saved");

                // Refresh activity history.
                setHistoryRefreshKey((current) => current + 1);
            } catch (error) {
                setElements((current) =>
                    current.filter((item) => item.id !== element.id),
                );

                setSelectedId((current) =>
                    current === element.id ? null : current,
                );

                setSaveStatus("error");

                setSaveError(
                    error instanceof Error
                        ? error.message
                        : "Failed to save drawing.",
                );
            }
        },
        [boardId, participantId],
    );

    // Update an object after movement or editing.
    const persistUpdate = useCallback(
        async (
            element: CanvasElement,
            changes: Partial<CanvasElement>,
        ) => {
            const updated: CanvasElement = {
                ...element,
                ...changes,
            };

            setElements((current) =>
                current.map((item) =>
                    item.id === element.id ? updated : item,
                ),
            );

            setSaveStatus("saving");
            setSaveError("");

            try {
                const saved = await updateBoardElement(
                    boardId,
                    element.id,
                    {
                        participantId,
                        revision: element.revision,
                        data: getElementData(updated),
                    },
                );

                setElements((current) =>
                    current.map((item) =>
                        item.id === element.id
                            ? { ...item, revision: saved.revision }
                            : item,
                    ),
                );

                setSaveStatus("saved");

                // Refresh activity history.
                setHistoryRefreshKey((current) => current + 1);
            } catch (error) {
                setSaveStatus("error");

                setSaveError(
                    error instanceof Error
                        ? error.message
                        : "Failed to update drawing.",
                );

                // Restore current server state after a failed update.
                await loadElements();
            }
        },
        [boardId, participantId, loadElements],
    );

    // Delete an object.
    const removeElement = useCallback(
        async (id: string) => {
            const element = elements.find((item) => item.id === id);

            if (!element) return;

            setSaveStatus("saving");
            setSaveError("");

            try {
                await deleteBoardElement(
                    boardId,
                    element.id,
                    participantId,
                    element.revision,
                );

                setElements((current) =>
                    current.filter((item) => item.id !== id),
                );

                setSelectedId((current) =>
                    current === id ? null : current,
                );

                setSaveStatus("saved");

                // Refresh activity history.
                setHistoryRefreshKey((current) => current + 1);
            } catch (error) {
                setSaveStatus("error");

                setSaveError(
                    error instanceof Error
                        ? error.message
                        : "Failed to erase drawing.",
                );

                await loadElements();
            }
        },
        [elements, boardId, participantId, loadElements],
    );

    // Handle selecting or erasing an object.
    function handleElementClick(
        id: string,
        event: { cancelBubble: boolean },
    ) {
        event.cancelBubble = true;

        if (tool === "eraser") {
            void removeElement(id);
            return;
        }

        if (tool === "select") {
            setSelectedId(id);
        }
    }

    // Handle moving an object.
    function handleDragEnd(
        id: string,
        event: {
            target: {
                position: () => { x: number; y: number };
            };
        },
    ) {
        const element = elements.find((item) => item.id === id);

        if (!element) return;

        const position = event.target.position();

        void persistUpdate(element, {
            x: position.x,
            y: position.y,
        });
    }

    // Generate background grid positions.
    const grid = useMemo(() => {
        const gap = 32;

        const columns =
            Math.ceil(dimensions.width / (gap * zoom)) + 2;

        const rows =
            Math.ceil(dimensions.height / (gap * zoom)) + 2;

        return {
            columns: Array.from(
                { length: columns },
                (_, index) => index * gap,
            ),
            rows: Array.from(
                { length: rows },
                (_, index) => index * gap,
            ),
        };
    }, [dimensions, zoom]);

    // Finish and persist a drawing operation.
    function finishDrawing() {
        if (!drawingId) return;

        const id = drawingId;
        const element = elements.find((item) => item.id === id);

        setDrawingId(null);
        startPoint.current = null;

        if (!element) return;

        let valid = true;

        if (element.type === "rectangle") {
            valid =
                (element.width ?? 0) >= 4 &&
                (element.height ?? 0) >= 4;
        } else if (element.type === "circle") {
            valid = (element.radius ?? 0) >= 3;
        } else if (element.type === "line") {
            valid = (element.points?.length ?? 0) >= 4;
        }

        if (!valid) {
            setElements((current) =>
                current.filter((item) => item.id !== id),
            );

            return;
        }

        void persistCreate(element);
    }

    // Start drawing at a canvas position.
    function startDrawing(point: Point) {
        if (tool === "select" || tool === "eraser") return;

        if (tool === "text") {
            const value = window.prompt("Enter your text:");

            if (!value?.trim()) return;

            const element: CanvasElement = {
                id: crypto.randomUUID(),
                type: "text",
                x: point.x,
                y: point.y,
                text: value.trim(),
                stroke: color,
                fill: color,
                strokeWidth: 1,
                revision: 0,
            };

            setElements((current) => [...current, element]);
            setSelectedId(element.id);

            void persistCreate(element);

            return;
        }

        const id = crypto.randomUUID();

        startPoint.current = point;

        let element: CanvasElement;

        if (tool === "rectangle") {
            element = {
                id,
                type: "rectangle",
                x: point.x,
                y: point.y,
                width: 1,
                height: 1,
                stroke: color,
                fill: color,
                strokeWidth: 2,
                revision: 0,
            };
        } else if (tool === "circle") {
            element = {
                id,
                type: "circle",
                x: point.x,
                y: point.y,
                radius: 1,
                stroke: color,
                fill: color,
                strokeWidth: 2,
                revision: 0,
            };
        } else {
            element = {
                id,
                type: "line",
                x: point.x,
                y: point.y,
                points: [0, 0],
                stroke: color,
                fill: color,
                strokeWidth: 3,
                revision: 0,
            };
        }

        setElements((current) => [...current, element]);
        setDrawingId(id);
        setSelectedId(null);
    }

    // Update drawing while the pointer moves.
    function continueDrawing(point: Point) {
        if (!drawingId || !startPoint.current) return;

        const origin = startPoint.current;

        setElements((current) =>
            current.map((element) => {
                if (element.id !== drawingId) return element;

                if (element.type === "rectangle") {
                    return {
                        ...element,
                        x: Math.min(origin.x, point.x),
                        y: Math.min(origin.y, point.y),
                        width: Math.abs(point.x - origin.x),
                        height: Math.abs(point.y - origin.y),
                    };
                }

                if (element.type === "circle") {
                    return {
                        ...element,
                        radius: Math.hypot(
                            point.x - origin.x,
                            point.y - origin.y,
                        ),
                    };
                }

                if (element.type === "line") {
                    return {
                        ...element,
                        points: [
                            ...(element.points ?? []),
                            point.x - origin.x,
                            point.y - origin.y,
                        ],
                    };
                }

                return element;
            }),
        );
    }

    // Convert screen coordinates into canvas coordinates.
    function getCanvasPoint(
        stage: {
            getPointerPosition: () => { x: number; y: number } | null;
        },
    ): Point | null {
        const pointer = stage.getPointerPosition();

        if (!pointer) return null;

        return {
            x: pointer.x / zoom,
            y: pointer.y / zoom,
        };
    }

    // Keyboard shortcuts.
    useEffect(() => {
        function handleKeyDown(event: KeyboardEvent) {
            const target = event.target;

            if (
                target instanceof HTMLElement &&
                (
                    target.isContentEditable ||
                    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
                )
            ) {
                return;
            }

            if (event.key === "Escape") {
                setSelectedId(null);
                return;
            }

            if (
                (event.key === "Delete" || event.key === "Backspace") &&
                selectedId
            ) {
                event.preventDefault();
                void removeElement(selectedId);
                return;
            }

            if (event.ctrlKey || event.metaKey || event.altKey) return;

            const keyTools: Record<string, Tool> = {
                v: "select",
                p: "pen",
                r: "rectangle",
                o: "circle",
                t: "text",
                e: "eraser",
            };

            const nextTool = keyTools[event.key.toLowerCase()];

            if (nextTool) {
                setTool(nextTool);
                setSelectedId(null);
            }
        }

        window.addEventListener("keydown", handleKeyDown);

        return () => {
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [selectedId, removeElement]);

    return (
        <div
            ref={containerRef}
            className="relative h-full w-full overflow-hidden bg-[#f8fafc]"
        >
            {/* Canvas rendering */}
            {!loadingElements &&
                !loadError &&
                dimensions.width > 0 &&
                dimensions.height > 0 && (
                    <Stage
                        width={dimensions.width}
                        height={dimensions.height}
                        scaleX={zoom}
                        scaleY={zoom}
                        onMouseDown={(event) => {
                            const stage = event.target.getStage();

                            if (!stage || event.target !== stage) return;

                            const point = getCanvasPoint(stage);

                            if (!point) return;

                            if (tool === "select") {
                                setSelectedId(null);
                                return;
                            }

                            if (tool === "eraser") return;

                            startDrawing(point);
                        }}
                        onMouseMove={(event) => {
                            if (!drawingId) return;

                            const stage = event.target.getStage();

                            if (!stage) return;

                            const point = getCanvasPoint(stage);

                            if (point) continueDrawing(point);
                        }}
                        onMouseUp={finishDrawing}
                        onMouseLeave={finishDrawing}
                        onTouchStart={(event) => {
                            const stage = event.target.getStage();

                            if (!stage || event.target !== stage) return;

                            const point = getCanvasPoint(stage);

                            if (!point) return;

                            if (
                                tool === "select" ||
                                tool === "eraser" ||
                                tool === "text"
                            ) {
                                return;
                            }

                            startDrawing(point);
                        }}
                        onTouchMove={(event) => {
                            if (!drawingId) return;

                            const stage = event.target.getStage();

                            if (!stage) return;

                            const point = getCanvasPoint(stage);

                            if (point) continueDrawing(point);
                        }}
                        onTouchEnd={finishDrawing}
                    >
                        {/* Background and grid */}
                        <Layer listening={false}>
                            <Rect
                                x={0}
                                y={0}
                                width={dimensions.width / zoom}
                                height={dimensions.height / zoom}
                                fill="#f8fafc"
                            />

                            {grid.columns.map((x) => (
                                <Line
                                    key={`grid-x-${x}`}
                                    points={[
                                        x,
                                        0,
                                        x,
                                        dimensions.height / zoom,
                                    ]}
                                    stroke="#e8edf4"
                                    strokeWidth={1 / zoom}
                                />
                            ))}

                            {grid.rows.map((y) => (
                                <Line
                                    key={`grid-y-${y}`}
                                    points={[
                                        0,
                                        y,
                                        dimensions.width / zoom,
                                        y,
                                    ]}
                                    stroke="#e8edf4"
                                    strokeWidth={1 / zoom}
                                />
                            ))}
                        </Layer>

                        {/* Drawing objects */}
                        <Layer>
                            {elements.map((element) => {
                                const selected = selectedId === element.id;

                                const common = {
                                    x: element.x,
                                    y: element.y,
                                    stroke: selected ? "#4f46e5" : element.stroke,
                                    strokeWidth: selected
                                        ? element.strokeWidth + 1
                                        : element.strokeWidth,
                                    draggable: tool === "select",

                                    onClick: (event: {
                                        cancelBubble: boolean;
                                    }) => handleElementClick(element.id, event),

                                    onTap: (event: {
                                        cancelBubble: boolean;
                                    }) => handleElementClick(element.id, event),

                                    onDragEnd: (event: {
                                        target: {
                                            position: () => {
                                                x: number;
                                                y: number;
                                            };
                                        };
                                    }) => handleDragEnd(element.id, event),
                                };

                                if (element.type === "rectangle") {
                                    return (
                                        <Rect
                                            key={element.id}
                                            {...common}
                                            width={element.width ?? 1}
                                            height={element.height ?? 1}
                                            fill={element.fill}
                                            fillOpacity={0.14}
                                            cornerRadius={5}
                                        />
                                    );
                                }

                                if (element.type === "circle") {
                                    return (
                                        <Circle
                                            key={element.id}
                                            {...common}
                                            radius={element.radius ?? 1}
                                            fill={element.fill}
                                            fillOpacity={0.14}
                                        />
                                    );
                                }

                                if (element.type === "line") {
                                    return (
                                        <Line
                                            key={element.id}
                                            {...common}
                                            points={element.points ?? []}
                                            lineCap="round"
                                            lineJoin="round"
                                            tension={0.15}
                                        />
                                    );
                                }

                                return (
                                    <Text
                                        key={element.id}
                                        {...common}
                                        text={element.text ?? ""}
                                        fontSize={22}
                                        fontFamily="Arial"
                                        fill={element.fill}
                                        strokeEnabled={false}
                                        padding={3}
                                    />
                                );
                            })}
                        </Layer>
                    </Stage>
                )}

            {/* Initial loading */}
            {loadingElements && (
                <div className="absolute inset-0 z-20 grid place-items-center bg-[#f8fafc]">
                    <div className="flex flex-col items-center gap-3">
                        <LoaderCircle className="h-8 w-8 animate-spin text-indigo-600" />
                        <p className="text-sm text-slate-500">
                            Loading saved drawings...
                        </p>
                    </div>
                </div>
            )}

            {/* Loading error */}
            {!loadingElements && loadError && (
                <div className="absolute inset-0 z-20 grid place-items-center bg-[#f8fafc] p-5">
                    <div className="max-w-sm text-center">
                        <AlertCircle className="mx-auto h-9 w-9 text-red-500" />

                        <h3 className="mt-4 font-bold text-slate-900">
                            Couldn't load this board
                        </h3>

                        <p className="mt-2 text-sm text-slate-500">
                            {loadError}
                        </p>

                        <button
                            onClick={() => void loadElements()}
                            className="mt-5 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
                        >
                            Try again
                        </button>
                    </div>
                </div>
            )}

            {/* Left drawing toolbar */}
            <aside className="absolute left-4 top-1/2 z-10 flex -translate-y-1/2 flex-col gap-1 rounded-2xl border border-slate-200 bg-white p-2 shadow-lg shadow-slate-300/30">
                {TOOLS.map((item) => {
                    const Icon = item.icon;
                    const active = tool === item.id;

                    return (
                        <button
                            key={item.id}
                            onClick={() => {
                                setTool(item.id);
                                setSelectedId(null);
                            }}
                            title={`${item.label} (${item.shortcut})`}
                            aria-label={item.label}
                            aria-pressed={active}
                            className={`grid h-10 w-10 place-items-center rounded-xl transition ${active
                                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-200"
                                    : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                }`}
                        >
                            <Icon size={19} strokeWidth={2} />
                        </button>
                    );
                })}
            </aside>

            {/* Color selection */}
            <div className="absolute left-1/2 top-5 z-10 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2.5 shadow-lg shadow-slate-300/30">
                {COLORS.map((item) => (
                    <button
                        key={item}
                        onClick={() => setColor(item)}
                        title={item}
                        aria-label={`Choose ${item}`}
                        className={`h-5 w-5 rounded-full transition ${color === item
                                ? "ring-2 ring-indigo-500 ring-offset-2"
                                : "hover:scale-110"
                            }`}
                        style={{ backgroundColor: item }}
                    />
                ))}
            </div>

            {/* Save status */}
            <div className="absolute right-4 top-5 z-10">
                <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 shadow-sm backdrop-blur">
                    {saveStatus === "saving" || saveStatus === "loading" ? (
                        <LoaderCircle
                            size={14}
                            className="animate-spin text-indigo-600"
                        />
                    ) : saveStatus === "saved" ? (
                        <Check size={14} className="text-emerald-600" />
                    ) : (
                        <AlertCircle size={14} className="text-red-500" />
                    )}

                    <span className="text-xs font-medium text-slate-600">
                        {saveStatus === "saving"
                            ? "Saving..."
                            : saveStatus === "loading"
                                ? "Loading..."
                                : saveStatus === "saved"
                                    ? "All changes saved"
                                    : "Save failed"}
                    </span>
                </div>

                {saveError && (
                    <div className="mt-2 max-w-64 rounded-lg border border-red-200 bg-white p-2 text-xs text-red-600 shadow-lg">
                        {saveError}
                    </div>
                )}
            </div>

            {/* Selected tool information */}
            <div className="absolute bottom-5 left-4 z-10 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 shadow-sm backdrop-blur">
                <p className="text-xs font-semibold text-slate-700">
                    {TOOLS.find((item) => item.id === tool)?.label}
                </p>

                <p className="mt-0.5 text-[10px] text-slate-400">
                    {tool === "select"
                        ? "Click and drag to move objects"
                        : tool === "eraser"
                            ? "Click an object to erase it"
                            : tool === "text"
                                ? "Click anywhere to add text"
                                : "Click and drag to draw"}
                </p>
            </div>

            {/* Element count */}
            <div className="absolute bottom-5 left-1/2 z-10 hidden -translate-x-1/2 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-[11px] text-slate-500 shadow-sm sm:block">
                {elements.length} {elements.length === 1 ? "object" : "objects"}
            </div>

            {/* Zoom controls */}
            <div className="absolute bottom-5 right-4 z-10 flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg shadow-slate-300/30">
                <button
                    onClick={() =>
                        setZoom((current) => Math.max(0.4, current - 0.1))
                    }
                    disabled={zoom <= 0.4}
                    title="Zoom out"
                    className="grid h-8 w-8 place-items-center rounded-lg text-slate-600 transition hover:bg-slate-100 disabled:opacity-30"
                >
                    <ZoomOut size={17} />
                </button>

                <button
                    onClick={() => setZoom(1)}
                    title="Reset zoom"
                    className="min-w-12 px-1 text-center text-xs font-semibold text-slate-600"
                >
                    {Math.round(zoom * 100)}%
                </button>

                <button
                    onClick={() =>
                        setZoom((current) => Math.min(2.5, current + 0.1))
                    }
                    disabled={zoom >= 2.5}
                    title="Zoom in"
                    className="grid h-8 w-8 place-items-center rounded-lg text-slate-600 transition hover:bg-slate-100 disabled:opacity-30"
                >
                    <ZoomIn size={17} />
                </button>

                <div className="mx-1 h-5 w-px bg-slate-200" />

                <button
                    onClick={() => {
                        setZoom(1);
                        setSelectedId(null);
                    }}
                    title="Reset view"
                    className="grid h-8 w-8 place-items-center rounded-lg text-slate-600 transition hover:bg-slate-100"
                >
                    <Maximize2 size={16} />
                </button>
            </div>

            {/* Undo, Redo and combined activity history */}
            <HistoryPanel
                boardId={boardId}
                participantId={participantId}
                refreshKey={historyRefreshKey}
                onElementsChanged={loadElements}
            />
        </div>
    );
}