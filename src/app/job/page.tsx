import { Suspense } from "react";
import { JobPage } from "@/components/job-page";

export default function JobRoute() {
  return (
    <Suspense>
      <JobPage />
    </Suspense>
  );
}
