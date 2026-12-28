-- CreateTable
CREATE TABLE "BoardElement" (
    "id" UUID NOT NULL,
    "boardId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "type" VARCHAR(20) NOT NULL,
    "data" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BoardElement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BoardElement_boardId_createdAt_idx" ON "BoardElement"("boardId", "createdAt");

-- CreateIndex
CREATE INDEX "BoardElement_createdById_idx" ON "BoardElement"("createdById");

-- AddForeignKey
ALTER TABLE "BoardElement" ADD CONSTRAINT "BoardElement_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardElement" ADD CONSTRAINT "BoardElement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Participant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
