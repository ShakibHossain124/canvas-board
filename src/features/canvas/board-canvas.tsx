"use client";

import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";

import { io } from "socket.io-client";

import {
    Stage,
    Layer,
    Group,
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

type RealtimeStatus =
    | "connecting"
    | "connected"
    | "disconnected";

type RemoteParticipant = {
    participantId: string;
    nickname: string;
    color: string;
};

type RemotePreview = {
    actorId: string;
    nickname: string;
    color: string;
    element: CanvasElement;
};

type RemoteCursor = RemoteParticipant & {
    x: number;
    y: number;
    visible: boolean;
};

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
    const socketRef = useRef<ReturnType<typeof io> | null>(null);
    const lastPreviewAt = useRef(0);
    const lastCursorAt = useRef(0);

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

    const [realtimeStatus, setRealtimeStatus] =
        useState<RealtimeStatus>("connecting");

    const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
    const [participants, setParticipants] = useState<RemoteParticipant[]>([]);
    const [remotePreviews, setRemotePreviews] = useState<Record<string, RemotePreview>>({});
    const [remoteCursors, setRemoteCursors] = useState<Record<string, RemoteCursor>>({});

    // Convert canvas objects into backend drawing data.
    function getElementData(element: CanvasElement): ElementData {
        const {
            id: _id,
            type: _type,
            revision: _revision,
            ...data
        } = element;

        return data;
    }

    // Send temporary previews to collaborators. These events are never persisted.
    function broadcastPreview(element: CanvasElement, force = false) {
        const now = Date.now();
        if (!force && now - lastPreviewAt.current < 35) return;
        lastPreviewAt.current = now;

        socketRef.current?.emit("board:preview", {
            action: "upsert",
            elementId: element.id,
            type: element.type,
            data: getElementData(element),
        });
    }

    function clearRemotePreview(elementId: string) {
        socketRef.current?.emit("board:preview", {
            action: "remove",
            elementId,
        });
    }

    function broadcastCursor(point: Point, visible = true) {
        const now = Date.now();
        if (visible && now - lastCursorAt.current < 50) return;
        lastCursorAt.current = now;
        socketRef.current?.emit("board:cursor", {
            x: point.x,
            y: point.y,
            visible,
        });
    }

    // Convert API records into canvas objects.
    function mapElements(
        records: Awaited<ReturnType<typeof getBoardElements>>,
    ): CanvasElement[] {
        return records.map((record) => ({
            ...record.data,
            id: record.id,
            type: record.type,
            revision: record.revision,
        }));
    }

    // Initial load, with loading screen.
    const loadElements = useCallback(async () => {
        setLoadingElements(true);
        setLoadError("");

        try {
            const records = await getBoardElements(boardId);

            setElements(mapElements(records));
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

    // Silent synchronization, used for real-time updates.
    const refreshElements = useCallback(async () => {
        const records = await getBoardElements(boardId);

        setElements(mapElements(records));
    }, [boardId]);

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

    // ============================================
    // SOCKET.IO CONNECTION
    // ============================================

    useEffect(() => {
        const socketUrl = process.env.NEXT_PUBLIC_REALTIME_URL;

        if (!socketUrl) {
            console.error("NEXT_PUBLIC_REALTIME_URL is missing.");
            setRealtimeStatus("disconnected");
            return;
        }

        let active = true;
        const socket = io(socketUrl, {
            autoConnect: false,
            reconnection: true,
            reconnectionAttempts: Infinity,
            reconnectionDelay: 1000,
            reconnectionDelayMax: 5000,
            timeout: 10000,
            transports: ["websocket", "polling"],
        });
        socketRef.current = socket;

        socket.on("connect", () => {
            if (!active) return;
            console.info("[Realtime] Connected:", socket.id);
            setRealtimeStatus("connected");
            socket.emit(
                "board:join",
                { boardId, participantId },
                (response: { success?: boolean; boardId?: string }) => {
                    console.info("[Realtime] Join acknowledgement:", response);
                },
            );
        });

        socket.on("board:joined", (data: { boardId: string }) => {
            if (!active || data.boardId !== boardId) return;
            console.info("[Realtime] Joined board:", data.boardId);
            void refreshElements()
                .then(() => {
                    if (active) setHistoryRefreshKey((current) => current + 1);
                })
                .catch((error) => console.error("[Realtime] Initial sync failed:", error));
        });

        socket.on("presence:sync", (roster: RemoteParticipant[]) => {
            if (!active) return;
            setParticipants(roster.filter((person) => person.participantId !== participantId));
        });

        socket.on("presence:joined", (person: RemoteParticipant) => {
            if (!active || person.participantId === participantId) return;
            setParticipants((current) => [
                ...current.filter((item) => item.participantId !== person.participantId),
                person,
            ]);
        });

        socket.on("presence:left", (data: { participantId: string }) => {
            if (!active) return;
            setParticipants((current) => current.filter((item) => item.participantId !== data.participantId));
            setRemoteCursors((current) => {
                const next = { ...current };
                delete next[data.participantId];
                return next;
            });
            setRemotePreviews((current) => Object.fromEntries(
                Object.entries(current).filter(([, preview]) => preview.actorId !== data.participantId),
            ));
        });

        socket.on("board:preview", (event: {
            action: "upsert" | "remove";
            boardId: string;
            actorId: string;
            nickname: string;
            color: string;
            elementId: string;
            element?: { id: string; type: ElementType; data: ElementData };
        }) => {
            if (!active || event.boardId !== boardId || event.actorId === participantId) return;
            setRemotePreviews((current) => {
                const next = { ...current };
                if (event.action === "remove" || !event.element) {
                    delete next[event.elementId];
                } else {
                    next[event.elementId] = {
                        actorId: event.actorId,
                        nickname: event.nickname,
                        color: event.color,
                        element: {
                            ...event.element.data,
                            id: event.element.id,
                            type: event.element.type,
                            revision: 0,
                        },
                    };
                }
                return next;
            });
        });

        socket.on("board:cursor", (cursor: RemoteCursor & { boardId: string }) => {
            if (!active || cursor.boardId !== boardId || cursor.participantId === participantId) return;
            setRemoteCursors((current) => ({
                ...current,
                [cursor.participantId]: cursor,
            }));
        });

        socket.on("board:changed", (event: {
            boardId: string;
            actorId: string;
            reason: string;
            changedAt: string;
        }) => {
            if (!active || event.boardId !== boardId) return;
            console.info("[Realtime] Board changed:", event);
            void refreshElements()
                .then(() => {
                    if (active) setHistoryRefreshKey((current) => current + 1);
                })
                .catch((error) => console.error("[Realtime] Synchronization failed:", error));
        });

        socket.on("board:error", (error: { message?: string }) => {
            console.error("[Realtime] Board error:", error.message);
            if (active) setRealtimeStatus("disconnected");
        });

        socket.on("disconnect", (reason) => {
            console.warn("[Realtime] Disconnected:", reason);
            if (active) {
                setRealtimeStatus("disconnected");
                setParticipants([]);
                setRemotePreviews({});
                setRemoteCursors({});
            }
        });

        socket.on("connect_error", (error) => {
            console.error("[Realtime] Connection error:", error.message);
            if (active) setRealtimeStatus("disconnected");
        });

        socket.io.on("reconnect_attempt", () => {
            if (active) setRealtimeStatus("connecting");
        });

        socket.connect();

        return () => {
            active = false;
            socket.emit("board:leave");
            socket.disconnect();
            socket.removeAllListeners();
            if (socketRef.current === socket) socketRef.current = null;
        };
    }, [boardId, participantId, refreshElements]);

    // ============================================
    // BACKGROUND GRID
    // ============================================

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

    // Remote previews temporarily replace matching saved objects and add
    // newly-created objects without changing the persisted elements state.
    const displayElements = useMemo(() => {
        const savedIds = new Set(elements.map((element) => element.id));
        const merged = elements.map((element) =>
            remotePreviews[element.id]?.element ?? element,
        );
        const newPreviews = Object.values(remotePreviews)
            .filter((preview) => !savedIds.has(preview.element.id))
            .map((preview) => preview.element);
        return [...merged, ...newPreviews];
    }, [elements, remotePreviews]);

    // ============================================
    // DATABASE OPERATIONS
    // ============================================

    // Save a newly created object.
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
                clearRemotePreview(element.id);
                setHistoryRefreshKey((current) => current + 1);
            } catch (error) {
                clearRemotePreview(element.id);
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

    // Update an object.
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
                clearRemotePreview(element.id);
                setHistoryRefreshKey((current) => current + 1);
            } catch (error) {
                clearRemotePreview(element.id);
                setSaveStatus("error");

                setSaveError(
                    error instanceof Error
                        ? error.message
                        : "Failed to update drawing.",
                );

                await refreshElements();
            }
        },
        [boardId, participantId, refreshElements],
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
                setHistoryRefreshKey((current) => current + 1);
            } catch (error) {
                setSaveStatus("error");

                setSaveError(
                    error instanceof Error
                        ? error.message
                        : "Failed to erase drawing.",
                );

                await refreshElements();
            }
        },
        [elements, boardId, participantId, refreshElements],
    );

    // ============================================
    // DRAWING INTERACTIONS
    // ============================================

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

    function handleDragMove(
        id: string,
        event: {
            target: {
                position: () => { x: number; y: number };
                getStage: () => {
                    getPointerPosition: () => { x: number; y: number } | null;
                } | null;
            };
        },
    ) {
        const element = elements.find((item) => item.id === id);
        if (!element) return;

        const position = event.target.position();

        // Konva's drag operation can capture pointer movement, so Stage's
        // onMouseMove is not guaranteed to run during an object drag.
        // Broadcast the cursor here as well as the moving object preview.
        const pointer = event.target.getStage()?.getPointerPosition();
        if (pointer) {
            broadcastCursor({
                x: pointer.x / zoom,
                y: pointer.y / zoom,
            });
        }

        broadcastPreview({ ...element, x: position.x, y: position.y });
    }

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
        void persistUpdate(element, { x: position.x, y: position.y });
    }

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
        broadcastPreview(element, true);
    }

    function continueDrawing(point: Point) {
        if (!drawingId || !startPoint.current) return;
        const origin = startPoint.current;
        const currentElement = elements.find((element) => element.id === drawingId);
        if (!currentElement) return;

        let updated: CanvasElement;
        if (currentElement.type === "rectangle") {
            updated = {
                ...currentElement,
                x: Math.min(origin.x, point.x),
                y: Math.min(origin.y, point.y),
                width: Math.abs(point.x - origin.x),
                height: Math.abs(point.y - origin.y),
            };
        } else if (currentElement.type === "circle") {
            updated = {
                ...currentElement,
                radius: Math.hypot(point.x - origin.x, point.y - origin.y),
            };
        } else if (currentElement.type === "line") {
            updated = {
                ...currentElement,
                points: [
                    ...(currentElement.points ?? []),
                    point.x - origin.x,
                    point.y - origin.y,
                ],
            };
        } else {
            return;
        }

        setElements((current) => current.map((element) =>
            element.id === drawingId ? updated : element,
        ));
        broadcastPreview(updated);
    }

    function finishDrawing() {
        if (!drawingId) return;

        const id = drawingId;
        const element = elements.find((item) => item.id === id);

        setDrawingId(null);
        startPoint.current = null;

        if (!element) {
            clearRemotePreview(id);
            return;
        }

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
            clearRemotePreview(id);
            setElements((current) =>
                current.filter((item) => item.id !== id),
            );

            return;
        }

        void persistCreate(element);
    }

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
            {/* Drawing stage */}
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
                            const stage = event.target.getStage();
                            if (!stage) return;
                            const point = getCanvasPoint(stage);
                            if (!point) return;
                            broadcastCursor(point);
                            if (drawingId) continueDrawing(point);
                        }}
                        onMouseUp={finishDrawing}
                        onMouseLeave={() => {
                            broadcastCursor({ x: 0, y: 0 }, false);
                            finishDrawing();
                        }}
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
                        {/* Grid */}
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
                            {displayElements.map((element) => {
                                const selected = selectedId === element.id;
                                const remotePreview = remotePreviews[element.id];

                                const common = {
                                    x: element.x,
                                    y: element.y,
                                    stroke: selected
                                        ? "#4f46e5"
                                        : remotePreview?.color ?? element.stroke,
                                    strokeWidth: selected
                                        ? element.strokeWidth + 1
                                        : element.strokeWidth,
                                    draggable: tool === "select" && !remotePreview,
                                    listening: !remotePreview,
                                    onClick: (event: {
                                        cancelBubble: boolean;
                                    }) => handleElementClick(element.id, event),
                                    onTap: (event: {
                                        cancelBubble: boolean;
                                    }) => handleElementClick(element.id, event),
                                    onDragMove: (event: {
                                        target: {
                                            position: () => { x: number; y: number };
                                            getStage: () => {
                                                getPointerPosition: () => {
                                                    x: number;
                                                    y: number;
                                                } | null;
                                            } | null;
                                        };
                                    }) => handleDragMove(element.id, event),
                                    onDragEnd: (event: {
                                        target: {
                                            position: () => { x: number; y: number };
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

                            {/* Other participants' live cursors */}
                            {Object.values(remoteCursors)
                                .filter((cursor) => cursor.visible)
                                .map((cursor) => (
                                    <Group key={cursor.participantId} listening={false}>
                                        <Circle
                                            x={cursor.x}
                                            y={cursor.y}
                                            radius={5}
                                            fill={cursor.color}
                                            stroke="#ffffff"
                                            strokeWidth={1.5}
                                            listening={false}
                                        />
                                        <Text
                                            x={cursor.x + 10}
                                            y={cursor.y + 9}
                                            text={cursor.nickname}
                                            fontSize={12}
                                            fontStyle="bold"
                                            fill={cursor.color}
                                            listening={false}
                                        />
                                    </Group>
                                ))}
                        </Layer>
                    </Stage>
                )}

            {/* Loading */}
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

            {/* Load error */}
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

            {/* Drawing toolbar */}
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

            {/* Colors */}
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

            {/* Connection and save status */}
            <div className="absolute right-4 top-5 z-10 flex flex-col items-end gap-2">
                {participants.length > 0 && (
                    <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 shadow-sm backdrop-blur">
                        <div className="flex -space-x-2">
                            {participants.slice(0, 5).map((person) => (
                                <div
                                    key={person.participantId}
                                    title={person.nickname}
                                    className="grid h-7 w-7 place-items-center rounded-full border-2 border-white text-[10px] font-bold text-white"
                                    style={{ backgroundColor: person.color }}
                                >
                                    {person.nickname.slice(0, 2).toUpperCase()}
                                </div>
                            ))}
                        </div>
                        <span className="text-xs font-medium text-slate-600">
                            {participants.length + 1} here
                        </span>
                    </div>
                )}
                <div className="flex items-center gap-2">
                    <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 shadow-sm backdrop-blur">
                        <span
                            className={`h-2 w-2 rounded-full ${realtimeStatus === "connected"
                                ? "bg-emerald-500"
                                : realtimeStatus === "connecting"
                                    ? "animate-pulse bg-amber-400"
                                    : "bg-red-500"
                                }`}
                        />

                        <span className="text-xs font-medium text-slate-600">
                            {realtimeStatus === "connected"
                                ? "Live"
                                : realtimeStatus === "connecting"
                                    ? "Connecting..."
                                    : "Reconnecting..."}
                        </span>
                    </div>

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
                                        ? "Saved"
                                        : "Save failed"}
                        </span>
                    </div>
                </div>

                {saveError && (
                    <div className="max-w-64 rounded-lg border border-red-200 bg-white p-2 text-xs text-red-600 shadow-lg">
                        {saveError}
                    </div>
                )}
            </div>

            {/* Tool information */}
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

            {/* Object count */}
            <div className="absolute bottom-5 left-1/2 z-10 hidden -translate-x-1/2 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-[11px] text-slate-500 shadow-sm sm:block">
                {elements.length} {elements.length === 1 ? "object" : "objects"}
            </div>

            {/* Zoom */}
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

            {/* Undo, Redo and activity history */}
            <HistoryPanel
                boardId={boardId}
                participantId={participantId}
                refreshKey={historyRefreshKey}
                onElementsChanged={loadElements}
            />
        </div>
    );
}