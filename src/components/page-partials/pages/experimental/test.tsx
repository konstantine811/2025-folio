import { useLayoutEffect, useMemo } from "react";
import { useLocation } from "react-router";
import Card from "@/components/ui-abc/card/card";
import {
  EXPERIMENTAL_ROUTERS,
} from "@/config/router-config";
import useTransitionRouteTo from "@/hooks/useRouteTransitionTo";
import { useHeaderSizeStore } from "@/storage/headerSizeStore";
import LabsHeader from "./main/header";
import { Pagination } from "@/components/ui-abc/pagination";
import { ExperimentalFilters } from "@/components/ui-abc/experimental-filters";
import { useLabsNavigationStore } from "@/storage/labs-navigation-store";
import { restoreWindowScroll } from "@/hooks/useSmoothScroll";

const Test = () => {
  const hs = useHeaderSizeStore((s) => s.size);
  const navigateTo = useTransitionRouteTo();
  const location = useLocation();
  const selectedType = useLabsNavigationStore((state) => state.selectedType);
  const setSelectedType = useLabsNavigationStore((state) => state.setType);
  const page = useLabsNavigationStore((state) => state.page);
  const setPage = useLabsNavigationStore((state) => state.setPage);

  useLayoutEffect(() => {
    const saved = useLabsNavigationStore.getState();
    if (!saved.restorePending) return;

    // Allow the saved page/filter to lay out before restoring; also runs on
    // native browser Back and after refreshing an example.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        restoreWindowScroll(saved.scrollY);
        saved.finishRestore();
      });
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  // Filter items based on selected type
  const filteredItems = useMemo(() => {
    if (selectedType === "ALL" || selectedType === null) {
      return EXPERIMENTAL_ROUTERS;
    }
    return EXPERIMENTAL_ROUTERS.filter((item) => item.type === selectedType);
  }, [selectedType]);

  return (
    <div className="container mx-auto mt-10" style={{ paddingTop: hs }}>
      <LabsHeader />
      <div className="pt-5 pb-6 sticky z-10" style={{ top: `${hs}px` }}>
        <ExperimentalFilters
          items={EXPERIMENTAL_ROUTERS}
          selectedType={selectedType}
          onTypeChange={setSelectedType}
        />
      </div>
      <Pagination
        items={filteredItems}
        itemsPerPage={8}
        page={page}
        onPageChange={setPage}
        renderItem={(item) => (
          <Card
            onClick={() => {
              const returnPath = location.pathname + location.search + location.hash;
              useLabsNavigationStore.getState().saveReturnPosition(returnPath, window.scrollY);
              navigateTo(
                item.path.startsWith("/") ? item.path : `/${item.path}`,
                { state: { labsReturnPath: returnPath } },
              );
            }}
            srcImage={item.imageUrl}
            title={item.id}
            description={item.description}
          />
        )}
      />
    </div>
  );
};

export default Test;
