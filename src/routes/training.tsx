import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/board/shell";
import { TrainingPage } from "@/training/training-page";

export const Route = createFileRoute("/training")({
  component: TrainingRoute,
});

function TrainingRoute() {
  return (
    <Shell>
      <TrainingPage />
    </Shell>
  );
}
