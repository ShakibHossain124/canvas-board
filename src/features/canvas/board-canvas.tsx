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
    redoBoardAction,
    undoBoardAction,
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
    const [position, setPosition] = useState<Point>({ x: 0, y: 0 });
    const [isPanning, setIsPanning] = useState(false);
    const [ctrlPressed, setCtrlPressed] = useState(false);

    const panStart = useRef<{
        pointer: Point;
        position: Point;
    } | null>(null);
    const touchGesture = useRef<{
        startDistance: number;
        startZoom: number;
        startPosition: Point;
        startCenter: Point;
    } | null>(null);
    const historyActionInProgress = useRef(false);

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

    // Keyboard shortcuts use the same participant-specific history API
    // as the visible Undo/Redo buttons in HistoryPanel.
    const runHistoryAction = useCallback(
        async (action: "undo" | "redo") => {
            if (historyActionInProgress.current) return;

            historyActionInProgress.current = true;
            setSaveStatus("saving");
            setSaveError("");

            try {
                if (action === "undo") {
                    await undoBoardAction(boardId, participantId);
                } else {
                    await redoBoardAction(boardId, participantId);
                }

                await refreshElements();
                setHistoryRefreshKey((current) => current + 1);
                setSaveStatus("saved");
            } catch (error) {
                setSaveStatus("error");
                setSaveError(
                    error instanceof Error
                        ? error.message
                        : action === "undo"
                            ? "Unable to undo this action."
                            : "Unable to redo this action.",
                );
                setHistoryRefreshKey((current) => current + 1);
            } finally {
                historyActionInProgress.current = false;
            }
        },
        [boardId, participantId, refreshElements],
    );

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

        // Visible world-coordinate bounds after applying zoom and pan.
        const left = -position.x / zoom;
        const top = -position.y / zoom;
        const right = (dimensions.width - position.x) / zoom;
        const bottom = (dimensions.height - position.y) / zoom;

        const startX = Math.floor(left / gap) * gap;
        const startY = Math.floor(top / gap) * gap;
        const columns = Math.ceil((right - startX) / gap) + 1;
        const rows = Math.ceil((bottom - startY) / gap) + 1;

        return {
            left,
            top,
            right,
            bottom,
            columns: Array.from(
                { length: columns },
                (_, index) => startX + index * gap,
            ),
            rows: Array.from(
                { length: rows },
                (_, index) => startY + index * gap,
            ),
        };
    }, [dimensions, zoom, position]);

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

        const elementPosition = event.target.position();

        // Convert the pointer through the current camera transform before
        // broadcasting world coordinates to collaborators.
        const pointer = event.target.getStage()?.getPointerPosition();
        if (pointer) {
            broadcastCursor({
                x: (pointer.x - position.x) / zoom,
                y: (pointer.y - position.y) / zoom,
            });
        }

        broadcastPreview({
            ...element,
            x: elementPosition.x,
            y: elementPosition.y,
        });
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
            x: (pointer.x - position.x) / zoom,
            y: (pointer.y - position.y) / zoom,
        };
    }

    // Keyboard shortcuts and camera controls.
    useEffect(() => {
        function isTypingTarget(target: EventTarget | null) {
            return (
                target instanceof HTMLElement &&
                (
                    target.isContentEditable ||
                    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
                )
            );
        }

        function handleKeyDown(event: KeyboardEvent) {
            if (isTypingTarget(event.target)) return;

            if (event.key === "Control") {
                setCtrlPressed(true);
                return;
            }

            // Use the same server-backed, participant-specific history
            // as the Undo/Redo buttons in the HistoryPanel.
            if ((event.ctrlKey || event.metaKey) && !event.altKey) {
                const key = event.key.toLowerCase();

                if (key === "z" && !event.shiftKey) {
                    event.preventDefault();
                    void runHistoryAction("undo");
                    return;
                }

                if (key === "y" || (key === "z" && event.shiftKey)) {
                    event.preventDefault();
                    void runHistoryAction("redo");
                    return;
                }
            }

            if (event.key === "Escape") {
                setSelectedId(null);
                setIsPanning(false);
                panStart.current = null;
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

        function handleKeyUp(event: KeyboardEvent) {
            if (event.key === "Control") {
                setCtrlPressed(false);
                setIsPanning(false);
                panStart.current = null;
            }
        }

        function handleWindowBlur() {
            setCtrlPressed(false);
            setIsPanning(false);
            panStart.current = null;
        }

        window.addEventListener("keydown", handleKeyDown);
        window.addEventListener("keyup", handleKeyUp);
        window.addEventListener("blur", handleWindowBlur);

        return () => {
            window.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("keyup", handleKeyUp);
            window.removeEventListener("blur", handleWindowBlur);
        };
    }, [selectedId, removeElement, runHistoryAction]);

    return (
        <div
            ref={containerRef}
            className={`relative h-full w-full touch-none overflow-hidden bg-[#f8fafc] ${isPanning ? "cursor-grabbing" : ctrlPressed ? "cursor-grab" : ""
                }`}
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
                        x={position.x}
                        y={position.y}
                        onMouseDown={(event) => {
                            const stage = event.target.getStage();
                            if (!stage) return;

                            const nativeEvent = event.evt;
                            const shouldPan =
                                nativeEvent.button === 1 ||
                                nativeEvent.ctrlKey ||
                                ctrlPressed;

                            // Pan takes priority over tools and object selection,
                            // including when the pointer starts over an object.
                            if (shouldPan) {
                                nativeEvent.preventDefault();

                                const pointer = stage.getPointerPosition();
                                if (!pointer) return;

                                panStart.current = {
                                    pointer: { x: pointer.x, y: pointer.y },
                                    position: { ...position },
                                };

                                setIsPanning(true);
                                event.cancelBubble = true;
                                return;
                            }

                            if (event.target !== stage) return;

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

                            if (panStart.current) {
                                const pointer = stage.getPointerPosition();
                                if (!pointer) return;

                                setPosition({
                                    x:
                                        panStart.current.position.x +
                                        pointer.x -
                                        panStart.current.pointer.x,
                                    y:
                                        panStart.current.position.y +
                                        pointer.y -
                                        panStart.current.pointer.y,
                                });
                                return;
                            }

                            const point = getCanvasPoint(stage);
                            if (!point) return;

                            broadcastCursor(point);
                            if (drawingId) continueDrawing(point);
                        }}
                        onMouseUp={() => {
                            if (panStart.current) {
                                panStart.current = null;
                                setIsPanning(false);
                                return;
                            }

                            finishDrawing();
                        }}
                        onMouseLeave={() => {
                            broadcastCursor({ x: 0, y: 0 }, false);

                            if (panStart.current) {
                                panStart.current = null;
                                setIsPanning(false);
                                return;
                            }

                            finishDrawing();
                        }}
                        onTouchStart={(event) => {
                            const stage = event.target.getStage();
                            if (!stage) return;

                            const nativeEvent = event.evt;
                            if (nativeEvent.cancelable) nativeEvent.preventDefault();

                            const touches = nativeEvent.touches;
                            const bounds = stage.container().getBoundingClientRect();

                            // Two fingers always control the camera, regardless of
                            // the active drawing tool or whether a shape is underneath.
                            if (touches.length >= 2) {
                                const first = touches[0];
                                const second = touches[1];
                                const firstPoint = {
                                    x: first.clientX - bounds.left,
                                    y: first.clientY - bounds.top,
                                };
                                const secondPoint = {
                                    x: second.clientX - bounds.left,
                                    y: second.clientY - bounds.top,
                                };
                                const center = {
                                    x: (firstPoint.x + secondPoint.x) / 2,
                                    y: (firstPoint.y + secondPoint.y) / 2,
                                };

                                // If a second finger is added while drawing, finish
                                // the current stroke before switching to camera mode.
                                if (drawingId) finishDrawing();
                                panStart.current = null;
                                touchGesture.current = {
                                    startDistance: Math.max(1, Math.hypot(
                                        secondPoint.x - firstPoint.x,
                                        secondPoint.y - firstPoint.y,
                                    )),
                                    startZoom: zoom,
                                    startPosition: { ...position },
                                    startCenter: center,
                                };
                                setIsPanning(true);
                                return;
                            }

                            // A single finger pans on empty canvas in Select mode.
                            // In drawing tools, a single finger keeps drawing normally.
                            if (event.target !== stage) return;
                            const pointer = stage.getPointerPosition();
                            if (!pointer) return;

                            if (tool === "select") {
                                panStart.current = {
                                    pointer: { x: pointer.x, y: pointer.y },
                                    position: { ...position },
                                };
                                setIsPanning(true);
                                return;
                            }

                            if (tool === "eraser" || tool === "text") return;
                            const point = getCanvasPoint(stage);
                            if (point) startDrawing(point);
                        }}
                        onTouchMove={(event) => {
                            const stage = event.target.getStage();
                            if (!stage) return;

                            const nativeEvent = event.evt;
                            if (nativeEvent.cancelable) nativeEvent.preventDefault();
                            const touches = nativeEvent.touches;

                            // Pinch to zoom and two-finger pan work together.
                            if (touchGesture.current && touches.length >= 2) {
                                const bounds = stage.container().getBoundingClientRect();
                                const first = touches[0];
                                const second = touches[1];
                                const firstPoint = {
                                    x: first.clientX - bounds.left,
                                    y: first.clientY - bounds.top,
                                };
                                const secondPoint = {
                                    x: second.clientX - bounds.left,
                                    y: second.clientY - bounds.top,
                                };
                                const center = {
                                    x: (firstPoint.x + secondPoint.x) / 2,
                                    y: (firstPoint.y + secondPoint.y) / 2,
                                };
                                const distance = Math.max(1, Math.hypot(
                                    secondPoint.x - firstPoint.x,
                                    secondPoint.y - firstPoint.y,
                                ));
                                const gesture = touchGesture.current;
                                const nextZoom = Math.min(2.5, Math.max(0.4,
                                    gesture.startZoom * distance / gesture.startDistance,
                                ));

                                // Keep the canvas point under the original pinch
                                // center anchored while the center itself moves.
                                const worldPoint = {
                                    x: (gesture.startCenter.x - gesture.startPosition.x) / gesture.startZoom,
                                    y: (gesture.startCenter.y - gesture.startPosition.y) / gesture.startZoom,
                                };
                                setZoom(nextZoom);
                                setPosition({
                                    x: center.x - worldPoint.x * nextZoom,
                                    y: center.y - worldPoint.y * nextZoom,
                                });
                                return;
                            }

                            // Once a multi-touch gesture has started, don't let the
                            // remaining finger accidentally draw or move an object.
                            if (touchGesture.current) return;

                            if (panStart.current) {
                                const pointer = stage.getPointerPosition();
                                if (!pointer) return;
                                setPosition({
                                    x: panStart.current.position.x + pointer.x - panStart.current.pointer.x,
                                    y: panStart.current.position.y + pointer.y - panStart.current.pointer.y,
                                });
                                return;
                            }

                            if (!drawingId) return;
                            const point = getCanvasPoint(stage);
                            if (point) continueDrawing(point);
                        }}
                        onTouchEnd={(event) => {
                            const remainingTouches = event.evt.touches.length;

                            if (touchGesture.current) {
                                if (remainingTouches < 2) {
                                    touchGesture.current = null;
                                    panStart.current = null;
                                    setIsPanning(false);
                                }
                                return;
                            }

                            if (panStart.current) {
                                panStart.current = null;
                                setIsPanning(false);
                                return;
                            }

                            if (remainingTouches === 0) finishDrawing();
                        }}
                    >
                        {/* Grid */}
                        <Layer listening={false}>
                            <Rect
                                x={grid.left}
                                y={grid.top}
                                width={grid.right - grid.left}
                                height={grid.bottom - grid.top}
                                fill="#f8fafc"
                            />

                            {grid.columns.map((x) => (
                                <Line
                                    key={`grid-x-${x}`}
                                    points={[
                                        x,
                                        grid.top,
                                        x,
                                        grid.bottom,
                                    ]}
                                    stroke="#e8edf4"
                                    strokeWidth={1 / zoom}
                                />
                            ))}

                            {grid.rows.map((y) => (
                                <Line
                                    key={`grid-y-${y}`}
                                    points={[
                                        grid.left,
                                        y,
                                        grid.right,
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
                                    draggable:
                                        tool === "select" &&
                                        !remotePreview &&
                                        !ctrlPressed &&
                                        !isPanning,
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

            {/* Drawing toolbar: vertical on desktop, horizontal on mobile */}
            <aside className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 flex-row gap-1 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-lg shadow-slate-300/30 sm:bottom-auto sm:left-4 sm:top-1/2 sm:translate-x-0 sm:-translate-y-1/2 sm:flex-col sm:p-2">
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
                            className={`grid h-9 w-9 place-items-center rounded-xl transition sm:h-10 sm:w-10 ${active
                                ? "bg-indigo-600 text-white shadow-md shadow-indigo-200"
                                : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                }`}
                        >
                            <Icon size={19} strokeWidth={2} />
                        </button>
                    );
                })}
            </aside>

            {/* Color palette: horizontally scrollable on narrow screens */}
            <div className="absolute left-3 right-3 top-3 z-10 flex items-center justify-center gap-2 overflow-x-auto rounded-2xl border border-slate-200 bg-white px-3 py-2 shadow-lg shadow-slate-300/30 sm:left-1/2 sm:right-auto sm:top-5 sm:w-max sm:-translate-x-1/2 sm:gap-2.5 sm:px-3 sm:py-2.5">
                {COLORS.map((item) => (
                    <button
                        key={item}
                        onClick={() => setColor(item)}
                        title={item}
                        aria-label={`Choose ${item}`}
                        className={`h-4 w-4 shrink-0 rounded-full transition sm:h-5 sm:w-5 ${color === item
                            ? "ring-2 ring-indigo-500 ring-offset-2"
                            : "hover:scale-110"
                            }`}
                        style={{ backgroundColor: item }}
                    />
                ))}
            </div>

            {/* Connection and save status */}
            <div className="absolute right-3 top-[54px] z-10 flex max-w-[calc(100%-24px)] flex-col items-end gap-1.5 sm:right-4 sm:top-5 sm:gap-2">
                {participants.length > 0 && (
                    <div className="flex items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white/95 px-2.5 py-1.5 shadow-sm backdrop-blur sm:px-3 sm:py-2">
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
                    <div className="flex items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white/95 px-2.5 py-1.5 shadow-sm backdrop-blur sm:px-3 sm:py-2">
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

                    <div className="flex items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white/95 px-2.5 py-1.5 shadow-sm backdrop-blur sm:px-3 sm:py-2">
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
                    <div
                        role="alert"
                        className="max-w-[min(280px,calc(100vw-24px))] rounded-lg border border-red-200 bg-white px-3 py-2 text-xs leading-5 text-red-700 shadow-lg"
                    >
                        {saveError}
                    </div>
                )}
            </div>

            {/* Tool information: hidden on mobile to keep the drawing area clear */}
            <div className="absolute bottom-5 left-4 z-10 hidden rounded-xl border border-slate-200 bg-white/95 px-3 py-2 shadow-sm backdrop-blur sm:block">
                <p className="text-xs font-semibold text-slate-700">
                    {TOOLS.find((item) => item.id === tool)?.label}
                </p>

                <p className="mt-0.5 text-[10px] text-slate-400">
                    {ctrlPressed
                        ? "Drag to pan the canvas"
                        : tool === "select"
                            ? "Click and drag to move objects"
                            : tool === "eraser"
                                ? "Click an object to erase it"
                                : tool === "text"
                                    ? "Click anywhere to add text"
                                    : "Click and drag to draw"}
                </p>
                <p className="mt-1 text-[9px] text-slate-400">
                    Ctrl + drag to pan · Ctrl + Z undo · Ctrl + Y redo
                </p>
            </div>

            {/* Object count */}
            <div className="absolute bottom-[66px] left-1/2 z-10 hidden -translate-x-1/2 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-[11px] text-slate-500 shadow-sm sm:bottom-5 sm:block">
                {elements.length} {elements.length === 1 ? "object" : "objects"}
            </div>

            {/* Zoom */}
            <div className="absolute bottom-[66px] right-3 z-10 flex items-center gap-0.5 rounded-xl border border-slate-200 bg-white p-1 shadow-lg shadow-slate-300/30 sm:bottom-5 sm:right-4 sm:gap-1 sm:p-1.5">
                <button
                    onClick={() =>
                        setZoom((current) => Math.max(0.4, current - 0.1))
                    }
                    disabled={zoom <= 0.4}
                    title="Zoom out"
                    className="grid h-7 w-7 place-items-center rounded-lg text-slate-600 transition hover:bg-slate-100 disabled:opacity-30 sm:h-8 sm:w-8"
                >
                    <ZoomOut size={17} />
                </button>

                <button
                    onClick={() => setZoom(1)}
                    title="Reset zoom"
                    className="min-w-10 px-1 text-center text-[11px] font-semibold text-slate-600 sm:min-w-12 sm:text-xs"
                >
                    {Math.round(zoom * 100)}%
                </button>

                <button
                    onClick={() =>
                        setZoom((current) => Math.min(2.5, current + 0.1))
                    }
                    disabled={zoom >= 2.5}
                    title="Zoom in"
                    className="grid h-7 w-7 place-items-center rounded-lg text-slate-600 transition hover:bg-slate-100 disabled:opacity-30 sm:h-8 sm:w-8"
                >
                    <ZoomIn size={17} />
                </button>

                <div className="mx-1 h-5 w-px bg-slate-200" />

                <button
                    onClick={() => {
                        setZoom(1);
                        setPosition({ x: 0, y: 0 });
                        setSelectedId(null);
                    }}
                    title="Reset view"
                    className="grid h-7 w-7 place-items-center rounded-lg text-slate-600 transition hover:bg-slate-100 sm:h-8 sm:w-8"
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