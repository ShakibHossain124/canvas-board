-- AlterTable
ALTER TABLE "BoardElement" ADD COLUMN     "isDeleted" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "BoardAction" (
    "id" UUID NOT NULL,
    "sequence" SERIAL NOT NULL,
    "boardId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "elementId" UUID NOT NULL,
    "type" VARCHAR(20) NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "beforeData" JSONB,
    "afterData" JSONB,
    "beforeDeleted" BOOLEAN,
    "afterDeleted" BOOLEAN,
    "beforeRevision" INTEGER,
    "afterRevision" INTEGER,
    "status" VARCHAR(12) NOT NULL DEFAULT 'APPLIED',
    "redoAvailable" BOOLEAN NOT NULL DEFAULT false,
    "undoRevision" INTEGER,
    "relatedActionId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BoardAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BoardAction_sequence_key" ON "BoardAction"("sequence");

-- CreateIndex
CREATE INDEX "BoardAction_boardId_sequence_idx" ON "BoardAction"("boardId", "sequence");

-- CreateIndex
CREATE INDEX "BoardAction_actorId_boardId_sequence_idx" ON "BoardAction"("actorId", "boardId", "sequence");

-- CreateIndex
CREATE INDEX "BoardAction_elementId_sequence_idx" ON "BoardAction"("elementId", "sequence");

-- CreateIndex
CREATE INDEX "BoardAction_actorId_status_redoAvailable_idx" ON "BoardAction"("actorId", "status", "redoAvailable");

-- CreateIndex
CREATE INDEX "BoardAction_relatedActionId_idx" ON "BoardAction"("relatedActionId");

-- CreateIndex
CREATE INDEX "BoardElement_boardId_isDeleted_idx" ON "BoardElement"("boardId", "isDeleted");

-- AddForeignKey
ALTER TABLE "BoardAction" ADD CONSTRAINT "BoardAction_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardAction" ADD CONSTRAINT "BoardAction_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "Participant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardAction" ADD CONSTRAINT "BoardAction_elementId_fkey" FOREIGN KEY ("elementId") REFERENCES "BoardElement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardAction" ADD CONSTRAINT "BoardAction_relatedActionId_fkey" FOREIGN KEY ("relatedActionId") REFERENCES "BoardAction"("id") ON DELETE SET NULL ON UPDATE CASCADE;
