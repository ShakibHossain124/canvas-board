"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  Clock3,
  Command,
  LoaderCircle,
  Plus,
  RefreshCw,
  Search,
  Shapes,
  Sparkles,
  Users,
  X,
} from "lucide-react";

import {
  createBoard,
  createParticipant,
  getBoards,
  getParticipant,
  joinBoard,
} from "@/lib/api";

import type { Board, Participant } from "@/lib/api";

const STORAGE_KEY = "canvas-board-participant";

export default function Home() {
  const router = useRouter();

  const [participant, setParticipant] = useState<Participant | null>(null);
  const [initializing, setInitializing] = useState(true);

  const [nickname, setNickname] = useState("");
  const [identityLoading, setIdentityLoading] = useState(false);
  const [identityError, setIdentityError] = useState("");

  const [boards, setBoards] = useState<Board[]>([]);
  const [boardsLoading, setBoardsLoading] = useState(false);
  const [pageError, setPageError] = useState("");

  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [boardName, setBoardName] = useState("");
  const [creatingBoard, setCreatingBoard] = useState(false);
  const [openingBoard, setOpeningBoard] = useState<string | null>(null);

  // Restore participant identity when the application opens.
  useEffect(() => {
    let active = true;

    async function restoreParticipant() {
      const stored = localStorage.getItem(STORAGE_KEY);

      if (!stored) {
        setInitializing(false);
        return;
      }

      try {
        const saved = JSON.parse(stored) as Participant;

        if (!saved.id) {
          throw new Error("Invalid participant");
        }

        const current = await getParticipant(saved.id);

        if (!active) return;

        setParticipant(current);
        setNickname(current.nickname);
      } catch {
        if (!active) return;

        localStorage.removeItem(STORAGE_KEY);
        setParticipant(null);
      } finally {
        if (active) setInitializing(false);
      }
    }

    void restoreParticipant();

    return () => {
      active = false;
    };
  }, []);

  // Load boards after participant identity is available.
  const loadBoards = useCallback(async () => {
    setBoardsLoading(true);
    setPageError("");

    try {
      const data = await getBoards();
      setBoards(data);
    } catch (error) {
      setPageError(
        error instanceof Error ? error.message : "Failed to load boards.",
      );
    } finally {
      setBoardsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!participant) return;

    void loadBoards();
  }, [participant, loadBoards]);

  // Create anonymous participant.
  async function handleEnter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const value = nickname.trim();

    if (!value || value.length > 32) return;

    setIdentityLoading(true);
    setIdentityError("");

    try {
      const created = await createParticipant(value);

      localStorage.setItem(STORAGE_KEY, JSON.stringify(created));
      setParticipant(created);
      setNickname(created.nickname);
    } catch (error) {
      setIdentityError(
        error instanceof Error ? error.message : "Unable to enter.",
      );
    } finally {
      setIdentityLoading(false);
    }
  }

  // Create board.
  async function handleCreateBoard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!participant) return;

    const value = boardName.trim();

    if (!value || value.length > 80) return;

    setCreatingBoard(true);
    setPageError("");

    try {
      const board = await createBoard(value, participant.id);

      setBoards((current) => [board, ...current]);
      setCreateOpen(false);
      setBoardName("");

      router.push(`/boards/${board.id}`);
    } catch (error) {
      setPageError(
        error instanceof Error ? error.message : "Unable to create board.",
      );
    } finally {
      setCreatingBoard(false);
    }
  }

  // Join an existing board.
  async function handleOpenBoard(board: Board) {
    if (!participant) return;

    setOpeningBoard(board.id);
    setPageError("");

    try {
      await joinBoard(board.id, participant.id);
      router.push(`/boards/${board.id}`);
    } catch (error) {
      setPageError(
        error instanceof Error ? error.message : "Unable to join board.",
      );
    } finally {
      setOpeningBoard(null);
    }
  }

  const filteredBoards = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return boards;

    return boards.filter(
      (board) =>
        board.name.toLowerCase().includes(query) ||
        board.creator.nickname.toLowerCase().includes(query),
    );
  }, [boards, search]);

  // Initial loading.
  if (initializing) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f8f9fc]">
        <LoaderCircle className="h-8 w-8 animate-spin text-indigo-600" />
      </main>
    );
  }

  // Nickname entry screen.
  if (!participant) {
    return (
      <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#f8f9fc] px-5 py-12">
        <div className="pointer-events-none absolute -left-40 -top-40 h-96 w-96 rounded-full bg-indigo-200/40 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 -right-40 h-96 w-96 rounded-full bg-violet-200/40 blur-3xl" />

        <div className="relative w-full max-w-md">
          <div className="mb-10 flex justify-center">
            <div className="flex items-center gap-3">
              <div className="grid h-11 w-11 place-items-center rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-200">
                <Shapes size={23} />
              </div>
              <div>
                <div className="text-xl font-bold tracking-tight text-slate-900">
                  canvasboard
                </div>
                <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">
                  Create together
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200/80 bg-white p-8 shadow-xl shadow-slate-200/60 sm:p-10">
            <div className="mb-8">
              <div className="mb-5 grid h-12 w-12 place-items-center rounded-2xl bg-indigo-50 text-indigo-600">
                <Sparkles size={23} />
              </div>

              <h1 className="text-3xl font-bold tracking-tight text-slate-900">
                Let's create something.
              </h1>

              <p className="mt-3 text-sm leading-6 text-slate-500">
                Enter a nickname to explore boards and collaborate with
                everyone. No account or registration required.
              </p>
            </div>

            <form onSubmit={handleEnter} className="space-y-4">
              <div>
                <label
                  htmlFor="nickname"
                  className="mb-2 block text-sm font-semibold text-slate-700"
                >
                  Your nickname
                </label>

                <input
                  id="nickname"
                  autoFocus
                  required
                  maxLength={32}
                  value={nickname}
                  onChange={(event) => setNickname(event.target.value)}
                  placeholder="e.g. Alex"
                  className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
                />
              </div>

              {identityError && (
                <p className="text-sm text-red-600">{identityError}</p>
              )}

              <button
                type="submit"
                disabled={identityLoading || !nickname.trim()}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {identityLoading ? (
                  <>
                    <LoaderCircle size={18} className="animate-spin" />
                    Entering...
                  </>
                ) : (
                  <>
                    Enter workspace
                    <ArrowRight size={17} />
                  </>
                )}
              </button>
            </form>

            <div className="mt-7 flex items-center justify-center gap-2 text-xs text-slate-400">
              <Command size={13} />
              No password. No registration. Just create.
            </div>
          </div>

          <p className="mt-6 text-center text-xs text-slate-400">
            A shared space for ideas, creativity and collaboration.
          </p>
        </div>
      </main>
    );
  }

  // Main dashboard.
  return (
    <main className="min-h-screen bg-[#f8f9fc] text-slate-900">
      {/* Navigation */}
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex h-[76px] max-w-7xl items-center justify-between px-5 sm:px-8">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-600 text-white shadow-md shadow-indigo-200">
              <Shapes size={22} />
            </div>

            <div>
              <div className="font-bold tracking-tight">canvasboard</div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                Create together
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <div className="text-sm font-semibold">{participant.nickname}</div>
              <div className="text-xs text-slate-400">Collaborator</div>
            </div>

            <div className="grid h-10 w-10 place-items-center rounded-full bg-indigo-100 text-sm font-bold text-indigo-700">
              {participant.nickname.charAt(0).toUpperCase()}
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14">
        {/* Hero */}
        <section className="relative overflow-hidden rounded-3xl bg-[#171a35] px-7 py-9 text-white shadow-xl shadow-indigo-950/10 sm:px-11 sm:py-12">
          <div className="pointer-events-none absolute -right-10 -top-32 h-80 w-80 rounded-full bg-indigo-500/30 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-40 right-1/3 h-72 w-72 rounded-full bg-violet-500/20 blur-3xl" />

          <div className="relative flex flex-col justify-between gap-9 sm:flex-row sm:items-center">
            <div className="max-w-xl">
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-indigo-100">
                <Sparkles size={14} />
                Your creative workspace
              </div>

              <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
                A space to make things
                <span className="text-indigo-300"> together.</span>
              </h1>

              <p className="mt-4 max-w-lg text-sm leading-7 text-slate-300">
                Bring ideas to life on a shared canvas. Create a board, invite
                others and let your creativity flow.
              </p>
            </div>

            <button
              onClick={() => setCreateOpen(true)}
              className="flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-5 text-sm font-semibold text-indigo-950 shadow-lg transition hover:-translate-y-0.5 hover:bg-indigo-50"
            >
              <Plus size={19} />
              Create a board
            </button>
          </div>

          <div className="pointer-events-none absolute bottom-7 right-8 hidden rotate-[-9deg] items-center gap-2 opacity-20 lg:flex">
            <div className="h-20 w-20 rounded-2xl border-2 border-white" />
            <div className="h-14 w-14 rounded-full border-2 border-indigo-300" />
            <div className="h-16 w-16 rotate-12 rounded-xl border-2 border-violet-300" />
          </div>
        </section>

        {/* Board section heading */}
        <section className="mt-12">
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-indigo-600">
                <Shapes size={16} />
                WORKSPACE
              </div>

              <h2 className="mt-2 text-2xl font-bold tracking-tight">
                Explore boards
              </h2>

              <p className="mt-2 text-sm text-slate-500">
                Pick up where you left off or discover something new.
              </p>
            </div>

            <div className="flex gap-3">
              <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
                <Search
                  size={17}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                />

                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search boards..."
                  className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10"
                />
              </div>

              <button
                onClick={() => void loadBoards()}
                disabled={boardsLoading}
                title="Refresh boards"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw
                  size={17}
                  className={boardsLoading ? "animate-spin" : ""}
                />
              </button>
            </div>
          </div>

          {/* API error */}
          {pageError && (
            <div className="mt-6 flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <span>{pageError}</span>
              <button onClick={() => setPageError("")}>
                <X size={17} />
              </button>
            </div>
          )}

          {/* Boards */}
          <div className="mt-7">
            {boardsLoading && boards.length === 0 ? (
              <div className="flex min-h-56 items-center justify-center rounded-2xl border border-slate-200 bg-white">
                <LoaderCircle className="h-7 w-7 animate-spin text-indigo-600" />
              </div>
            ) : filteredBoards.length > 0 ? (
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {filteredBoards.map((board, index) => (
                  <button
                    key={board.id}
                    onClick={() => void handleOpenBoard(board)}
                    disabled={openingBoard !== null}
                    className="group overflow-hidden rounded-2xl border border-slate-200/80 bg-white text-left shadow-sm transition duration-200 hover:-translate-y-1 hover:border-indigo-200 hover:shadow-xl hover:shadow-indigo-950/5 disabled:opacity-60"
                  >
                    <div
                      className={`relative flex h-36 items-center justify-center overflow-hidden ${index % 3 === 0
                          ? "bg-gradient-to-br from-indigo-100 via-violet-50 to-blue-100"
                          : index % 3 === 1
                            ? "bg-gradient-to-br from-rose-100 via-orange-50 to-amber-100"
                            : "bg-gradient-to-br from-emerald-100 via-teal-50 to-cyan-100"
                        }`}
                    >
                      <div className="absolute left-9 top-7 h-20 w-20 rounded-2xl border-2 border-white/80 bg-white/25 rotate-[-12deg]" />
                      <div className="absolute right-12 top-8 h-16 w-16 rounded-full border-2 border-white/80 bg-white/20" />
                      <div className="absolute bottom-[-20px] left-1/2 h-20 w-32 -translate-x-1/2 rounded-t-full border-2 border-white/70" />

                      <div className="relative grid h-12 w-12 place-items-center rounded-2xl border border-white/70 bg-white/70 text-slate-700 shadow-sm backdrop-blur">
                        <Shapes size={23} />
                      </div>

                      <div className="absolute right-4 top-4 rounded-full border border-white/60 bg-white/70 px-2.5 py-1 text-[10px] font-semibold text-slate-600 backdrop-blur">
                        BOARD
                      </div>
                    </div>

                    <div className="p-5">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="line-clamp-1 text-base font-bold text-slate-900 transition group-hover:text-indigo-700">
                          {board.name}
                        </h3>

                        <ArrowUpRight
                          size={18}
                          className="shrink-0 text-slate-300 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-indigo-600"
                        />
                      </div>

                      <p className="mt-2 text-xs text-slate-500">
                        Created by {board.creator.nickname}
                      </p>

                      <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          <Users size={14} />
                          {board._count.members}{" "}
                          {board._count.members === 1 ? "member" : "members"}
                        </div>

                        <div className="flex items-center gap-1.5 text-xs text-slate-400">
                          <Clock3 size={13} />
                          {new Date(board.updatedAt).toLocaleDateString()}
                        </div>
                      </div>

                      {openingBoard === board.id && (
                        <div className="mt-4 flex items-center gap-2 text-xs font-medium text-indigo-600">
                          <LoaderCircle size={14} className="animate-spin" />
                          Opening board...
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex min-h-72 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-5 text-center">
                <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-indigo-50 text-indigo-600">
                  {search ? <Search size={24} /> : <Shapes size={25} />}
                </div>

                <h3 className="text-lg font-bold text-slate-900">
                  {search ? "No matching boards" : "A blank canvas awaits"}
                </h3>

                <p className="mt-2 max-w-sm text-sm leading-6 text-slate-500">
                  {search
                    ? "Try another search term to find the board you're looking for."
                    : "Create your first shared board and bring your ideas to life with others."}
                </p>

                {!search && (
                  <button
                    onClick={() => setCreateOpen(true)}
                    className="mt-6 flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white transition hover:bg-indigo-700"
                  >
                    <Plus size={17} />
                    Create your first board
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        <footer className="mt-16 border-t border-slate-200 pt-6 text-center text-xs text-slate-400">
          canvasboard · Made for ideas worth sharing.
        </footer>
      </div>

      {/* Create board modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-5 py-8 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-board-title"
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl sm:p-8"
          >
            <div className="mb-7 flex items-start justify-between">
              <div>
                <div className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-indigo-50 text-indigo-600">
                  <Shapes size={22} />
                </div>

                <h2
                  id="create-board-title"
                  className="text-xl font-bold text-slate-900"
                >
                  Create a board
                </h2>

                <p className="mt-1 text-sm text-slate-500">
                  Give your shared workspace a name.
                </p>
              </div>

              <button
                onClick={() => setCreateOpen(false)}
                disabled={creatingBoard}
                className="grid h-9 w-9 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <X size={19} />
              </button>
            </div>

            <form onSubmit={handleCreateBoard}>
              <label
                htmlFor="board-name"
                className="mb-2 block text-sm font-semibold text-slate-700"
              >
                Board name
              </label>

              <input
                id="board-name"
                autoFocus
                required
                maxLength={80}
                value={boardName}
                onChange={(event) => setBoardName(event.target.value)}
                placeholder="e.g. Product brainstorming"
                className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
              />

              <div className="mt-7 flex justify-end gap-3">
                <button
                  type="button"
                  disabled={creatingBoard}
                  onClick={() => setCreateOpen(false)}
                  className="h-11 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={creatingBoard || !boardName.trim()}
                  className="flex h-11 items-center gap-2 rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
                >
                  {creatingBoard ? (
                    <LoaderCircle size={16} className="animate-spin" />
                  ) : (
                    <Plus size={17} />
                  )}
                  Create board
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}