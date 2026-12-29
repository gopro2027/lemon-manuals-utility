import { Suspense } from "react";
import { ManualPage } from "@/components/manual-page";

export default function Manual() {
  return (
    <Suspense>
      <ManualPage />
    </Suspense>
  );
}
