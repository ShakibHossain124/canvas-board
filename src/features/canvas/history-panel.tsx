"use client";

import { useCallback, useEffect, useState } from "react";

import {
    Activity,
    AlertCircle,
    CheckCircle2,
    Clock3,
    History,
    LoaderCircle,
    Redo2,
    RefreshCw,
    Undo2,
    X,
} from "lucide-react";

import {
    getBoardHistory,
    undoBoardAction,
    redoBoardAction,
} from "@/lib/api";

import type { BoardAction } from "@/lib/api";

type HistoryPanelProps = {
    boardId: string;
    participantId: string;
    refreshKey: number;
    onElementsChanged: () => Promise<void>;
};

const DRAWING_ACTIONS = ["CREATE", "UPDATE", "DELETE"];

export default function HistoryPanel({
    boardId,
    participantId,
    refreshKey,
    onElementsChanged,
}: HistoryPanelProps) {
    const [open, setOpen] = useState(false);

    const [actions, setActions] = useState<BoardAction[]>([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    const loadHistory = useCallback(async () => {
        try {
            const history = await getBoardHistory(
                boardId,
                participantId,
            );

            setActions(history);
            setError("");
        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Unable to load activity history.",
            );
        } finally {
            setLoading(false);
        }
    }, [boardId, participantId]);

    useEffect(() => {
        void loadHistory();
    }, [loadHistory, refreshKey]);

    const canUndo = actions.some(
        (action) =>
            action.actorId === participantId &&
            DRAWING_ACTIONS.includes(action.type) &&
            action.status === "APPLIED",
    );

    const canRedo = actions.some(
        (action) =>
            action.actorId === participantId &&
            DRAWING_ACTIONS.includes(action.type) &&
            action.status === "UNDONE" &&
            action.redoAvailable,
    );

    async function handleUndo() {
        setBusy(true);
        setError("");

        try {
            await undoBoardAction(boardId, participantId);

            await onElementsChanged();
            await loadHistory();
        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Unable to undo this action.",
            );

            await loadHistory();
        } finally {
            setBusy(false);
        }
    }

    async function handleRedo() {
        setBusy(true);
        setError("");

        try {
            await redoBoardAction(boardId, participantId);

            await onElementsChanged();
            await loadHistory();
        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Unable to redo this action.",
            );

            await loadHistory();
        } finally {
            setBusy(false);
        }
    }

    const reversedActions = [...actions].reverse();

    function getActionStyle(type: string) {
        switch (type) {
            case "CREATE":
                return "bg-emerald-50 text-emerald-700";

            case "UPDATE":
                return "bg-blue-50 text-blue-700";

            case "DELETE":
                return "bg-red-50 text-red-700";

            case "UNDO":
                return "bg-amber-50 text-amber-700";

            case "REDO":
                return "bg-violet-50 text-violet-700";

            default:
                return "bg-slate-100 text-slate-600";
        }
    }

    return (
        <>
            {/* History controls: directly below the save warning on desktop, bottom-left on mobile */}
            <div className="absolute bottom-[66px] left-3 z-30 flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-lg shadow-slate-300/30 sm:bottom-auto sm:left-auto sm:right-4 sm:top-[112px] sm:gap-1.5 sm:p-1.5">
                <button
                    onClick={() => void handleUndo()}
                    disabled={!canUndo || busy}
                    title="Undo your last safe action"
                    className="grid h-8 w-8 place-items-center rounded-lg text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-30 sm:h-9 sm:w-9"
                >
                    {busy ? (
                        <LoaderCircle size={17} className="animate-spin" />
                    ) : (
                        <Undo2 size={18} />
                    )}
                </button>

                <button
                    onClick={() => void handleRedo()}
                    disabled={!canRedo || busy}
                    title="Redo your last undone action"
                    className="grid h-8 w-8 place-items-center rounded-lg text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-30 sm:h-9 sm:w-9"
                >
                    <Redo2 size={18} />
                </button>

                <div className="mx-0.5 h-6 w-px bg-slate-200" />

                <button
                    onClick={() => setOpen((current) => !current)}
                    title="Activity history"
                    aria-label="Activity history"
                    aria-expanded={open}
                    className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition sm:h-9 sm:gap-2 sm:px-3 ${open
                        ? "bg-indigo-600 text-white"
                        : "text-slate-600 hover:bg-slate-100"
                        }`}
                >
                    <History size={17} />
                    <span className="hidden sm:inline">History</span>
                </button>
            </div>

            {/* History panel stays clear of the canvas controls on every screen size */}
            {open && (
                <section className="absolute bottom-[112px] left-3 right-3 z-40 flex max-h-[min(55vh,420px)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/10 sm:bottom-4 sm:left-auto sm:right-4 sm:top-[164px] sm:max-h-none sm:w-[min(360px,calc(100%-32px))]">
                    {/* Header */}
                    <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-4 py-3 sm:px-5 sm:py-4">
                        <div>
                            <div className="flex items-center gap-2">
                                <Activity size={18} className="text-indigo-600" />

                                <h2 className="text-sm font-bold text-slate-900">
                                    Board activity
                                </h2>
                            </div>

                            <p className="mt-1 text-xs text-slate-400">
                                History of everyone's actions
                            </p>
                        </div>

                        <button
                            onClick={() => void loadHistory()}
                            title="Refresh history"
                            disabled={loading || busy}
                            className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                        >
                            <RefreshCw
                                size={16}
                                className={loading ? "animate-spin" : ""}
                            />
                        </button>

                        <button
                            onClick={() => setOpen(false)}
                            title="Close history"
                            className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                        >
                            <X size={18} />
                        </button>
                    </div>

                    {/* Error */}
                    {error && (
                        <div role="alert" className="mx-3 mt-3 flex shrink-0 items-start gap-2 rounded-lg border border-red-100 bg-red-50 p-3 sm:mx-4">
                            <AlertCircle
                                size={15}
                                className="mt-0.5 shrink-0 text-red-500"
                            />

                            <p className="text-xs leading-5 text-red-700">
                                {error}
                            </p>
                        </div>
                    )}

                    {/* Activity list */}
                    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
                        {loading && actions.length === 0 ? (
                            <div className="flex h-40 flex-col items-center justify-center gap-3">
                                <LoaderCircle
                                    size={23}
                                    className="animate-spin text-indigo-600"
                                />

                                <p className="text-xs text-slate-400">
                                    Loading activity...
                                </p>
                            </div>
                        ) : reversedActions.length === 0 ? (
                            <div className="flex h-full flex-col items-center justify-center text-center">
                                <div className="grid h-12 w-12 place-items-center rounded-2xl bg-slate-50 text-slate-400">
                                    <History size={22} />
                                </div>

                                <h3 className="mt-4 text-sm font-semibold text-slate-700">
                                    No activity yet
                                </h3>

                                <p className="mt-1 max-w-52 text-xs leading-5 text-slate-400">
                                    Drawing operations will appear here as people work
                                    together.
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-4">
                                {reversedActions.map((action) => {
                                    const isOwnAction =
                                        action.actorId === participantId;

                                    return (
                                        <div
                                            key={action.id}
                                            className="flex gap-3"
                                        >
                                            <div className="relative flex shrink-0 flex-col items-center">
                                                <div
                                                    className={`grid h-9 w-9 place-items-center rounded-xl ${getActionStyle(action.type)}`}
                                                >
                                                    {action.type === "UNDO" ? (
                                                        <Undo2 size={16} />
                                                    ) : action.type === "REDO" ? (
                                                        <Redo2 size={16} />
                                                    ) : (
                                                        <Activity size={16} />
                                                    )}
                                                </div>

                                                <div className="mt-1 flex-1 w-px bg-slate-100" />
                                            </div>

                                            <div className="min-w-0 flex-1 pb-3">
                                                <p className="text-sm font-semibold text-slate-800">
                                                    {action.title}
                                                </p>

                                                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                                                    <span>
                                                        {isOwnAction
                                                            ? "You"
                                                            : action.actor.nickname}
                                                    </span>

                                                    <span>·</span>

                                                    <span className="inline-flex items-center gap-1">
                                                        <Clock3 size={11} />

                                                        {new Date(
                                                            action.createdAt,
                                                        ).toLocaleTimeString([], {
                                                            hour: "2-digit",
                                                            minute: "2-digit",
                                                        })}
                                                    </span>

                                                    {!isOwnAction && (
                                                        <>
                                                            <span>·</span>
                                                            <span className="text-indigo-500">
                                                                Collaborator
                                                            </span>
                                                        </>
                                                    )}
                                                </div>

                                                <div className="mt-2 flex items-center gap-2">
                                                    <span
                                                        className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold tracking-wide ${getActionStyle(action.type)}`}
                                                    >
                                                        {action.type}
                                                    </span>

                                                    {DRAWING_ACTIONS.includes(action.type) && (
                                                        <span
                                                            className={`text-[10px] ${action.status === "UNDONE"
                                                                ? "text-amber-600"
                                                                : "text-emerald-600"
                                                                }`}
                                                        >
                                                            {action.status === "UNDONE"
                                                                ? action.redoAvailable
                                                                    ? "Undone · Redo available"
                                                                    : "Undone"
                                                                : "Applied"}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Footer */}
                    <div className="shrink-0 border-t border-slate-100 bg-slate-50/70 px-4 py-3 sm:px-5">
                        <div className="flex items-center justify-between">
                            <p className="text-[11px] text-slate-400">
                                {actions.length} recorded{" "}
                                {actions.length === 1 ? "action" : "actions"}
                            </p>

                            <div className="flex items-center gap-1.5 text-[10px] font-medium text-emerald-600">
                                <CheckCircle2 size={12} />
                                Saved history
                            </div>
                        </div>
                    </div>
                </section>
            )}
        </>
    );
}