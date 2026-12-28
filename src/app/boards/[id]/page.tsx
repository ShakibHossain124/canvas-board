import { Suspense } from "react";
import BoardWorkspace from "@/features/canvas/board-workspace";

export default function BoardPage() {
    return (
        <Suspense
            fallback={
                <main className="grid min-h-screen place-items-center bg-[#f8f9fc]">
                    <div className="flex flex-col items-center gap-3">
                        <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-100 border-t-indigo-600" />
                        <p className="text-sm text-slate-500">
                            Loading workspace...
                        </p>
                    </div>
                </main>
            }
        >
            <BoardWorkspace />
        </Suspense>
    );
}