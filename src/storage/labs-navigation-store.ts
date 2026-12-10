import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { ExperimentalTypes } from "@/config/experimental/experimental-types";

type LabsNavigationState = {
  selectedType: ExperimentalTypes | "ALL" | null;
  page: number;
  scrollY: number;
  returnPath: string;
  restorePending: boolean;
  setType: (type: LabsNavigationState["selectedType"]) => void;
  setPage: (page: number) => void;
  saveReturnPosition: (returnPath: string, scrollY: number) => void;
  finishRestore: () => void;
};

// Per-tab state also survives a refresh while viewing an example.
export const useLabsNavigationStore = create<LabsNavigationState>()(
  persist(
    (set) => ({
      selectedType: "ALL",
      page: 1,
      scrollY: 0,
      returnPath: "/labs",
      restorePending: false,
      setType: (selectedType) => set({ selectedType, page: 1 }),
      setPage: (page) => set({ page }),
      saveReturnPosition: (returnPath, scrollY) =>
        set({ returnPath, scrollY, restorePending: true }),
      finishRestore: () => set({ restorePending: false }),
    }),
    {
      name: "labs-navigation",
      storage: createJSONStorage(() => sessionStorage),
    },
  ),
);
