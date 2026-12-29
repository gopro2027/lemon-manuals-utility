import { Suspense } from "react";
import { Search } from "@/components/search";

export default function Home() {
  return (
    <Suspense>
      <Search />
    </Suspense>
  );
}
