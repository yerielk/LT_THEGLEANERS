"use client";

import { SelectButton } from "@/components/SelectButton";
import { Check } from "lucide-react";
import { useRecommendationSelection } from "@/lib/recommendation/selection";
import type { SelectedWork } from "@/lib/selection";
import type { Medium as WorkMedium } from "@/lib/media";

type Medium = "CURATION" | WorkMedium;

export function WorkDetailSelection({ work, query, medium }: { work: SelectedWork; query: string; medium: Medium }) {
  const { add, remove } = useRecommendationSelection(query, medium);
  return <SelectButton work={work} className="btn work-selection-btn" labels={["Add to selection", "Selected"]} selectedIcon={<Check size={15} aria-hidden />} onAction={(wasSelected) => {
    if (wasSelected) remove(work.id);
    else {
      add(work);
      window.dispatchEvent(new CustomEvent("lecta-detail-recommendation-scroll", { detail: { workId: work.id } }));
    }
  }} />;
}
