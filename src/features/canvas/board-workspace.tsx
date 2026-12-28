"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useParams, useRouter } from "next/navigation";
import {
    ArrowLeft,
    LoaderCircle,
    Shapes,
    Users,
} from "lucide-react";

import { joinBoard } from "@/lib/api";
import type { Board } from "@/lib/api";

const STORAGE_KEY = "canvas-board-participant";

const BoardCanvas = dynamic(
    () => import("./board-canvas"),
    {
        ssr: false,
        loading: () => (
            <div className="grid h-full place-items-center">
                <LoaderCircle className="h-7 w-7 animate-spin text-indigo-600" />
            </div>
        ),
    },
);

export default function BoardWorkspace() {
    const params = useParams<{ id: string }>();
    const router = useRouter();

    const boardId = params.id;

    const [board, setBoard] = useState<Board | null>(null);
    const [nickname, setNickname] = useState("");
    const [participantId, setParticipantId] = useState("");

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        let cancelled = false;

        async function openBoard() {
            const stored = localStorage.getItem(STORAGE_KEY);

            if (!stored) {
                router.replace("/");
                return;
            }

            try {
                const participant = JSON.parse(stored) as {
                    id: string;
                    nickname: string;
                };

                if (!participant.id || !participant.nickname) {
                    throw new Error("Invalid participant identity.");
                }

                // Join the board using the current participant.
                const result = await joinBoard(
                    boardId,
                    participant.id,
                );

                if (cancelled) return;

                setNickname(participant.nickname);
                setParticipantId(participant.id);
                setBoard(result);
            } catch (error) {
                if (cancelled) return;

                setError(
                    error instanceof Error
                        ? error.message
                        : "Unable to open this board.",
                );
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        }

        void openBoard();

        return () => {
            cancelled = true;
        };
    }, [boardId, router]);

    if (loading) {
        return (
            <main className="grid h-screen place-items-center bg-[#f8f9fc]">
                <LoaderCircle className="h-8 w-8 animate-spin text-indigo-600" />
            </main>
        );
    }

    if (error || !board) {
        return (
            <main className="flex h-screen flex-col items-center justify-center bg-[#f8f9fc] px-5 text-center">
                <div className="grid h-14 w-14 place-items-center rounded-2xl bg-red-50 text-red-500">
                    <Shapes size={25} />
                </div>

                <h1 className="mt-5 text-xl font-bold text-slate-900">
                    Unable to open board
                </h1>

                <p className="mt-2 max-w-sm text-sm text-slate-500">
                    {error || "This board may no longer exist."}
                </p>

                <button
                    onClick={() => router.replace("/")}
                    className="mt-6 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-indigo-700"
                >
                    Back to dashboard
                </button>
            </main>
        );
    }

    return (
        <main className="flex h-[100dvh] flex-col overflow-hidden bg-[#f8f9fc]">
            {/* Top navigation */}
            <header className="relative z-20 flex h-[68px] shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6">
                <div className="flex min-w-0 items-center gap-3">
                    <button
                        onClick={() => router.push("/")}
                        title="Back to boards"
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                    >
                        <ArrowLeft size={19} />
                    </button>

                    <button
                        type="button"
                        onClick={() => router.push("/")}
                        title="Back to dashboard"
                        aria-label="Back to dashboard"
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-indigo-600 text-white transition hover:bg-indigo-700"
                    >
                        <Shapes size={19} />
                    </button>

                    <div className="min-w-0">
                        <h1 className="truncate text-sm font-bold text-slate-900">
                            {board.name}
                        </h1>

                        <p className="text-[11px] text-slate-400">
                            Created by {board.creator.nickname}
                        </p>
                    </div>
                </div>

                {/* Participant information */}
                <div className="ml-3 flex shrink-0 items-center gap-3">
                    <div className="hidden items-center gap-1.5 rounded-lg bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600 sm:flex">
                        <Users size={15} />

                        {board._count.members}{" "}
                        {board._count.members === 1 ? "member" : "members"}
                    </div>

                    <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-white py-1 pl-1 pr-3">
                        <div className="grid h-7 w-7 place-items-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700">
                            {nickname.charAt(0).toUpperCase()}
                        </div>

                        <span className="max-w-24 truncate text-xs font-semibold text-slate-700">
                            {nickname}
                        </span>
                    </div>
                </div>
            </header>

            {/* Drawing workspace */}
            <section className="min-h-0 flex-1">
                <BoardCanvas
                    boardId={board.id}
                    participantId={participantId}
                />
            </section>
        </main>
    );
}