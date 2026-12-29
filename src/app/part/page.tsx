import { Suspense } from "react";
import { PartPage } from "@/components/part-page";

export default function PartRoute() {
  return (
    <Suspense>
      <PartPage />
    </Suspense>
  );
}
