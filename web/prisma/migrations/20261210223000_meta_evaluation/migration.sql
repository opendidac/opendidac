-- CreateEnum
CREATE TYPE "EvaluationKind" AS ENUM ('STANDARD', 'META', 'TEAM');

-- AlterTable
ALTER TABLE "Evaluation" ADD COLUMN     "kind" "EvaluationKind" NOT NULL DEFAULT 'STANDARD',
ADD COLUMN     "parentEvaluationId" TEXT,
ADD COLUMN     "teamDomain" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Evaluation_parentEvaluationId_label_key" ON "Evaluation"("parentEvaluationId", "label");

-- AddForeignKey
ALTER TABLE "Evaluation" ADD CONSTRAINT "Evaluation_parentEvaluationId_fkey" FOREIGN KEY ("parentEvaluationId") REFERENCES "Evaluation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

